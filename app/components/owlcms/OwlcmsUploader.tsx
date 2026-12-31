'use client';

import { validateCompetitionResults } from '@/lib/owlcms/validateCompetitionResults';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  CheckCircle,
  FileText,
  Loader2,
  X,
  Database,
  Zap,
  Layers,
  UserCheck,
  Mail
} from 'lucide-react';
import { GeographyCascade, COMPETITION_FIELD_LABELS, type CompetitionField } from './GeographyCascade';
import {
  FederationMatch,
  FederationSelection,
  CandidateQuery,
  UploaderSelections,
  BatchResolveResponse,
  CompetitionScope,
  formatDefinedTeam
} from '@/types/federation';

interface LiftingResultsValidation {
  has_results: boolean;
  total_athletes: number;
  athletes_with_attempts: number;
  athletes_without_attempts: number;
  total_recorded_attempts: number;
  made_attempts: number;
  failed_attempts: number;
  is_partial: boolean;
  rejection_reason?: string | null;
}

export interface ImportSummary {
  success?: boolean;
  code?: string;
  error?: string;
  validation?: LiftingResultsValidation;
  meet_id?: number;
  meet_name: string;
  start_date: string | null;
  end_date: string | null;
  city: string | null;
  country: string | null;
  organizer?: string | null;
  status?: string;
  parent_meet_id?: number | null;
  revision_notes?: string | null;
  lifters_created?: number;
  lifters_reused?: number;
  total_results_imported?: number;
  athletes_found?: number;
  teams_found?: number;
  dryRun?: boolean;
  raw_storage_path?: string | null;
  raw_storage_bytes?: number | null;
  compression_ratio?: string | null;
  raw_payload_bytes?: number | null;
  compressed_bytes?: number | null;
  timings?: {
    compression_and_storage_ms: number;
    bulk_insert_ms: number;
    total_ms: number;
  };
  collisionType?: 'exact_duplicate' | 'revision';
  existingMeet?: { meet_id: number; meet_name: string };
  pendingReview?: boolean;
  isExactDuplicate?: boolean;
  isRevision?: boolean;
  skipped?: boolean;
}

export interface BatchItem {
  id: string;
  file: File;
  fileName: string;
  fileSize: number;
  parsedData?: any;
  parseError?: string;
  meetName: string;
  startDate: string | null;
  endDate: string | null;
  city: string | null;
  venue: string | null;
  country: string | null;
  organizer?: string | null;
  athleteCount: number;
  clubCount: number;
  sampleTeams?: string[];
  formatVersion: string;
  rawFederation: string | null;
  explicitFederation?: string | null;
  candidateQueries?: (CandidateQuery | string)[];
  selectedFederation: FederationSelection | null;
  suggestedFederation?: FederationSelection | null;
  uploaderSelections: UploaderSelections;
  geographyInference?: BatchResolveResponse | null;
  status: 'queued' | 'active' | 'completed' | 'staged_revision' | 'exact_duplicate' | 'error';
  errorMessage?: string;
  result?: ImportSummary;
  dryRun?: boolean;
  dryRunOutcome?: RunOutcome;
  liveOutcome?: RunOutcome;
}

interface RunOutcome {
  status: Exclude<BatchItem['status'], 'queued' | 'active'>;
  dryRun: boolean;
  result?: ImportSummary;
  errorMessage?: string;
}

async function submitFile(currentItem: BatchItem, isDryRunMode: boolean,
  contact?: { name: string; email: string }): Promise<RunOutcome> {
  try {
    const res = await fetch('/api/owlcms/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: currentItem.fileName,
        dryRun: isDryRunMode,
        payload: currentItem.parsedData,
        batchMode: true,
        federationId: currentItem.uploaderSelections?.country_id || currentItem.uploaderSelections?.regional_id || currentItem.uploaderSelections?.continent_id || currentItem.uploaderSelections?.international_id || currentItem.uploaderSelections?.organizer_id || currentItem.selectedFederation?.id || null,
        federationName: currentItem.selectedFederation?.canonical_name || null,
        revisionNotes: currentItem.uploaderSelections?.additional_notes || null,
        uploaderSelections: currentItem.uploaderSelections,
        ...(contact && {
          submitterName: contact.name,
          submitterEmail: contact.email
        })
      })
    });

    let data: any = null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await res.json();
      } catch {}
    } else {
      const errText = await res.text();
      data = { success: false, error: `Server error (${res.status}): ${errText.slice(0, 100)}` };
    }
    if (!data) {
      data = { success: false, error: `Failed to parse response (${res.status})` };
    }

    if (data.existingMeet && ['exact_duplicate', 'revision'].includes(data.collisionType)) {
      return {
        status: data.collisionType === 'revision' ? 'staged_revision' : 'exact_duplicate',
        dryRun: isDryRunMode, result: data
      };
    }
    if (!res.ok || !data.success) {
      return {
        status: 'error',
        dryRun: isDryRunMode,
        errorMessage: data.validation?.rejection_reason || data.error || 'Import failed',
        result: data
      };
    }

    // Determine terminal status based on payload response
    let finalStatus: RunOutcome['status'] = 'completed';
    if (data.isExactDuplicate || data.skipped) {
      finalStatus = 'exact_duplicate';
    } else if (data.status === 'pending_review' || data.isRevision) {
      finalStatus = 'staged_revision';
    }

    return { status: finalStatus, dryRun: isDryRunMode, result: data };
  } catch (err: any) {
    return {
      status: 'error',
      dryRun: isDryRunMode,
      errorMessage: err.message || 'Network error during import'
    };
  }
}

function isMatch(item: BatchItem) {
  return item.status === 'exact_duplicate' || item.status === 'staged_revision';
}

function failedCheck(item: BatchItem) {
  return item.dryRun === true && item.status === 'error';
}

function pendingFiles(queue: BatchItem[], dryRun: boolean): BatchItem[] {
  const eligible = queue.filter(item => !item.parseError && !isMatch(item) &&
    (!item.liveOutcome || item.liveOutcome.status === 'error'));
  if (!dryRun) return eligible;
  const unchecked = eligible.filter(item => !item.dryRunOutcome || item.dryRunOutcome.status === 'error');
  // When all eligible files have been checked, an explicit new dry run retests them.
  return unchecked.length ? unchecked : eligible;
}

function formatDuration(ms?: number): string {
  if (ms === undefined || ms === null) return '';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function normalizeRawDate(rawDate: any): string | null {
  if (!rawDate) return null;
  if (Array.isArray(rawDate) && rawDate.length >= 3) {
    const y = rawDate[0];
    const m = String(rawDate[1]).padStart(2, '0');
    const d = String(rawDate[2]).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      return `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];
  }
  return null;
}

function formatMeetDates(startDate: string | null, endDate: string | null): string | null {
  if (!startDate) return null;
  if (!endDate || startDate === endDate) {
    const d = new Date(startDate + 'T00:00:00');
    return isNaN(d.getTime()) ? startDate : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const s = new Date(startDate + 'T00:00:00');
  const e = new Date(endDate + 'T00:00:00');
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return `${startDate} – ${endDate}`;
  const sMonth = s.toLocaleDateString('en-US', { month: 'short' });
  const eMonth = e.toLocaleDateString('en-US', { month: 'short' });
  const sDay = s.getDate();
  const eDay = e.getDate();
  if (sMonth === eMonth && s.getFullYear() === e.getFullYear()) {
    return `${sMonth} ${sDay}–${eDay}, ${s.getFullYear()}`;
  }
  return `${sMonth} ${sDay}, ${s.getFullYear()} – ${eMonth} ${eDay}, ${s.getFullYear()}`;
}

function extractCountryCandidate(country?: string | null, city?: string | null): string | null {
  if (country && country.trim()) return country.trim();
  if (city && city.includes(',')) {
    const parts = city.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts[parts.length - 1];
  }
  if (city && city.trim()) return city.trim();
  return null;
}

function extractFederationFromPayload(comp: any, json: any): string | null {
  const targetKeys = ['federation', 'governingfederation', 'competitionfederation', 'sanctioningfederation'];

  if (comp && typeof comp === 'object') {
    for (const [k, v] of Object.entries(comp)) {
      if (targetKeys.includes(k.toLowerCase()) && v) {
        if (typeof v === 'string' && v.trim()) return v.trim();
        if (typeof v === 'object' && (v as any).name) return String((v as any).name).trim();
      }
    }
  }

  if (json && typeof json === 'object') {
    for (const [k, v] of Object.entries(json)) {
      if (targetKeys.includes(k.toLowerCase()) && v) {
        if (typeof v === 'string' && v.trim()) return v.trim();
        if (typeof v === 'object' && (v as any).name) return String((v as any).name).trim();
      }
    }
  }

  const org = (comp?.competitionOrganizer || json?.competitionOrganizer || '')?.toString().trim();
  if (org && (/^(fhq|usaw|wch|iwf|ewf|owa|awa|bcwa)\b/i.test(org) || /fédération|federation/i.test(org))) {
    return org;
  }

  return null;
}

const panelClass = 'space-y-4 rounded-2xl border border-app-primary bg-app-primary p-4 dark:border-slate-800 dark:bg-slate-950/50';
const headingClass = 'flex items-center gap-2 border-b border-app-primary pb-2 text-xs font-bold uppercase tracking-wider text-app-secondary dark:border-slate-800 dark:text-slate-400';
const iconClass = 'h-4 w-4 text-sky-800 dark:text-sky-400';

function missingCompetitionFields(item: BatchItem): CompetitionField[] {
  if (item.parseError || isMatch(item) || failedCheck(item)) return [];
  const selection = item.uploaderSelections;
  switch (selection.competition_scope) {
    case 'national':
      return selection.country_id ? [] : ['country'];
    case 'state_provincial':
      return selection.organizer_id || selection.country_id ? [] : ['organizer', 'country'];
    case 'continental':
      return selection.continent_id ? [] : ['continent'];
    case 'regional':
      return selection.regional_id || selection.custom_regional_name || selection.host_country_code
        ? [] : ['regional', 'host_country'];
    case 'international':
      return selection.international_id || selection.custom_international_name || selection.host_country_code
        ? [] : ['international', 'host_country'];
    case 'local':
      return []; // The form identifies associated federations as optional for local competitions.
    default:
      return selection.country_id || selection.organizer_id || selection.continent_id ||
        selection.international_id || selection.regional_id ? [] : ['scope'];
  }
}

type FileOutcome = Pick<BatchItem, 'status' | 'dryRun' | 'result' | 'dryRunOutcome'>;

const outcomeStyles = {
  neutral: { panel: 'border-slate-300 bg-app-secondary dark:border-slate-600 dark:bg-slate-900', header: 'bg-slate-100 dark:bg-slate-800', text: 'text-app-secondary', bar: 'bg-sky-600' },
  success: { panel: 'border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/30', header: 'bg-emerald-100 dark:bg-emerald-950', text: 'text-emerald-900 dark:text-emerald-300', bar: 'bg-emerald-600' },
  duplicate: { panel: 'border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-900', header: 'bg-slate-100 dark:bg-slate-800', text: 'text-slate-700 dark:text-slate-300', bar: 'bg-slate-500' },
  warning: { panel: 'border-amber-500 bg-amber-50 dark:border-amber-500 dark:bg-amber-950/30', header: 'bg-amber-100 dark:bg-amber-950', text: 'text-amber-900 dark:text-amber-200', bar: 'bg-amber-600' },
  error: { panel: 'border-rose-500 bg-rose-50 dark:border-rose-500 dark:bg-rose-950/30', header: 'bg-rose-100 dark:bg-rose-950', text: 'text-rose-900 dark:text-rose-200', bar: 'bg-rose-600' }
};

function outcomeTone(item: FileOutcome): keyof typeof outcomeStyles {
  if (item.status === 'error') return 'error';
  if (item.status === 'exact_duplicate') return 'duplicate';
  if (item.status === 'staged_revision' || item.result?.validation?.is_partial) return 'warning';
  if (item.status === 'completed') return item.result?.validation?.has_results ? 'success' : 'warning';
  return 'neutral';
}

function fileStatus(item: FileOutcome) {
  switch (item.status) {
    case 'queued': return item.dryRunOutcome?.status === 'completed' ? 'No existing meet found' : 'Queued';
    case 'active': return item.dryRun ? 'Checking…' : 'Importing…';
    case 'completed':
      if (item.result?.validation?.is_partial) {
        return item.dryRun ? 'Results found — review recommended' : 'Imported — review recommended';
      }
      return item.dryRun
      ? (item.result?.validation?.has_results === true ? 'Results verified' : 'File accepted')
      : 'Imported';
    case 'staged_revision': return item.result?.pendingReview ? 'Review pending' : 'Possible revision - not imported';
    case 'exact_duplicate': return 'Duplicate skipped';
    case 'error': return item.result?.code === 'NO_LIFTING_RESULTS' ? 'Rejected · No lifting results' : 'Failed';
  }
}

function missingResultCount(item: BatchItem) {
  const validation = item.result?.validation ?? item.dryRunOutcome?.result?.validation;
  return validation?.is_partial ? validation.athletes_without_attempts : 0;
}

interface ResultWarning {
  item: BatchItem;
  count: number;
}

function ResultWarnings({ warnings }: { warnings: ResultWarning[] }) {
  return (
    <ul className="space-y-2 break-words text-sm">
      {warnings.map(({ item, count }) => (
        <li key={item.id}>
          <strong>{count} {count === 1 ? 'athlete' : 'athletes'} without recorded results</strong>
          <div>{item.meetName}</div>
          <div className="text-xs">{item.fileName}</div>
        </li>
      ))}
    </ul>
  );
}

function CompletedFileResults({ queue }: { queue: BatchItem[] }) {
  const dryResults = queue.flatMap(item => item.dryRunOutcome ? [{ item, outcome: item.dryRunOutcome }] : []);
  const liveResults = queue.flatMap(item => item.liveOutcome ? [{ item, outcome: item.liveOutcome }] : []);

  return (
    <details className="border-t border-app-primary pt-2 dark:border-slate-800">
      <summary className="flex min-h-10 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-sky-800 dark:text-sky-300">
        <span className="underline underline-offset-2">Dry run results ({dryResults.length})</span>
        {liveResults.length > 0 && <span>Live import results ({liveResults.length})</span>}
      </summary>
      {dryResults.length === 0 && liveResults.length === 0 ? (
        <p className="mt-2 text-xs text-app-secondary">Results will appear as files finish processing.</p>
      ) : (
        <div className="mt-2 space-y-4">
          {[{ title: 'Dry run results', items: dryResults }, { title: 'Live import results', items: liveResults }]
            .filter(group => group.items.length > 0).map(group => (
              <section key={group.title} className="space-y-2">
                <h4 className="text-xs font-semibold text-app-primary">{group.title}</h4>
                <ul className="divide-y divide-app-primary rounded-lg border border-app-primary dark:divide-slate-700 dark:border-slate-700">
                  {group.items.map(({ item, outcome }) => {
                    const timings = outcome.result?.timings;
                    const validation = outcome.result?.validation;
                    const style = outcomeStyles[outcomeTone(outcome)];
                    const duplicate = outcome.status === 'exact_duplicate';
                    const location = [item.city, item.country].filter(Boolean).join(', ');
                    return (
                      <li key={item.id} className={`space-y-1 break-words border-l-4 p-3 text-xs ${style.panel}`}>
                        {duplicate && <DuplicateNotice result={outcome.result} />}
                        <h5 className="font-semibold text-app-primary">{item.meetName}</h5>
                        <p className="text-app-secondary">
                          {[item.startDate ? formatMeetDates(item.startDate, item.endDate) : 'Date unavailable', location || 'Location unavailable', `${item.athleteCount} athletes`].join(' · ')}
                        </p>
                        <p className="text-app-secondary">{item.fileName}</p>
                        {!duplicate && (
                          <p className={`font-semibold ${style.text}`}>{fileStatus(outcome)}</p>
                        )}
                        {outcome.result?.existingMeet && (
                          <a href={`#${competitionCardId(item.id)}`} className="inline-block font-semibold underline">
                            {item.result?.pendingReview ? 'Review pending' : 'View review options'}
                          </a>
                        )}
                        {validation && <LiftingResultsSummary validation={validation} />}
                        {outcome.errorMessage && <p className="text-rose-800 dark:text-rose-300">{outcome.errorMessage}</p>}
                        {timings && <p className="text-app-secondary">
                          Total {formatDuration(timings.total_ms)}
                          {!outcome.dryRun && <> · Backup {formatDuration(timings.compression_and_storage_ms)}</>}
                          {!outcome.dryRun && outcome.status === 'completed' && <> · Import {formatDuration(timings.bulk_insert_ms)}</>}
                        </p>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
        </div>
      )}
    </details>
  );
}

function ReviewRequest({ item, onPending }: { item: BatchItem; onPending: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const meet = item.result?.existingMeet;
  if (!meet) return null;
  const field = 'mt-1 block w-full rounded-lg border border-app-primary bg-app-primary px-3 py-2 text-sm text-app-primary';
  return (
    <div className="space-y-2 text-sm">
      {item.result?.collisionType === 'revision' && <p>
        The name and start date match <a className="font-semibold underline" href={`/meet/owlcms/${meet.meet_id}`} target="_blank" rel="noreferrer">{meet.meet_name}</a>.
      </p>}
      {error && <p role="alert" className="text-rose-800 dark:text-rose-300">{error}</p>}
      {item.result?.pendingReview ? <p role="status" className="font-semibold">Review pending for this file</p> :
        <details>
          <summary className="cursor-pointer font-semibold text-sky-800 underline dark:text-sky-300">Request administrative review</summary>
          <form className="mt-3 max-w-xl space-y-3" onSubmit={async event => {
            event.preventDefault();
            const fields = Object.fromEntries(new FormData(event.currentTarget));
            setBusy(true);
            setError('');
            try {
              const response = await fetch('/api/owlcms/upload', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'request_review', payload: item.parsedData, fileName: item.fileName,
                  parentMeetId: meet.meet_id, ...fields })
              });
              const data = await response.json();
              if (data.pendingReview || data.code === 'DUPLICATE_PENDING_REQUEST') onPending();
              if (!response.ok && data.code !== 'DUPLICATE_PENDING_REQUEST') setError(data.error || 'Could not submit the request.');
            } catch { setError('Could not confirm submission. Retry to check for an existing request.'); }
            finally { setBusy(false); }
          }}>
            <p>This separate request sends the file and your contact details for follow-up. It does not change published results.</p>
            <label className="block">Submitter name<input className={field} name="submitterName" required minLength={2} /></label>
            <label className="block">Contact email<input className={field} type="email" name="submitterEmail" required /></label>
            <label className="block">What needs to be checked or corrected? (at least 10 characters)
              <textarea className={field} name="explanation" required minLength={10} />
            </label>
            <button disabled={busy} className="rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white">{busy ? 'Submitting...' : 'Submit review request'}</button>
          </form>
        </details>}
    </div>
  );
}

function DuplicateNotice({ result }: { result?: ImportSummary }) {
  return (
    <div className={`space-y-1 ${outcomeStyles.duplicate.text}`}>
      <p className="text-sm font-bold">Duplicate skipped</p>
      <p className="break-words text-xs">
        This file matches an existing competition exactly.
        {result?.meet_id && (
          <a href={`/meet/owlcms/${result.meet_id}`} target="_blank" rel="noopener noreferrer"
            className="ml-1 font-semibold underline underline-offset-2">
            View meet #{result.meet_id}{result.meet_name && ` — ${result.meet_name}`}
          </a>
        )}
      </p>
    </div>
  );
}

function LiftingResultsSummary({ validation }: { validation: LiftingResultsValidation }) {
  const count = validation.athletes_without_attempts;
  if (!Number.isFinite(count)) return null;
  return (
    <p className={`text-xs font-medium ${!validation.has_results ? outcomeStyles.error.text : count > 0 ? outcomeStyles.warning.text : 'text-app-secondary'}`}>
      {count} {count === 1 ? 'athlete' : 'athletes'} without recorded results
    </p>
  );
}

interface ImportBatch {
  ids: Set<string>;
  dryRun: boolean;
}

interface MissingRequirement {
  label: string;
  targetId?: string;
}

function competitionCardId(itemId: string) {
  return `owlcms-competition-${encodeURIComponent(itemId)}`;
}

function focusMissingRequirement(targetId: string) {
  const target = document.getElementById(targetId);
  if (!target) return;
  const field = target.querySelector<HTMLElement>('[data-missing-field="true"]') || target;
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: 'center' });
}

function ImportProgress({ queue, batch, ready, dryRun, analyzing, requirements }: {
  requirements: MissingRequirement[];
  queue: BatchItem[];
  batch: ImportBatch | null;
  ready: boolean;
  dryRun: boolean;
  analyzing: boolean;
}) {
  const files = batch ? queue.filter(item => batch.ids.has(item.id)) : [];
  const published = queue.filter(item => item.liveOutcome?.status === 'completed' && item.liveOutcome.result?.meet_id);
  const active = files.find(item => item.status === 'active');
  const finished = files.filter(item => item.status !== 'queued' && item.status !== 'active');
  const errors = finished.filter(item => item.status === 'error');
  const complete = files.length > 0 && finished.length === files.length;
  const tones = new Set(finished.map(outcomeTone));
  const summaryStyle = !complete ? outcomeStyles.neutral
    : tones.has('error') ? outcomeStyles.error
    : tones.has('warning') ? outcomeStyles.warning
    : tones.has('duplicate') ? outcomeStyles.duplicate
    : outcomeStyles.success;
  const queued = queue.filter(item => item.status === 'queued').length;
  const count = queued || queue.filter(item => !item.parseError).length;
  const eligibleCount = pendingFiles(queue, dryRun).length;
  const warnings = queue.filter(item => !isMatch(item)).map(item => ({ item, count: missingResultCount(item) }))
    .filter(warning => warning.count > 0);
  let title = analyzing ? 'Reading files…' : !count ? 'No files selected' :
    ready ? (dryRun ? 'Ready for dry run' : 'Ready to import') :
      requirements.length ? 'Missing required information' :
        eligibleCount === 0 ? 'All eligible files processed' : 'Preparing files…';
  let detail = count ? `${eligibleCount} ${eligibleCount === 1 ? 'file' : 'files'} ready for this run` : 'Add a JSON meet export to begin.';

  const showRequirements = queue.length > 0 && requirements.length > 0 && !analyzing && !active;
  if (!count && queue.length && !analyzing) {
    title = 'No readable files';
    detail = 'Check the file errors in the competition cards below.';
  } else if (active) {
    title = `${batch?.dryRun ? 'Checking' : 'Importing'} file ${finished.length + 1} of ${files.length}`;
    detail = active.meetName || active.fileName;
  } else if (complete) {
    const imported = finished.filter(item => item.status === 'completed').length;
    const skipped = finished.filter(item => item.status === 'exact_duplicate').length;
    const review = finished.filter(item => item.status === 'staged_revision').length;
    title = batch?.dryRun ? 'Latest dry run finished · Nothing saved' : 'Latest import finished';
    if (errors.length) title = batch?.dryRun ? 'Dry run errors · Nothing saved' : 'Import finished with errors';
    detail = [
      skipped && `${skipped} exact ${skipped === 1 ? 'duplicate' : 'duplicates'} skipped`,
      imported && `${imported} ${batch?.dryRun ? 'accepted' : 'imported'}`,
      review && `${review} ${review === 1 ? 'possible revision' : 'possible revisions'} skipped`,
      errors.length && `${errors.length} failed`,
    ].filter(Boolean).join(' · ');
  }

  if (!batch && !analyzing && queue.length && queue.every(isMatch)) {
    title = 'No new competitions to import';
    detail = 'Open the existing meets or review possible revisions below.';
  }
  if (showRequirements) title = queue.some(failedCheck) ? 'File check failed' : 'Missing required information';

  return (
    <div className="min-w-0 space-y-2 text-xs text-app-secondary">
      <div className="min-h-36 space-y-2">
        {showRequirements ? (
          <div className="space-y-1.5 rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
            <h4 role="status" className="font-semibold">{title}</h4>
            <ul className="list-disc space-y-1 pl-4">
              {requirements.map(requirement => (
                <li key={requirement.label} className="font-medium">
                  {requirement.targetId ? (
                    <button type="button" className="text-left underline underline-offset-2 hover:text-rose-950 dark:hover:text-rose-100"
                      onClick={() => requirement.targetId && focusMissingRequirement(requirement.targetId)}>
                      {requirement.label}
                    </button>
                  ) : requirement.label}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <div role="status" aria-atomic="true" className="leading-5">
              <div className={`font-semibold ${summaryStyle.text}`}>{title}</div>
            </div>
            {batch && (
              <div role="progressbar" aria-label="Files processed" aria-valuemin={0}
                aria-valuemax={files.length || count || 1} aria-valuenow={finished.length}
                aria-valuetext={`${finished.length} of ${files.length} files processed`}
                className="h-1.5 overflow-hidden rounded-full bg-app-surface dark:bg-slate-800">
                <div className={`h-full rounded-full motion-safe:transition-[width] ${
                  summaryStyle.bar
                }`} style={{ width: files.length ? `${finished.length / files.length * 100}%` : '0%' }} />
              </div>
            )}
            <div role="status" className={complete ? `font-semibold leading-5 ${summaryStyle.text}` : 'truncate leading-5'} title={detail}>{detail}</div>
            {batch?.dryRun && finished.some(item => item.status === 'completed' && !item.result?.validation) && (
              <p className="text-amber-800 dark:text-amber-300 leading-5">
                Lifting results validation was unavailable for one or more accepted files.
              </p>
            )}
          </>
        )}
      </div>
      {warnings.length > 0 && (
        <div role="status" className="space-y-2 rounded-xl border border-amber-500 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950/50 dark:text-amber-200">
          <h4 className="font-bold">
            {warnings.length} {warnings.length === 1 ? 'competition requires' : 'competitions require'} attention
          </h4>
          <ResultWarnings warnings={warnings} />
        </div>
      )}
      {published.length > 0 && (
        <section aria-label="Published meets" className="space-y-2 rounded-xl border border-emerald-500 bg-emerald-50 p-4 text-sm text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100">
          <h4 className="font-bold">Results published</h4>
          <ul className="space-y-1">
            {published.map(item => (
              <li key={item.id}>
                <a className="break-words font-semibold underline underline-offset-2" target="_blank" rel="noopener noreferrer"
                  href={`/meet/owlcms/${item.liveOutcome?.result?.meet_id}`}>
                  View meet ? {item.liveOutcome?.result?.meet_name || item.meetName}
                </a>
              </li>
            ))}
          </ul>
          <p>Open your results now using the links above. Additional processing may continue in the background.
            To find a meet later, search the <a href="/archive" target="_blank" rel="noopener noreferrer" className="font-semibold underline">Results Archive</a> by meet name.
            If the archive hasn?t refreshed yet, use the direct link.</p>
        </section>
      )}
      <CompletedFileResults queue={queue} />
    </div>
  );
}

export function OwlcmsUploader({ adminMode = false }: { adminMode?: boolean } = {}) {
  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<BatchItem[]>([]);
  const [dryRun, setDryRun] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const confirmationRef = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState<{ files: BatchItem[]; warnings: ResultWarning[] } | null>(null);
  useEffect(() => {
    if (confirmation) confirmationRef.current?.showModal();
  }, [confirmation]);
  const [submitterName, setSubmitterName] = useState('');
  const [submitterEmail, setSubmitterEmail] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);


  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      setDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragActive(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(Array.from(e.target.files));
      e.currentTarget.value = '';
    }
  };

  const processFiles = useCallback((files: File[]) => {
    if (isProcessing || isAnalyzing) return;
    setGlobalError(null);
    const validJsonFiles = files.filter((f) => f.name.toLowerCase().endsWith('.json'));

    if (validJsonFiles.length === 0) {
      setGlobalError('Choose owlcms JSON files.');
      return;
    }

    // Filter out duplicates already in queue
    const nonDuplicateFiles = validJsonFiles.filter((f) => {
      const isDupe = queue.some((q) => q.fileName === f.name && q.fileSize === f.size);
      return !isDupe;
    });

    if (nonDuplicateFiles.length < validJsonFiles.length) {
      const skippedCount = validJsonFiles.length - nonDuplicateFiles.length;
      setGlobalError(`${skippedCount} duplicate file(s) skipped.`);
      setTimeout(() => {
        setGlobalError((prev) => (prev?.includes('duplicate file(s)') ? null : prev));
      }, 4000);
    }

    if (nonDuplicateFiles.length === 0) {
      return;
    }

    setBatch(null);
    setIsAnalyzing(true);
    // Keep selection order even when resolution requests finish out of order.
    const analyzeFile = async (file: File): Promise<BatchItem> => {
      const itemId = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      try {
        const rawText = await file.text();
        const json = JSON.parse(rawText);

        const comp = json.competition || {};
        const meetName = (
          comp.competitionName ||
          comp.name ||
          json.competitionName ||
          file.name.replace(/\.json$/i, '')
        ).trim();

        const startDate = normalizeRawDate(
          comp.competitionDate || comp.localizedCompetitionDate || json.startDate
        );
        const endDate = normalizeRawDate(
          comp.competitionEndDate || comp.competitionDate || json.endDate
        );
        const city = comp.competitionCity || json.city || null;
        const venue = comp.competitionSite || json.venue || null;
        const country = comp.country || json.country || null;
        const athletes = json.athletes || json.competitors || [];
        const teams = json.teams || [];
        const sampleTeams = teams.map((t: any) => t?.name).filter(Boolean);
        const formatVersion = (json.formatVersion || json.version || '1.0').toString();
        const explicitFederation = extractFederationFromPayload(comp, json);
        const organizer = (comp.competitionOrganizer || json.competitionOrganizer || null)?.toString().trim() || null;
        const compName = (comp.competitionName || comp.name || json.competitionName || '').toString().trim();
        const compCountry = (comp.country || json.country || null)?.toString().trim() || null;

        // Candidate query extraction for automatic federation guessing with exact source field provenance
        const candidateList: CandidateQuery[] = [];
        if (organizer) {
          candidateList.push({
            sourceField: 'competition.competitionOrganizer',
            fieldLabel: 'Competition Organizer',
            value: organizer
          });
        }
        if (compName) {
          candidateList.push({
            sourceField: 'competition.competitionName',
            fieldLabel: 'Meet Name',
            value: compName
          });
        }
        if (compCountry) {
          candidateList.push({
            sourceField: 'competition.country',
            fieldLabel: 'Host Country',
            value: compCountry
          });
        }

        // Extract state/province from city (e.g. "Chambly, Québec" -> "Québec", "Austin, TX" -> "TX")
        if (city && city.includes(',')) {
          const parts = city.split(',').map((p: string) => p.trim()).filter(Boolean);
          if (parts.length > 1) {
            candidateList.push({
              sourceField: 'competition.competitionCity',
              fieldLabel: 'City State/Province',
              value: parts[parts.length - 1]
            });
          }
        }

        // Extract acronym/prefix from federation email (e.g. "fhq.owlcms@gmail.com" -> "fhq")
        const fedEmail = (comp.federationEMail || json.federationEMail || '')?.toString().trim();
        if (fedEmail && fedEmail.includes('@')) {
          const emailPrefix = fedEmail.split('@')[0].split('.')[0].trim();
          if (emailPrefix.length >= 2) {
            candidateList.push({
              sourceField: 'competition.federationEMail',
              fieldLabel: 'Federation Contact Email',
              value: emailPrefix
            });
          }
        }

        // Extract national keywords if present in meet name
        if (/canadien|canada/i.test(compName)) {
          candidateList.push({
            sourceField: 'competition.competitionName',
            fieldLabel: 'National Keyword in Meet Name',
            value: 'Canada'
          });
        }
        if (/usa|american|national/i.test(compName)) {
          candidateList.push({
            sourceField: 'competition.competitionName',
            fieldLabel: 'National Keyword in Meet Name',
            value: 'USA Weightlifting'
          });
        }
        if (/québec|quebec/i.test(compName)) {
          candidateList.push({
            sourceField: 'competition.competitionName',
            fieldLabel: 'State / Provincial Keyword in Meet Name',
            value: 'Québec'
          });
        }
        if (/ontario/i.test(compName)) {
          candidateList.push({
            sourceField: 'competition.competitionName',
            fieldLabel: 'State / Provincial Keyword in Meet Name',
            value: 'Ontario'
          });
        }

        // Extract tokens from filename (e.g., FHQ, USAW, WCH)
        const fileNameUpper = file.name.toUpperCase();
        if (fileNameUpper.includes('FHQ')) {
          candidateList.push({
            sourceField: 'file.name',
            fieldLabel: 'File Name',
            value: 'FHQ'
          });
        }
        if (fileNameUpper.includes('USAW')) {
          candidateList.push({
            sourceField: 'file.name',
            fieldLabel: 'File Name',
            value: 'USAW'
          });
        }
        if (fileNameUpper.includes('WCH') || fileNameUpper.includes('CWFHC')) {
          candidateList.push({
            sourceField: 'file.name',
            fieldLabel: 'File Name',
            value: 'WCH'
          });
        }

        const rawFederation = explicitFederation || organizer || null;

        // Execute Batch Resolve against owlanalytics.org gateway
        let geographyInference: BatchResolveResponse | null = null;
        let defaultSelections: UploaderSelections = {
          international_id: null,
          continent_id: null,
          regional_id: null,
          country_id: null,
          organizer_id: null,
          host_country_code: null,
          competition_scope: 'unknown',
          cleared: []
        };

        const rawRecordFeds = Array.isArray(json.records)
          ? json.records.map((r: any) => r?.recordFederation).filter(Boolean)
          : [];
        const rawTeamNames = Array.isArray(json.teams)
          ? json.teams.map((t: any) => t?.name).filter(Boolean)
          : [];
        const rawAthleteCountries = athletes
          .map((a: any) => a?.country || a?.nation || a?.fed)
          .filter((c: any) => typeof c === 'string' && c.trim().length >= 2);

        try {
          const resolveRes = await fetch('/api/federations/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              organizer_text: organizer,
              federation_text: explicitFederation || organizer,
              competition_name: compName,
              host_country_text: compCountry,
              city_text: city,
              venue_text: venue,
              record_federations: rawRecordFeds,
              team_names: rawTeamNames,
              athlete_countries: rawAthleteCountries,
              competition_date: startDate
            })
          });
          const contentType = resolveRes.headers.get('content-type') || '';
          const resolveData = resolveRes.ok && contentType.includes('application/json')
            ? await resolveRes.json()
            : null;
          if (resolveData?.success) {
            geographyInference = resolveData;
            const fedMatch = resolveData.federation?.match;
            const orgMatch = resolveData.organizer?.match;

            let internationalId: string | null = null;
            let continentId: string | null = null;
            let regionalId: string | null = null;
            let countryId: string | null = null;
            let organizerId: string | null = null;
            const suggestedScope = resolveData.suggested_scope || 'unknown';
            const isMultiNationScope = suggestedScope === 'continental' || suggestedScope === 'international' || suggestedScope === 'regional';
            const isNationalScope = suggestedScope === 'national';
            const isStateProvincialScope = suggestedScope === 'state_provincial';

            if (fedMatch?.level === 'global_international' || fedMatch?.level === 'international') {
              internationalId = fedMatch.id;
            } else if (fedMatch?.level === 'continental') {
              continentId = fedMatch.id;
            } else if (fedMatch?.level === 'intercontinental_regional' || fedMatch?.level === 'regional') {
              regionalId = fedMatch.id;
            } else if (fedMatch?.level === 'national' && !isMultiNationScope) {
              countryId = fedMatch.id;
            } else if (fedMatch?.level === 'regional_state_wso' && !isMultiNationScope && !isNationalScope) {
              organizerId = fedMatch.id;
            }

            // Infer international apex federation if detected
            if (suggestedScope === 'international' && !internationalId && resolveData.inferred_international_federation) {
              internationalId = resolveData.inferred_international_federation.id;
            }

            // Infer continental confederation if detected
            if (suggestedScope === 'continental' && !continentId && resolveData.inferred_continental_federation) {
              continentId = resolveData.inferred_continental_federation.id;
            }

            if (orgMatch && !isMultiNationScope) {
              if (orgMatch.level === 'national' && !countryId && !isStateProvincialScope) {
                countryId = orgMatch.id;
              } else if (orgMatch.level === 'regional_state_wso' && !isNationalScope) {
                organizerId = orgMatch.id;
              }
            }

            // Infer national federation from host country or inferred_national_federation
            if (!countryId && resolveData.inferred_national_federation) {
              countryId = resolveData.inferred_national_federation.id;
            } else if (!countryId && (suggestedScope === 'national' || suggestedScope === 'state_provincial') && resolveData.host_country?.match?.level === 'national' && !resolveData.host_country.match.id.startsWith('country:')) {
              countryId = resolveData.host_country.match.id;
            }

            // Infer regional federation if detected for regional meets
            if (suggestedScope === 'regional' && !regionalId && resolveData.inferred_regional_federation && (resolveData.inferred_regional_federation.level === 'regional' || resolveData.inferred_regional_federation.level === 'intercontinental_regional')) {
              regionalId = resolveData.inferred_regional_federation.id;
            }

            // Infer state / provincial federation if detected for state_provincial or local meets
            if ((suggestedScope === 'state_provincial' || suggestedScope === 'local' || suggestedScope === 'unknown') && (!organizerId || suggestedScope === 'state_provincial') && resolveData.inferred_regional_federation && resolveData.inferred_regional_federation.level === 'regional_state_wso') {
              organizerId = resolveData.inferred_regional_federation.id;
            }

            let customInternationalName: string | null = null;
            if (suggestedScope === 'international' && !internationalId && resolveData.inferred_international_name) {
              customInternationalName = resolveData.inferred_international_name;
            }

            // Strict Governance Isolation:
            // International / Continental / Regional: Cross-border multi-nation; strictly NO National Fed (unless co-sanctioned) and NO State/Provincial Fed
            // National: Domestic country-wide; National Fed required/inferred; strictly NO State/Provincial Fed
            if (isMultiNationScope) {
              if (resolveData.inferred_national_federation) {
                countryId = resolveData.inferred_national_federation.id;
              } else {
                countryId = null;
              }
              organizerId = null;
            } else if (isNationalScope) {
              organizerId = null;
            }

            const hostCode =
              resolveData.host_country?.match?.country_code ||
              resolveData.host_country?.match?.short_code ||
              fedMatch?.country_code ||
              orgMatch?.country_code ||
              null;

            defaultSelections = {
              international_id: internationalId,
              continent_id: continentId,
              regional_id: regionalId,
              country_id: countryId,
              organizer_id: organizerId,
              custom_international_name: customInternationalName,
              custom_regional_name: null,
              host_country_code: hostCode,
              competition_scope: suggestedScope,
              cleared: []
            };
          }
        } catch (err) {
          console.error('Batch resolve error:', err);
        }

        let resolvedFederation: FederationSelection | null = geographyInference?.federation?.match || geographyInference?.organizer?.match || null;
        let suggestedFederation: FederationSelection | null = resolvedFederation ? {
          ...resolvedFederation,
          isGuessed: true,
          guessedFrom: organizer || explicitFederation || '',
          guessedFromField: organizer ? 'competition.competitionOrganizer' : 'competition.federation'
        } : null;

        const newItem: BatchItem = {
          id: itemId,
          file,
          fileName: file.name,
          fileSize: file.size,
          parsedData: json,
          meetName,
          startDate,
          endDate,
          city,
          venue,
          country,
          organizer,
          sampleTeams,
          rawFederation,
          explicitFederation,
          candidateQueries: candidateList,
          selectedFederation: resolvedFederation,
          suggestedFederation: suggestedFederation,
          uploaderSelections: defaultSelections,
          geographyInference: geographyInference,
          athleteCount: athletes.length,
          clubCount: teams.length,
          formatVersion,
          status: 'queued'
        };

        // Use the public dry run so selection and live import apply identical collision rules.
        const check = await submitFile(newItem, true);
        return {
          ...newItem,
          dryRunOutcome: check,
          ...(check.status === 'completed' ? {} : check)
        };
      } catch (err: any) {
        const failedItem: BatchItem = {
          id: itemId,
          file,
          fileName: file.name,
          fileSize: file.size,
          parseError: err.message,
          meetName: file.name,
          startDate: null,
          endDate: null,
          city: null,
          venue: null,
          country: null,
          rawFederation: null,
          selectedFederation: null,
          uploaderSelections: { cleared: [] },
          athleteCount: 0,
          clubCount: 0,
          formatVersion: 'Unknown',
          status: 'error',
          errorMessage: `Invalid JSON: ${err.message}`
        };
        return failedItem;
      }
    };

    void Promise.all(nonDuplicateFiles.map(analyzeFile))
      .then(items => setQueue(prev => [...prev, ...items]))
      .finally(() => setIsAnalyzing(false));
  }, [isProcessing, isAnalyzing, queue]);

  // Prevent browser default drop behavior (which reloads the page or navigates away)
  useEffect(() => {
    const preventDragDefaults = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleGlobalDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter.current = 0;
      setDragActive(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files).filter((f) => f.name.toLowerCase().endsWith('.json'));
        if (files.length > 0) {
          processFiles(files);
        }
      }
    };

    window.addEventListener('dragenter', preventDragDefaults, false);
    window.addEventListener('dragover', preventDragDefaults, false);
    window.addEventListener('drop', handleGlobalDrop, false);
    document.addEventListener('dragenter', preventDragDefaults, false);
    document.addEventListener('dragover', preventDragDefaults, false);
    document.addEventListener('drop', handleGlobalDrop, false);
    return () => {
      window.removeEventListener('dragenter', preventDragDefaults);
      window.removeEventListener('dragover', preventDragDefaults);
      window.removeEventListener('drop', handleGlobalDrop);
      document.removeEventListener('dragenter', preventDragDefaults);
      document.removeEventListener('dragover', preventDragDefaults);
      document.removeEventListener('drop', handleGlobalDrop);
    };
  }, [processFiles]);

  const removeQueueItem = (id: string) => {
    if (isProcessing) return;
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearQueue = () => {
    if (isProcessing) return;
    setQueue([]);
    setBatch(null);
    setGlobalError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeQueue = async (items: BatchItem[], isDryRunMode: boolean) => {
    const pending = items.filter(item => !item.parseError);
    if (!pending.length || isProcessing) return;

    setIsProcessing(true);
    setGlobalError(null);
    const ids = new Set(pending.map(item => item.id));
    setQueue(prev => prev.map(item => ids.has(item.id) ? {
      ...item,
      status: 'queued',
      result: undefined,
      errorMessage: undefined,
      dryRun: isDryRunMode
    } : item));
    setBatch({ ids, dryRun: isDryRunMode });

    const recordOutcome = (id: string, outcome: RunOutcome) => {
      setQueue(prev => prev.map(item => item.id === id ? {
        ...item,
        ...outcome,
        ...(isDryRunMode ? { dryRunOutcome: outcome } : { liveOutcome: outcome })
      } : item));
    };

    for (const currentItem of pending) {
      setQueue(prev => prev.map(item => item.id === currentItem.id
        ? { ...item, status: 'active', dryRun: isDryRunMode }
        : item
      ));

      const contact = !adminMode && !isDryRunMode
        ? { name: submitterName.trim(), email: submitterEmail.trim() } : undefined;
      recordOutcome(currentItem.id, await submitFile(currentItem, isDryRunMode, contact));
    }

    setIsProcessing(false);
  };

  const handleRunClick = () => {
    if (!isReadyToImport) return;

    // 1. Validate Submitter Name & Contact Email (only required for live ingestion)
    if (!adminMode && !dryRun) {
      if (!submitterName.trim()) {
        setNameError('Submitter name is required.');
        setGlobalError('Please provide a submitter name before proceeding.');
        return;
      }
      setNameError(null);

      if (!submitterEmail.trim()) {
        setEmailError('Contact email is required.');
        setGlobalError('Please provide a contact email address before proceeding.');
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(submitterEmail.trim())) {
        setEmailError('Please enter a valid email address.');
        setGlobalError('Please provide a valid contact email address.');
        return;
      }
      setEmailError(null);
    } else {
      setNameError(null);
      setEmailError(null);
    }

    if (!dryRun) {
      // Check the entire batch before sending any live request, even without a dry run.
      const warnings: ResultWarning[] = [];
      for (const item of filesForRun) {
        const athletes = item.parsedData?.athletes ?? item.parsedData?.competitors;
        if (!Array.isArray(athletes)) continue;
        const validation = validateCompetitionResults(athletes);
        if (validation.is_partial) warnings.push({ item, count: validation.athletes_without_attempts });
      }
      if (warnings.length) {
        setConfirmation({ files: filesForRun, warnings });
        return;
      }
    }
    executeQueue(filesForRun, dryRun);
  };

  // Pre-conditions for enabling the Import button
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const isNameValid = Boolean(submitterName.trim());
  const isEmailValid = Boolean(submitterEmail.trim()) && emailRegex.test(submitterEmail.trim());
  const filesForRun = pendingFiles(queue, dryRun);
  const needsContact = !adminMode && filesForRun.some(item => !failedCheck(item));
  const incompleteCompetitions = dryRun ? [] : filesForRun.filter(item => missingCompetitionFields(item).length > 0);
  const unreadableFile = queue.find(item => item.parseError);

  const missingRequirements: MissingRequirement[] = [];
  if (queue.length === 0) {
    missingRequirements.push({ label: 'Choose JSON competition files' });
  } else {
    if (unreadableFile) missingRequirements.push({ label: 'Remove unreadable files', targetId: competitionCardId(unreadableFile.id) });
    if (!dryRun && filesForRun.some(failedCheck)) {
      missingRequirements.push({ label: 'Retry failed checks in Dry Run or remove the affected files' });
    }
    if (needsContact && !dryRun && !isNameValid) missingRequirements.push({ label: 'Submitter Name', targetId: 'owlcms-submitter-name' });
    if (needsContact && !dryRun && !isEmailValid) missingRequirements.push({
      label: submitterEmail.trim() ? 'Valid Contact Email' : 'Contact Email',
      targetId: 'owlcms-contact-email'
    });
    if (incompleteCompetitions.length > 0) {
      missingRequirements.push({
        label: `Highlighted fields in ${incompleteCompetitions.length} ${incompleteCompetitions.length === 1 ? 'competition' : 'competitions'}`,
        targetId: competitionCardId(incompleteCompetitions[0].id)
      });
    }
  }

  const importComplete = !dryRun && !isProcessing && !isAnalyzing && !filesForRun.length &&
    queue.some(item => item.liveOutcome?.status === 'completed') &&
    queue.every(item => item.liveOutcome?.status === 'completed' || item.status === 'exact_duplicate');
  const isRetest = dryRun && filesForRun.length > 0 &&
    filesForRun.every(item => item.dryRunOutcome && item.dryRunOutcome.status !== 'error');
  const isReadyToImport = filesForRun.length > 0 && !isAnalyzing && !isProcessing && missingRequirements.length === 0;

  return (
    <div className="w-full p-6 sm:p-8 bg-app-secondary dark:bg-slate-900/90 backdrop-blur-md rounded-2xl border border-app-primary dark:border-slate-800 shadow-md dark:shadow-2xl text-app-primary dark:text-slate-100">
      <dialog ref={confirmationRef} aria-labelledby="owlcms-confirm-title" onClose={() => setConfirmation(null)}
        className="m-auto max-h-[85vh] w-[min(32rem,92vw)] overflow-y-auto rounded-2xl border border-app-primary bg-app-primary p-5 text-app-primary shadow-xl backdrop:bg-black/60">
        {confirmation && (
          <div className="space-y-4">
            <h3 id="owlcms-confirm-title" className="text-lg font-bold">Review missing results before importing</h3>
            <ResultWarnings warnings={confirmation.warnings} />
            <p className="text-sm">These athletes may have withdrawn or missed the competition. The file may also have been exported before lifting finished.</p>
            <p className="text-sm">Continue with the entire batch of {confirmation.files.length} {confirmation.files.length === 1 ? 'file' : 'files'}?</p>
            <div className="flex flex-wrap justify-end gap-3 text-sm font-semibold">
              <button type="button" className="rounded-lg border border-app-primary px-4 py-2"
                onClick={() => confirmationRef.current?.close()}>Cancel</button>
              <button type="button" className="rounded-lg bg-amber-700 px-4 py-2 text-white hover:bg-amber-800"
                onClick={() => {
                  confirmationRef.current?.close();
                  executeQueue(confirmation.files, false);
                }}>Import anyway</button>
            </div>
          </div>
        )}
      </dialog>
      {/* Header */}
      <div className="text-center mb-6">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-800 dark:text-sky-400 text-xs font-semibold uppercase tracking-wider mb-2">
          <Database className="w-3.5 h-3.5" />
          Competition Upload
        </div>
        <h2 className="text-3xl font-extrabold tracking-tight text-app-primary dark:text-white">
          owlcms JSON Importer
        </h2>
        <p className="text-sm text-app-secondary dark:text-slate-400 mt-1 max-w-xl mx-auto">
          When you choose or drop a JSON file, the server checks it for duplicates and lifting results. This check does not save the file.
        </p>
      </div>

      <div className="space-y-5">
        <div
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          className={`${panelClass} ${dragActive ? 'ring-2 ring-sky-500/50' : ''}`}
        >
          <div className={headingClass + ' justify-between'}>
            <h3 className="flex items-center gap-2">
              <FileText className={iconClass} />
              Competition Files
            </h3>
            <button type="button" onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzing || isProcessing}
              className="shrink-0 rounded-lg border border-app-primary px-3 py-2 normal-case tracking-normal text-sky-800 hover:bg-app-surface dark:border-slate-700 dark:text-sky-300 disabled:opacity-50">
              Choose files
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".json,application/json"
            onChange={handleFileInput}
            className="hidden"
          />
          <div className="space-y-2 text-xs">
            <div className="flex min-h-10 items-center gap-2 rounded-xl border border-dashed border-app-primary px-3 py-2 text-app-secondary dark:border-slate-700">
              <FileText className="h-4 w-4 shrink-0 text-sky-800 dark:text-sky-300" />
              <span>Drop one or more owlcms JSON exports here, or choose files above.</span>
            </div>
            <div className="flex h-10 items-center justify-between gap-2 text-app-secondary sm:h-8">
              <span role="status" className={globalError ? 'text-amber-800 dark:text-amber-300' : ''}>
                {globalError || (isAnalyzing ? 'Reading files…' : queue.length
                  ? `${queue.length} ${queue.length === 1 ? 'file' : 'files'} loaded`
                  : 'No files selected')}
              </span>
              <button type="button" className="shrink-0 underline disabled:opacity-50"
                disabled={isProcessing || isAnalyzing || !queue.length} onClick={clearQueue}>Clear all</button>
            </div>
          </div>
        </div>

        {((!adminMode && !queue.length) || needsContact) && (
          <div className={panelClass}>
            <h3 className={headingClass}>
              <UserCheck className={iconClass} />
              Submitter Details
            </h3>

            <p className="grid text-xs leading-5 text-app-secondary">
              <span className={`col-start-1 row-start-1 ${dryRun ? 'invisible' : ''}`} aria-hidden={dryRun}>
                Submitter name and email are required in case any issues with the uploaded competition need clarification.
              </span>
              <span className={`col-start-1 row-start-1 ${dryRun ? '' : 'invisible'}`} aria-hidden={!dryRun}>
                Dry runs disable these fields. When in Dry Run mode, your entered name and email will not be sent or saved.
              </span>
            </p>

            <div className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3 ${dryRun ? 'opacity-60' : ''}`}>
              <div className="flex flex-col gap-1">
                <label htmlFor="owlcms-submitter-name" className="text-[11px] font-medium text-app-secondary dark:text-slate-400 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    Submitter Name
                  </span>
                  <span className={`text-[10px] font-medium ${dryRun ? 'text-app-secondary' : 'text-rose-800 dark:text-rose-400/80'}`}>
                    {dryRun ? 'Disabled' : 'Required'}
                  </span>
                </label>
                <input
                  id="owlcms-submitter-name"
                  type="text"
                  required={!dryRun}
                  aria-invalid={Boolean(nameError) || (queue.length > 0 && !dryRun && !isNameValid)}
                  placeholder={dryRun ? 'Disabled in dry run' : 'Submitter name'}
                  value={dryRun ? '' : submitterName}
                  onChange={(e) => {
                    setSubmitterName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  disabled={isProcessing || dryRun}
                  className={`px-3 py-2 text-xs rounded-xl bg-app-secondary dark:bg-slate-900 border ${
                    (nameError || (queue.length > 0 && !dryRun && !isNameValid))
                      ? 'border-rose-500 focus:border-rose-700 dark:focus:border-rose-400'
                      : 'border-app-primary dark:border-slate-700 focus:border-sky-700 dark:focus:border-sky-500'
                  } text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none transition disabled:cursor-not-allowed disabled:bg-app-tertiary dark:disabled:bg-slate-800`}
                />
                {nameError && (
                  <span className="text-[11px] text-rose-800 dark:text-rose-400 mt-0.5">{nameError}</span>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="owlcms-contact-email" className="text-[11px] font-medium text-app-secondary dark:text-slate-400 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Mail className="w-3 h-3 text-app-tertiary dark:text-slate-500" />
                    Contact Email
                  </span>
                  <span className={`text-[10px] font-medium ${dryRun ? 'text-app-secondary' : 'text-rose-800 dark:text-rose-400/80'}`}>
                    {dryRun ? 'Disabled' : 'Required'}
                  </span>
                </label>
                <input
                  id="owlcms-contact-email"
                  type="email"
                  required={!dryRun}
                  aria-invalid={Boolean(emailError) || (queue.length > 0 && !dryRun && !isEmailValid)}
                  placeholder={dryRun ? 'Disabled in dry run' : 'your.email@example.com'}
                  value={dryRun ? '' : submitterEmail}
                  onChange={(e) => {
                    setSubmitterEmail(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  disabled={isProcessing || dryRun}
                  className={`px-3 py-2 text-xs rounded-xl bg-app-secondary dark:bg-slate-900 border ${
                    (emailError || (queue.length > 0 && !dryRun && !isEmailValid))
                      ? 'border-rose-500 focus:border-rose-700 dark:focus:border-rose-400'
                      : 'border-app-primary dark:border-slate-700 focus:border-sky-700 dark:focus:border-sky-500'
                  } text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none transition disabled:cursor-not-allowed disabled:bg-app-tertiary dark:disabled:bg-slate-800`}
                />
                {emailError && (
                  <span className="text-[11px] text-rose-800 dark:text-rose-400 mt-0.5">{emailError}</span>
                )}
              </div>
            </div>
          </div>
        )}

        <div className={panelClass}>
          <h3 className={headingClass}>
            <Layers className={iconClass} />
            Import Controls
          </h3>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
            <label
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition select-none ${
                dryRun
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                  : 'border-app-primary dark:border-slate-700 bg-app-secondary dark:bg-slate-900/60 text-app-secondary dark:text-slate-300 hover:border-[color:var(--border-hover)] dark:hover:border-slate-600'
              } ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
              title="Test the files and check for duplicate sessions without saving anything to the database."
            >
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => {
                  const isChecked = e.target.checked;
                  setDryRun(isChecked);
                  setBatch(null);
                  if (isChecked) {
                    setNameError(null);
                    setEmailError(null);
                  }
                }}
                disabled={isProcessing}
                className="w-4 h-4 rounded text-amber-800 dark:text-amber-500 focus:ring-amber-500 bg-app-secondary dark:bg-slate-900 border-[color:var(--border-hover)] dark:border-slate-600 flex-shrink-0"
              />
              <span className="font-semibold whitespace-nowrap">Dry Run (Test Mode)</span>
            </label>

            <button
              onClick={handleRunClick}
              disabled={!isReadyToImport}
              className={`w-full sm:w-48 shrink-0 h-11 border flex items-center justify-center gap-2 px-3 font-semibold text-sm rounded-xl shadow-lg transition-colors ${
                importComplete
                  ? 'bg-emerald-700 text-white border-transparent shadow-none'
                  : !isReadyToImport
                  ? 'bg-app-tertiary dark:bg-slate-800/80 text-app-tertiary dark:text-slate-400 border-app-primary dark:border-slate-700/80 cursor-not-allowed shadow-none'
                  : dryRun
                  ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 border-transparent shadow-amber-600/20 text-white cursor-pointer'
                  : 'bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 border-transparent shadow-sky-600/30 text-white cursor-pointer'
              }`}
            >
              {importComplete ? <CheckCircle className="h-4 w-4" /> : isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              <span>{importComplete ? 'Import complete' : isProcessing ? (dryRun ? 'Checking files…' : 'Importing…') : dryRun ? (isRetest ? 'Retest files' : 'Test import') : 'Import results'}</span>
            </button>
          </div>

          <ImportProgress queue={queue} batch={batch} ready={isReadyToImport} dryRun={dryRun} analyzing={isAnalyzing} requirements={missingRequirements} />
        </div>

        {queue.length > 0 && (
          <section aria-label="Competitions to review" className="space-y-6">
            <h3 className={headingClass}>
              <FileText className={iconClass} />
              Competition Details ({queue.length})
            </h3>
            {queue.map(item => {
              const missingFields = missingCompetitionFields(item);
              const duplicate = item.status === 'exact_duplicate';
              const style = outcomeStyles[outcomeTone(item)];
              return (
                <article key={item.id} id={competitionCardId(item.id)} tabIndex={-1}
                  className={`rounded-2xl border-2 shadow-sm focus:outline focus:outline-2 focus:outline-sky-600 ${style.panel}`}>
                  <div className={`flex items-start justify-between gap-3 rounded-t-[14px] border-b border-inherit p-4 ${style.header}`}>
                    <div className="min-w-0 space-y-1">
                      {duplicate && <DuplicateNotice result={item.result} />}
                      <h4 className="break-words text-base font-bold">{item.meetName}</h4>
                      <p className="break-words text-xs text-app-secondary">{item.fileName}</p>
                      {!duplicate && <p className={`text-xs font-semibold ${style.text}`}>{fileStatus(item)}</p>}
                      {missingFields.length > 0 && (
                        <p className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                          {missingFields.length === 1 ? 'Required: ' : 'Select one: '}
                          {missingFields.map(field => COMPETITION_FIELD_LABELS[field]).join(' or ')}
                        </p>
                      )}
                    </div>
                    <button type="button" aria-label={`Remove ${item.fileName}`}
                      onClick={() => removeQueueItem(item.id)}
                      disabled={isProcessing || (item.status === 'completed' && !item.dryRun)}
                      className="shrink-0 rounded p-1 hover:text-rose-700 dark:hover:text-rose-400 disabled:invisible">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="space-y-3 p-4">
                    {item.errorMessage && (
                      <p className="break-words text-xs text-rose-800 dark:text-rose-300">{item.errorMessage}</p>
                    )}
                    {item.result?.existingMeet && <ReviewRequest item={item} onPending={() =>
                      setQueue(previous => previous.map(entry => entry.id === item.id && entry.result
                        ? { ...entry, result: { ...entry.result, pendingReview: true } } : entry))} />}
                    {item.result?.validation && <LiftingResultsSummary validation={item.result.validation} />}
                    {!item.parseError && !isMatch(item) && !failedCheck(item) && (
                      <>
                        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-5 gap-y-1.5 break-words text-xs">
                          {item.startDate && (
                            <li className="flex items-baseline gap-2">
                              <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">Dates:</span>
                              <span className="text-app-primary dark:text-slate-200">{formatMeetDates(item.startDate, item.endDate)}</span>
                            </li>
                          )}
                          {(item.city || item.country) && (
                            <li className="flex items-baseline gap-2">
                              <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">Location:</span>
                              <span className="text-app-primary dark:text-slate-200">{[item.city, item.country].filter(Boolean).join(', ')}</span>
                            </li>
                          )}
                          {item.venue && (
                            <li className="flex items-baseline gap-2">
                              <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">Venue:</span>
                              <span className="text-app-primary dark:text-slate-200">{item.venue}</span>
                            </li>
                          )}
                          {item.athleteCount > 0 && (
                            <li className="flex items-baseline gap-2">
                              <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">Participants:</span>
                              <span className="text-app-primary dark:text-slate-200">
                                {item.athleteCount} athletes
                                {item.clubCount > 0 && ` across ${item.clubCount} teams${item.sampleTeams && item.sampleTeams.length > 0 ? ` (e.g., ${item.sampleTeams.slice(0, 3).map(formatDefinedTeam).join(', ')}${item.sampleTeams.length > 3 ? ', etc.' : ''})` : ''}`}
                              </span>
                            </li>
                          )}
                          {item.organizer && (
                            <li className="flex items-baseline gap-2">
                              <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">Organizer:</span>
                              <span className="text-app-primary dark:text-slate-200">{item.organizer}</span>
                            </li>
                          )}
                          <li className="flex items-baseline gap-2">
                            <span className="w-24 flex-shrink-0 text-app-secondary dark:text-slate-400 font-medium">File Format:</span>
                            <span className="font-mono text-app-secondary dark:text-slate-400">owlcms JSON Export v{item.formatVersion}</span>
                          </li>
                        </ul>
                        <GeographyCascade
                          asOfDate={item.startDate}
                          uploaderSelections={item.uploaderSelections}
                          geographyInference={item.geographyInference}
                          onChange={(newSelections) => {
                            setQueue((prev) =>
                              prev.map(q => q.id === item.id ? {
                                ...q,
                                uploaderSelections: newSelections,
                                // A changed selection needs a fresh check for this competition.
                                dryRunOutcome: undefined,
                                ...(q.dryRun ? { status: 'queued', result: undefined, errorMessage: undefined } : {})
                              } : q)
                            );
                            setBatch(null);
                          }}
                          missingFields={missingFields}
                          disabled={isProcessing || (item.status === 'completed' && !item.dryRun)}
                        />
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}

export default OwlcmsUploader;
