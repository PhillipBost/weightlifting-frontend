"use client";

import { latestIwfImport } from '../../admin/latestIwfImport';
import { LatestIwfCompetition } from './LatestIwfCompetition';
import { IwfDiscovery } from './IwfDiscovery';
import { LocalhostBadge, LocalhostNotice, useIsLocalhost } from './LocalExecution';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Database,
  ExternalLink,
  Globe,
  CheckCircle,
  Hash,
  Play,
  Square,
  Terminal,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  Sparkles,
  Info,
  User,
  Copy,
  Check,
  History,
  RotateCw,
  RefreshCw,
  X,
  XCircle,
  Clock,
  Trash2
} from 'lucide-react';
import { getOfficialIwfMeetUrl, detectYearFromIwfUrl } from '@/lib/utils/iwf-urls';
import { IwfLinkerPanel } from './IwfLinkerPanel';
import { IwfVerbatimRefreshPanel } from './IwfVerbatimRefreshPanel';

export interface MatchedScorecard {
  name?: string;
  Name?: string;
  athlete_name?: string;
  nation?: string;
  Nation?: string;
  birth_year?: number | string;
  'Year of Birth'?: number | string;
  gender?: string;
  Gender?: string;
  division?: string;
  iwf_meet_id?: string;
  'IWF Meet ID'?: string;
  weight_class?: string;
  'Weight Class'?: string;
  group?: string;
  Group?: string;
  body_weight_kg?: number | string;
  'Body Weight'?: number | string;
  snatch_1?: string;
  snatch_2?: string;
  snatch_3?: string;
  'Snatch 1'?: string;
  'Snatch 2'?: string;
  'Snatch 3'?: string;
  best_snatch?: string | number;
  'Best Snatch'?: string | number;
  cj_1?: string;
  cj_2?: string;
  cj_3?: string;
  'Clean & Jerk 1'?: string;
  'Clean & Jerk 2'?: string;
  'Clean & Jerk 3'?: string;
  best_cj?: string | number;
  'Best C&J'?: string | number;
  total?: string | number;
  Total?: string | number;
  rank?: string | number;
  Rank?: string | number;
  gamx_total?: number | string;
  qpoints?: number | string;
  simulatedAction?: 'UPDATE' | 'INSERT' | 'LOCKED_SKIP' | string;
  existingResultId?: number | string | null;
  hasChanges?: boolean;
  diffFields?: string[];
}

export interface IwfPipelineRequest {
  year: number | string;
  event_id?: string;
  url?: string;
  athlete_name?: string;
  force?: boolean;
  dryRun?: boolean;
  syncNames?: boolean;
}

export interface IwfPipelineResponse {
  success: boolean;
  mode: 'single_event' | 'full_year';
  dryRun: boolean;
  event_id: string | null;
  iwf_meet_id?: string | null;
  year: number;
  targetAthleteScorecard?: MatchedScorecard;
  importStats?: {
    dryRun?: boolean;
    iwf_meet_id?: string;
    athleteName?: string;
    athleteFilter?: string;
    athleteFound?: boolean;
    wouldSkip?: boolean;
    skipReason?: string;
    existingResults?: number;
    simulatedUpdates?: number;
    simulatedInserts?: number;
    simulatedLocked?: number;
    simulatedScorecards?: number;
    simulatedInsertAthletes?: Array<{
      name: string;
      nation?: string;
      category?: string;
      division?: string;
    }>;
    targetAthlete?: MatchedScorecard | null;
    targetAthletes?: MatchedScorecard[];
    matchedScorecards?: MatchedScorecard[];
    closeMatches?: string[];
    meetTotalAthletes?: number;
    menCount?: number;
    womenCount?: number;
    totalAthletesParsed?: number;
    totalAthletes?: number;
    imported?: number;
    updated?: number;
    skipped?: number;
    errors?: number;
    syncNames?: boolean;
    nameUpdatesCount?: number;
    lockedSkipped?: number;
    lockedAthletes?: Array<any>;
    alreadyInQueueCount?: number;
    alreadyInQueue?: Array<any>;
    syncUnmatchedCount?: number;
    syncUnmatchedAthletes?: Array<any>;
    syncConflictsStagedCount?: number;
    syncFlaggedConflicts?: Array<any>;
    syncFailedCount?: number;
    updatedAthletes?: Array<{
      db_lifter_id?: number;
      db_result_id?: number;
      weight_class?: string;
      old_name: string;
      new_name: string;
    }>;
    linkerStats?: {
      usawAliasesLinked: number;
      owlcmsAliasesLinked: number;
      totalAliasesLinked: number;
      shardsRefreshed: number;
      ambiguousStagedToReview?: number;
    };
  };
  logs: string;
  linkerLogs?: string;
  error?: string;
}

export interface PipelineRunItem {
  id: number;
  created_at: string;
  completed_at?: string;
  duration_seconds?: number;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED' | 'CANCELLED';
  mode: 'single_event' | 'full_year';
  event_id?: string;
  url?: string;
  year?: number;
  athlete_name?: string;
  dry_run: boolean;
  force: boolean;
  exit_code?: number;
  error_message?: string;
  import_stats?: any;
  db_meet_id?: number;
}

function formatSyncEntry(entry: any): string {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object') return String(entry ?? '');
  const name = entry.lifter_name || entry.athlete_name || entry.scraped_name || entry.name || entry.db_name || '';
  const parts: string[] = [];
  if (entry.weight_class) parts.push(String(entry.weight_class));
  if (entry.country_code || entry.country) parts.push(String(entry.country_code || entry.country));
  if (entry.birth_year) parts.push(`b.${entry.birth_year}`);
  if (entry.iwf_meet_id) parts.push(`Event #${entry.iwf_meet_id}`);
  if (entry.iwf_lifter_id || entry.scraped_iwf_id) parts.push(`IWF #${entry.iwf_lifter_id || entry.scraped_iwf_id}`);
  if (entry.db_result_id) parts.push(`Result #${entry.db_result_id}`);
  const meta = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  const suffix = entry.scraped_name && entry.lifter_name && entry.scraped_name !== entry.lifter_name
    ? ` → scraped "${entry.scraped_name}"`
    : entry.reason
      ? ` — ${entry.reason}`
      : '';
  return `${name}${meta}${suffix}`.trim() || JSON.stringify(entry);
}

function extractEventId(input?: string | number | null): string {
  if (!input) return '';
  const str = String(input).trim();
  const urlMatch = str.match(/[?&]event_id=(\d+)/i);
  if (urlMatch) return urlMatch[1];
  const numMatch = str.match(/^\d+$/);
  if (numMatch) return numMatch[0];
  const endSlashMatch = str.match(/\/(\d+)\/?$/);
  if (endSlashMatch) return endSlashMatch[1];
  return str;
}

export function IwfUploader() {
  const isLocalhost = useIsLocalhost();
  const [coverageVersion, setCoverageVersion] = useState(0);
  const refreshCoverage = () => setCoverageVersion(version => version + 1);
  const [year, setYear] = useState<string>(new Date().getFullYear().toString());
  const [eventId, setEventId] = useState<string>('');
  const [detectedUrlId, setDetectedUrlId] = useState<string | null>(null);
  const [athleteName, setAthleteName] = useState<string>('');
  const [force, setForce] = useState<boolean>(false);
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [syncNames, setSyncNames] = useState<boolean>(false);

  const [existingDbMeet, setExistingDbMeet] = useState<{
    db_meet_id: number;
    iwf_meet_id: string;
    meet: string;
    date: string | null;
    level: string | null;
    resultsCount: number;
    url?: string | null;
  } | null>(null);
  const [isCheckingMeet, setIsCheckingMeet] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [response, setResponse] = useState<IwfPipelineResponse | null>(null);
  const newlyStaged = response?.dryRun ? 0 : (response?.importStats?.linkerStats?.ambiguousStagedToReview ?? 0);
  const [showScraperLogs, setShowScraperLogs] = useState<boolean>(true);
  const [showLinkerLogs, setShowLinkerLogs] = useState<boolean>(false);
  const [liveLogs, setLiveLogs] = useState<string>('');
  const [streamStatus, setStreamStatus] = useState<string | null>(null);
  const [autoScrollLogs, setAutoScrollLogs] = useState<boolean>(true);
  const logContainerRef = React.useRef<HTMLPreElement | null>(null);
  const isProgrammaticScrollRef = React.useRef<boolean>(false);
  const lastScrollTopRef = React.useRef<number>(0);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const [copiedScraperLogs, setCopiedScraperLogs] = useState<boolean>(false);
  const [copiedLinkerLogs, setCopiedLinkerLogs] = useState<boolean>(false);

  const handleCopyScraperLogs = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = liveLogs || response?.logs || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedScraperLogs(true);
      setTimeout(() => setCopiedScraperLogs(false), 2000);
    } catch (err) {
      console.error('Failed to copy scraper logs', err);
    }
  };

  const handleCopyLinkerLogs = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = response?.linkerLogs || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLinkerLogs(true);
      setTimeout(() => setCopiedLinkerLogs(false), 2000);
    } catch (err) {
      console.error('Failed to copy linker logs', err);
    }
  };

  // Pipeline Run History state & handlers
  const [runsHistory, setRunsHistory] = useState<PipelineRunItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [showHistorySection, setShowHistorySection] = useState<boolean>(true);
  const [selectedRunDetail, setSelectedRunDetail] = useState<{
    id: number;
    created_at: string;
    status: string;
    event_id?: string;
    athlete_name?: string;
    logs?: string;
    linker_logs?: string;
    error_message?: string;
    duration_seconds?: number;
    import_stats?: any;
    db_meet_id?: number;
    dry_run?: boolean;
    force?: boolean;
  } | null>(null);
  const [loadingRunDetail, setLoadingRunDetail] = useState<boolean>(false);
  const [activeModalTab, setActiveModalTab] = useState<'scraper' | 'linker'>('scraper');
  const [copiedModalLogs, setCopiedModalLogs] = useState<boolean>(false);
  const [selectedRunIds, setSelectedRunIds] = useState<Set<number>>(new Set());
  const [isDeletingRuns, setIsDeletingRuns] = useState<boolean>(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);

  const toggleSelectAllRuns = () => {
    if (selectedRunIds.size === runsHistory.length) {
      setSelectedRunIds(new Set());
    } else {
      setSelectedRunIds(new Set(runsHistory.map((r) => r.id)));
    }
    setShowDeleteConfirm(false);
  };

  const toggleSelectRun = (id: number) => {
    setSelectedRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setShowDeleteConfirm(false);
  };

  const handleDeleteSelectedRuns = async () => {
    if (selectedRunIds.size === 0) return;
    setIsDeletingRuns(true);
    try {
      const idsToDelete = Array.from(selectedRunIds);
      const res = await fetch('/api/admin/iwf-runs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: idsToDelete }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRunsHistory((prev) => prev.filter((r) => !selectedRunIds.has(r.id)));
        if (selectedRunDetail && selectedRunIds.has(selectedRunDetail.id)) {
          setSelectedRunDetail(null);
        }
        setSelectedRunIds(new Set());
        setShowDeleteConfirm(false);
      } else {
        console.error('Failed to delete runs:', data.error);
      }
    } catch (err) {
      console.error('Error deleting runs:', err);
    } finally {
      setIsDeletingRuns(false);
    }
  };

  const fetchRunsHistory = async () => {
    try {
      const res = await fetch('/api/admin/iwf-runs');
      const data = await res.json();
      if (res.ok) {
        if (data.success && Array.isArray(data.runs)) {
          setRunsHistory(data.runs);
        }
      } else {
        console.error('Error fetching runs history:', data.error);
      }
    } catch (err) {
      console.warn('Failed to fetch runs history', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchRunsHistory();
  }, []);

  const formatEasternTime = (isoString?: string) => {
    if (!isoString) return '—';
    try {
      const date = new Date(isoString);
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'short'
      }).format(date);
    } catch {
      return isoString;
    }
  };

  const handleOpenRunLogs = async (runId: number) => {
    setLoadingRunDetail(true);
    setActiveModalTab('scraper');
    try {
      const res = await fetch(`/api/admin/iwf-runs?id=${runId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.run) {
          setSelectedRunDetail(data.run);
        }
      }
    } catch (err) {
      console.error('Failed to load run logs', err);
    } finally {
      setLoadingRunDetail(false);
    }
  };

  const handleCopyModalLogs = async () => {
    const text = activeModalTab === 'scraper' ? (selectedRunDetail?.logs || '') : (selectedRunDetail?.linker_logs || '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedModalLogs(true);
      setTimeout(() => setCopiedModalLogs(false), 2000);
    } catch (err) {
      console.error('Failed to copy modal logs', err);
    }
  };

  // Relay existing meet metadata & auto-fill competition year when typing eventId
  useEffect(() => {
    const cleanId = extractEventId(eventId);
    if (!cleanId) {
      setExistingDbMeet(null);
      setIsCheckingMeet(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsCheckingMeet(true);
      try {
        const res = await fetch(`/api/meet/iwf/${encodeURIComponent(cleanId)}?summary=true`);
        if (res.ok) {
          const data = await res.json();
          if (data?.meet) {
            setExistingDbMeet({
              db_meet_id: data.meet.db_meet_id,
              iwf_meet_id: data.meet.iwf_meet_id,
              meet: data.meet.meet,
              date: data.meet.date,
              level: data.meet.level,
              resultsCount: data.resultsCount ?? 0,
              url: data.meet.url || null
            });
            if (data.meet.date) {
              const yearMatch = String(data.meet.date).match(/\b(19|20)\d{2}\b/);
              if (yearMatch?.[0]) {
                setYear(yearMatch[0]);
              }
            }
          } else {
            setExistingDbMeet(null);
          }
        } else {
          setExistingDbMeet(null);
        }
      } catch {
        setExistingDbMeet(null);
      } finally {
        setIsCheckingMeet(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [eventId]);

  useEffect(() => {
    const el = logContainerRef.current;
    if (isRunning && autoScrollLogs && el) {
      isProgrammaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  }, [liveLogs, isRunning, autoScrollLogs]);

  const handleScraperLogScroll = () => {
    const el = logContainerRef.current;
    if (!el) return;
    if (isProgrammaticScrollRef.current) {
      isProgrammaticScrollRef.current = false;
      lastScrollTopRef.current = el.scrollTop;
      return;
    }
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
    if (isAtBottom) {
      setAutoScrollLogs(true);
    } else if (el.scrollTop < lastScrollTopRef.current - 2) {
      setAutoScrollLogs(false);
    }
    lastScrollTopRef.current = el.scrollTop;
  };

  const jumpScraperLogsToBottom = () => {
    setAutoScrollLogs(true);
    const el = logContainerRef.current;
    if (el) {
      isProgrammaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  };

  const handleEventInputChange = (val: string) => {
    setEventId(val);
    const trimmed = val.trim();
    const urlMatch = trimmed.match(/[?&]event_id=(\d+)/i);
    if (urlMatch) {
      const extractedId = urlMatch[1];
      setDetectedUrlId(extractedId);
      const eraYear = detectYearFromIwfUrl(trimmed);
      if (eraYear) {
        if (trimmed.includes('results-by-events-upto2018') && Number(year) > 2018) {
          setYear('2018');
        } else if ((trimmed.includes('results-by-events-2018-2025') || trimmed.includes('results-by-events-2025-2026')) && !year) {
          setYear(String(eraYear));
        }
      }
    } else {
      setDetectedUrlId(null);
    }
  };

  const handleAbortPipeline = () => {
    abortControllerRef.current?.abort();
  };

  const handleRunPipeline = async () => {
    if (!dryRun && !window.confirm([
      syncNames ? 'Update live athlete names?' : force ? 'Force a live reimport?' : 'Import live results?',
      eventId.trim() || 'Year ' + (year || new Date().getFullYear()),
      force && !syncNames ? 'Existing scorecards may be updated. Removed scorecards require separate review.' :
        'This operation will write to the live archive.',
    ].join('\n'))) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsRunning(true);
    setErrorMessage(null);
    setResponse(null);
    setLiveLogs('');
    setAutoScrollLogs(true);
    setStreamStatus('Initializing pipeline process...');
    setShowScraperLogs(true);

    try {
      const trimmedEventInput = eventId.trim();
      const isBatchIds = trimmedEventInput.includes(',');
      const cleanEventId = isBatchIds ? trimmedEventInput : extractEventId(eventId);
      const computedUrl = !isBatchIds && cleanEventId
        ? getOfficialIwfMeetUrl(cleanEventId, existingDbMeet?.date || year)
        : null;
      const explicitUrl = (!isBatchIds && typeof eventId === 'string' && trimmedEventInput.startsWith('http'))
        ? trimmedEventInput
        : (computedUrl || undefined);

      const payload: IwfPipelineRequest = {
        year: year.trim() || new Date().getFullYear(),
        ...(cleanEventId ? { event_id: cleanEventId } : {}),
        ...(explicitUrl ? { url: explicitUrl } : {}),
        ...(athleteName.trim() ? { athlete_name: athleteName.trim() } : {}),
        force: syncNames ? false : force,
        dryRun,
        syncNames,
      };

      const res = await fetch('/api/admin/iwf-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
        signal: controller.signal,
        body: JSON.stringify({ ...payload, stream: true }),
      });

      if (res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const part of parts) {
            if (!part.trim()) continue;
            let eventType = 'message';
            let dataStr = '';

            for (const line of part.split('\n')) {
              if (line.startsWith('event:')) {
                eventType = line.replace('event:', '').trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.replace('data:', '').trim();
              }
            }

            if (dataStr) {
              try {
                const parsed = JSON.parse(dataStr);
                if (eventType === 'log') {
                  setLiveLogs((prev) => prev + parsed.text);
                } else if (eventType === 'status') {
                  setStreamStatus(parsed.message);
                } else if (eventType === 'done') {
                  setResponse(parsed);
                  setStreamStatus(null);
                  if (!dryRun && parsed.success) {
                    refreshCoverage();
                    try {
                      await fetch('/api/revalidate', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ path: '/archive' }),
                      });
                    } catch {}
                  }
                } else if (eventType === 'error') {
                  setErrorMessage(parsed.error || 'Pipeline execution failed.');
                  if (parsed.logs) setLiveLogs((prev) => prev || parsed.logs);
                  setStreamStatus(null);
                }
              } catch {
                setLiveLogs((prev) => prev + dataStr);
              }
            }
          }
        }
      } else {
        const data = (await res.json()) as IwfPipelineResponse;
        setResponse(data);
        if (data.success && !dryRun) refreshCoverage();
        if (!data.success) {
          setErrorMessage(data.error || 'Pipeline execution failed.');
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setErrorMessage('Pipeline run aborted by admin.');
      } else {
        setErrorMessage(err?.message || 'Failed to execute IWF pipeline.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
      setStreamStatus(null);
      fetchRunsHistory();
    }
  };

  const targetIwfId = response?.event_id || existingDbMeet?.iwf_meet_id || detectedUrlId || extractEventId(eventId);
  const officialIwfEventUrl = getOfficialIwfMeetUrl(
    targetIwfId,
    existingDbMeet?.date || year
  );
  const lastSuccessfulRun = latestIwfImport(runsHistory);

  return (
    <div className="space-y-6">
      {/* IWF Results Pipeline & Scraper Card */}
      <div className="p-5 rounded-2xl bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 shadow-sm dark:shadow-xl space-y-5">
        {/* Header Banner */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-400">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-app-primary dark:text-white flex flex-wrap items-center gap-2">
                <span>IWF Results Pipeline &amp; Scraper</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  Primary Source: iwf.sport
                </span>
              </h2>
              <p className="text-xs text-app-secondary dark:text-slate-400">
                Check for new or revised competition results, review publications, or run a manual import by event or year.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 xl:max-w-md">
          <div
            className="px-3 py-1.5 rounded-xl bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-800 text-[11px] text-app-secondary dark:text-slate-300 flex items-center gap-1.5"
            title="Latest successful import in recent run history. The date shows when the import ran."
          >
            <Clock className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400 shrink-0" />
            {loadingHistory ? (
              <span className="text-app-secondary dark:text-slate-400">Checking last import...</span>
            ) : lastSuccessfulRun ? (
              <span>
                <span className="text-app-secondary dark:text-slate-400">Last successful manual pipeline import:</span>{' '}
                <strong className="text-app-primary dark:text-white">
                  {formatEasternTime(lastSuccessfulRun.completed_at || lastSuccessfulRun.created_at)}
                </strong>
                <span className="text-app-secondary dark:text-slate-400 ml-1">
                  ({lastSuccessfulRun.event_id ? `Event #${lastSuccessfulRun.event_id}` : `Year ${lastSuccessfulRun.year ?? '—'}`})
                </span>
              </span>
            ) : (
              <span className="text-app-secondary dark:text-slate-400">No successful imports in recent history</span>
            )}
          </div>

          <a
            href="https://iwf.sport/downloads/?category=5&sortby=date"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 underline underline-offset-4 whitespace-nowrap"
            title="Open IWF results and start lists in a new tab"
          >
            <span>Open IWF Downloads</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      <div className="border-t border-app-primary dark:border-slate-700 pt-4">
        <LatestIwfCompetition refresh={coverageVersion} />
      </div>
      <IwfDiscovery refreshCoverage={refreshCoverage} />

      {/* Main Grid: Left (Parameters & Run Control) + Right (Status & Execution Telemetry) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Workflow Parameters */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800/80 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-app-secondary dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
                <span>Manual import settings</span>
                <LocalhostBadge />
              </div>
              {isCheckingMeet && (
                <span className="text-[11px] text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Checking database...</span>
                </span>
              )}
            </div>

            {/* Existing Meet Relay Card */}
            {existingDbMeet && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 space-y-2">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-start gap-2 min-w-0">
                    <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 mt-0.5 shrink-0">
                      <Database className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold text-app-primary dark:text-white truncate flex items-center gap-2 flex-wrap">
                        <span>{existingDbMeet.meet}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                          {existingDbMeet.resultsCount} Scorecard{existingDbMeet.resultsCount === 1 ? '' : 's'} in Database
                        </span>
                      </div>
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-300/80">
                        IWF Event #{existingDbMeet.iwf_meet_id} • Date: {existingDbMeet.date || 'Unrecorded'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <Link
                      href={`/meet/iwf/${existingDbMeet.iwf_meet_id}`}
                      target="_blank"
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-900 border border-indigo-200 hover:border-indigo-300 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 dark:hover:text-indigo-200 dark:border-indigo-700/50 dark:hover:border-indigo-500 transition flex items-center gap-1.5"
                      title="View competition results on OWLanalytics"
                    >
                      <span>OWLanalytics Meet Results</span>
                      <ExternalLink className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                    </Link>
                    {officialIwfEventUrl && (
                      <a
                        href={officialIwfEventUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-700 hover:text-sky-900 border border-sky-200 hover:border-sky-300 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 dark:text-sky-300 dark:hover:text-sky-200 dark:border-sky-800/50 dark:hover:border-sky-600 transition flex items-center gap-1.5"
                        title="Official IWF Competition Results Page"
                      >
                        <span>Official IWF Meet Results</span>
                        <ExternalLink className="w-3 h-3 text-sky-500 dark:text-sky-400" />
                      </a>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-app-secondary dark:text-slate-400">
                  {force
                    ? "Running with 'Force Re-import' will upsert existing scorecards while preserving manual overrides."
                    : "Running without 'Force Re-import' retains existing scorecards and only appends missing categories."}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Year to Scrape <span className="text-emerald-800 dark:text-emerald-400">*</span>
                </label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="e.g. 2000, 2025"
                  disabled={isRunning}
                  className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-emerald-700 dark:focus:border-emerald-500"
                />
                <span className="text-[10px] text-app-tertiary dark:text-slate-500 mt-1 block">Default: Current competition year</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-app-secondary dark:text-slate-300 mb-1 flex items-center justify-between">
                  <span>Target IWF Event URL or ID(s)</span>
                  <span className="text-[10px] text-app-tertiary dark:text-slate-500 font-normal">(Single or Comma-Separated)</span>
                </label>
                <input
                  type="text"
                  value={eventId}
                  onChange={(e) => handleEventInputChange(e.target.value)}
                  placeholder="e.g. 676, 676,700, or https://iwf.sport/results/.../?event_id=676"
                  disabled={isRunning}
                  className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-emerald-700 dark:focus:border-emerald-500"
                />
                {detectedUrlId ? (
                  <span className="text-[10px] text-emerald-800 dark:text-emerald-400 font-medium mt-1 flex items-center gap-1">
                    <CheckCircle className="w-3 h-3 text-emerald-800 dark:text-emerald-400" />
                    <span>Target Event #{detectedUrlId} detected from URL (Single Event Mode)</span>
                  </span>
                ) : eventId.includes(',') ? (
                  <span className="text-[10px] text-sky-800 dark:text-sky-400 font-medium mt-1 flex items-center gap-1">
                    <CheckCircle className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                    <span>Multi-event batch detected (--event-ids shared browser session)</span>
                  </span>
                ) : (
                  <span className="text-[10px] text-app-tertiary dark:text-slate-500 mt-1 block">
                    Paste 1 event URL/ID, comma-separated IDs (676,700), or leave blank for full-year
                  </span>
                )}
              </div>
            </div>

            {/* Targeted Athlete Filter */}
            <div>
              <label className="block text-xs font-medium text-app-secondary dark:text-slate-300 mb-1">
                Filter to Specific Athlete Name <span className="text-app-tertiary dark:text-slate-500 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={athleteName}
                onChange={(e) => setAthleteName(e.target.value)}
                placeholder="e.g. Robert HAWKINS"
                disabled={isRunning}
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-emerald-700 dark:focus:border-emerald-500"
              />
              <span className="text-[10px] text-app-tertiary dark:text-slate-500 mt-1 block">
                Isolates scorecards matching this athlete (matches GitHub Actions parameter).
              </span>
            </div>

            {/* Checkboxes: Sync Names, Force & Dry Run */}
            <div className="pt-2 border-t border-app-primary dark:border-slate-800/80 space-y-2.5">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncNames}
                  onChange={(e) => setSyncNames(e.target.checked)}
                  disabled={isRunning}
                  className="mt-0.5 rounded border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 text-sky-800 dark:text-sky-500 focus:ring-0"
                />
                <div className="text-xs">
                  <span className="font-semibold text-app-primary dark:text-slate-200">Sync Athlete Names Only (--sync-names)</span>
                  <p className="text-[11px] text-app-secondary dark:text-slate-400">
                    Matches live IWF names against existing database athletes and updates <code className="text-app-secondary dark:text-slate-300">iwf_lifters.athlete_name</code> &amp; <code className="text-app-secondary dark:text-slate-300">iwf_meet_results.lifter_name</code> (skipping <code className="text-app-secondary dark:text-slate-300">manual_override = true</code>) without touching scores.
                  </p>
                </div>
              </label>

              <label className={`flex items-start gap-2.5 select-none ${syncNames ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  checked={syncNames ? false : force}
                  onChange={(e) => setForce(e.target.checked)}
                  disabled={isRunning || syncNames}
                  className="mt-0.5 rounded border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 text-emerald-800 dark:text-emerald-500 focus:ring-0"
                />
                <div className="text-xs">
                  <span className="font-semibold text-app-primary dark:text-slate-200">Force Re-import Existing Meet Results</span>
                  <p className="text-[11px] text-app-secondary dark:text-slate-400">
                    Upserts meet results keyed on <code className="text-app-secondary dark:text-slate-300">(db_meet_id, db_lifter_id, weight_class)</code> while preserving locked overrides.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  disabled={isRunning}
                  className="mt-0.5 rounded border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 text-amber-800 dark:text-amber-500 focus:ring-0"
                />
                <div className="text-xs">
                  <span className="font-semibold text-app-primary dark:text-slate-200">Dry Run (Scrape &amp; validate without writing to database)</span>
                  <p className="text-[11px] text-app-secondary dark:text-slate-400">
                    Complete Cloudflare verification in Chrome to check attempts without saving results.
                  </p>
                </div>
              </label>
            </div>

            {/* Run Button */}
            {!isLocalhost && <LocalhostNotice />}
            <div className="pt-2 flex items-center gap-2">
              <button
                type="button"
                disabled={!isLocalhost || isRunning}
                onClick={handleRunPipeline}
                className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${dryRun
                  ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white'
                  : 'bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white'
                  }`}
              >
                {isRunning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Running IWF Pipeline (Check Chrome Window)...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {syncNames
                        ? dryRun
                          ? `Sync Names Dry-Run (${eventId.trim() ? `Event #${eventId.trim()}` : `Year ${year}`})`
                          : `Sync Athlete Names (${eventId.trim() ? `Event #${eventId.trim()}` : `Year ${year}`})`
                        : dryRun
                          ? `Run Dry-Run Scrape (${eventId.trim() ? `Event #${eventId.trim()}` : `Year ${year}`})`
                          : `Run IWF Pipeline (${eventId.trim() ? `Event #${eventId.trim()}` : `Year ${year}`})`}
                    </span>
                  </>
                )}
              </button>

              {isRunning && (
                <button
                  type="button"
                  onClick={handleAbortPipeline}
                  className="py-3 px-4 rounded-xl text-xs font-bold bg-rose-700 dark:bg-rose-600 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition flex items-center gap-1.5 shadow-lg cursor-pointer shrink-0"
                  title="Abort running IWF pipeline"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Abort</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Execution Telemetry & Logs */}
        <div className="lg:col-span-7 space-y-4">
          {/* Active Cloudflare Instruction Banner while running */}
          {isRunning && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/80 text-amber-900 dark:text-amber-200 shadow-sm dark:shadow-xl space-y-2 animate-pulse">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-app-primary dark:text-white">Browser Window Active — Cloudflare Action Required</span>
              </div>
              <p className="text-xs leading-relaxed text-amber-900 dark:text-amber-200/90">
                A Google Chrome window has opened on your screen. When Cloudflare presents the <strong className="text-app-primary dark:text-white">&quot;Verify you are human&quot;</strong> checkbox, click it once. The automated pipeline will immediately take over, scrape Men&apos;s and Women&apos;s divisions, close the browser, and upsert records into Supabase.
              </p>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/60 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-rose-800 dark:text-rose-300">Pipeline Execution Error</div>
                <p className="leading-relaxed">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Success / Summary Card */}
          {response && (() => {
            const matchedScorecards: MatchedScorecard[] =
              (response.importStats?.matchedScorecards && response.importStats.matchedScorecards.length > 0)
                ? response.importStats.matchedScorecards
                : (response.importStats?.targetAthletes && response.importStats.targetAthletes.length > 0)
                  ? response.importStats.targetAthletes
                  : response.importStats?.targetAthlete
                    ? [response.importStats.targetAthlete]
                    : (response.targetAthleteScorecard ? [response.targetAthleteScorecard] : []);

            const simulatedCount =
              response.importStats?.simulatedScorecards ??
              (matchedScorecards.length > 0
                ? matchedScorecards.length
                : (response.importStats?.totalAthletesParsed ?? response.importStats?.totalAthletes ?? 0));
            const athleteFound = response.importStats?.athleteFound;
            const closeMatches = response.importStats?.closeMatches || [];

            return (
              <div className="p-4 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800/80 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {response.success ? (
                        <CheckCircle className="w-4 h-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
                      )}
                      <span className="text-sm font-bold text-app-primary dark:text-white">
                        {response.dryRun
                          ? 'Dry-Run Scrape Completed'
                          : response.success
                            ? 'IWF Pipeline Completed Successfully'
                            : 'Pipeline Completed with Warnings'}
                      </span>
                    </div>
                    <p className="text-xs text-app-secondary dark:text-slate-400">
                      Mode: <strong className="text-app-primary dark:text-white">{response.mode === 'single_event' ? `Event #${response.event_id}` : `Year ${response.year} Discovery`}</strong> • {response.dryRun ? `Dry-Run Simulation: Would upsert ${simulatedCount} scorecard(s) across iwf_meets, iwf_lifters, and iwf_meet_results (0 written)` : 'Committed to Supabase & Static Shard Enqueued'}
                    </p>
                  </div>

                  {existingDbMeet?.iwf_meet_id && !response.dryRun && (
                    <Link
                      href={`/meet/iwf/${existingDbMeet.iwf_meet_id}`}
                      target="_blank"
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-900 border border-indigo-200 hover:border-indigo-300 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 dark:hover:text-indigo-200 dark:border-indigo-700/50 dark:hover:border-indigo-500 transition flex items-center gap-1.5 shadow"
                      title="View competition results on OWLanalytics"
                    >
                      <span>OWLanalytics Meet Results</span>
                      <ExternalLink className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                    </Link>
                  )}
                </div>

                {/* Dedicated Dry-Run Scorecard Previews (supports multi-category same-meet entries) */}
                {(() => {
                  const matchedScorecards: MatchedScorecard[] =
                    (response.importStats?.matchedScorecards && response.importStats.matchedScorecards.length > 0)
                      ? response.importStats.matchedScorecards
                      : (response.importStats?.targetAthletes && response.importStats.targetAthletes.length > 0)
                        ? response.importStats.targetAthletes
                        : response.importStats?.targetAthlete
                          ? [response.importStats.targetAthlete]
                          : (response.targetAthleteScorecard ? [response.targetAthleteScorecard] : []);
                  const athleteFound = response.importStats?.athleteFound;
                  const closeMatches = response.importStats?.closeMatches || [];

                  // 1. Simulation Result: Non-Forced Skip Advisory
                  if (response.dryRun && response.importStats?.wouldSkip) {
                    return (
                      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/80 text-amber-900 dark:text-amber-200 text-xs space-y-3 shadow-lg">
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                                <span>Simulation Result • Live Execution Would Skip</span>
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-app-tertiary dark:bg-slate-800 text-app-secondary dark:text-slate-300 border border-app-primary dark:border-slate-700">
                                0 Database Writes
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-app-primary dark:text-white">
                              Meet #{response.event_id || eventId} Already in Database ({response.importStats.existingResults ?? '254'} Results)
                            </h4>
                            <p className="text-xs text-amber-900 dark:text-amber-200/90 leading-relaxed">
                              {response.importStats.skipReason || `Meet #${response.event_id || eventId} already exists in the database. Live non-forced execution would skip this competition with zero database writes.`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setForce(true)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white transition flex items-center gap-1.5 shadow"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Enable Force Overwrite</span>
                          </button>
                        </div>
                      </div>
                    );
                  }

                  if (matchedScorecards.length > 0) {
                    return (
                      <div className="space-y-3">
                        {matchedScorecards.length > 1 && (
                          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-800/60 text-indigo-900 dark:text-indigo-200 text-xs flex items-center gap-2">
                            <Info className="w-4 h-4 text-indigo-800 dark:text-indigo-400 shrink-0" />
                            <span>
                              <strong>Multi-Category Competition Entry:</strong> {matchedScorecards.length} distinct scorecards matched for this athlete in Event #{response.event_id || eventId}. Both primary-source records are verified below.
                            </span>
                          </div>
                        )}

                        {matchedScorecards.map((sc, scIdx) => {
                          const athleteNameDisplay = sc.Name || sc.athlete_name || sc.name || athleteName.trim();
                          const nationDisplay = sc.Nation || sc.nation;
                          const birthYearDisplay = sc['Year of Birth'] || sc.birth_year;
                          const genderDisplay = sc.Gender || sc.gender;
                          const divisionDisplay =
                            sc.division ||
                            (genderDisplay
                              ? String(genderDisplay).toLowerCase().startsWith('w')
                                ? "Women's Division"
                                : "Men's Division"
                              : undefined);
                          const weightClassDisplay = sc['Weight Class'] || sc.weight_class;
                          const bodyWeightDisplay = sc['Body Weight'] || sc.body_weight_kg;
                          const groupDisplay = sc.Group || sc.group;
                          const rankDisplay = sc.Rank || sc.rank;
                          const snatch1 = sc['Snatch 1'] || sc.snatch_1;
                          const snatch2 = sc['Snatch 2'] || sc.snatch_2;
                          const snatch3 = sc['Snatch 3'] || sc.snatch_3;
                          const bestSnatch = sc['Best Snatch'] || sc.best_snatch;
                          const cj1 = sc['Clean & Jerk 1'] || sc.cj_1;
                          const cj2 = sc['Clean & Jerk 2'] || sc.cj_2;
                          const cj3 = sc['Clean & Jerk 3'] || sc.cj_3;
                          const bestCj = sc['Best C&J'] || sc.best_cj;
                          const totalDisplay = sc.Total || sc.total;

                          return (
                            <div
                              key={scIdx}
                              className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/80 space-y-3.5 shadow-lg"
                            >
                              <div className="flex items-start justify-between gap-3 flex-wrap">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
                                      <span>
                                        Dry Run Preview • 0 DB Writes
                                        {matchedScorecards.length > 1 ? ` (Scorecard ${scIdx + 1} of ${matchedScorecards.length})` : ''}
                                      </span>
                                    </span>
                                    {sc.simulatedAction === 'UPDATE' && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 flex items-center gap-1">
                                        <span>Simulated Update</span>
                                        {sc.existingResultId && <span className="font-mono text-amber-800 dark:text-amber-400">(ID #{sc.existingResultId})</span>}
                                      </span>
                                    )}
                                    {sc.simulatedAction === 'INSERT' && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                                        <span>Simulated Insert</span>
                                        <span className="text-emerald-800 dark:text-emerald-400 font-semibold">(New Scorecard)</span>
                                      </span>
                                    )}
                                    {sc.simulatedAction === 'LOCKED_SKIP' && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-800 dark:text-purple-300 border border-purple-500/40 flex items-center gap-1">
                                        <span>Locked (Manual Override)</span>
                                      </span>
                                    )}
                                    {divisionDisplay && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-app-tertiary dark:bg-slate-800 text-app-secondary dark:text-slate-300 border border-app-primary dark:border-slate-700">
                                        {divisionDisplay}
                                      </span>
                                    )}
                                    {weightClassDisplay && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-app-tertiary dark:bg-slate-800 text-app-secondary dark:text-slate-300 border border-app-primary dark:border-slate-700">
                                        {weightClassDisplay}
                                      </span>
                                    )}
                                    {groupDisplay && (
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-700 text-app-secondary dark:text-slate-400">
                                        {groupDisplay}
                                      </span>
                                    )}
                                  </div>
                                  <h4 className="text-base font-bold text-app-primary dark:text-white flex items-center gap-2">
                                    <span>{athleteNameDisplay}</span>
                                    {nationDisplay && (
                                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-700 text-emerald-800 dark:text-emerald-400">
                                        {nationDisplay}
                                      </span>
                                    )}
                                  </h4>
                                  <p className="text-xs text-app-secondary dark:text-slate-400">
                                    {birthYearDisplay ? `Birth Year: ${birthYearDisplay}` : 'Birth year unrecorded'}
                                    {bodyWeightDisplay ? ` • Bodyweight: ${bodyWeightDisplay} kg` : ''}
                                    {rankDisplay ? ` • Rank: #${rankDisplay}` : ''}
                                  </p>
                                  {sc.simulatedAction === 'UPDATE' && sc.diffFields && sc.diffFields.length > 0 && (
                                    <div className="text-[11px] text-amber-800 dark:text-amber-300/90 font-medium bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800/40 inline-block">
                                      Fields with changes: <strong>{sc.diffFields.join(', ')}</strong>
                                    </div>
                                  )}
                                  {sc.simulatedAction === 'UPDATE' && (!sc.diffFields || sc.diffFields.length === 0) && (
                                    <div className="text-[11px] text-app-secondary dark:text-slate-400 font-normal bg-app-secondary dark:bg-slate-900/60 px-2.5 py-1 rounded-lg border border-app-primary dark:border-slate-800/60 inline-block">
                                      Primary-source values match current database row
                                    </div>
                                  )}
                                  {sc.simulatedAction === 'INSERT' && (
                                    <div className="text-[11px] text-emerald-800 dark:text-emerald-300/90 font-medium bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800/40 inline-block">
                                      Missing from database • Will add new category entry (increments meet total: {response.importStats?.existingResults ?? 254} → {(response.importStats?.existingResults ?? 254) + 1})
                                    </div>
                                  )}
                                </div>

                                <div className="text-right">
                                  <div className="text-[10px] uppercase font-semibold text-app-secondary dark:text-slate-400">Scraped Total</div>
                                  <div className="text-xl font-black text-emerald-800 dark:text-emerald-400">
                                    {totalDisplay ? `${totalDisplay} kg` : '—'}
                                  </div>
                                </div>
                              </div>

                              {/* Scorecard Attempts Table */}
                              <div className="overflow-x-auto rounded-lg border border-app-primary dark:border-slate-800 bg-app-primary dark:bg-slate-950/80">
                                <table className="w-full text-xs text-left">
                                  <thead>
                                    <tr className="border-b border-app-primary dark:border-slate-800 text-[10px] uppercase font-semibold text-app-secondary dark:text-slate-400 bg-app-secondary dark:bg-slate-900/60">
                                      <th className="px-3 py-2">Discipline</th>
                                      <th className="px-3 py-2 text-center">Attempt 1</th>
                                      <th className="px-3 py-2 text-center">Attempt 2</th>
                                      <th className="px-3 py-2 text-center">Attempt 3</th>
                                      <th className="px-3 py-2 text-center font-bold text-app-primary dark:text-white">Best</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-slate-800/60">
                                    <tr>
                                      <td className="px-3 py-2 font-medium text-amber-800 dark:text-amber-400">Snatch</td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(snatch1)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(snatch2)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(snatch3)}
                                      </td>
                                      <td className="px-3 py-2 text-center font-bold text-amber-800 dark:text-amber-300">
                                        {bestSnatch ? `${bestSnatch} kg` : '—'}
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="px-3 py-2 font-medium text-sky-800 dark:text-sky-400">Clean &amp; Jerk</td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(cj1)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(cj2)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {renderAttemptPill(cj3)}
                                      </td>
                                      <td className="px-3 py-2 text-center font-bold text-sky-800 dark:text-sky-300">
                                        {bestCj ? `${bestCj} kg` : '—'}
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>

                              {/* Calculated Metrics: GAMX & Q-Points if present */}
                              {(sc.gamx_total || sc.qpoints) && (
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                  {sc.gamx_total && (
                                    <div className="p-2.5 rounded-lg bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-800">
                                      <span className="text-[10px] text-app-secondary dark:text-slate-400 uppercase font-semibold">GAMX-Total</span>
                                      <div className="text-sm font-bold text-amber-800 dark:text-amber-400">
                                        {sc.gamx_total}
                                      </div>
                                    </div>
                                  )}
                                  {sc.qpoints && (
                                    <div className="p-2.5 rounded-lg bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-800">
                                      <span className="text-[10px] text-app-secondary dark:text-slate-400 uppercase font-semibold">Q-Points</span>
                                      <div className="text-sm font-bold text-emerald-800 dark:text-emerald-400">
                                        {sc.qpoints}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="p-2.5 rounded-lg bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 text-[11px] text-app-secondary dark:text-slate-400 flex items-center gap-2">
                                <Info className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400 shrink-0" />
                                <span>
                                  Primary-source scorecard parsed from live competition markup on <strong>iwf.sport</strong>. Zero records were inserted or modified in Supabase.
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  if (response.dryRun && athleteName.trim() && (athleteFound === false || !matchedScorecards.length)) {
                    return (
                      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-xs space-y-2.5">
                        <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                          <span>Target Athlete &quot;{athleteName.trim()}&quot; Not Found in Parsed Meet Markup</span>
                        </div>
                        <p className="text-[11px] text-amber-900 dark:text-amber-200/80">
                          The scraper verified Event #{response.event_id || eventId} without database writes, but did not match &quot;{athleteName.trim()}&quot; in the competition scorecards.
                        </p>
                        {closeMatches.length > 0 && (
                          <div className="space-y-1.5 pt-1.5 border-t border-amber-300 dark:border-amber-800/40">
                            <div className="text-[10px] uppercase font-semibold text-amber-800 dark:text-amber-300/90 tracking-wider">
                              Closest Matching Athletes in Event #{response.event_id || eventId} (click to select):
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {closeMatches.map((cand, candIdx) => (
                                <button
                                  key={candIdx}
                                  type="button"
                                  onClick={() => setAthleteName(cand)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-100 dark:hover:bg-amber-800/70 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                                  title={`Set athlete filter to "${cand}"`}
                                >
                                  <span>{cand}</span>
                                  <span className="text-[10px] text-amber-800 dark:text-amber-400 font-bold">↵</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }

                  return null;
                })()}

                {/* Statistics Grid */}
                {response.importStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-800 space-y-1">
                      <span className="text-[10px] text-app-secondary dark:text-slate-400 uppercase font-semibold">Total Parsed</span>
                      <div className="text-base font-bold text-app-primary dark:text-white">
                        {response.importStats.totalAthletesParsed ?? 0}
                      </div>
                      <div className="text-[11px] text-app-secondary dark:text-slate-400">
                        {response.importStats.athleteFilter || response.importStats.athleteName ? 'Targeted athlete results' : 'Scorecards scraped'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-300 dark:border-indigo-800/50 space-y-1">
                      <span className="text-[10px] text-indigo-800 dark:text-indigo-300 uppercase font-semibold">Men&apos;s Division</span>
                      <div className="text-base font-bold text-indigo-900 dark:text-indigo-200">
                        {response.importStats.menCount ?? 0}
                      </div>
                      <div className="text-[11px] text-indigo-800 dark:text-indigo-300/80">Athletes parsed</div>
                    </div>

                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/50 space-y-1">
                      <span className="text-[10px] text-rose-800 dark:text-rose-300 uppercase font-semibold">Women&apos;s Division</span>
                      <div className="text-base font-bold text-rose-900 dark:text-rose-200">
                        {response.importStats.womenCount ?? 0}
                      </div>
                      <div className="text-[11px] text-rose-800 dark:text-rose-300/80">Athletes parsed</div>
                    </div>

                    {response.importStats.syncNames ? (
                      <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50 space-y-2">
                        <span className="text-[10px] text-sky-800 dark:text-sky-300 uppercase font-semibold flex items-center justify-between">
                          <span>{response.dryRun ? 'Simulated Name Sync' : 'Athlete Name Sync'}</span>
                          {response.dryRun && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-900 dark:text-sky-200 text-[9px] font-bold">DRY RUN</span>
                          )}
                        </span>
                        {((response.importStats.syncFailedCount ?? 0) > 0 ||
                          (response.importStats.syncUnmatchedCount ?? 0) > 0 ||
                          (response.importStats.syncConflictsStagedCount ?? 0) > 0) && (
                          <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/50 space-y-1 text-[11px]">
                            {(response.importStats.syncFailedCount ?? 0) > 0 && (
                              <div className="text-rose-800 dark:text-rose-300 font-semibold">
                                {response.importStats.syncFailedCount} failed update(s)
                              </div>
                            )}
                            {(response.importStats.syncConflictsStagedCount ?? 0) > 0 && (
                              <div className="text-amber-900 dark:text-amber-200 space-y-0.5">
                                <div className="flex items-center justify-between gap-2 font-semibold">
                                  <span>
                                    {response.importStats.syncConflictsStagedCount} IWF ID conflict(s) newly staged for review:
                                  </span>
                                  <Link href="/admin/review" className="text-sky-800 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-200 underline text-[10px]">
                                    Open Review
                                  </Link>
                                </div>
                                {Array.isArray(response.importStats.syncFlaggedConflicts) &&
                                  response.importStats.syncFlaggedConflicts.map((entry, idx) => (
                                    <div key={idx} className="text-[10px] text-amber-900 dark:text-amber-100/90 pl-2">
                                      • {formatSyncEntry(entry)}
                                    </div>
                                  ))}
                              </div>
                            )}
                            {(response.importStats.syncUnmatchedCount ?? 0) > 0 && (
                              <div className="text-amber-800 dark:text-amber-300 space-y-0.5">
                                <div className="font-semibold">
                                  {response.importStats.syncUnmatchedCount} unmatched in meet DB records:
                                </div>
                                {Array.isArray(response.importStats.syncUnmatchedAthletes) &&
                                  response.importStats.syncUnmatchedAthletes.map((entry, idx) => (
                                    <div key={idx} className="text-[10px] text-amber-900 dark:text-amber-200/90 pl-2">
                                      • {formatSyncEntry(entry)}
                                    </div>
                                  ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="text-base font-bold text-sky-900 dark:text-sky-200">
                          {response.importStats.nameUpdatesCount ?? 0} Name Update{(response.importStats.nameUpdatesCount ?? 0) === 1 ? '' : 's'}
                        </div>
                        <div className="text-[11px] text-sky-800 dark:text-sky-300/80">
                          {response.importStats.lockedSkipped ?? 0} locked override(s) skipped
                        </div>
                      </div>
                    ) : response.dryRun ? (
                      response.importStats.wouldSkip ? (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 space-y-1">
                          <span className="text-[10px] text-amber-800 dark:text-amber-300 uppercase font-semibold flex items-center justify-between">
                            <span>Would Skip Meet</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[9px] font-bold">DRY RUN</span>
                          </span>
                          <div className="text-base font-bold text-amber-800 dark:text-amber-300">
                            0 Actions
                          </div>
                          <div className="text-[11px] text-amber-800 dark:text-amber-300/80">
                            Meet exists ({response.importStats.existingResults ?? 0} in DB) • Pass Force to write
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 space-y-1">
                          <span className="text-[10px] text-amber-800 dark:text-amber-300 uppercase font-semibold flex items-center justify-between">
                            <span>Simulated Actions</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[9px] font-bold">DRY RUN</span>
                          </span>
                          <div className="text-base font-bold text-amber-800 dark:text-amber-300">
                            {(response.importStats.simulatedUpdates ?? 0) + (response.importStats.simulatedInserts ?? 0)} Scorecards
                          </div>
                          <div className="text-[11px] text-amber-800 dark:text-amber-300/80">
                            {response.importStats.simulatedUpdates ?? 0} to update • {response.importStats.simulatedInserts ?? 0} to insert
                            {response.importStats.simulatedLocked ? ` • ${response.importStats.simulatedLocked} locked` : ''}
                          </div>
                          {response.importStats.simulatedInsertAthletes && response.importStats.simulatedInsertAthletes.length > 0 && (
                            <div className="pt-1.5 mt-1.5 border-t border-amber-300 dark:border-amber-800/40 space-y-0.5 text-[10px] text-amber-900 dark:text-amber-200/90">
                              {response.importStats.simulatedInsertAthletes.map((ath, idx) => (
                                <div key={`${ath.name}-${idx}`} className="truncate">
                                  + {ath.name}
                                  {ath.nation ? ` (${ath.nation})` : ''}
                                  {ath.category ? ` · ${ath.category}` : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/50 space-y-1">
                        <span className="text-[10px] text-emerald-800 dark:text-emerald-300 uppercase font-semibold">Database Actions</span>
                        <div className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                          {(response.importStats.imported ?? 0) + (response.importStats.updated ?? 0)}
                        </div>
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300/80">
                          {response.importStats.imported ?? 0} new • {response.importStats.updated ?? 0} updated
                        </div>
                      </div>
                    )}

                    {response.importStats?.linkerStats &&
                      (response.importStats.linkerStats.totalAliasesLinked > 0 ||
                        response.importStats.linkerStats.shardsRefreshed > 0 ||
                        newlyStaged > 0) && (
                      <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50 space-y-1 sm:col-span-2">
                        <span className="text-[10px] text-sky-800 dark:text-sky-300 uppercase font-semibold flex items-center justify-between gap-2">
                          <span>{response.dryRun ? 'Simulated Cross-Federation Links' : 'Cross-Federation Athlete Links'}</span>
                          <span className="flex items-center gap-2">
                            {newlyStaged > 0 && (
                              <Link
                                href="/admin/review"
                                className="text-[10px] text-amber-800 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 underline"
                              >
                                {newlyStaged} newly staged for review
                              </Link>
                            )}
                            {response.dryRun && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-900 dark:text-sky-200 text-[9px] font-bold">DRY RUN</span>
                            )}
                          </span>
                        </span>
                        <div className="text-base font-bold text-sky-900 dark:text-sky-200">
                          +{response.importStats.linkerStats.totalAliasesLinked} Cross-Federation Athlete Pair{response.importStats.linkerStats.totalAliasesLinked === 1 ? '' : 's'} {response.dryRun ? 'Identified (0 Written)' : 'Linked'}
                        </div>
                        <div className="text-[11px] text-sky-800 dark:text-sky-300/80">
                          {response.importStats.linkerStats.usawAliasesLinked} IWF ↔ USAW • {response.importStats.linkerStats.owlcmsAliasesLinked} IWF ↔ OWLCMS
                          {newlyStaged > 0
                            ? ` • ${newlyStaged} ambiguous athlete pair${newlyStaged === 1 ? '' : 's'} newly staged for review`
                            : ''}
                          {response.importStats.linkerStats.shardsRefreshed > 0 ? ` • ${response.importStats.linkerStats.shardsRefreshed} shard(s) regenerated` : ''}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Collapsible Scraper Execution Log Block */}
          <div className="p-4 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800/80 space-y-2">
            <div className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-app-secondary dark:text-slate-300">
              <button
                type="button"
                onClick={() => setShowScraperLogs((prev) => !prev)}
                className="flex items-center gap-2 hover:text-app-primary dark:hover:text-white transition flex-1 text-left min-w-0"
              >
                <Terminal className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400 shrink-0" />
                <span>Puppeteer Scraper Output Log</span>
                {isRunning && (
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 animate-pulse">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                    <span>Live Output Streaming</span>
                  </span>
                )}
                {(liveLogs || response?.logs) && !isRunning && (
                  <span className="text-[10px] text-app-tertiary dark:text-slate-500 font-normal">
                    ({(liveLogs || response?.logs || '').length.toLocaleString()} characters)
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2 shrink-0">
                {!autoScrollLogs && (liveLogs || response?.logs) && (
                  <button
                    type="button"
                    onClick={jumpScraperLogsToBottom}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/70 transition shadow-sm cursor-pointer"
                    title="Scroll to latest output and resume auto-scroll"
                  >
                    Jump to bottom
                  </button>
                )}
                {(liveLogs || response?.logs) && (
                  <button
                    type="button"
                    onClick={handleCopyScraperLogs}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white border border-app-primary dark:border-slate-700/80 transition shadow-sm"
                    title="Copy full log to clipboard"
                  >
                    {copiedScraperLogs ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-800 dark:text-emerald-400" />
                        <span className="text-emerald-800 dark:text-emerald-300 font-semibold">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-app-secondary dark:text-slate-400" />
                        <span>Copy Log</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowScraperLogs((prev) => !prev)}
                  className="p-1 text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white transition"
                  aria-label="Toggle scraper logs"
                >
                  {showScraperLogs ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {showScraperLogs && (
              <div className="space-y-1.5">
                {streamStatus && isRunning && (
                  <div className="text-[11px] text-emerald-800 dark:text-emerald-400/90 font-mono flex items-center gap-2 px-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{streamStatus}</span>
                  </div>
                )}
                <pre
                  ref={logContainerRef}
                  onScroll={handleScraperLogScroll}
                  className="bg-app-primary text-app-primary border-app-primary dark:bg-slate-950 dark:text-slate-300 dark:border-slate-800/80 p-3 rounded-xl border text-[11px] font-mono max-h-72 overflow-y-auto whitespace-pre-wrap break-all leading-relaxed select-text cursor-text"
                >
                  {liveLogs || response?.logs || <span className="text-app-tertiary dark:text-slate-400">{isRunning ? 'Initializing scraper process...' : 'Waiting for pipeline execution...'}</span>}
                </pre>
              </div>
            )}
          </div>

          {/* Collapsible Cross-Federation Athlete Linker Log Block */}
          {response?.linkerLogs && (
            <div className="p-4 rounded-2xl bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 space-y-2">
              <div className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-app-secondary dark:text-slate-300">
                <button
                  type="button"
                  onClick={() => setShowLinkerLogs((prev) => !prev)}
                  className="flex items-center gap-2 hover:text-app-primary dark:hover:text-white transition flex-1 text-left min-w-0"
                >
                  <Terminal className="w-3.5 h-3.5 text-sky-800 dark:text-sky-400 shrink-0" />
                  <span>Cross-Federation Alias Linker Output (<code className="text-app-secondary dark:text-slate-400">link-new-iwf-athletes.js</code>)</span>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyLinkerLogs}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white border border-app-primary dark:border-slate-700/80 transition shadow-sm"
                    title="Copy linker log to clipboard"
                  >
                    {copiedLinkerLogs ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-800 dark:text-emerald-400" />
                        <span className="text-emerald-800 dark:text-emerald-300 font-semibold">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-app-secondary dark:text-slate-400" />
                        <span>Copy Log</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLinkerLogs((prev) => !prev)}
                    className="p-1 text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white transition"
                    aria-label="Toggle linker logs"
                  >
                    {showLinkerLogs ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {showLinkerLogs && (
                <pre className="bg-app-primary text-app-primary border-app-primary dark:bg-slate-950 dark:text-slate-300 dark:border-slate-800/80 p-3 rounded-xl border text-[11px] font-mono max-h-56 overflow-y-auto whitespace-pre-wrap break-all leading-relaxed select-text cursor-text">
                  {response.linkerLogs}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Standalone Cross-Federation Athlete Linker */}
      <IwfLinkerPanel onRunComplete={fetchRunsHistory} />

      {/* Historical IWF Verbatim Name Refresh */}
      <IwfVerbatimRefreshPanel onRunComplete={fetchRunsHistory} />

      {/* Execution History Section */}
      <div className="p-5 rounded-2xl bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 space-y-4 shadow-sm dark:shadow-xl">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-800/60 text-sky-800 dark:text-sky-400">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-app-primary dark:text-white flex items-center gap-2">
                <span>Recent Pipeline Runs &amp; Historical Log Archive</span>
                <span className="text-xs font-normal text-app-secondary dark:text-slate-400">
                  ({runsHistory.length} recorded)
                </span>
              </h3>
              <p className="text-xs text-app-secondary dark:text-slate-400">
                Review past executions, verify pass/fail outcomes, inspect historical console logs, and jump directly to imported meets.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchRunsHistory}
              disabled={loadingHistory}
              className="p-1.5 rounded-lg text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white bg-app-tertiary dark:bg-slate-800/80 hover:bg-app-surface dark:hover:bg-slate-700/80 border border-app-primary dark:border-slate-700/60 transition disabled:opacity-50"
              title="Refresh runs history"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin text-sky-800 dark:text-sky-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowHistorySection((prev) => !prev)}
              className="p-1.5 rounded-lg text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white bg-app-tertiary dark:bg-slate-800/80 hover:bg-app-surface dark:hover:bg-slate-700/80 border border-app-primary dark:border-slate-700/60 transition"
              title={showHistorySection ? 'Collapse history' : 'Expand history'}
            >
              {showHistorySection ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {showHistorySection && (
          <div className="space-y-3">
            {selectedRunIds.size > 0 && (
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-app-primary dark:bg-slate-950/90 border border-app-primary dark:border-slate-700/80 text-xs text-app-secondary dark:text-slate-300 animate-in fade-in duration-150">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-app-primary dark:text-white">
                    {selectedRunIds.size} run{selectedRunIds.size === 1 ? '' : 's'} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => { setSelectedRunIds(new Set()); setShowDeleteConfirm(false); }}
                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 underline text-[11px]"
                  >
                    Deselect All
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {showDeleteConfirm ? (
                    <div className="flex items-center gap-2 bg-rose-50 dark:bg-rose-950/90 border border-rose-300 dark:border-rose-800 px-3 py-1.5 rounded-lg animate-in fade-in duration-150">
                      <span className="text-rose-900 dark:text-rose-200 text-[11px] font-medium">
                        Permanently delete {selectedRunIds.size} log{selectedRunIds.size === 1 ? '' : 's'}?
                      </span>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedRuns}
                        disabled={isDeletingRuns}
                        className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-rose-700 dark:bg-rose-600 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition flex items-center gap-1 disabled:opacity-50"
                      >
                        {isDeletingRuns ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                        <span>Confirm Delete</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        disabled={isDeletingRuns}
                        className="px-2 py-1 rounded-md text-[11px] font-medium bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 transition"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/80 text-rose-800 dark:text-rose-300 hover:text-rose-900 dark:hover:text-rose-100 border border-rose-300 dark:border-rose-800/60 transition flex items-center gap-1.5 shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                      <span>Delete Selected ({selectedRunIds.size})</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {loadingHistory && runsHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-app-secondary dark:text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-sky-800 dark:text-sky-400" />
                <span>Loading pipeline run history...</span>
              </div>
            ) : runsHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-app-secondary dark:text-slate-400 bg-app-primary dark:bg-slate-950/60 rounded-xl border border-app-primary dark:border-slate-800/60">
                No pipeline runs recorded in database yet. Executed scrapes and dry-runs will appear here automatically.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-app-primary dark:border-slate-800 bg-app-primary dark:bg-slate-950/70">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-app-primary dark:border-slate-800 text-[10px] uppercase font-semibold text-app-secondary dark:text-slate-400 bg-app-secondary dark:bg-slate-900/60">
                      <th className="px-2 py-2.5 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={runsHistory.length > 0 && selectedRunIds.size === runsHistory.length}
                          onChange={toggleSelectAllRuns}
                          className="rounded border-app-primary dark:border-slate-700 bg-app-secondary dark:bg-slate-900 text-sky-800 dark:text-sky-500 focus:ring-sky-500 cursor-pointer"
                          title="Select / deselect all runs"
                        />
                      </th>
                      <th className="px-2.5 py-2.5">Status</th>
                      <th className="px-2.5 py-2.5">Target &amp; Scope</th>
                      <th className="px-2.5 py-2.5">Mode</th>
                      <th className="px-2.5 py-2.5">Executed (EST)</th>
                      <th className="px-2.5 py-2.5">Time</th>
                      <th className="px-2.5 py-2.5">Ingestion Telemetry</th>
                      <th className="px-2.5 py-2.5 text-right">Logs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-slate-800/60">
                    {runsHistory.map((run) => {
                      const isSelected = selectedRunIds.has(run.id);
                      const isSuccess = run.status === 'SUCCESS';
                      const isFailed = run.status === 'FAILED';
                      const isRunningRun = run.status === 'RUNNING';
                      const isCancelled = run.status === 'CANCELLED';

                      const importedCount = (run.import_stats?.imported ?? 0) + (run.import_stats?.updated ?? 0);
                      const runStaged = run.dry_run ? 0 : (
                        run.import_stats?.linkerStats?.ambiguousStagedToReview ??
                        run.import_stats?.ambiguousStagedToReview ?? 0
                      );
                      const parsedCount = run.import_stats?.totalAthletesParsed ?? run.import_stats?.totalAthletes ?? run.import_stats?.simulatedScorecards;

                      return (
                        <tr key={run.id} className={`hover:bg-app-surface dark:hover:bg-slate-900/40 transition ${isSelected ? 'bg-sky-50 dark:bg-sky-950/20' : ''}`}>
                          <td className="px-2 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRun(run.id)}
                              className="rounded border-app-primary dark:border-slate-700 bg-app-secondary dark:bg-slate-900 text-sky-800 dark:text-sky-500 focus:ring-sky-500 cursor-pointer"
                            />
                          </td>
                          <td className="px-2.5 py-2.5">
                            {isSuccess && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/80 flex items-center gap-1 w-fit">
                                <CheckCircle className="w-3 h-3 text-emerald-800 dark:text-emerald-400" />
                                <span>Passed</span>
                              </span>
                            )}
                            {isFailed && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800/80 flex items-center gap-1 w-fit">
                                <AlertTriangle className="w-3 h-3 text-rose-800 dark:text-rose-400" />
                                <span>Failed</span>
                              </span>
                            )}
                            {isRunningRun && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/80 flex items-center gap-1 w-fit animate-pulse">
                                <Loader2 className="w-3 h-3 text-amber-800 dark:text-amber-400 animate-spin" />
                                <span>Running</span>
                              </span>
                            )}
                            {isCancelled && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-app-tertiary dark:bg-slate-800 text-app-secondary dark:text-slate-300 border border-app-primary dark:border-slate-700 flex items-center gap-1 w-fit">
                                <XCircle className="w-3 h-3 text-app-secondary dark:text-slate-400" />
                                <span>Cancelled</span>
                              </span>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 max-w-[200px]">
                            <div className="space-y-0.5 break-words">
                              <div className="font-semibold text-app-primary dark:text-white flex items-center gap-1.5 flex-wrap">
                                {run.import_stats?.verbatimNameRefresh ? (
                                  <span>
                                    Verbatim Name Refresh ({run.import_stats.scopeLabel || (run.event_id ? `Event #${run.event_id}` : run.year ? `Year ${run.year}` : 'All Events')})
                                  </span>
                                ) : run.import_stats?.standaloneLinker ? (
                                  <span>
                                    Cross-Federation Linker (
                                    {run.import_stats.targetScope?.type
                                      ? `${run.import_stats.targetScope.type}: ${run.import_stats.targetScope.value ?? 'all'}`
                                      : run.event_id
                                        ? `Event #${run.event_id}`
                                        : run.year
                                          ? `Year ${run.year}`
                                          : 'Custom'}
                                    {run.import_stats.targetFederation ? ` · ${run.import_stats.targetFederation}` : ''}
                                    )
                                  </span>
                                ) : run.event_id ? (
                                  <span>
                                    {run.event_id.includes(',')
                                      ? `Events #${run.event_id.split(',').map((s) => s.trim()).join(', ')}`
                                      : `Event #${run.event_id}`}
                                  </span>
                                ) : (
                                  <span>Year {run.year || '—'} Batch</span>
                                )}
                                {run.db_meet_id && (
                                  <Link
                                    href={`/meet/iwf/${run.db_meet_id}`}
                                    target="_blank"
                                    className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300 border border-emerald-300 dark:border-emerald-800/80 inline-flex items-center gap-1 transition"
                                  >
                                    <span>Meet #{run.db_meet_id}</span>
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </Link>
                                )}
                              </div>
                              {run.athlete_name && (
                                <div className="text-[11px] text-app-secondary dark:text-slate-400">
                                  Lifter: <span className="text-amber-800 dark:text-amber-300 font-mono font-medium">{run.athlete_name}</span>
                                </div>
                              )}
                              {run.url && (
                                <a
                                  href={run.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] text-app-tertiary dark:text-slate-500 hover:text-sky-900 dark:hover:text-sky-400 inline-flex items-center gap-1 truncate max-w-full"
                                  title={run.url}
                                >
                                  <span>iwf.sport</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="px-2.5 py-2.5">
                            <div className="flex items-center gap-1 flex-wrap">
                              {run.import_stats?.verbatimNameRefresh && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-800/60">
                                  Verbatim Names
                                </span>
                              )}
                              {run.import_stats?.standaloneLinker && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-800/60">
                                  Linker
                                </span>
                              )}
                              {run.import_stats?.syncNames && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-800/60">
                                  Sync Names
                                </span>
                              )}
                              {run.dry_run ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60">
                                  Dry Run
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/60">
                                  Live
                                </span>
                              )}
                              {run.force && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800/60">
                                  Force
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-2.5 py-2.5 text-app-secondary dark:text-slate-300 font-mono text-[11px] max-w-[130px]">
                            {formatEasternTime(run.created_at)}
                          </td>

                          <td className="px-2.5 py-2.5 whitespace-nowrap text-app-secondary dark:text-slate-300 font-mono text-[11px]">
                            {run.duration_seconds !== undefined && run.duration_seconds !== null
                              ? `${run.duration_seconds}s`
                              : run.status === 'RUNNING'
                                ? 'In flight...'
                                : '—'}
                          </td>

                          <td className="px-2.5 py-2.5 max-w-[260px] break-words">
                            {run.error_message ? (
                              <div className="text-[11px] text-rose-800 dark:text-rose-300 font-medium truncate max-w-xs" title={run.error_message}>
                                {run.error_message}
                              </div>
                            ) : run.import_stats?.verbatimNameRefresh ? (
                              <div className="text-[11px] text-app-secondary dark:text-slate-300 space-y-0.5">
                                <div className="text-teal-800 dark:text-teal-300 font-medium">
                                  {run.import_stats.eventsProcessed !== undefined
                                    ? `${run.import_stats.eventsProcessed} event(s)`
                                    : (run.import_stats.scopeLabel || 'Historical refresh')}
                                  {run.import_stats.resultsUpdated !== undefined && (
                                    <> • <span className="text-app-primary dark:text-white">{run.import_stats.resultsUpdated}</span> result(s)</>
                                  )}
                                  {run.import_stats.liftersSynced !== undefined && (
                                    <> • <span className="text-app-primary dark:text-white">{run.import_stats.liftersSynced}</span> lifter(s)</>
                                  )}
                                </div>
                                <div className="text-[10px] text-app-secondary dark:text-slate-400">
                                  {[
                                    run.import_stats.offset !== null && run.import_stats.offset !== undefined
                                      ? `offset ${run.import_stats.offset}`
                                      : null,
                                    run.import_stats.limit !== null && run.import_stats.limit !== undefined
                                      ? `limit ${run.import_stats.limit}`
                                      : null,
                                    run.import_stats.delay !== null && run.import_stats.delay !== undefined
                                      ? `delay ${run.import_stats.delay}ms`
                                      : null,
                                    run.import_stats.skipLifterSync ? 'skip-lifter-sync' : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' • ') || 'Full verbatim refresh'}
                                </div>
                              </div>
                            ) : run.import_stats?.standaloneLinker ? (
                              <div className="text-[11px] text-app-secondary dark:text-slate-300 space-y-0.5">
                                <div>
                                  <span className="text-app-primary dark:text-white font-medium">{run.import_stats.meetsEvaluated ?? 0}</span> meet(s) •{' '}
                                  <span className="text-app-primary dark:text-white font-medium">{run.import_stats.athletesEvaluated ?? 0}</span> athlete(s)
                                </div>
                                <div className="text-[10px] text-sky-800 dark:text-sky-300 font-medium">
                                  +{run.import_stats.linkerStats?.usawAliasesLinked ?? 0} IWF ↔ USAW •{' '}
                                  +{run.import_stats.linkerStats?.owlcmsAliasesLinked ?? 0} IWF ↔ OWLCMS •{' '}
                                  <span className="text-amber-800 dark:text-amber-300">
                                    {runStaged} ambiguous athlete pair{runStaged === 1 ? '' : 's'} newly staged
                                  </span>
                                </div>
                              </div>
                            ) : run.import_stats?.syncNames ? (
                              <div className="text-[11px] text-sky-800 dark:text-sky-300 space-y-1">
                                {((run.import_stats.syncFailedCount ?? 0) > 0 ||
                                  (run.import_stats.syncUnmatchedCount ?? 0) > 0 ||
                                  (run.import_stats.syncConflictsStagedCount ?? 0) > 0) && (
                                  <div className="space-y-0.5 pb-1 border-b border-app-primary dark:border-slate-800/80">
                                    {(run.import_stats.syncFailedCount ?? 0) > 0 && (
                                      <div className="text-[10px] text-rose-800 dark:text-rose-300 font-semibold">
                                        {run.import_stats.syncFailedCount} failed update(s)
                                      </div>
                                    )}
                                    {(run.import_stats.syncConflictsStagedCount ?? 0) > 0 && (
                                      <div className="text-[10px] text-amber-900 dark:text-amber-200 space-y-0.5">
                                        <div className="font-semibold">
                                          {run.import_stats.syncConflictsStagedCount} conflict(s) newly staged:
                                        </div>
                                        {Array.isArray(run.import_stats.syncFlaggedConflicts) &&
                                          run.import_stats.syncFlaggedConflicts.map((entry: any, idx: number) => (
                                            <div key={idx} className="text-[10px] text-amber-900 dark:text-amber-100/90 pl-1.5 break-words">
                                              • {formatSyncEntry(entry)}
                                            </div>
                                          ))}
                                      </div>
                                    )}
                                    {(run.import_stats.syncUnmatchedCount ?? 0) > 0 && (
                                      <div className="text-[10px] text-amber-800 dark:text-amber-300 space-y-0.5">
                                        <div className="font-semibold">
                                          {run.import_stats.syncUnmatchedCount} unmatched in DB:
                                        </div>
                                        {Array.isArray(run.import_stats.syncUnmatchedAthletes) &&
                                          run.import_stats.syncUnmatchedAthletes.map((entry: any, idx: number) => (
                                            <div key={idx} className="text-[10px] text-amber-900 dark:text-amber-200/90 pl-1.5 break-words">
                                              • {formatSyncEntry(entry)}
                                            </div>
                                          ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                                <div>
                                  <strong className="text-app-primary dark:text-white">{run.import_stats.nameUpdatesCount ?? 0}</strong>{' '}
                                  {run.dry_run ? 'simulated name update(s)' : 'name update(s)'}
                                  {(run.import_stats.lockedSkipped ?? 0) > 0
                                    ? ` • ${run.import_stats.lockedSkipped} locked skipped`
                                    : ''}
                                </div>
                              </div>
                            ) : run.dry_run ? (
                              <div className="text-[11px] text-amber-800 dark:text-amber-300/90 font-medium space-y-0.5">
                                <div>
                                  {run.import_stats?.wouldSkip
                                    ? 'Would Skip (0 writes)'
                                    : `${run.import_stats?.simulatedScorecards ?? 0} simulated scorecard(s)`}
                                </div>
                                {!run.import_stats?.wouldSkip &&
                                  (run.import_stats?.simulatedUpdates !== undefined ||
                                    run.import_stats?.simulatedInserts !== undefined) && (
                                    <div className="text-[10px] text-app-secondary dark:text-slate-300 font-normal">
                                      {run.import_stats?.simulatedUpdates ?? 0} update(s) •{' '}
                                      <span
                                        className={
                                          (run.import_stats?.simulatedInserts ?? 0) > 0
                                            ? 'text-emerald-800 dark:text-emerald-300 font-semibold'
                                            : 'text-app-secondary dark:text-slate-400'
                                        }
                                      >
                                        +{run.import_stats?.simulatedInserts ?? 0} new insert(s)
                                      </span>
                                      {run.import_stats?.simulatedLocked
                                        ? ` • ${run.import_stats.simulatedLocked} locked`
                                        : ''}
                                    </div>
                                  )}
                                {!run.import_stats?.wouldSkip &&
                                  Array.isArray(run.import_stats?.simulatedInsertAthletes) &&
                                  run.import_stats.simulatedInsertAthletes.length > 0 && (
                                    <div className="text-[10px] text-emerald-800 dark:text-emerald-300/90 font-normal space-y-0.5 pt-0.5">
                                      {run.import_stats.simulatedInsertAthletes.map((ath: any, idx: number) => (
                                        <div key={`${ath.name}-${idx}`} className="truncate max-w-xs" title={`${ath.name}${ath.nation ? ` (${ath.nation})` : ''}${ath.category ? ` · ${ath.category}` : ''}`}>
                                          + {ath.name}
                                          {ath.nation ? ` (${ath.nation})` : ''}
                                          {ath.category ? ` · ${ath.category}` : ''}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                {run.import_stats?.linkerStats &&
                                  (run.import_stats.linkerStats.totalAliasesLinked > 0 ||
                                    runStaged > 0) && (
                                  <div className="text-[10px] text-sky-800 dark:text-sky-300 font-medium pt-0.5 space-y-0.5">
                                    {run.import_stats.linkerStats.totalAliasesLinked > 0 && (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                                        <span>
                                          +{run.import_stats.linkerStats.totalAliasesLinked} simulated athlete pair{run.import_stats.linkerStats.totalAliasesLinked === 1 ? '' : 's'}
                                        </span>
                                        <span className="text-app-secondary dark:text-slate-400 font-normal">
                                          (+{run.import_stats.linkerStats.usawAliasesLinked} IWF ↔ USAW, +{run.import_stats.linkerStats.owlcmsAliasesLinked} IWF ↔ OWLCMS)
                                        </span>
                                      </div>
                                    )}
                                    {runStaged > 0 && (
                                      <div className="text-[10px] text-amber-800 dark:text-amber-300/90 pl-3">
                                        {runStaged} ambiguous athlete pair{runStaged === 1 ? '' : 's'} newly staged for review
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-app-secondary dark:text-slate-300 space-y-0.5">
                                <div>
                                  {importedCount > 0 ? (
                                    <>
                                      <strong className="text-emerald-800 dark:text-emerald-400">{importedCount}</strong> result(s) imported
                                    </>
                                  ) : run.import_stats?.linkerStats && run.import_stats.linkerStats.totalAliasesLinked === 0 ? (
                                    <span className="text-app-secondary dark:text-slate-400">Results &amp; aliases up to date</span>
                                  ) : (
                                    <span className="text-app-secondary dark:text-slate-400">Results up to date</span>
                                  )}
                                </div>
                                {parsedCount !== undefined && parsedCount > 0 && (
                                  <div className="text-[10px] text-app-tertiary dark:text-slate-500">
                                    {parsedCount} athletes parsed
                                  </div>
                                )}
                                {run.import_stats?.linkerStats &&
                                  (run.import_stats.linkerStats.totalAliasesLinked > 0 ||
                                    run.import_stats.linkerStats.shardsRefreshed > 0 ||
                                    runStaged > 0) && (
                                  <div className="text-[10px] text-sky-800 dark:text-sky-300 font-medium pt-0.5 space-y-0.5">
                                    {run.import_stats.linkerStats.totalAliasesLinked > 0 && (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                                        <span>+{run.import_stats.linkerStats.totalAliasesLinked} athlete pair{run.import_stats.linkerStats.totalAliasesLinked === 1 ? '' : 's'} linked</span>
                                        <span className="text-app-secondary dark:text-slate-400 font-normal">
                                          (+{run.import_stats.linkerStats.usawAliasesLinked} IWF ↔ USAW, +{run.import_stats.linkerStats.owlcmsAliasesLinked} IWF ↔ OWLCMS)
                                        </span>
                                      </div>
                                    )}
                                    {runStaged > 0 && (
                                      <div className="text-[10px] text-amber-800 dark:text-amber-300/90 pl-3">
                                        {runStaged} ambiguous athlete pair{runStaged === 1 ? '' : 's'} newly staged for review
                                      </div>
                                    )}
                                    {run.import_stats.linkerStats.shardsRefreshed > 0 && (
                                      <div className="text-[10px] text-emerald-800 dark:text-emerald-400/90 pl-3">
                                        {run.import_stats.linkerStats.shardsRefreshed} shard{run.import_stats.linkerStats.shardsRefreshed === 1 ? '' : 's'} refreshed
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-2.5 py-2.5 whitespace-nowrap text-right">
                            <button
                              type="button"
                              onClick={() => handleOpenRunLogs(run.id)}
                              className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-primary dark:text-slate-200 hover:text-app-primary dark:hover:text-white border border-app-primary dark:border-slate-700 transition inline-flex items-center gap-1 shadow-sm"
                            >
                              <Terminal className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                              <span>Logs</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Historical Console Log Modal / Inspector */}
      {(selectedRunDetail || loadingRunDetail) && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl bg-app-secondary dark:bg-slate-900 border border-app-primary dark:border-slate-800 rounded-2xl shadow-md dark:shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="p-4 border-b border-app-primary dark:border-slate-800 flex items-center justify-between gap-3 bg-app-primary dark:bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-app-tertiary dark:bg-slate-800 border border-app-primary dark:border-slate-700 text-sky-800 dark:text-sky-400">
                  <Terminal className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-app-primary dark:text-white">
                      Pipeline Run #{selectedRunDetail?.id || '...'} Console Logs
                    </h3>
                    {selectedRunDetail?.status && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        selectedRunDetail.status === 'SUCCESS'
                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                          : selectedRunDetail.status === 'FAILED'
                            ? 'bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                            : 'bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                      }`}>
                        {selectedRunDetail.status}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-app-secondary dark:text-slate-400">
                    {formatEasternTime(selectedRunDetail?.created_at)}
                    {selectedRunDetail?.duration_seconds ? ` • Runtime: ${selectedRunDetail.duration_seconds}s` : ''}
                    {selectedRunDetail?.event_id ? ` • Event #${selectedRunDetail.event_id}` : ''}
                    {selectedRunDetail?.athlete_name ? ` • Lifter: ${selectedRunDetail.athlete_name}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyModalLogs}
                  disabled={loadingRunDetail || (!selectedRunDetail?.logs && !selectedRunDetail?.linker_logs)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-primary dark:text-slate-200 hover:text-app-primary dark:hover:text-white border border-app-primary dark:border-slate-700 transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  title="Copy log to clipboard"
                >
                  {copiedModalLogs ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
                      <span className="text-emerald-800 dark:text-emerald-300 font-bold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-app-secondary dark:text-slate-400" />
                      <span>Copy Log</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedRunDetail(null)}
                  className="p-1.5 rounded-lg text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white hover:bg-app-surface dark:hover:bg-slate-800 transition"
                  aria-label="Close log viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Subheader / Tabs if Linker logs exist */}
            {selectedRunDetail?.linker_logs && (
              <div className="px-4 py-2 bg-app-primary dark:bg-slate-950 border-b border-app-primary dark:border-slate-800 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveModalTab('scraper')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    activeModalTab === 'scraper'
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white'
                  }`}
                >
                  Puppeteer Scraper Output
                </button>
                <button
                  type="button"
                  onClick={() => setActiveModalTab('linker')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    activeModalTab === 'linker'
                      ? 'bg-sky-700 dark:bg-sky-600 text-white shadow'
                      : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white'
                  }`}
                >
                  Cross-Federation Linker Output
                </button>
              </div>
            )}

            {/* Modal Log Body */}
            <div className="p-4 overflow-y-auto flex-1 bg-app-primary dark:bg-slate-950">
              {loadingRunDetail ? (
                <div className="p-12 text-center text-xs text-app-secondary dark:text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-800 dark:text-sky-400" />
                  <span>Loading historical console logs...</span>
                </div>
              ) : (
                <pre className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-300 text-[11px] font-mono whitespace-pre-wrap break-all leading-relaxed select-text cursor-text">
                  {(activeModalTab === 'scraper'
                    ? selectedRunDetail?.logs || selectedRunDetail?.error_message || <span className="text-app-tertiary dark:text-slate-400">No log output captured for this run.</span>
                    : selectedRunDetail?.linker_logs || <span className="text-app-tertiary dark:text-slate-400">No cross-federation linker logs recorded for this run.</span>)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function renderAttemptPill(attempt?: string | number) {
  if (attempt === undefined || attempt === null || attempt === '' || attempt === '---' || attempt === '—') {
    return <span className="text-app-tertiary dark:text-slate-500">—</span>;
  }
  const str = String(attempt).trim();
  const isMiss = str.startsWith('-') || str.toLowerCase().includes('x');
  const cleanVal = str.replace(/^-/, '').trim();
  if (isMiss) {
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 line-through border border-rose-300 dark:border-rose-800/80">
        {cleanVal} kg
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/80">
      {cleanVal} kg
    </span>
  );
}
