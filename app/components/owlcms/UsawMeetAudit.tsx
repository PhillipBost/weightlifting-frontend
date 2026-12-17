"use client";

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Play,
  Square,
  Terminal,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Copy,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Info,
  ArrowRight,
  Flag,
} from 'lucide-react';
import {
  pollAdminScriptRun,
  cancelAdminScriptRun,
  isCancellableAdminScriptRunStatus,
  getAdminScriptRunStatusBadgeClass,
  AdminScriptRunRecord,
} from '@/lib/admin/pollAdminScriptRun';

interface DuplicateOfResultRef {
  result_id?: number;
  lifter_id?: number;
  internal_id?: number | null;
  membership_number?: string | number | null;
}

interface ExtraInDbRow {
  result_id?: number;
  lifter_id?: number;
  internal_id?: number | null;
  membership_number?: string | number | null;
  lifter_name?: string;
  weight_class?: string;
  body_weight_kg?: number | string | null;
  best_snatch?: number | string | null;
  best_cj?: number | string | null;
  total?: number | string | null;
  age_category?: string | null;
  club_name?: string | null;
  date?: string | null;
  duplicate_of_result?: DuplicateOfResultRef | null;
  staged_ticket_id?: string | number | null;
}

interface MissingFromDbRow {
  lifter_name?: string;
  athlete_name?: string;
  name?: string;
  weight_class?: string;
  age_category?: string;
  division?: string;
  best_snatch?: number | string | null;
  snatch?: number | string | null;
  best_cj?: number | string | null;
  cj?: number | string | null;
  total?: number | string | null;
  club_name?: string | null;
  club?: string | null;
}

interface MeetDiffRow {
  meet_id: number;
  meet_name?: string;
  date?: string;
  sport80_id?: number | string;
  sport80_url?: string;
  db_count: number;
  sport80_count: number | null;
  delta: number | null;
  status:
    | 'MATCH'
    | 'MATCHED'
    | 'MISSING_IN_DB'
    | 'EXTRA_IN_DB'
    | 'BOTH_MISSING_AND_EXTRA'
    | 'SPORT80_DUPLICATES_ONLY'
    | 'SCORECARD_MISMATCH'
    | 'SCRAPE_ERROR'
    | string;
  error?: string;
  missing_from_db?: MissingFromDbRow[];
  extra_in_db?: ExtraInDbRow[];
  sport80_duplicate_rows?: any[];
  scorecard_mismatches?: any[];
}

interface MeetDiffSummary {
  version?: string;
  scope?: Record<string, any>;
  meetsScanned: number;
  matched: number;
  missingInDbCount: number;
  extraInDbCount: number;
  bothMissingAndExtraCount?: number;
  sport80DuplicatesOnlyCount?: number;
  stagedForReview?: number;
  stagedSkippedExisting?: number;
  scrapeErrors: number;
  durationMs?: number;
  meets?: MeetDiffRow[];
}

export function UsawMeetAudit() {
  const [scopeType, setScopeType] = useState<'meetIds' | 'year' | 'dateRange' | 'all'>('year');
  const [meetIds, setMeetIds] = useState<string>('');
  const [year, setYear] = useState<string>('2026');
  const [startDate, setStartDate] = useState<string>('2025-01-01');
  const [endDate, setEndDate] = useState<string>('2026-12-31');
  const [limit, setLimit] = useState<string>('100');
  const [offset, setOffset] = useState<string>('0');
  const [delay, setDelay] = useState<string>('500');
  const [countsOnly, setCountsOnly] = useState<boolean>(false);
  const [onlyMismatches, setOnlyMismatches] = useState<boolean>(true);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [activeRun, setActiveRun] = useState<AdminScriptRunRecord | null>(null);
  const [logs, setLogs] = useState<string>('');
  const [showLogs, setShowLogs] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cancelledMsg, setCancelledMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<MeetDiffSummary | null>(null);
  const [expandedMeets, setExpandedMeets] = useState<Record<number, boolean>>({});
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);
  const [stagingMeetId, setStagingMeetId] = useState<number | null>(null);
  const [stagedInfoByMeet, setStagedInfoByMeet] = useState<
    Record<number, { staged: number; existing: number; error?: string }>
  >({});

  const abortControllerRef = useRef<AbortController | null>(null);
  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef<boolean>(true);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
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
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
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
      // ignore
    }
  };

  const toggleExpandMeet = (meetId: number) => {
    setExpandedMeets((prev) => ({ ...prev, [meetId]: !prev[meetId] }));
  };

  const handleStageOrphansForMeet = async (meetId: number) => {
    if (isRunning || stagingMeetId !== null) return;
    setStagingMeetId(meetId);
    setStagedInfoByMeet((prev) => {
      const next = { ...prev };
      delete next[meetId];
      return next;
    });

    try {
      const res = await fetch('/api/admin/usaw-meet-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scopeType: 'meetIds',
          meetIds: String(meetId),
          delay,
          countsOnly: false,
          onlyMismatches: false,
          stageReview: true,
          stream: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.runId) {
        throw new Error(data.error || `Failed to enqueue orphan duplicate staging (HTTP ${res.status})`);
      }

      const finalRun = await pollAdminScriptRun({
        endpoint: '/api/admin/usaw-meet-audit',
        runId: Number(data.runId),
        initialRun: data.run,
        intervalMs: 2000,
      });

      if (finalRun.status === 'FAILED') {
        throw new Error(finalRun.error_message || `Staging job #${finalRun.id} failed.`);
      }
      if (finalRun.status === 'CANCELLED') {
        throw new Error(finalRun.error_message || `Staging job #${finalRun.id} was cancelled.`);
      }

      const stageSummary: MeetDiffSummary | null = (finalRun.summary_json as MeetDiffSummary) || null;
      const updatedMeet = Array.isArray(stageSummary?.meets)
        ? stageSummary!.meets.find((m) => Number(m.meet_id) === Number(meetId))
        : null;

      if (updatedMeet) {
        setSummary((prev) => {
          if (!prev || !Array.isArray(prev.meets)) return prev;
          return {
            ...prev,
            meets: prev.meets.map((m) => (Number(m.meet_id) === Number(meetId) ? { ...m, ...updatedMeet } : m)),
          };
        });
      }

      setStagedInfoByMeet((prev) => ({
        ...prev,
        [meetId]: {
          staged: stageSummary?.stagedForReview ?? 0,
          existing: stageSummary?.stagedSkippedExisting ?? 0,
        },
      }));
    } catch (err: any) {
      setStagedInfoByMeet((prev) => ({
        ...prev,
        [meetId]: {
          staged: 0,
          existing: 0,
          error: err?.message || 'Failed to stage orphan duplicates.',
        },
      }));
    } finally {
      setStagingMeetId(null);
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
    setShowLogs(true);
    setErrorMsg(null);
    setCancelledMsg(null);
    setSummary(null);
    setExpandedMeets({});

    try {
      const res = await fetch('/api/admin/usaw-meet-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          scopeType,
          meetIds,
          year,
          startDate,
          endDate,
          limit: scopeType === 'all' || scopeType === 'dateRange' ? limit : '',
          offset: scopeType === 'all' || scopeType === 'dateRange' ? offset : '',
          delay,
          countsOnly,
          onlyMismatches: scopeType === 'meetIds' ? false : onlyMismatches,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.runId) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      const commandHeader = data.command ? `Command: ${data.command}\n\n` : '';
      setActiveRun(data.run || null);
      setLogs(`${commandHeader}[Run #${data.runId} queued via PostgreSQL event channel. Waiting for worker daemon...]\n`);

      const finalRun = await pollAdminScriptRun({
        endpoint: '/api/admin/usaw-meet-audit',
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

      const finalSummary = (finalRun.summary_json as MeetDiffSummary) || null;
      if (finalSummary) {
        if (finalSummary.durationMs === undefined && finalRun.duration_ms != null) {
          finalSummary.durationMs = finalRun.duration_ms;
        }
        setSummary(finalSummary);
        const meetsArr: MeetDiffRow[] = Array.isArray(finalSummary.meets) ? finalSummary.meets : [];
        if (meetsArr.length === 1) {
          setExpandedMeets({ [meetsArr[0].meet_id]: true });
        }
      }

      if (finalRun.status === 'FAILED') {
        setErrorMsg(
          finalRun.error_message || `audit-meet-differentials.js exited with code ${finalRun.exit_code ?? 1}.`
        );
      } else if (finalRun.status === 'CANCELLED') {
        setCancelledMsg(finalRun.error_message || `Run #${finalRun.id} cancelled by admin.`);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'Failed to start Meet Differential Audit.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsCancelling(false);
      setIsRunning(false);
    }
  };

  const meetsList = Array.isArray(summary?.meets) ? summary.meets : [];

  return (
    <div className="space-y-6">
      {/* Strictly Read-Only Banner */}
      <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700/50 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-sky-800 dark:text-sky-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-sky-900 dark:text-sky-100">Strictly Read-Only Auditor</div>
          <p className="text-sky-900 dark:text-sky-200/85">
            Runs <code className="text-sky-900 dark:text-sky-100">scripts/production/audit-meet-differentials.js</code> to compare{' '}
            <code className="text-sky-900 dark:text-sky-100">public.usaw_meet_results</code> against live Sport80 meet pages. Never writes to
            PostgreSQL or static shards.
          </p>
        </div>
      </div>

      <form onSubmit={handleRun} className="space-y-5">
        {/* Scope Selector */}
        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-300">
            Audit Scope
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                { id: 'year', label: 'By Year', desc: '--year=2026' },
                { id: 'meetIds', label: 'Single / List Meet IDs', desc: '--meet-ids=7237' },
                { id: 'dateRange', label: 'Date Range', desc: '--start-date / --end-date' },
                { id: 'all', label: 'All Meets (Chunked)', desc: '--all --limit / --offset' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRunning}
                onClick={() => setScopeType(opt.id)}
                className={`text-left p-3 rounded-xl border transition cursor-pointer disabled:opacity-50 ${
                  scopeType === opt.id
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500/70 ring-1 ring-indigo-500/40'
                    : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold text-app-primary dark:text-white">{opt.label}</div>
                <div className="text-[10px] font-mono text-app-secondary dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            ))}
          </div>

          {/* Scope-Specific Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            {scopeType === 'meetIds' && (
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Database Meet IDs <code className="text-app-tertiary dark:text-slate-500">--meet-ids</code> <span className="text-rose-800 dark:text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={meetIds}
                  onChange={(e) => setMeetIds(e.target.value)}
                  placeholder="e.g. 7237 or 7237, 7483"
                  className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>
            )}

            {scopeType === 'year' && (
              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  Competition Year <code className="text-app-tertiary dark:text-slate-500">--year</code> <span className="text-rose-800 dark:text-rose-400">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={2012}
                  max={2035}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                />
              </div>
            )}

            {scopeType === 'dateRange' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                    Start Date <code className="text-app-tertiary dark:text-slate-500">--start-date</code>
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                    End Date <code className="text-app-tertiary dark:text-slate-500">--end-date</code>
                  </label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                  />
                </div>
              </>
            )}

            {(scopeType === 'all' || scopeType === 'dateRange') && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                    Batch Limit <code className="text-app-tertiary dark:text-slate-500">--limit</code>
                  </label>
                  <input
                    type="number"
                    min={1}
                    required={scopeType === 'all'}
                    value={limit}
                    onChange={(e) => setLimit(e.target.value)}
                    className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                    Batch Offset <code className="text-app-tertiary dark:text-slate-500">--offset</code>
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={offset}
                    onChange={(e) => setOffset(e.target.value)}
                    className="w-full h-[38px] px-3 rounded-lg bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
                  />
                </div>
              </>
            )}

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
          </div>
        </div>

        {/* Diff Depth & Filter Options */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setCountsOnly(false)}
            title="Scrapes Sport80 and produces full row-level missing_from_db and extra_in_db diffs."
            className={`text-left p-3 rounded-xl border transition cursor-pointer disabled:opacity-50 ${
              !countsOnly
                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500/70 ring-1 ring-sky-500/40'
                : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-app-primary dark:text-white">Full Row-Level Diff</span>
              <Info className="w-3.5 h-3.5 text-app-secondary dark:text-slate-400 shrink-0" />
            </div>
            <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
              Identifies exact missing and extra athlete rows per meet.
            </p>
          </button>

          <button
            type="button"
            disabled={isRunning}
            onClick={() => setCountsOnly(true)}
            title="Faster count-only comparison (--counts-only) without row-level diff details."
            className={`text-left p-3 rounded-xl border transition cursor-pointer disabled:opacity-50 ${
              countsOnly
                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500/70 ring-1 ring-sky-500/40'
                : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-app-primary dark:text-white">Counts Only (Fast)</span>
              <code className="text-[10px] text-app-secondary dark:text-slate-400">--counts-only</code>
            </div>
            <p className="text-[11px] text-app-secondary dark:text-slate-400 mt-1">
              Compares DB count vs. Sport80 count only for faster sweeps.
            </p>
          </button>

          <label
            className={`flex items-start gap-2.5 p-3 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white ${
              scopeType === 'meetIds' ? 'opacity-50 cursor-not-allowed' : 'hover:border-[color:var(--border-hover)] dark:hover:border-slate-700 cursor-pointer'
            }`}
            title="Include only meets with DB vs. Sport80 discrepancies or scrape errors (--only-mismatches)."
          >
            <input
              type="checkbox"
              disabled={scopeType === 'meetIds' || isRunning}
              checked={scopeType === 'meetIds' ? false : onlyMismatches}
              onChange={(e) => setOnlyMismatches(e.target.checked)}
              className="mt-0.5 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
            />
            <div>
              <div className="font-semibold">Only Mismatches</div>
              <div className="text-[11px] text-app-secondary dark:text-slate-400 mt-0.5">
                <code>--only-mismatches</code>
              </div>
            </div>
          </label>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={isRunning}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 text-white transition cursor-pointer disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>
              {isRunning
                ? activeRun?.status === 'CANCEL_REQUESTED'
                  ? `Cancelling (Run #${activeRun.id})...`
                  : activeRun?.status === 'QUEUED'
                    ? `Queued (Run #${activeRun.id})...`
                    : activeRun
                      ? `Running (Run #${activeRun.id})...`
                      : 'Enqueueing Audit...'
                : 'Run Meet Differential Audit'}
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

      {/* Cancelled Banner */}
      {cancelledMsg && (
        <div className="p-4 rounded-xl bg-app-secondary dark:bg-slate-900/70 border border-app-primary dark:border-slate-700 text-xs text-app-secondary dark:text-slate-300 flex items-center gap-2.5">
          <Square className="w-4 h-4 text-app-secondary dark:text-slate-400 shrink-0" />
          <span>{cancelledMsg}</span>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700/60 text-xs text-rose-900 dark:text-rose-200 flex items-center gap-2.5">
          <XCircle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Structured Results Summary & Table */}
      {summary && (
        <div className="space-y-4 pt-2 border-t border-app-primary dark:border-slate-800">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-app-primary dark:text-white">
              {summary.scrapeErrors > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
              )}
              <span>Audit Complete</span>
              {summary.version && (
                <span className="text-[10px] font-mono text-app-secondary dark:text-slate-400 font-normal">({summary.version})</span>
              )}
            </div>
            {summary.durationMs !== undefined && (
              <span className="text-xs text-app-secondary dark:text-slate-400">
                Duration: {(summary.durationMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Meets Scanned</div>
              <div className="text-lg font-bold text-app-primary dark:text-white mt-0.5">{summary.meetsScanned ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/50">
              <div className="text-[10px] uppercase text-emerald-800 dark:text-emerald-300 font-semibold">Matched</div>
              <div className="text-lg font-bold text-emerald-900 dark:text-emerald-200 mt-0.5">{summary.matched ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50">
              <div className="text-[10px] uppercase text-amber-800 dark:text-amber-300 font-semibold">Missing in DB</div>
              <div className="text-lg font-bold text-amber-900 dark:text-amber-200 mt-0.5">{summary.missingInDbCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800/50">
              <div className="text-[10px] uppercase text-rose-800 dark:text-rose-300 font-semibold">Extra in DB</div>
              <div className="text-lg font-bold text-rose-900 dark:text-rose-200 mt-0.5">{summary.extraInDbCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-300 dark:border-purple-800/50">
              <div className="text-[10px] uppercase text-purple-800 dark:text-purple-300 font-semibold">Both +/-</div>
              <div className="text-lg font-bold text-purple-900 dark:text-purple-200 mt-0.5">{summary.bothMissingAndExtraCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800/50">
              <div className="text-[10px] uppercase text-sky-800 dark:text-sky-300 font-semibold">Sport80 Dups</div>
              <div className="text-lg font-bold text-sky-900 dark:text-sky-200 mt-0.5">{summary.sport80DuplicatesOnlyCount ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-[10px] uppercase text-app-secondary dark:text-slate-400 font-semibold">Scrape Errors</div>
              <div className="text-lg font-bold text-app-primary dark:text-slate-200 mt-0.5">{summary.scrapeErrors ?? 0}</div>
            </div>
          </div>

          {/* Results Table */}
          {meetsList.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-800/40 text-xs text-emerald-900 dark:text-emerald-200">
              No discrepancies found in the scanned scope.
            </div>
          ) : (
            <div className="rounded-xl border border-app-primary dark:border-slate-800 overflow-x-auto bg-app-primary dark:bg-slate-950/60">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-app-primary dark:border-slate-800 bg-app-secondary dark:bg-slate-900/80 text-[10px] uppercase tracking-wider text-app-secondary dark:text-slate-400">
                    <th className="py-2.5 px-3 w-8"></th>
                    <th className="py-2.5 px-3">Meet</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">DB Count</th>
                    <th className="py-2.5 px-3 text-right">Sport80 Count</th>
                    <th className="py-2.5 px-3 text-center">Delta / Status</th>
                    <th className="py-2.5 px-3 text-right">Follow-Up</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-slate-800/80">
                  {meetsList.map((m) => {
                    const missingRows = Array.isArray(m.missing_from_db) ? m.missing_from_db : [];
                    const extraRows = Array.isArray(m.extra_in_db) ? m.extra_in_db : [];
                    const dupRows = Array.isArray(m.sport80_duplicate_rows) ? m.sport80_duplicate_rows : [];
                    const mismatchRows = Array.isArray(m.scorecard_mismatches) ? m.scorecard_mismatches : [];
                    const hasDetail =
                      missingRows.length > 0 ||
                      extraRows.length > 0 ||
                      dupRows.length > 0 ||
                      mismatchRows.length > 0 ||
                      Boolean(m.error);
                    const isExpanded = Boolean(expandedMeets[m.meet_id]);
                    const isMatchStatus = m.status === 'MATCH' || m.status === 'MATCHED';
                    const canReimport =
                      m.status === 'MISSING_IN_DB' ||
                      m.status === 'BOTH_MISSING_AND_EXTRA' ||
                      m.status === 'SCORECARD_MISMATCH';
                    const hasExtraReview =
                      m.status === 'EXTRA_IN_DB' ||
                      m.status === 'BOTH_MISSING_AND_EXTRA' ||
                      m.status === 'SPORT80_DUPLICATES_ONLY';
                    const stageableOrphanCount = extraRows.filter(
                      (r) => r.duplicate_of_result && r.lifter_id && r.lifter_id !== r.duplicate_of_result.lifter_id
                    ).length;
                    const stagedInfo = stagedInfoByMeet[m.meet_id];
                    const isStagingThis = stagingMeetId === m.meet_id;
                    const deltaLabel =
                      m.status === 'SCRAPE_ERROR'
                        ? 'SCRAPE_ERROR'
                        : isMatchStatus
                          ? '0 (Match)'
                          : m.delta != null
                            ? `${m.delta > 0 ? '+' : ''}${m.delta} (${m.status})`
                            : m.status;

                    return (
                      <React.Fragment key={m.meet_id}>
                        <tr className="hover:bg-app-surface dark:hover:bg-white/[0.02] transition">
                          <td className="py-2.5 px-3">
                            {hasDetail && (
                              <button
                                type="button"
                                onClick={() => toggleExpandMeet(m.meet_id)}
                                className="p-1 rounded hover:bg-app-surface dark:hover:bg-slate-800 text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-white cursor-pointer"
                                title={isExpanded ? 'Collapse row details' : 'Expand row details'}
                              >
                                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-app-primary dark:text-white">
                              <Link href={`/meet/${m.meet_id}`} target="_blank" className="hover:text-indigo-900 dark:hover:text-indigo-400 hover:underline">
                                {m.meet_name || `Meet #${m.meet_id}`}
                              </Link>
                            </div>
                            <div className="text-[10px] font-mono text-app-secondary dark:text-slate-400 flex items-center gap-2 mt-0.5">
                              <span>meet_id #{m.meet_id}</span>
                              {m.sport80_url && (
                                <a
                                  href={m.sport80_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-800 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5"
                                >
                                  <span>Sport80</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-app-secondary dark:text-slate-300 whitespace-nowrap">{m.date || '—'}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-app-primary dark:text-slate-200">{m.db_count}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-app-primary dark:text-slate-200">
                            {m.sport80_count ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                m.status === 'MISSING_IN_DB' || m.status === 'SCORECARD_MISMATCH'
                                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40'
                                  : m.status === 'EXTRA_IN_DB'
                                    ? 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/40'
                                    : m.status === 'BOTH_MISSING_AND_EXTRA'
                                      ? 'bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/40'
                                      : m.status === 'SPORT80_DUPLICATES_ONLY'
                                        ? 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/40'
                                        : m.status === 'SCRAPE_ERROR'
                                          ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 border-rose-600/50'
                                          : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/40'
                              }`}
                            >
                              {deltaLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                              {canReimport && (
                                <Link
                                  href={`/admin/importers?tab=usaw&mode=reimport&meetIds=${m.meet_id}`}
                                  target="_blank"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white transition"
                                  title={`Open Re-Import Meets in a new tab pre-filled for meet_id ${m.meet_id}`}
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Re-Import</span>
                                </Link>
                              )}
                              {stageableOrphanCount > 0 && !stagedInfo && (
                                <button
                                  type="button"
                                  disabled={isRunning || stagingMeetId !== null}
                                  onClick={() => handleStageOrphansForMeet(m.meet_id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white transition cursor-pointer disabled:opacity-50"
                                  title={`Stage ${stageableOrphanCount} orphan duplicate(s) for review in public.admin_review_queue (--stage-review)`}
                                >
                                  {isStagingThis ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Flag className="w-3 h-3" />
                                  )}
                                  <span>
                                    {isStagingThis
                                      ? 'Staging...'
                                      : `Stage ${stageableOrphanCount} Orphan${stageableOrphanCount === 1 ? '' : 's'} for Review`}
                                  </span>
                                </button>
                              )}
                              {stagedInfo && !stagedInfo.error && (
                                <Link
                                  href="/admin/review"
                                  target="_blank"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-700 dark:bg-emerald-600/90 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition"
                                  title="Open Athlete Identity Review Queue (duplicate_profile) in a new tab"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>
                                    {stagedInfo.staged > 0
                                      ? `Staged ${stagedInfo.staged} → Review Queue`
                                      : `Already Pending (${stagedInfo.existing}) → Review Queue`}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </Link>
                              )}
                              {stagedInfo?.error && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/70 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-700/60"
                                  title={stagedInfo.error}
                                >
                                  <AlertTriangle className="w-3 h-3 text-rose-800 dark:text-rose-400" />
                                  <span>Stage Failed</span>
                                </span>
                              )}
                              {hasExtraReview && m.sport80_url && (
                                <a
                                  href={m.sport80_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-sky-800 dark:text-sky-300 border border-app-primary dark:border-slate-700 transition"
                                >
                                  <span>Verify Sport80</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>

                        {isExpanded && hasDetail && (
                          <tr className="bg-app-secondary dark:bg-slate-900/50">
                            <td colSpan={7} className="p-4 space-y-3">
                              {m.error && (
                                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700/50 text-[11px] text-rose-900 dark:text-rose-200">
                                  <strong>Scrape Error:</strong> {m.error}
                                </div>
                              )}

                              {missingRows.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                    Missing from Database ({missingRows.length} row{missingRows.length === 1 ? '' : 's'} on Sport80)
                                  </div>
                                  <div className="rounded-lg border border-amber-300 dark:border-amber-800/40 bg-app-secondary dark:bg-black/30 overflow-x-auto">
                                    <table className="w-full text-left text-[11px]">
                                      <thead>
                                        <tr className="border-b border-app-primary dark:border-white/10 text-[10px] uppercase text-app-secondary dark:text-slate-400">
                                          <th className="py-1.5 px-2.5">Athlete</th>
                                          <th className="py-1.5 px-2.5">Class</th>
                                          <th className="py-1.5 px-2.5">Snatch</th>
                                          <th className="py-1.5 px-2.5">C&amp;J</th>
                                          <th className="py-1.5 px-2.5">Total</th>
                                          <th className="py-1.5 px-2.5">Club</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-white/5 font-mono">
                                        {missingRows.map((r, idx) => (
                                          <tr key={idx}>
                                            <td className="py-1.5 px-2.5 font-sans text-app-primary dark:text-white">
                                              {r.lifter_name || r.athlete_name || r.name || '—'}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.weight_class || '—'}</td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.best_snatch ?? r.snatch ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.best_cj ?? r.cj ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 text-amber-900 dark:text-amber-200 font-semibold">{r.total ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 font-sans text-app-secondary dark:text-slate-400">{r.club_name || r.club || '—'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {extraRows.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-rose-800 dark:text-rose-300">
                                    Extra in Database ({extraRows.length} row{extraRows.length === 1 ? '' : 's'} not matched on Sport80 — review before deleting)
                                  </div>
                                  <div className="rounded-lg border border-rose-300 dark:border-rose-800/40 bg-app-secondary dark:bg-black/30 overflow-x-auto">
                                    <table className="w-full text-left text-[11px]">
                                      <thead>
                                        <tr className="border-b border-app-primary dark:border-white/10 text-[10px] uppercase text-app-secondary dark:text-slate-400">
                                          <th className="py-1.5 px-2.5">result_id</th>
                                          <th className="py-1.5 px-2.5">lifter_id / IDs</th>
                                          <th className="py-1.5 px-2.5">Athlete</th>
                                          <th className="py-1.5 px-2.5">Class</th>
                                          <th className="py-1.5 px-2.5">Snatch</th>
                                          <th className="py-1.5 px-2.5">C&amp;J</th>
                                          <th className="py-1.5 px-2.5">Total</th>
                                          <th className="py-1.5 px-2.5">Classification</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-white/5 font-mono">
                                        {extraRows.map((r, idx) => (
                                          <tr key={r.result_id ?? idx}>
                                            <td className="py-1.5 px-2.5 text-rose-800 dark:text-rose-300">#{r.result_id ?? '—'}</td>
                                            <td className="py-1.5 px-2.5">
                                              <div className="flex flex-col">
                                                {r.lifter_id ? (
                                                  <Link
                                                    href={`/athlete/u-${r.lifter_id}`}
                                                    target="_blank"
                                                    className="text-indigo-800 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                                                  >
                                                    <span>Lifter #{r.lifter_id}</span>
                                                    <ExternalLink className="w-2.5 h-2.5" />
                                                  </Link>
                                                ) : (
                                                  '—'
                                                )}
                                                <span className="text-[10px] text-app-secondary dark:text-slate-400">
                                                  {r.membership_number ? `Mem #${r.membership_number}` : 'No Mem #'}
                                                  {r.internal_id ? ` • S80 #${r.internal_id}` : ' • No S80 ID'}
                                                </span>
                                              </div>
                                            </td>
                                            <td className="py-1.5 px-2.5 font-sans text-app-primary dark:text-white">{r.lifter_name || '—'}</td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.weight_class || '—'}</td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.best_snatch ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 text-app-secondary dark:text-slate-300">{r.best_cj ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 text-rose-900 dark:text-rose-200 font-semibold">{r.total ?? '—'}</td>
                                            <td className="py-1.5 px-2.5 font-sans">
                                              {r.duplicate_of_result ? (
                                                <div className="inline-flex flex-col gap-0.5 px-2 py-1 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] text-amber-900 dark:text-amber-200">
                                                  <span className="font-semibold">
                                                    Orphan Duplicate of Result #{r.duplicate_of_result.result_id}
                                                  </span>
                                                  <span className="font-mono text-amber-800 dark:text-amber-300/90 flex items-center gap-1 flex-wrap">
                                                    {r.duplicate_of_result.lifter_id ? (
                                                      <Link
                                                        href={`/athlete/u-${r.duplicate_of_result.lifter_id}`}
                                                        target="_blank"
                                                        className="underline hover:text-app-primary dark:hover:text-white inline-flex items-center gap-0.5"
                                                      >
                                                        <span>Lifter #{r.duplicate_of_result.lifter_id}</span>
                                                        <ExternalLink className="w-2.5 h-2.5" />
                                                      </Link>
                                                    ) : null}
                                                    {r.duplicate_of_result.internal_id ? ` • S80 #${r.duplicate_of_result.internal_id}` : ''}
                                                    {r.duplicate_of_result.membership_number ? ` • Mem #${r.duplicate_of_result.membership_number}` : ''}
                                                  </span>
                                                  {r.staged_ticket_id && (
                                                    <span className="text-emerald-800 dark:text-emerald-300 font-semibold pt-0.5">
                                                      ✓ Review Ticket #{r.staged_ticket_id}
                                                    </span>
                                                  )}
                                                </div>
                                              ) : (
                                                <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-900 dark:text-rose-200">
                                                  Unmatched on Sport80
                                                </span>
                                              )}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {mismatchRows.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                    Scorecard Mismatches ({mismatchRows.length})
                                  </div>
                                  <div className="rounded-lg border border-amber-300 dark:border-amber-800/40 bg-app-secondary dark:bg-black/30 p-2.5 space-y-1 text-[11px] font-mono text-amber-900 dark:text-amber-200">
                                    {mismatchRows.map((sm, idx) => (
                                      <div key={idx} className="truncate" title={JSON.stringify(sm)}>
                                        • {typeof sm === 'string' ? sm : JSON.stringify(sm)}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {dupRows.length > 0 && (
                                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/40 text-[11px] text-amber-900 dark:text-amber-200">
                                  <strong>Sport80 Duplicate Rows Detected ({dupRows.length}):</strong>{' '}
                                  <span className="font-mono text-[10px]">{JSON.stringify(dupRows)}</span>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Live Terminal Output */}
      {(logs || isRunning) && (
        <div className="rounded-2xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 overflow-hidden shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between px-4 py-2.5 bg-app-secondary dark:bg-slate-900/90 border-b border-app-primary dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowLogs((prev) => !prev)}
              className="flex items-center gap-2 text-xs font-semibold text-app-secondary dark:text-slate-300 hover:text-app-primary dark:hover:text-white cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-800 dark:text-sky-400" />
              <span>Auditor Output</span>
              {activeRun && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${getAdminScriptRunStatusBadgeClass(activeRun.status)}`}
                >
                  Run #{activeRun.id} • {activeRun.status}
                </span>
              )}
              {showLogs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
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
          {showLogs && (
            <pre
              ref={logContainerRef}
              onScroll={handleLogScroll}
              className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-200 p-4 text-[11px] leading-relaxed font-mono max-h-[360px] overflow-y-auto whitespace-pre-wrap break-words"
            >
              {logs || <span className="text-app-tertiary dark:text-slate-400">{'Starting audit-meet-differentials.js...\n'}</span>}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
