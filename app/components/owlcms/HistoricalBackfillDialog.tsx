"use client";

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Database,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Search,
  Play,
  Layers,
  History,
  RefreshCw,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

interface HistoricalBackfillDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onEnqueued: () => void;
  inline?: boolean;
}

interface BackfillRunRow {
  id: number;
  created_at: string;
  triggered_by?: string | null;
  source_federation: string;
  target_federations: string[];
  scope_mode: string;
  start_date?: string | null;
  end_date?: string | null;
  year?: number | null;
  meet_id?: number | null;
  unlinked_only?: boolean;
  source_athletes_found: number;
  enqueued_count: number;
  already_linked_skipped: number;
  already_evaluated_skipped: number;
}

const FEDERATION_OPTIONS = [
  { code: 'IWF', name: 'International Weightlifting Federation (IWF)' },
  { code: 'USAW', name: 'USA Weightlifting (USAW)' },
  { code: 'OWLCMS', name: 'Open Weightlifting Competition Management System (OWLCMS)' }
];

function formatEasternTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }).format(d);
    }
  } catch {
    // ignore
  }
  return iso;
}

function formatRunScope(run: BackfillRunRow): string {
  if (run.scope_mode === 'date_range') {
    if (run.start_date && run.end_date) return `${run.start_date} to ${run.end_date}`;
    if (run.start_date) return `From ${run.start_date}`;
    if (run.end_date) return `Through ${run.end_date}`;
    return 'Date Range';
  }
  if (run.scope_mode === 'year' && run.year) return `Year ${run.year}`;
  if (run.scope_mode === 'meet' && run.meet_id) return `Meet #${run.meet_id}`;
  return 'All Athletes';
}

export function HistoricalBackfillDialog({
  isOpen,
  onClose,
  onEnqueued,
  inline = false
}: HistoricalBackfillDialogProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [sourceFederation, setSourceFederation] = useState<string>('USAW');
  const [targetFederations, setTargetFederations] = useState<string[]>(['IWF', 'OWLCMS']);
  const [scopeMode, setScopeMode] = useState<'date_range' | 'year' | 'meet' | 'full'>('date_range');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [year, setYear] = useState<string>(String(new Date().getFullYear()));
  const [meetId, setMeetId] = useState<string>('');
  const [unlinkedOnly, setUnlinkedOnly] = useState<boolean>(true);

  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);
  const [enqueuing, setEnqueuing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<{
    sourceAthletesFound: number;
    tasksToEnqueueCount: number;
    enqueuedCount: number;
    previewOnly: boolean;
    breakdownByTarget: Array<{
      targetFederation: string;
      candidateAthletes: number;
      alreadyLinkedSkipped: number;
      alreadyEvaluatedSkipped: number;
      newTasksCount: number;
    }>;
  } | null>(null);

  const [runsHistory, setRunsHistory] = useState<BackfillRunRow[]>([]);
  const [runsTableReady, setRunsTableReady] = useState<boolean>(true);
  const [loadingRuns, setLoadingRuns] = useState<boolean>(false);

  const fetchRunsHistory = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const res = await fetch('/api/admin/pipeline/seed-backfill');
      const data = await res.json();
      if (data.success) {
        setRunsHistory(data.runs || []);
        setRunsTableReady(data.tableReady !== false);
      }
    } catch {
      // ignore background history errors
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen || inline) {
      fetchRunsHistory();
    }
  }, [isOpen, inline, fetchRunsHistory]);

  if (!inline && !isOpen) return null;

  const supportsSelfTarget = (code: string) => code === 'OWLCMS' || code === 'IWF';

  const handleSourceChange = (newSource: string) => {
    setSourceFederation(newSource);
    setTargetFederations((prev) => {
      const filtered = prev.filter((f) => f !== newSource || supportsSelfTarget(newSource));
      if (filtered.length > 0) return filtered;
      return FEDERATION_OPTIONS.map((o) => o.code).filter(
        (c) => c !== newSource || supportsSelfTarget(newSource)
      );
    });
    setPreviewResult(null);
    setError(null);
  };

  const toggleTargetFed = (code: string) => {
    if (code === sourceFederation && !supportsSelfTarget(sourceFederation)) return;
    setTargetFederations((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
    setPreviewResult(null);
    setError(null);
  };

  const executeSeedRequest = async (isPreview: boolean) => {
    if (targetFederations.length === 0) {
      setError('Select at least one target federation.');
      return;
    }
    if (scopeMode === 'date_range' && !startDate && !endDate) {
      setError('Select a Start Date, End Date, or both.');
      return;
    }
    if (scopeMode === 'date_range' && startDate && endDate && startDate > endDate) {
      setError('Start Date must be on or before End Date.');
      return;
    }
    if (scopeMode === 'year' && (!year || isNaN(Number(year)))) {
      setError('Enter a valid 4-digit competition year.');
      return;
    }
    if (scopeMode === 'meet' && (!meetId || isNaN(Number(meetId)))) {
      setError('Enter a valid numeric Meet or Event ID.');
      return;
    }

    setError(null);
    if (isPreview) setLoadingPreview(true);
    else setEnqueuing(true);

    try {
      const res = await fetch('/api/admin/pipeline/seed-backfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceFederation,
          targetFederations,
          scope: {
            startDate: scopeMode === 'date_range' && startDate ? startDate : undefined,
            endDate: scopeMode === 'date_range' && endDate ? endDate : undefined,
            year: scopeMode === 'year' ? Number(year) : undefined,
            meetId: scopeMode === 'meet' ? Number(meetId) : undefined,
            unlinkedOnly
          },
          previewOnly: isPreview
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to queue existing athletes');
      }
      setPreviewResult(data);
      if (!isPreview) {
        onEnqueued();
        fetchRunsHistory();
      }
    } catch (err: any) {
      setError(err?.message || 'Request failed');
    } finally {
      setLoadingPreview(false);
      setEnqueuing(false);
    }
  };

  const cardContent = (
    <div
      className={
        inline
          ? 'card-primary border border-app-primary rounded-2xl w-full flex flex-col shadow-sm overflow-hidden'
          : 'card-primary border border-app-primary rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-md dark:shadow-2xl overflow-hidden'
      }
    >
      {/* Header */}
      <div
        onClick={inline ? () => setIsExpanded((prev) => !prev) : undefined}
        className={`p-4 flex items-center justify-between gap-3 bg-app-tertiary dark:bg-white/[0.02] ${
          (!inline || isExpanded) ? 'border-b border-app-primary' : ''
        } ${inline ? 'cursor-pointer hover:bg-app-surface dark:hover:bg-white/[0.04] transition' : ''}`}
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-800 dark:text-indigo-400 border border-indigo-500/20">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-app-primary">
              Step 1: Fill the Queue (Optional Historical Backfill)
            </h3>
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              Newly imported USAW and OWLCMS meets automatically add their athletes to the Waiting to Be Checked queue in Step 2 below (IWF imports use their own automatic post-import linker instead). Use this card to look up older athletes already in the database (by date range, year, or meet ID) and add any unlinked ones to that same queue. This step only adds athletes to the queue; it does not compare or link anyone yet.
            </p>
          </div>
        </div>
        {inline ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-app-secondary border border-app-primary text-[11px] font-semibold text-app-secondary shrink-0">
            <span>{isExpanded ? 'Collapse' : 'Expand'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        ) : (
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-app-tertiary dark:text-app-muted hover:text-app-primary hover:bg-app-surface transition"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Body */}
      {(!inline || isExpanded) && (
      <div className={`p-5 space-y-4 text-xs ${inline ? '' : 'overflow-y-auto'}`}>
        {/* 1. Source Federation */}
        <div className="space-y-1.5">
          <label className="block font-semibold text-app-primary">
            1. Source Federation / Platform
          </label>
          <select
            value={sourceFederation}
            onChange={(e) => handleSourceChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-app-secondary border border-app-primary text-app-primary focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
          >
            {FEDERATION_OPTIONS.map((fed) => (
              <option key={fed.code} value={fed.code}>
                {fed.name}
              </option>
            ))}
          </select>
        </div>

        {/* 2. Target Federations */}
        <div className="space-y-1.5">
          <label className="block font-semibold text-app-primary">
            2. Target Federation(s) to Match Against
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FEDERATION_OPTIONS.filter(
              (f) => f.code !== sourceFederation || supportsSelfTarget(sourceFederation)
            ).map((fed) => {
              const checked = targetFederations.includes(fed.code);
              const isSelf = fed.code === sourceFederation;
              return (
                <label
                  key={fed.code}
                  className={`p-3 rounded-xl border flex items-center gap-2.5 cursor-pointer transition select-none ${
                    checked
                      ? 'bg-indigo-500/10 border-indigo-500/40 text-app-primary'
                      : 'bg-app-tertiary dark:bg-white/[0.02] border-app-primary text-app-secondary hover:bg-app-surface dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTargetFed(fed.code)}
                    className="rounded border-app-primary bg-app-secondary text-indigo-600 focus:ring-0"
                  />
                  <span className="font-medium leading-snug">
                    {fed.name}
                    {isSelf && (
                      <span className="ml-1.5 text-[10px] font-semibold text-indigo-800 dark:text-indigo-400">
                        (Intra-Federation Duplicates)
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {/* 3. Scope Filter */}
        <div className="space-y-2">
          <label className="block font-semibold text-app-primary">
            3. Which Athletes to Scan
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'date_range', label: 'Date Range' },
              { id: 'year', label: 'Calendar Year' },
              { id: 'meet', label: 'Specific Meet ID' },
              { id: 'full', label: 'All Athletes' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setScopeMode(opt.id as 'date_range' | 'year' | 'meet' | 'full');
                  setPreviewResult(null);
                  setError(null);
                }}
                className={`py-2 px-3 rounded-xl border text-center font-semibold transition cursor-pointer ${
                  scopeMode === opt.id
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white border-indigo-500 shadow'
                    : 'bg-app-tertiary dark:bg-white/[0.02] border-app-primary text-app-secondary hover:text-app-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {scopeMode === 'date_range' && (
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] text-app-tertiary dark:text-app-muted mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setPreviewResult(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-app-primary focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-app-tertiary dark:text-app-muted mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPreviewResult(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-app-primary focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {scopeMode === 'year' && (
            <div className="pt-1">
              <label className="block text-[11px] text-app-tertiary dark:text-app-muted mb-1">
                Competition Calendar Year
              </label>
              <input
                type="number"
                value={year}
                onChange={(e) => {
                  setYear(e.target.value);
                  setPreviewResult(null);
                }}
                placeholder="e.g. 2026"
                className="w-48 px-3 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-app-primary focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
              />
            </div>
          )}

          {scopeMode === 'meet' && (
            <div className="pt-1">
              <label className="block text-[11px] text-app-tertiary dark:text-app-muted mb-1">
                {sourceFederation === 'IWF'
                  ? 'Official IWF Event ID or Database Meet ID (iwf_meets.db_meet_id)'
                  : `Database Meet ID (${sourceFederation.toLowerCase()}_meets.meet_id)`}
              </label>
              <input
                type="number"
                value={meetId}
                onChange={(e) => {
                  setMeetId(e.target.value);
                  setPreviewResult(null);
                }}
                placeholder="e.g. 656"
                className="w-56 px-3 py-1.5 rounded-lg bg-app-secondary border border-app-primary text-app-primary focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
              />
            </div>
          )}
        </div>

        {/* 4. Unlinked Only Toggle */}
        <label className="p-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={unlinkedOnly}
            onChange={(e) => {
              setUnlinkedOnly(e.target.checked);
              setPreviewResult(null);
            }}
            className="mt-0.5 rounded border-app-primary bg-app-secondary text-indigo-600 focus:ring-0"
          />
          <div>
            <span className="font-semibold text-app-primary block">
              Skip athletes who are already linked across federations
            </span>
            <span className="text-[11px] text-app-tertiary dark:text-app-muted">
              Only queues athletes who do not already have a cross-federation link for the selected target federation.
            </span>
          </div>
        </label>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Preview / Execution Result Box */}
        {previewResult && (
          <div className="p-3.5 rounded-xl bg-app-tertiary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-bold text-app-primary flex items-center gap-1.5">
                {previewResult.previewOnly ? (
                  <>
                    <Layers className="w-4 h-4 text-indigo-800 dark:text-indigo-400" />
                    <span>Preview Summary</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                    <span className="text-emerald-800 dark:text-emerald-300">
                      Queued {previewResult.enqueuedCount.toLocaleString()} Athlete Matching Task(s)
                    </span>
                  </>
                )}
              </span>
              <span className="text-[11px] text-app-tertiary dark:text-app-muted">
                Athletes Found: <strong className="text-app-primary">{previewResult.sourceAthletesFound.toLocaleString()}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {previewResult.breakdownByTarget.map((b) => (
                <div
                  key={b.targetFederation}
                  className="p-2.5 rounded-lg bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-1"
                >
                  <div className="flex items-center justify-between font-semibold text-app-primary">
                    <span>{sourceFederation} → {b.targetFederation}</span>
                    <span className="text-indigo-800 dark:text-indigo-400">+{b.newTasksCount.toLocaleString()} New</span>
                  </div>
                  <div className="text-[10px] text-app-tertiary dark:text-app-muted flex items-center justify-between">
                    <span>Already Linked: {b.alreadyLinkedSkipped.toLocaleString()}</span>
                    <span>Already Queued/Checked: {b.alreadyEvaluatedSkipped.toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-2 flex items-center justify-between gap-3 flex-wrap border-t border-app-primary">
          {!inline ? (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-xs text-app-secondary hover:text-app-primary transition cursor-pointer"
            >
              Close
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => executeSeedRequest(true)}
              disabled={loadingPreview || enqueuing}
              className="px-3.5 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-semibold text-indigo-800 dark:text-indigo-300 transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {loadingPreview ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Preview Count</span>
            </button>

            <button
              type="button"
              onClick={() => executeSeedRequest(false)}
              disabled={enqueuing || loadingPreview || (previewResult !== null && previewResult.tasksToEnqueueCount === 0)}
              className="px-4 py-1.5 rounded-lg bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-xs font-semibold text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 cursor-pointer"
            >
              {enqueuing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>
                {previewResult
                  ? `Add ${previewResult.tasksToEnqueueCount.toLocaleString()} to Queue`
                  : 'Add to Queue'}
              </span>
            </button>
          </div>
        </div>

        {/* Past Queue Runs Log */}
        <div className="pt-3 border-t border-app-primary space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-app-primary flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-indigo-800 dark:text-indigo-400" />
              <span>Past Queue Runs</span>
            </span>
            <button
              type="button"
              onClick={fetchRunsHistory}
              disabled={loadingRuns}
              className="p-1 rounded-md text-app-tertiary dark:text-app-muted hover:text-app-primary hover:bg-app-surface transition disabled:opacity-50 cursor-pointer"
              title="Refresh Past Queue Runs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRuns ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {!runsTableReady ? (
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              Waiting for the <code>cross_federation_backfill_runs</code> database table to be created. Once created, every run will be logged here automatically.
            </p>
          ) : runsHistory.length === 0 ? (
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              No past queue runs recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-app-primary">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-app-tertiary dark:bg-white/[0.03] text-app-tertiary dark:text-app-muted border-b border-app-primary">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Ran At (ET)</th>
                    <th className="px-3 py-2 font-semibold">Direction</th>
                    <th className="px-3 py-2 font-semibold">Filter</th>
                    <th className="px-3 py-2 font-semibold text-right">Found</th>
                    <th className="px-3 py-2 font-semibold text-right">Queued</th>
                    <th className="px-3 py-2 font-semibold text-right">Skipped</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-white/5">
                  {runsHistory.map((run) => (
                    <tr key={run.id} className="hover:bg-app-surface dark:hover:bg-white/[0.02]">
                      <td className="px-3 py-2 text-app-secondary whitespace-nowrap">
                        {formatEasternTimestamp(run.created_at)}
                      </td>
                      <td className="px-3 py-2 font-mono text-app-primary whitespace-nowrap">
                        {run.source_federation} → {(run.target_federations || []).join(', ')}
                      </td>
                      <td className="px-3 py-2 text-app-secondary whitespace-nowrap">
                        {formatRunScope(run)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-app-primary">
                        {run.source_athletes_found.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-800 dark:text-emerald-400 font-semibold">
                        +{run.enqueued_count.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-app-tertiary dark:text-app-muted">
                        {(run.already_linked_skipped + run.already_evaluated_skipped).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );

  if (inline) {
    return cardContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      {cardContent}
    </div>
  );
}
