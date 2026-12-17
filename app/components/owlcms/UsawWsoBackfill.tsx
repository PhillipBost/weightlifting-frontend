"use client";

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Play,
  Square,
  Terminal,
  AlertTriangle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  XCircle,
  Loader2,
  Copy,
  Check,
  ArrowRight,
  RefreshCw,
  Database,
  ExternalLink,
  Info,
  Search,
} from 'lucide-react';
import { UsawMeetAudit } from './UsawMeetAudit';
import {
  pollAdminScriptRun,
  cancelAdminScriptRun,
  isCancellableAdminScriptRunStatus,
  getAdminScriptRunStatusBadgeClass,
  AdminScriptRunRecord,
} from '@/lib/admin/pollAdminScriptRun';

interface WsoSessionSummary {
  mode?: string;
  dryRun?: boolean;
  processed?: number;
  completed?: number;
  completedWithoutMetadata?: number;
  failed?: number;
  skipped?: number;
  durationMs?: number;
  dryRunActionsCount: number;
  groupsFound?: number;
  autoMerged?: number;
  stagedForReview?: number;
  resultsReassigned?: number;
  duplicateResultsDeleted?: number;
  liftersDeleted?: number;
  meetIds?: number[];
  resultsScraped?: number;
  inserted?: number;
  updated?: number;
  errors?: number;
}

export function UsawWsoBackfill() {
  const [scraperMode, setScraperMode] = useState<'wso' | 'reimport' | 'audit'>('reimport');
  // 3-way mutually exclusive execution mode for --mode=reimport (default: Dry Run)
  const [reimportExecMode, setReimportExecMode] = useState<'analyze' | 'dry-run' | 'live'>('dry-run');
  // Default Dry Run to true for --mode wso so admins preview intended changes before live mutations
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [batchSize, setBatchSize] = useState<string>('');

  // Target Filters
  const [missingMembership, setMissingMembership] = useState<boolean>(true);
  const [missingInternalId, setMissingInternalId] = useState<boolean>(false);
  const [membershipDuplicates, setMembershipDuplicates] = useState<boolean>(false);
  const [internalIdDuplicates, setInternalIdDuplicates] = useState<boolean>(false);

  // Optional Metadata Filters
  const [showMetadataFilters, setShowMetadataFilters] = useState<boolean>(false);
  const [missingWso, setMissingWso] = useState<boolean>(false);
  const [missingClub, setMissingClub] = useState<boolean>(false);
  const [missingAge, setMissingAge] = useState<boolean>(false);
  const [missingGender, setMissingGender] = useState<boolean>(false);
  const [missingRank, setMissingRank] = useState<boolean>(false);
  const [excludeZeroTotal, setExcludeZeroTotal] = useState<boolean>(false);

  // Scope Limiters
  const [athleteName, setAthleteName] = useState<string>('');
  const [meetIds, setMeetIds] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [gender, setGender] = useState<string>('');
  const [maxResults, setMaxResults] = useState<string>('25');

  // Execution Controls
  const [force, setForce] = useState<boolean>(false);
  const [logLevel, setLogLevel] = useState<'info' | 'debug' | 'warn' | 'error'>('info');
  const [delay, setDelay] = useState<string>('2000');
  const [timeout, setTimeoutVal] = useState<string>('30000');

  // Run State
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [activeRun, setActiveRun] = useState<AdminScriptRunRecord | null>(null);
  const [logs, setLogs] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<{
    success: boolean;
    hasPartialErrors?: boolean;
    cancelled?: boolean;
    mode?: 'wso' | 'reimport';
    dryRun: boolean;
    analyzeOnly?: boolean;
    summary?: WsoSessionSummary;
  } | null>(null);
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef<boolean>(true);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get('mode');
    const meetIdsParam = params.get('meetIds') || params.get('meetId');
    if (modeParam === 'reimport') {
      setScraperMode('reimport');
    } else if (modeParam === 'wso') {
      setScraperMode('wso');
    } else if (modeParam === 'audit') {
      setScraperMode('audit');
    }
    if (meetIdsParam) {
      setMeetIds(meetIdsParam);
      if (!modeParam) setScraperMode('reimport');
    }
  }, []);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  const handleLogScroll = () => {
    const el = logContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 40;
  };

  const handleCancelRun = async () => {
    if (!activeRun || isCancelling || !isCancellableAdminScriptRunStatus(activeRun.status)) return;
    setIsCancelling(true);
    setErrorMsg(null);
    try {
      const updated = await cancelAdminScriptRun(activeRun.id);
      setActiveRun(updated);
      if (updated.status === 'CANCEL_REQUESTED') {
        setLogs((prev) => `${prev}\n[Cancellation requested for Run #${updated.id}. Waiting for worker to terminate process...]\n`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to cancel Run #${activeRun.id}.`);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCopyLogs = async () => {
    if (!logs) return;
    try {
      await navigator.clipboard.writeText(logs);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch {
      // ignore clipboard failures
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    stickToBottomRef.current = true;
    setIsRunning(true);
    setIsCancelling(false);
    setActiveRun(null);
    setLogs('');
    setErrorMsg(null);
    setRunResult(null);

    const isReimport = scraperMode === 'reimport';
    const submittedDryRun = isReimport ? reimportExecMode === 'dry-run' : dryRun;
    const submittedAnalyzeOnly = isReimport ? reimportExecMode === 'analyze' : false;

    try {
      const res = await fetch('/api/admin/usaw-wso', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify(
          isReimport
            ? {
                mode: 'reimport',
                meetIds,
                dryRun: submittedDryRun,
                analyzeOnly: submittedAnalyzeOnly,
                force,
                athleteName,
                batchSize,
                delay,
                logLevel,
              }
            : {
                mode: 'wso',
                dryRun: submittedDryRun,
                missingMembership,
                missingInternalId,
                membershipDuplicates,
                internalIdDuplicates,
                missingWso,
                missingClub,
                missingAge,
                missingGender,
                missingRank,
                excludeZeroTotal,
                athleteName,
                meetIds,
                startDate,
                endDate,
                gender,
                maxResults,
                force,
                logLevel,
                delay,
                timeout,
              }
        ),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.runId) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      const commandHeader = data.command ? `Command: ${data.command}\n\n` : '';
      setActiveRun(data.run || null);
      setLogs(`${commandHeader}[Run #${data.runId} queued via PostgreSQL event channel. Waiting for worker daemon...]\n`);

      const finalRun = await pollAdminScriptRun({
        endpoint: '/api/admin/usaw-wso',
        runId: Number(data.runId),
        initialRun: data.run,
        intervalMs: 2000,
        signal: controller.signal,
        onUpdate: (run) => {
          setActiveRun(run);
          if (run.console_logs) {
            setLogs(`${commandHeader}${run.console_logs}`);
          } else if (run.status === 'CANCEL_REQUESTED') {
            setLogs(`${commandHeader}[Cancellation requested for Run #${run.id}. Waiting for worker to terminate process...]\n`);
          } else if (run.status === 'RUNNING') {
            setLogs(`${commandHeader}[Run #${run.id} claimed by worker daemon. Streaming output...]\n`);
          }
        },
      });

      setActiveRun(finalRun);
      if (finalRun.console_logs) {
        setLogs(`${commandHeader}${finalRun.console_logs}`);
      }

      const summary = (finalRun.summary_json as WsoSessionSummary) || undefined;
      if (summary && summary.durationMs === undefined && finalRun.duration_ms != null) {
        summary.durationMs = finalRun.duration_ms;
      }
      const hasPartialErrors = (summary?.failed ?? 0) > 0 || (summary?.errors ?? 0) > 0;
      const isSuccess = finalRun.status === 'SUCCESS';
      const isCancelled = finalRun.status === 'CANCELLED';

      setRunResult({
        success: isSuccess,
        hasPartialErrors,
        cancelled: isCancelled,
        mode: isReimport ? 'reimport' : 'wso',
        dryRun: submittedDryRun,
        analyzeOnly: submittedAnalyzeOnly,
        summary,
      });

      if (!isSuccess && !isCancelled) {
        setErrorMsg(
          finalRun.error_message || `unified-scraper.js exited with code ${finalRun.exit_code ?? 1}.`
        );
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'Failed to start USAW scraper.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsCancelling(false);
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-6 rounded-2xl bg-app-secondary dark:bg-slate-900/80 border border-app-primary dark:border-slate-800 shadow-sm dark:shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-app-primary dark:bg-slate-950/90 border border-app-primary dark:border-slate-800">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setScraperMode('reimport')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                  scraperMode === 'reimport'
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                    : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-Import Meets (--mode=reimport)</span>
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setScraperMode('wso')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                  scraperMode === 'wso'
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                    : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                <span>WSO &amp; Membership Backfill (--mode wso)</span>
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setScraperMode('audit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                  scraperMode === 'audit'
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                    : 'text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Meet Differential Audit</span>
              </button>
            </div>
            <div>
              <h2 className="text-lg font-bold text-app-primary dark:text-white">
                {scraperMode === 'audit' ? (
                  <>
                    USAW Meet Differential Auditor (<code className="text-sky-800 dark:text-sky-300 text-sm">audit-meet-differentials.js</code>)
                  </>
                ) : scraperMode === 'reimport' ? (
                  <>
                    USAW Meet Re-Import (<code className="text-indigo-800 dark:text-indigo-300 text-sm">--mode=reimport</code>)
                  </>
                ) : (
                  <>
                    USAW Membership &amp; WSO Backfill (<code className="text-indigo-800 dark:text-indigo-300 text-sm">--mode wso</code>)
                  </>
                )}
              </h2>
              <p className="text-xs text-app-secondary dark:text-slate-400 mt-1">
                {scraperMode === 'audit' ? (
                  <>
                    Read-only comparison of <code className="text-app-secondary dark:text-slate-300">public.usaw_meet_results</code> against live Sport80 meet pages
                    to surface missing or extra scorecards.
                  </>
                ) : scraperMode === 'reimport' ? (
                  <>
                    Runs <code className="text-app-secondary dark:text-slate-300">scripts/unified-scraper.js --mode=reimport</code> to re-scrape Sport80 meet results,
                    run <code className="text-app-secondary dark:text-slate-300">WsoBackfillEngine</code>, and automatically enqueue meet and athlete shard rebuilds. Single-run locked.
                  </>
                ) : (
                  <>
                    Runs <code className="text-app-secondary dark:text-slate-300">scripts/unified-scraper.js --mode wso</code> against Sport80 to discover
                    USAW membership numbers, internal IDs, and Weightlifting State Organization (WSO) metadata. Single-run locked.
                  </>
                )}
              </p>
            </div>
          </div>
          {scraperMode !== 'audit' && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold shrink-0 border ${
                (scraperMode === 'reimport' ? reimportExecMode !== 'live' : dryRun)
                  ? 'bg-sky-500/15 border-sky-400/30 text-sky-800 dark:text-sky-300'
                  : 'bg-amber-500/15 border-amber-400/30 text-amber-800 dark:text-amber-300'
              }`}
            >
              {(scraperMode === 'reimport' ? reimportExecMode !== 'live' : dryRun) ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              <span>
                {scraperMode === 'reimport'
                  ? reimportExecMode === 'analyze'
                    ? 'Analyze Only (Read-Only)'
                    : reimportExecMode === 'dry-run'
                      ? 'Dry Run Preview (Read-Only)'
                      : 'Live Re-Import Enabled'
                  : dryRun
                    ? 'Dry Run Preview'
                    : 'Live Mutations Enabled'}
              </span>
            </span>
          )}
        </div>

        {scraperMode === 'audit' ? (
          <UsawMeetAudit />
        ) : (
          <>
            {/* Mode / Safety Banner */}
        {scraperMode === 'reimport' ? (
          reimportExecMode === 'analyze' ? (
            <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700/50 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-sky-800 dark:text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-sky-900 dark:text-sky-100">Analyze Only — Count Check (--analyze-only)</div>
                <p className="text-sky-900 dark:text-sky-200/85">
                  Read-only: compares live Sport80 row counts against <code className="text-sky-900 dark:text-sky-100">public.usaw_meet_results</code> and logs a
                  one-line discrepancy summary per meet without listing individual athletes or writing to the database.
                </p>
              </div>
            </div>
          ) : reimportExecMode === 'dry-run' ? (
            <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700/50 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-sky-800 dark:text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-sky-900 dark:text-sky-100">Dry Run — Full Diff Preview (--dry-run)</div>
                <p className="text-sky-900 dark:text-sky-200/85">
                  Read-only: scrapes Sport80 and lists every missing athlete row (or all rows under <code className="text-sky-900 dark:text-sky-100">--force</code>)
                  that would be imported, including division, bodyweight, lifts, total, and club, with zero database or shard-queue writes.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-900 dark:text-amber-100">Live Meet Re-Import &amp; Automatic Shard Rebuild</div>
                <p className="text-amber-900 dark:text-amber-200/85">
                  Scrapes Sport80 for the specified <code className="text-amber-900 dark:text-amber-100">usaw_meets.meet_id</code> record(s), inserts missing{' '}
                  <code className="text-amber-900 dark:text-amber-100">usaw_meet_results</code> (or re-processes all rows with <code className="text-amber-900 dark:text-amber-100">--force</code>),
                  runs <code className="text-amber-900 dark:text-amber-100">WsoBackfillEngine</code>, and automatically enqueues{' '}
                  <code className="text-amber-900 dark:text-amber-100">meet_shard_queue</code> &amp; <code className="text-amber-900 dark:text-amber-100">athlete_shard_queue</code>.
                </p>
              </div>
            </div>
          )
        ) : dryRun ? (
          <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700/50 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-sky-800 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-sky-900 dark:text-sky-100">Dry Run Mode Active (--dry-run)</div>
              <p className="text-sky-900 dark:text-sky-200/85">
                Tier 2 verification performs read-only Sport80 lookups and logs intended changes (
                <code className="text-sky-900 dark:text-sky-100">[DRY RUN] Would ...</code>) without mutating{' '}
                <code className="text-sky-900 dark:text-sky-100">usaw_lifters</code>, <code className="text-sky-900 dark:text-sky-100">usaw_meet_results</code>, or{' '}
                <code className="text-sky-900 dark:text-sky-100">surgical-strike-wso-unresolved.json</code>. Tier 1 enrichment is skipped in dry run.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-amber-900 dark:text-amber-100">Live Database Mutations &amp; Tier 2 Decontamination Enabled</div>
              <p className="text-amber-900 dark:text-amber-200/85">
                Updates <code className="text-amber-900 dark:text-amber-100">usaw_lifters.membership_number</code> and performs automatic Tier 2
                decontamination: reassigns <code className="text-amber-900 dark:text-amber-100">usaw_meet_results.lifter_id</code> on verified
                identity matches, deletes conflicting duplicate results on unique-constraint collisions, and deletes orphaned{' '}
                <code className="text-amber-900 dark:text-amber-100">usaw_lifters</code> rows with 0 remaining results.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleRun} className="space-y-6">
          {scraperMode === 'reimport' ? (
            <>
              {/* Re-Import Target Meets */}
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
                  Target Meets &amp; Scope
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                      Database Meet IDs <code className="text-app-tertiary dark:text-slate-500">--meet-ids</code> <span className="text-rose-800 dark:text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={meetIds}
                      onChange={(e) => setMeetIds(e.target.value)}
                      placeholder="e.g. 7483 or 7483, 7484"
                      className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                    />
                    <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
                      Enter <code className="text-app-secondary dark:text-slate-300">public.usaw_meets.meet_id</code> (matches OWLanalytics{' '}
                      <code className="text-app-secondary dark:text-slate-300">/meet/&lt;id&gt;</code>), not Sport80 <code className="text-app-secondary dark:text-slate-300">meet_internal_id</code>.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                      Athlete Name (optional) <code className="text-app-tertiary dark:text-slate-500">--athlete-name</code>
                    </label>
                    <input
                      type="text"
                      value={athleteName}
                      onChange={(e) => setAthleteName(e.target.value)}
                      placeholder="Filter to a single lifter"
                      className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Re-Import Execution Mode (3-way mutually exclusive) */}
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
                  Execution Mode
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
                  <button
                    type="button"
                    onClick={() => setReimportExecMode('analyze')}
                    title="Read-only count check: compares live Sport80 row count against public.usaw_meet_results without listing individual missing athletes or writing changes."
                    className={`flex flex-col justify-between text-left p-3 rounded-xl border transition cursor-pointer ${
                      reimportExecMode === 'analyze'
                        ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500/70 ring-1 ring-sky-500/40'
                        : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-app-primary dark:text-white">Analyze Only</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-app-secondary dark:text-slate-400">
                        <code>--analyze-only</code>
                        <Info className="w-3.5 h-3.5 text-app-secondary dark:text-slate-400 shrink-0" />
                      </span>
                    </div>
                    <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
                      Read-only count check (Sport80 vs. DB) without athlete-level diffing.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReimportExecMode('dry-run')}
                    title="Read-only full diff preview: scrapes Sport80 and lists every missing athlete row (or all rows under Force) that would be imported, with zero database writes."
                    className={`flex flex-col justify-between text-left p-3 rounded-xl border transition cursor-pointer ${
                      reimportExecMode === 'dry-run'
                        ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500/70 ring-1 ring-sky-500/40'
                        : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-app-primary dark:text-white">Dry Run Preview</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-app-secondary dark:text-slate-400">
                        <code>--dry-run</code>
                        <Info className="w-3.5 h-3.5 text-app-secondary dark:text-slate-400 shrink-0" />
                      </span>
                    </div>
                    <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
                      Read-only scrape &amp; numbered list of every missing athlete row to import.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReimportExecMode('live')}
                    title="Live write mode: scrapes Sport80, imports missing rows (or re-processes all rows under Force), runs WSO backfill, and enqueues meet and athlete shard rebuilds."
                    className={`flex flex-col justify-between text-left p-3 rounded-xl border transition cursor-pointer ${
                      reimportExecMode === 'live'
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500/70 ring-1 ring-amber-500/40'
                        : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-app-primary dark:text-white">Live Re-Import</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-800 dark:text-amber-300/90">
                        <span>Writes DB</span>
                        <Info className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400/90 shrink-0" />
                      </span>
                    </div>
                    <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
                      Imports missing results, runs WSO backfill, and enqueues shard rebuilds.
                    </p>
                  </button>
                </div>
              </div>

              {/* Re-Import Options */}
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
                  Options
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                  <label
                    className="flex items-center justify-between gap-2 h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 text-xs text-app-primary dark:text-white cursor-pointer"
                    title="Include meets whose result counts already match Sport80 and re-process all scraped rows instead of only missing rows. Remains read-only under Dry Run or Analyze Only."
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={force}
                        onChange={(e) => setForce(e.target.checked)}
                        className="rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                      />
                      <span className="truncate">
                        Force <code className="text-[10px] text-app-secondary dark:text-slate-400">--force</code>
                      </span>
                    </span>
                    <Info className="w-3.5 h-3.5 text-app-secondary dark:text-slate-400 shrink-0" />
                  </label>

                  <div>
                    <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                      Batch Size <code className="text-app-tertiary dark:text-slate-500">--batch-size</code>
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={batchSize}
                      onChange={(e) => setBatchSize(e.target.value)}
                      placeholder="Default"
                      className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                      Delay (ms) <code className="text-app-tertiary dark:text-slate-500">--delay</code>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={delay}
                      onChange={(e) => setDelay(e.target.value)}
                      className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                      Log Level <code className="text-app-tertiary dark:text-slate-500">--log-level</code>
                    </label>
                    <select
                      value={logLevel}
                      onChange={(e) => setLogLevel(e.target.value as 'info' | 'debug' | 'warn' | 'error')}
                      className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                    >
                      <option value="info">info</option>
                      <option value="debug">debug</option>
                      <option value="warn">warn</option>
                      <option value="error">error</option>
                    </select>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Target Filters */}
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
              Target Filters
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={missingMembership}
                  onChange={(e) => setMissingMembership(e.target.checked)}
                  className="mt-0.5 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-app-primary dark:text-white">Missing Membership</div>
                  <div className="text-[11px] text-app-secondary dark:text-slate-400">
                    <code>--missing-membership</code>
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={missingInternalId}
                  onChange={(e) => setMissingInternalId(e.target.checked)}
                  className="mt-0.5 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-app-primary dark:text-white">Missing Sport80 Internal ID</div>
                  <div className="text-[11px] text-app-secondary dark:text-slate-400">
                    <code>--missing-internal-id</code>
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={membershipDuplicates}
                  onChange={(e) => setMembershipDuplicates(e.target.checked)}
                  className="mt-0.5 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-app-primary dark:text-white">Membership Duplicates</div>
                  <div className="text-[11px] text-app-secondary dark:text-slate-400">
                    <code>--membership-duplicates</code>
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={internalIdDuplicates}
                  onChange={(e) => setInternalIdDuplicates(e.target.checked)}
                  className="mt-0.5 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-app-primary dark:text-white">Sport80 Internal ID Duplicates</div>
                  <div className="text-[11px] text-app-secondary dark:text-slate-400">
                    <code>--internal-id-duplicates</code>
                  </div>
                  <div className="text-[10px] text-app-tertiary dark:text-slate-500 mt-0.5 leading-snug">
                    Auto-merges whitespace/case duplicates; stages divergent-name or membership conflicts to Review Queue.
                  </div>
                </div>
              </label>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowMetadataFilters((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200 cursor-pointer"
              >
                {showMetadataFilters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>Optional Metadata Filters</span>
              </button>

              {showMetadataFilters && (
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/50 border border-app-primary dark:border-slate-800/80">
                  {[
                    { label: 'Missing WSO', flag: '--missing-wso', checked: missingWso, set: setMissingWso },
                    { label: 'Missing Club', flag: '--missing-club', checked: missingClub, set: setMissingClub },
                    { label: 'Missing Age', flag: '--missing-age', checked: missingAge, set: setMissingAge },
                    { label: 'Missing Gender', flag: '--missing-gender', checked: missingGender, set: setMissingGender },
                    { label: 'Missing Rank', flag: '--missing-rank', checked: missingRank, set: setMissingRank },
                    { label: 'Exclude Zero Total', flag: '--exclude-zero-total', checked: excludeZeroTotal, set: setExcludeZeroTotal },
                  ].map((item) => (
                    <label key={item.flag} className="flex items-center gap-2 text-xs text-app-secondary dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => item.set(e.target.checked)}
                        className="rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                      />
                      <span>
                        {item.label} <code className="text-[10px] text-app-tertiary dark:text-slate-500">{item.flag}</code>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Scope Limiters */}
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
              Scope Limiters
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Athlete Name(s) <code className="text-app-tertiary dark:text-slate-500">--athlete-name</code>
                </label>
                <input
                  type="text"
                  value={athleteName}
                  onChange={(e) => setAthleteName(e.target.value)}
                  placeholder="Jane Doe, John Smith"
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Meet IDs (comma-separated) <code className="text-app-tertiary dark:text-slate-500">--meet-ids</code>
                </label>
                <input
                  type="text"
                  value={meetIds}
                  onChange={(e) => setMeetIds(e.target.value)}
                  placeholder="7142, 7143"
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Max Results <code className="text-app-tertiary dark:text-slate-500">--max-results</code>
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxResults}
                  onChange={(e) => setMaxResults(e.target.value)}
                  placeholder="25"
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Start Date <code className="text-app-tertiary dark:text-slate-500">--start-date</code>
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  End Date <code className="text-app-tertiary dark:text-slate-500">--end-date</code>
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Gender <code className="text-app-tertiary dark:text-slate-500">--gender</code>
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                >
                  <option value="">All</option>
                  <option value="M">M (Men)</option>
                  <option value="F">F (Women)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Execution Controls */}
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
              Execution Controls
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  className="rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-sky-800 dark:text-sky-500 focus:ring-sky-500"
                />
                <span>
                  Dry Run <code className="text-[10px] text-app-secondary dark:text-slate-400">--dry-run</code>
                </span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(e) => setForce(e.target.checked)}
                  className="rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                />
                <span>
                  Force <code className="text-[10px] text-app-secondary dark:text-slate-400">--force</code>
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Log Level <code className="text-app-tertiary dark:text-slate-500">--log-level</code>
                </label>
                <select
                  value={logLevel}
                  onChange={(e) => setLogLevel(e.target.value as 'info' | 'debug' | 'warn' | 'error')}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                >
                  <option value="info">info</option>
                  <option value="debug">debug</option>
                  <option value="warn">warn</option>
                  <option value="error">error</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Delay (ms) <code className="text-app-tertiary dark:text-slate-500">--delay</code>
                </label>
                <input
                  type="number"
                  min={0}
                  value={delay}
                  onChange={(e) => setDelay(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>

                <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Timeout (ms) <code className="text-app-tertiary dark:text-slate-500">--timeout</code>
                </label>
                <input
                  type="number"
                  min={1000}
                  value={timeout}
                  onChange={(e) => setTimeoutVal(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
            </>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={isRunning}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50 ${
                (scraperMode === 'reimport' ? reimportExecMode !== 'live' : dryRun)
                  ? 'bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500'
                  : 'bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500'
              }`}
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>
                {isRunning && activeRun?.status === 'CANCEL_REQUESTED'
                  ? `Cancelling (Run #${activeRun.id})...`
                  : scraperMode === 'reimport'
                    ? isRunning
                      ? activeRun?.status === 'QUEUED'
                        ? `Queued (Run #${activeRun.id})...`
                        : 'Re-Importing Meet(s)...'
                      : reimportExecMode === 'analyze'
                        ? 'Run Count Analysis'
                        : reimportExecMode === 'dry-run'
                          ? 'Run Dry-Run Diff Preview'
                          : 'Run Live Meet Re-Import'
                    : isRunning
                      ? activeRun?.status === 'QUEUED'
                        ? `Queued (Run #${activeRun.id})...`
                        : 'Running WSO Backfill...'
                      : dryRun
                        ? 'Run Dry-Run Preview'
                        : 'Run Live WSO Backfill'}
              </span>
            </button>

            {isRunning && activeRun && (isCancellableAdminScriptRunStatus(activeRun.status) || activeRun.status === 'CANCEL_REQUESTED') && (
              <button
                type="button"
                onClick={handleCancelRun}
                disabled={isCancelling || activeRun.status === 'CANCEL_REQUESTED'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-rose-700 dark:bg-rose-600/90 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isCancelling || activeRun.status === 'CANCEL_REQUESTED' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>{isCancelling || activeRun.status === 'CANCEL_REQUESTED' ? 'Cancelling...' : 'Cancel Run'}</span>
              </button>
            )}
          </div>
        </form>
          </>
        )}
      </div>

      {/* Error Banner */}
      {scraperMode !== 'audit' && errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700/60 text-xs text-rose-900 dark:text-rose-200 flex items-center gap-2.5">
          <XCircle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* End-of-Run Summary Metrics */}
      {scraperMode !== 'audit' && runResult && (
        <div className="p-5 rounded-2xl bg-app-secondary dark:bg-slate-900/80 border border-app-primary dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-app-primary dark:text-white">
              {runResult.cancelled ? (
                <Square className="w-4 h-4 text-app-secondary dark:text-slate-400" />
              ) : runResult.success && !runResult.hasPartialErrors ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
              ) : runResult.success && runResult.hasPartialErrors ? (
                <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-800 dark:text-rose-400" />
              )}
              <span>
                {runResult.cancelled
                  ? 'Run Cancelled'
                  : runResult.success
                    ? runResult.mode === 'reimport'
                      ? runResult.hasPartialErrors
                        ? 'Meet Re-Import Completed with Errors'
                        : runResult.analyzeOnly
                          ? 'Count Analysis Complete'
                          : runResult.dryRun
                            ? 'Meet Re-Import Dry-Run Complete'
                            : 'Live Meet Re-Import Complete'
                      : runResult.dryRun
                        ? 'Dry-Run Preview Complete'
                        : 'Live WSO Backfill Complete'
                    : 'Run Failed'}
              </span>
            </div>
            {runResult.summary?.durationMs !== undefined && (
              <span className="text-xs text-app-secondary dark:text-slate-400">
                Duration: {(runResult.summary.durationMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>

          {runResult.mode === 'reimport' ? (
            <div className="space-y-3">
              {runResult.success && !runResult.cancelled && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    runResult.analyzeOnly || runResult.dryRun
                      ? 'bg-sky-50 dark:bg-sky-950/35 border-sky-300 dark:border-sky-700/50 text-sky-900 dark:text-sky-200'
                      : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700/50 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {runResult.analyzeOnly ? (
                    <span>
                      Count analysis complete (no changes saved): Sport80 reported{' '}
                      <strong>{runResult.summary?.resultsScraped ?? 0}</strong> result(s);{' '}
                      <strong>{runResult.summary?.dryRunActionsCount ?? 0}</strong> incomplete meet(s) detected.
                    </span>
                  ) : runResult.dryRun ? (
                    <span>
                      Preview complete (no changes saved): scraped{' '}
                      <strong>{runResult.summary?.resultsScraped ?? 0}</strong> Sport80 result(s); would import{' '}
                      <strong>{runResult.summary?.dryRunActionsCount ?? 0}</strong> row(s).
                    </span>
                  ) : (
                    <span>
                      Re-import complete: scraped <strong>{runResult.summary?.resultsScraped ?? 0}</strong> result(s) —{' '}
                      <strong>{runResult.summary?.inserted ?? 0}</strong> inserted,{' '}
                      <strong>{runResult.summary?.updated ?? 0}</strong> updated,{' '}
                      <strong>{runResult.summary?.errors ?? 0}</strong> error(s). Missing WSO metadata was backfilled and
                      static meet/athlete shards were enqueued automatically.
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
                  <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">
                    {runResult.analyzeOnly ? 'Sport80 Count' : 'Results Scraped'}
                  </div>
                  <div className="text-lg font-bold text-app-primary dark:text-white mt-0.5">{runResult.summary?.resultsScraped ?? '—'}</div>
                </div>
                {runResult.analyzeOnly || runResult.dryRun ? (
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50">
                    <div className="text-[10px] uppercase text-sky-800 dark:text-sky-300 font-semibold">
                      {runResult.analyzeOnly ? 'Incomplete Meets' : 'Would Import'}
                    </div>
                    <div className="text-lg font-bold text-sky-900 dark:text-sky-200 mt-0.5">
                      {runResult.summary?.dryRunActionsCount ?? 0}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/50">
                    <div className="text-[10px] uppercase text-emerald-800 dark:text-emerald-300 font-semibold">Inserted</div>
                    <div className="text-lg font-bold text-emerald-900 dark:text-emerald-200 mt-0.5">{runResult.summary?.inserted ?? '—'}</div>
                  </div>
                )}
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50">
                  <div className="text-[10px] uppercase text-sky-800 dark:text-sky-300 font-semibold">Updated</div>
                  <div className="text-lg font-bold text-sky-900 dark:text-sky-200 mt-0.5">{runResult.summary?.updated ?? '—'}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50">
                  <div className="text-[10px] uppercase text-amber-800 dark:text-amber-300 font-semibold">Staged for Review</div>
                  <div className="text-lg font-bold text-amber-900 dark:text-amber-200 mt-0.5">{runResult.summary?.stagedForReview ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/50">
                  <div className="text-[10px] uppercase text-rose-800 dark:text-rose-300 font-semibold">Row Errors</div>
                  <div className="text-lg font-bold text-rose-900 dark:text-rose-200 mt-0.5">{runResult.summary?.errors ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/50">
                  <div className="text-[10px] uppercase text-rose-800 dark:text-rose-300 font-semibold">Meets Failed</div>
                  <div className="text-lg font-bold text-rose-900 dark:text-rose-200 mt-0.5">{runResult.summary?.failed ?? 0}</div>
                </div>
              </div>

              {Array.isArray(runResult.summary?.meetIds) && runResult.summary.meetIds.length > 0 && (
                <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 text-xs text-app-secondary dark:text-slate-300">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-app-secondary dark:text-slate-400">Re-imported meet(s):</span>
                    {runResult.summary.meetIds.map((mId) => (
                      <Link
                        key={mId}
                        href={`/meet/${mId}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 border border-indigo-300 dark:border-indigo-700/50 text-indigo-800 dark:text-indigo-300 font-mono text-[11px] transition"
                      >
                        <span>/meet/{mId}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    ))}
                  </div>
                  {!runResult.dryRun && (
                    <span className="text-[11px] text-emerald-800 dark:text-emerald-300/90">
                      Meet &amp; athlete shard rebuilds enqueued automatically.
                    </span>
                  )}
                </div>
              )}

              {(runResult.summary?.stagedForReview ?? 0) > 0 && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 text-xs text-amber-900 dark:text-amber-200">
                  <span>
                    {runResult.summary?.stagedForReview} identity or membership conflict
                    {runResult.summary?.stagedForReview === 1 ? ' was' : 's were'} staged for manual review.
                  </span>
                  <Link
                    href="/admin/review"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 dark:bg-amber-600/80 hover:bg-amber-800 dark:hover:bg-amber-500 text-white font-semibold shrink-0 transition"
                  >
                    <span>Open Review Queue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Processed</div>
              <div className="text-lg font-bold text-app-primary dark:text-white mt-0.5">{runResult.summary?.processed ?? '—'}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/50">
              <div className="text-[10px] uppercase text-emerald-800 dark:text-emerald-300 font-semibold">Completed</div>
              <div className="text-lg font-bold text-emerald-900 dark:text-emerald-200 mt-0.5">{runResult.summary?.completed ?? '—'}</div>
            </div>
            <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">No Metadata</div>
              <div className="text-lg font-bold text-app-primary dark:text-slate-200 mt-0.5">
                {runResult.summary?.completedWithoutMetadata ?? '—'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/50">
              <div className="text-[10px] uppercase text-rose-800 dark:text-rose-300 font-semibold">Failed</div>
              <div className="text-lg font-bold text-rose-900 dark:text-rose-200 mt-0.5">{runResult.summary?.failed ?? '—'}</div>
            </div>
            <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Skipped</div>
              <div className="text-lg font-bold text-app-primary dark:text-slate-200 mt-0.5">{runResult.summary?.skipped ?? '—'}</div>
            </div>
            {runResult.dryRun && (
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50">
                <div className="text-[10px] uppercase text-sky-800 dark:text-sky-300 font-semibold">Previewed Writes</div>
                <div className="text-lg font-bold text-sky-900 dark:text-sky-200 mt-0.5">{runResult.summary?.dryRunActionsCount ?? 0}</div>
              </div>
            )}
          </div>

          {(runResult.summary?.groupsFound !== undefined ||
            runResult.summary?.autoMerged !== undefined ||
            runResult.summary?.stagedForReview !== undefined ||
            runResult.summary?.resultsReassigned !== undefined ||
            runResult.summary?.liftersDeleted !== undefined) && (
            <div className="space-y-3 pt-2 border-t border-app-primary dark:border-slate-800/80">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {runResult.summary?.groupsFound !== undefined && (
                  <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
                    <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Groups Found</div>
                    <div className="text-lg font-bold text-app-primary dark:text-white mt-0.5">{runResult.summary.groupsFound}</div>
                  </div>
                )}
                {runResult.summary?.autoMerged !== undefined && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/50">
                    <div className="text-[10px] uppercase text-emerald-800 dark:text-emerald-300 font-semibold">Auto-Merged</div>
                    <div className="text-lg font-bold text-emerald-900 dark:text-emerald-200 mt-0.5">{runResult.summary.autoMerged}</div>
                  </div>
                )}
                {runResult.summary?.stagedForReview !== undefined && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50">
                    <div className="text-[10px] uppercase text-amber-800 dark:text-amber-300 font-semibold">Staged for Review</div>
                    <div className="text-lg font-bold text-amber-900 dark:text-amber-200 mt-0.5">{runResult.summary.stagedForReview}</div>
                  </div>
                )}
                {runResult.summary?.resultsReassigned !== undefined && (
                  <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
                    <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Results Reassigned</div>
                    <div className="text-lg font-bold text-app-primary dark:text-slate-200 mt-0.5">{runResult.summary.resultsReassigned}</div>
                  </div>
                )}
                {runResult.summary?.liftersDeleted !== undefined && (
                  <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
                    <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Lifters Deleted</div>
                    <div className="text-lg font-bold text-app-primary dark:text-slate-200 mt-0.5">{runResult.summary.liftersDeleted}</div>
                  </div>
                )}
              </div>

              {(runResult.summary?.stagedForReview ?? 0) > 0 && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 text-xs text-amber-900 dark:text-amber-200">
                  <span>
                    {runResult.summary?.stagedForReview} divergent-name or membership-conflict collision
                    {runResult.summary?.stagedForReview === 1 ? ' was' : 's were'} staged for manual review.
                  </span>
                  <Link
                    href="/admin/review"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 dark:bg-amber-600/80 hover:bg-amber-800 dark:hover:bg-amber-500 text-white font-semibold shrink-0 transition"
                  >
                    <span>Open Review Queue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* Live Terminal Output */}
      {scraperMode !== 'audit' && (logs || isRunning) && (
        <div className="rounded-2xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 overflow-hidden shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between px-4 py-2.5 bg-app-secondary dark:bg-slate-900/90 border-b border-app-primary dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-app-secondary dark:text-slate-300">
              <Terminal className="w-3.5 h-3.5 text-indigo-800 dark:text-indigo-400" />
              <span>Scraper Output</span>
              {activeRun && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${getAdminScriptRunStatusBadgeClass(activeRun.status)}`}
                >
                  Run #{activeRun.id} • {activeRun.status}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleCopyLogs}
              disabled={!logs}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              {copiedLogs ? <Check className="w-3 h-3 text-emerald-800 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copiedLogs ? 'Copied' : 'Copy Logs'}</span>
            </button>
          </div>
          <pre
            ref={logContainerRef}
            onScroll={handleLogScroll}
            className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-200 p-4 text-[11px] leading-relaxed font-mono max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words"
          >
            {logs || <span className="text-app-tertiary dark:text-slate-400">{`Starting unified-scraper.js ${scraperMode === 'reimport' ? '--mode=reimport' : '--mode wso'}...\n`}</span>}
          </pre>
        </div>
      )}
    </div>
  );
}
