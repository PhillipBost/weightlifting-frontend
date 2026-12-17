"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  Play,
  Square,
  Repeat,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Terminal,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Trash2,
  X
} from 'lucide-react';
import { HistoricalBackfillDialog } from './HistoricalBackfillDialog';

interface DrainRunRecord {
  id: number;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  duration_ms?: number | null;
  triggered_by?: string | null;
  status: 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED';
  exit_code?: number | null;
  dry_run: boolean;
  re_evaluate: boolean;
  batch_limit: number;
  source_federation?: string | null;
  target_federation?: string | null;
  evaluations_processed: number;
  matched_count: number;
  review_needed_count: number;
  isolated_count: number;
  orphans_pruned?: number;
  summary_json?: DrainSummary | null;
  error_message?: string | null;
  console_logs?: string | null;
}

function getStatusBadgeClasses(status: DrainRunRecord['status']): string {
  if (status === 'SUCCESS') {
    return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
  }
  if (status === 'FAILED') {
    return 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30';
  }
  if (status === 'QUEUED') {
    return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
  }
  return 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30';
}

function buildSummaryFromRun(run: DrainRunRecord): DrainSummary {
  const s = run.summary_json;
  return {
    evaluationsProcessed: s?.evaluationsProcessed ?? run.evaluations_processed ?? 0,
    matchedCount: s?.matchedCount ?? run.matched_count ?? 0,
    reviewNeededCount: s?.reviewNeededCount ?? run.review_needed_count ?? 0,
    isolatedCount: s?.isolatedCount ?? run.isolated_count ?? 0,
    orphansPruned: s?.orphansPruned ?? run.orphans_pruned ?? 0,
    isDryRun: s?.isDryRun ?? run.dry_run ?? false,
    isReEvaluate: s?.isReEvaluate ?? run.re_evaluate ?? false,
    executionTimeMs: s?.executionTimeMs ?? run.duration_ms ?? 0,
  };
}

function formatEasternDateTime(iso?: string | null): string {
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

function formatDuration(ms?: number | null): string {
  if (ms == null || isNaN(ms)) return '—';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

interface TargetFederationSummary {
  federationId: string;
  shortCode: string;
  canonicalName: string;
  pendingCount: number;
  reviewNeededCount: number;
  matchedCount?: number;
}

interface QueueStatusData {
  totalPending: number;
  totalReviewNeeded: number;
  totalMatched: number;
  totalIsolated: number;
  byTargetFederation: TargetFederationSummary[];
}

interface DrainSummary {
  evaluationsProcessed: number;
  matchedCount: number;
  reviewNeededCount: number;
  isolatedCount: number;
  orphansPruned?: number;
  isDryRun: boolean;
  isReEvaluate?: boolean;
  executionTimeMs: number;
}

interface PipelineHealthOverviewProps {
  onQueueChanged?: () => void;
}

export function PipelineHealthOverview({ onQueueChanged }: PipelineHealthOverviewProps) {
  const [statusData, setStatusData] = useState<QueueStatusData | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);

  // Worker Drain Controls
  const [batchLimit, setBatchLimit] = useState<number>(100);
  const [sourceFed, setSourceFed] = useState<string>('ALL');
  const [targetFed, setTargetFed] = useState<string>('ALL');
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [reEvaluate, setReEvaluate] = useState<boolean>(false);

  const [isDraining, setIsDraining] = useState<boolean>(false);
  const [isAutoLooping, setIsAutoLooping] = useState<boolean>(false);
  const [loopStopRequested, setLoopStopRequested] = useState<boolean>(false);
  const [loopProgress, setLoopProgress] = useState<{
    batchesCompleted: number;
    processed: number;
    matched: number;
    reviewNeeded: number;
    isolated: number;
    orphansPruned: number;
  } | null>(null);
  const stopLoopRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const [activeDrainRun, setActiveDrainRun] = useState<DrainRunRecord | null>(null);
  const [drainResult, setDrainResult] = useState<{
    summary: DrainSummary;
    logs: string;
  } | null>(null);
  const [drainError, setDrainError] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState<boolean>(false);
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);
  const [drainRuns, setDrainRuns] = useState<DrainRunRecord[]>([]);
  const [loadingRuns, setLoadingRuns] = useState<boolean>(false);
  const [selectedRunIds, setSelectedRunIds] = useState<Set<number>>(new Set());
  const [deletingRuns, setDeletingRuns] = useState<boolean>(false);
  const [activeLogRun, setActiveLogRun] = useState<DrainRunRecord | null>(null);
  const [loadingLogDetail, setLoadingLogDetail] = useState<boolean>(false);
  const [copiedModalLog, setCopiedModalLog] = useState<boolean>(false);

  const fetchDrainRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const res = await fetch('/api/admin/pipeline/drain');
      const data = await res.json();
      if (data.success) {
        setDrainRuns(data.runs || []);
      }
    } catch {
      // ignore background history errors
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  const handleOpenRunLog = async (run: DrainRunRecord) => {
    setActiveLogRun(run);
    setLoadingLogDetail(true);
    setCopiedModalLog(false);
    try {
      const res = await fetch(`/api/admin/pipeline/drain?runId=${run.id}`);
      const data = await res.json();
      if (data.success && data.run) {
        setActiveLogRun(data.run);
      }
    } catch {
      // keep summary row if detail fetch fails
    } finally {
      setLoadingLogDetail(false);
    }
  };

  const handleDeleteSelectedRuns = async () => {
    if (selectedRunIds.size === 0 || deletingRuns) return;
    setDeletingRuns(true);
    try {
      const res = await fetch('/api/admin/pipeline/drain', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: Array.from(selectedRunIds) }),
      });
      const data = await res.json();
      if (data.success) {
        setSelectedRunIds(new Set());
        await fetchDrainRuns();
      }
    } finally {
      setDeletingRuns(false);
    }
  };

  const handleCopyModalLog = async () => {
    if (!activeLogRun?.console_logs) return;
    try {
      await navigator.clipboard.writeText(activeLogRun.console_logs);
      setCopiedModalLog(true);
      setTimeout(() => setCopiedModalLog(false), 2000);
    } catch {
      // ignore
    }
  };

  const fetchQueueStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/admin/pipeline/queue-status');
      const data = await res.json();
      if (data.success) {
        setStatusData(data);
      }
    } catch {
      // Ignore background status error
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchQueueStatus();
    fetchDrainRuns();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchQueueStatus, fetchDrainRuns]);

  const activeLogRunId = activeLogRun?.id ?? null;
  const activeLogRunStatus = activeLogRun?.status ?? null;

  useEffect(() => {
    if (!activeLogRunId || (activeLogRunStatus !== 'QUEUED' && activeLogRunStatus !== 'RUNNING')) {
      return;
    }

    let cancelled = false;
    const pollModalLog = async () => {
      try {
        const res = await fetch(`/api/admin/pipeline/drain?runId=${activeLogRunId}`);
        const data = await res.json();
        if (!cancelled && data.success && data.run) {
          setActiveLogRun(data.run);
          if (data.run.status === 'SUCCESS' || data.run.status === 'FAILED') {
            fetchDrainRuns();
            fetchQueueStatus();
          }
        }
      } catch {
        // ignore transient poll errors
      }
    };

    const intervalId = setInterval(pollModalLog, 2000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [activeLogRunId, activeLogRunStatus, fetchDrainRuns, fetchQueueStatus]);

  const executeSingleDrain = async () => {
    const res = await fetch('/api/admin/pipeline/drain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batchLimit,
        dryRun,
        sourceFederation: sourceFed,
        targetFederation: targetFed,
        reEvaluate
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success || !data.runId) {
      throw new Error(data.error || 'Failed to enqueue evaluator worker run');
    }

    const runId = Number(data.runId);
    if (isMountedRef.current && data.run) {
      setActiveDrainRun(data.run);
    }
    fetchDrainRuns();

    const pollDeadline = Date.now() + 15 * 60 * 1000;
    let latestRun: DrainRunRecord | null = data.run || null;

    while (isMountedRef.current) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (!isMountedRef.current) {
        return buildSummaryFromRun(latestRun || data.run);
      }

      if (Date.now() > pollDeadline) {
        setActiveDrainRun(null);
        throw new Error(`Timed out waiting for Drain Run #${runId} to finish. Check Drain Run History for status.`);
      }

      try {
        const pollRes = await fetch(`/api/admin/pipeline/drain?runId=${runId}`);
        const pollData = await pollRes.json();
        if (pollRes.ok && pollData.success && pollData.run) {
          latestRun = pollData.run as DrainRunRecord;
          if (isMountedRef.current) {
            setActiveDrainRun(latestRun);
          }

          if (latestRun.status === 'SUCCESS' || latestRun.status === 'FAILED') {
            const summary = buildSummaryFromRun(latestRun);
            if (isMountedRef.current) {
              setDrainResult({
                summary,
                logs: latestRun.console_logs || latestRun.error_message || ''
              });
              setActiveDrainRun(null);
            }
            await Promise.all([fetchQueueStatus(), fetchDrainRuns()]);
            if (onQueueChanged) onQueueChanged();

            if (latestRun.status === 'FAILED') {
              throw new Error(latestRun.error_message || `Evaluator worker run #${runId} failed`);
            }
            return summary;
          }
        }
      } catch (pollErr: any) {
        if (latestRun?.status === 'FAILED') {
          throw pollErr;
        }
        // Keep polling through transient network glitches
      }
    }

    return buildSummaryFromRun(latestRun || data.run);
  };

  const handleDrainBatch = async () => {
    setIsDraining(true);
    setDrainError(null);
    setLoopProgress(null);
    try {
      await executeSingleDrain();
    } catch (err: any) {
      if (isMountedRef.current) {
        setActiveDrainRun(null);
        setDrainError(err?.message || 'Failed to drain queue');
      }
      fetchDrainRuns();
    } finally {
      if (isMountedRef.current) {
        setIsDraining(false);
      }
    }
  };

  const handleDrainAllLoop = async () => {
    if (dryRun || reEvaluate || isDraining) return;
    stopLoopRef.current = false;
    setLoopStopRequested(false);
    setIsDraining(true);
    setIsAutoLooping(true);
    setDrainError(null);
    const cumulative = { batchesCompleted: 0, processed: 0, matched: 0, reviewNeeded: 0, isolated: 0, orphansPruned: 0 };
    setLoopProgress({ ...cumulative });

    try {
      while (!stopLoopRef.current && isMountedRef.current) {
        const summary = await executeSingleDrain();
        if (!isMountedRef.current) break;
        cumulative.batchesCompleted += 1;
        cumulative.processed += summary.evaluationsProcessed || 0;
        cumulative.matched += summary.matchedCount || 0;
        cumulative.reviewNeeded += summary.reviewNeededCount || 0;
        cumulative.isolated += summary.isolatedCount || 0;
        cumulative.orphansPruned += summary.orphansPruned || 0;
        setLoopProgress({ ...cumulative });

        if (!summary.evaluationsProcessed || summary.evaluationsProcessed < batchLimit) {
          break;
        }
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setActiveDrainRun(null);
        setDrainError(err?.message || 'Auto-loop drain stopped due to an error');
      }
      fetchDrainRuns();
    } finally {
      if (isMountedRef.current) {
        setIsAutoLooping(false);
        setIsDraining(false);
        setLoopStopRequested(false);
      }
    }
  };

  const handleStopLoop = () => {
    stopLoopRef.current = true;
    setLoopStopRequested(true);
  };

  const handleCopyLogs = async () => {
    if (!drainResult?.logs) return;
    try {
      await navigator.clipboard.writeText(drainResult.logs);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <div className="space-y-5">
      <HistoricalBackfillDialog
        inline
        isOpen
        onClose={() => {}}
        onEnqueued={() => {
          fetchQueueStatus();
          if (onQueueChanged) onQueueChanged();
        }}
      />

      <div className="card-primary p-5 space-y-4 border-l-2 border-l-indigo-500">
        {/* Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-app-primary flex items-center gap-2 flex-wrap">
              <span>Step 2: Drain the Queue</span>
              <code className="text-[11px] font-mono px-2 py-0.5 rounded bg-app-tertiary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 text-indigo-800 dark:text-indigo-400">
                v3.0-strict-physics-symmetrical
              </code>
            </h4>
            <p className="text-xs text-app-secondary mt-1">
              Evaluates queued athletes against the target federation using a 4-stage strict pipeline: (1) manual whitelists, (2) shared-meet 6-attempt scorecard physics for mapped IWF ↔ USAW meets (rescuing bad birth years and surname changes), (3) exact (gender, birth_year) cohort matching with name inversions, extra/missing middle names, 1–2 character typos, and all historical totals, and (4) a ±2 year and missing birth-year fallback for exact same-gender names.
            </p>
            <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-1">
              Nothing runs on a schedule. Click <strong>Drain Batch</strong> below to process waiting athletes: auto-links only unambiguous exact matches or verified shared-meet scorecards, and routes middle-name differences, typos, bad/missing birth years, and multi-candidate ties to the{' '}
              <Link href="/admin/review" className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 underline">
                Data Quality &amp; Review Suite (Cross-Federation Athlete Linking)
              </Link>
              .
            </p>
          </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchQueueStatus}
            disabled={loadingStatus}
            className="p-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-app-primary transition disabled:opacity-50 cursor-pointer"
            title="Refresh Queue Status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Core Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-1">
          <div className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted uppercase tracking-wider">
            Waiting to Be Checked
          </div>
          <div className="text-2xl font-bold text-sky-800 dark:text-sky-400">
            {statusData ? statusData.totalPending.toLocaleString() : '—'}
          </div>
          <div className="text-[10px] text-app-tertiary dark:text-app-muted">
            Athletes queued for matching
          </div>
        </div>

        <div className="p-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-1">
          <div className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted uppercase tracking-wider">
            Needs Human Review (60–79%)
          </div>
          <div className="text-2xl font-bold text-amber-800 dark:text-amber-400">
            {statusData ? statusData.totalReviewNeeded.toLocaleString() : '—'}
          </div>
          <div className="text-[10px] text-app-tertiary dark:text-app-muted">
            Uncertain matches awaiting your decision
          </div>
        </div>

        <div className="p-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-1">
          <div className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted uppercase tracking-wider">
            Auto-Linked (80%+)
          </div>
          <div className="text-2xl font-bold text-emerald-800 dark:text-emerald-400">
            {statusData ? statusData.totalMatched.toLocaleString() : '—'}
          </div>
          <div className="text-[10px] text-app-tertiary dark:text-app-muted">
            High-confidence cross-federation links
          </div>
        </div>

        <div className="p-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-1">
          <div className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted uppercase tracking-wider">
            No Match Found (&lt;60%)
          </div>
          <div className="text-2xl font-bold text-app-primary">
            {statusData ? statusData.totalIsolated.toLocaleString() : '—'}
          </div>
          <div className="text-[10px] text-app-tertiary dark:text-app-muted">
            Checked with no peer match found
          </div>
        </div>
      </div>

      {/* Per-Target Governing Body Breakdown */}
      {statusData && statusData.byTargetFederation.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {statusData.byTargetFederation.map((fed) => (
            <div
              key={fed.federationId}
              className="p-2.5 px-3 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 flex items-center justify-between gap-2"
            >
              <div>
                <span className="font-bold text-app-primary block">{fed.canonicalName} ({fed.shortCode})</span>
                <span className="text-[10px] text-app-tertiary dark:text-app-muted">Target Evaluation Pool</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-500/30">
                  {fed.pendingCount.toLocaleString()} Pending
                </span>
                {fed.reviewNeededCount > 0 && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                    {fed.reviewNeededCount.toLocaleString()} Review
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Queue Drain Controls Bar */}
      <div className="p-3.5 rounded-xl bg-app-tertiary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted">Batch Size:</label>
            <select
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value))}
              className="px-2.5 py-1 rounded-lg bg-app-secondary border border-app-primary text-app-primary text-xs focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
            >
              {[25, 50, 100, 250, 500, 1000, 2500, 5000].map((sz) => (
                <option key={sz} value={sz}>
                  {sz.toLocaleString()} Tasks
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted">Source:</label>
            <select
              value={sourceFed}
              onChange={(e) => setSourceFed(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-app-secondary border border-app-primary text-app-primary text-xs focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
            >
              <option value="ALL">All Federations</option>
              <option value="IWF">IWF</option>
              <option value="USAW">USAW</option>
              <option value="OWLCMS">OWLCMS</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted">Target:</label>
            <select
              value={targetFed}
              onChange={(e) => setTargetFed(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-app-secondary border border-app-primary text-app-primary text-xs focus:outline-none focus:border-indigo-700 dark:focus:border-indigo-500"
            >
              <option value="ALL">All Federations</option>
              <option value="USAW">USAW</option>
              <option value="IWF">IWF</option>
              <option value="OWLCMS">OWLCMS</option>
            </select>
          </div>

          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="rounded border-app-primary bg-app-secondary text-amber-800 dark:text-amber-500 focus:ring-0"
            />
            <span className="text-app-secondary font-medium">Dry-Run Simulation</span>
          </label>

          <label
            className="flex items-center gap-1.5 cursor-pointer select-none"
            title="Re-evaluate VETTED_ISOLATED and REVIEW_NEEDED records (skipping previously rejected candidate pairings pairwise)"
          >
            <input
              type="checkbox"
              checked={reEvaluate}
              onChange={(e) => setReEvaluate(e.target.checked)}
              className="rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-500 focus:ring-0"
            />
            <span className="text-app-secondary font-medium">Include Re-Evaluation</span>
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start lg:self-auto">
          <button
            type="button"
            onClick={handleDrainBatch}
            disabled={isDraining}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 cursor-pointer ${
              dryRun
                ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500'
                : 'bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500'
            }`}
          >
            {isDraining && !isAutoLooping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>
              {isDraining && !isAutoLooping
                ? activeDrainRun?.status === 'QUEUED'
                  ? 'Queued for Worker...'
                  : 'Worker Running...'
                : dryRun
                  ? `Simulate Drain (${batchLimit})`
                  : `Drain Batch (${batchLimit})`}
            </span>
          </button>

          {isAutoLooping ? (
            <button
              type="button"
              onClick={handleStopLoop}
              disabled={loopStopRequested}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-700 dark:bg-rose-600 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-60 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{loopStopRequested ? 'Stopping After Current Batch...' : 'Stop Loop'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDrainAllLoop}
              disabled={isDraining || dryRun || reEvaluate}
              title={
                dryRun || reEvaluate
                  ? 'Drain All (Auto-Loop) is only available for live PENDING drains (uncheck Dry-Run and Include Re-Evaluation)'
                  : `Automatically run ${batchLimit}-task batches back-to-back until Waiting to Be Checked reaches 0`
              }
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-40 cursor-pointer"
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Drain All (Auto-Loop)</span>
            </button>
          )}
        </div>
      </div>

      {/* Auto-Loop Cumulative Progress */}
      {loopProgress && (
        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 font-semibold">
            {isAutoLooping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-800 dark:text-indigo-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
            )}
            <span>
              {isAutoLooping
                ? `Auto-Loop Running (Batch #${loopProgress.batchesCompleted + 1} in progress)...`
                : `Auto-Loop Finished (${loopProgress.batchesCompleted} batch${loopProgress.batchesCompleted === 1 ? '' : 'es'})`}
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] flex-wrap">
            <span className="text-app-primary">{loopProgress.processed.toLocaleString()} processed</span>
            <span>•</span>
            <span className="text-emerald-800 dark:text-emerald-400">+{loopProgress.matched.toLocaleString()} linked</span>
            <span>•</span>
            <span className="text-amber-800 dark:text-amber-400">+{loopProgress.reviewNeeded.toLocaleString()} review</span>
            <span>•</span>
            <span className="text-app-tertiary dark:text-app-muted">{loopProgress.isolated.toLocaleString()} isolated</span>
            {loopProgress.orphansPruned > 0 && (
              <>
                <span>•</span>
                <span className="text-violet-800 dark:text-violet-400">{loopProgress.orphansPruned.toLocaleString()} pruned</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Active Run Live Status & Streaming Console */}
      {activeDrainRun && (
        <div className="p-3.5 rounded-xl bg-sky-500/5 border border-sky-500/30 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Loader2 className="w-4 h-4 animate-spin text-sky-800 dark:text-sky-400 shrink-0" />
              <span className="font-bold text-app-primary">
                Drain Run #{activeDrainRun.id}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${getStatusBadgeClasses(activeDrainRun.status)}`}
              >
                {activeDrainRun.status}
              </span>
              <span className="font-mono text-[11px] text-app-secondary">
                {activeDrainRun.source_federation || 'ALL'} → {activeDrainRun.target_federation || 'ALL'} ({activeDrainRun.batch_limit})
              </span>
              {activeDrainRun.dry_run && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                  DRY RUN
                </span>
              )}
              {activeDrainRun.re_evaluate && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-500/30">
                  RE-EVAL
                </span>
              )}
            </div>
            <div className="text-[11px] text-app-tertiary dark:text-app-muted">
              Queued {formatEasternDateTime(activeDrainRun.created_at)}
              {activeDrainRun.started_at ? ` • Started ${formatEasternDateTime(activeDrainRun.started_at)}` : ''}
            </div>
          </div>

          <pre className="bg-app-primary text-app-primary border-app-primary dark:border-white/5 p-3 rounded-xl dark:bg-black/50 border text-[11px] font-mono dark:text-app-secondary overflow-x-auto max-h-56 select-text cursor-text whitespace-pre-wrap">
            {activeDrainRun.console_logs ||
              <span className="text-app-tertiary dark:text-slate-400">{activeDrainRun.status === 'QUEUED'
                ? 'Queued via PostgreSQL event channel. Waiting for worker daemon to claim and start evaluation...'
                : 'Worker daemon started. Streaming console output...'}</span>}
          </pre>
        </div>
      )}

      {/* Drain Error Notice */}
      {drainError && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
          <span>{drainError}</span>
        </div>
      )}

      {/* Last Worker Execution Summary */}
      {drainResult && (
        <div className="p-3.5 rounded-xl bg-app-tertiary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
              <span className="font-bold text-app-primary">
                Batch Complete ({formatDuration(drainResult.summary.executionTimeMs)})
              </span>
              {drainResult.summary.isDryRun && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                  DRY RUN (0 Database Writes)
                </span>
              )}
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-app-tertiary dark:bg-white/[0.04] text-app-secondary border border-app-primary dark:border-white/5">
                Processed: {drainResult.summary.evaluationsProcessed}
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                +{drainResult.summary.matchedCount} Matched
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                +{drainResult.summary.reviewNeededCount} Needs Review
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-app-tertiary dark:bg-white/[0.04] text-app-tertiary dark:text-app-muted border border-app-primary dark:border-white/5">
                {drainResult.summary.isolatedCount} Isolated
              </span>
              {(drainResult.summary.orphansPruned ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-violet-500/15 text-violet-800 dark:text-violet-300 border border-violet-500/30">
                  {drainResult.summary.orphansPruned} Pruned
                </span>
              )}
            </div>

            {drainResult.logs && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyLogs}
                  className="px-2.5 py-1 rounded-lg bg-app-secondary hover:bg-app-surface border border-app-primary text-[11px] text-app-secondary hover:text-app-primary transition flex items-center gap-1"
                >
                  {copiedLogs ? <Check className="w-3 h-3 text-emerald-800 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedLogs ? 'Copied!' : 'Copy Log'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLogs((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-app-secondary hover:bg-app-surface border border-app-primary text-[11px] text-app-secondary hover:text-app-primary transition flex items-center gap-1"
                >
                  <Terminal className="w-3 h-3 text-indigo-800 dark:text-indigo-400" />
                  <span>{showLogs ? 'Hide Console Output' : 'View Console Output'}</span>
                  {showLogs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
            )}
          </div>

          {showLogs && drainResult.logs && (
            <pre className="bg-app-primary text-app-primary border-app-primary dark:border-white/5 p-3 rounded-xl dark:bg-black/50 border text-[11px] font-mono dark:text-app-secondary overflow-x-auto max-h-64 select-text cursor-text whitespace-pre-wrap">
              {drainResult.logs}
            </pre>
          )}
        </div>
      )}

      {/* Drain Run History & Archived Console Logs */}
      <div className="pt-3 border-t border-app-primary space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-app-primary">
            <History className="w-3.5 h-3.5 text-indigo-800 dark:text-indigo-400" />
            <span>Drain Run History</span>
            <span className="text-[11px] font-normal text-app-tertiary dark:text-app-muted">({drainRuns.length} recent)</span>
          </div>
          <div className="flex items-center gap-2">
            {selectedRunIds.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelectedRuns}
                disabled={deletingRuns}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-800 dark:text-rose-300 border border-rose-500/30 text-[11px] font-semibold transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
              >
                {deletingRuns ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                <span>Delete ({selectedRunIds.size})</span>
              </button>
            )}
            <button
              type="button"
              onClick={fetchDrainRuns}
              disabled={loadingRuns}
              className="p-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-app-primary transition disabled:opacity-50 cursor-pointer"
              title="Refresh Drain Run History"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRuns ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {drainRuns.length === 0 ? (
          <p className="text-[11px] text-app-tertiary dark:text-app-muted">No drain runs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-app-primary">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-app-tertiary dark:bg-white/[0.03] text-app-tertiary dark:text-app-muted border-b border-app-primary">
                <tr>
                  <th className="px-2.5 py-2 w-7">
                    <input
                      type="checkbox"
                      checked={drainRuns.length > 0 && selectedRunIds.size === drainRuns.length}
                      onChange={() => {
                        if (selectedRunIds.size === drainRuns.length) setSelectedRunIds(new Set());
                        else setSelectedRunIds(new Set(drainRuns.map((r) => r.id)));
                      }}
                      className="rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-500 focus:ring-0"
                    />
                  </th>
                  <th className="px-2.5 py-2 font-semibold">Ran At (ET)</th>
                  <th className="px-2.5 py-2 font-semibold">Scope / Mode</th>
                  <th className="px-2.5 py-2 font-semibold">Status</th>
                  <th className="px-2.5 py-2 font-semibold">Summary</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Duration</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Console</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-white/5">
                {drainRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-app-surface dark:hover:bg-white/[0.02]">
                    <td className="px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={selectedRunIds.has(run.id)}
                        onChange={() =>
                          setSelectedRunIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(run.id)) next.delete(run.id);
                            else next.add(run.id);
                            return next;
                          })
                        }
                        className="rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-500 focus:ring-0"
                      />
                    </td>
                    <td className="px-2.5 py-2 text-app-secondary whitespace-nowrap">
                      {formatEasternDateTime(run.created_at)}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-app-primary">
                          {run.source_federation || 'ALL'} → {run.target_federation || 'ALL'}
                        </span>
                        <span className="text-app-tertiary dark:text-app-muted">({run.batch_limit})</span>
                        {run.dry_run && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                            DRY
                          </span>
                        )}
                        {run.re_evaluate && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-500/30">
                            RE-EVAL
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${getStatusBadgeClasses(run.status)}`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap font-mono text-[10px]">
                      <span className="text-app-primary">{run.evaluations_processed} proc</span>
                      {' • '}
                      <span className="text-emerald-800 dark:text-emerald-400">+{run.matched_count} link</span>
                      {' • '}
                      <span className="text-amber-800 dark:text-amber-400">+{run.review_needed_count} rev</span>
                      {' • '}
                      <span className="text-app-tertiary dark:text-app-muted">{run.isolated_count} iso</span>
                      {(run.orphans_pruned ?? 0) > 0 && (
                        <>
                          {' • '}
                          <span className="text-violet-800 dark:text-violet-400">{run.orphans_pruned} pruned</span>
                        </>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono text-app-tertiary dark:text-app-muted whitespace-nowrap">
                      {formatDuration(run.duration_ms)}
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenRunLog(run)}
                        className="px-2 py-1 rounded-lg bg-app-secondary hover:bg-app-surface border border-app-primary text-[10px] font-semibold text-app-secondary hover:text-app-primary transition inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Terminal className="w-3 h-3 text-indigo-800 dark:text-indigo-400" />
                        <span>View Log</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Console Log Archive Modal */}
      {activeLogRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="card-primary border border-app-primary rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-md dark:shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-app-primary flex items-center justify-between gap-3 bg-app-tertiary dark:bg-white/[0.02]">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Terminal className="w-4 h-4 text-indigo-800 dark:text-indigo-400" />
                  <h4 className="text-sm font-bold text-app-primary">
                    Drain Run #{activeLogRun.id} Console Log
                  </h4>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${getStatusBadgeClasses(activeLogRun.status)}`}
                  >
                    {activeLogRun.status}
                  </span>
                  <span className="text-[11px] font-mono text-app-secondary">
                    {activeLogRun.source_federation || 'ALL'} → {activeLogRun.target_federation || 'ALL'} ({activeLogRun.batch_limit})
                  </span>
                  {activeLogRun.dry_run && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      DRY RUN
                    </span>
                  )}
                  {(activeLogRun.status === 'QUEUED' || activeLogRun.status === 'RUNNING') && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-sky-800 dark:text-sky-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Live polling</span>
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-app-tertiary dark:text-app-muted">
                  Queued {formatEasternDateTime(activeLogRun.created_at)}
                  {activeLogRun.started_at ? ` • Started ${formatEasternDateTime(activeLogRun.started_at)}` : ''}
                  {activeLogRun.triggered_by ? ` • ${activeLogRun.triggered_by}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyModalLog}
                  disabled={!activeLogRun.console_logs}
                  className="px-2.5 py-1.5 rounded-lg bg-app-secondary hover:bg-app-surface border border-app-primary text-xs text-app-secondary hover:text-app-primary transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                >
                  {copiedModalLog ? <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedModalLog ? 'Copied!' : 'Copy Log'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveLogRun(null)}
                  className="p-1.5 rounded-lg text-app-tertiary dark:text-app-muted hover:text-app-primary hover:bg-app-surface transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-y-auto flex-1 bg-app-primary dark:bg-black/60 text-app-primary dark:text-slate-200">
              {loadingLogDetail ? (
                <div className="py-12 text-center text-xs text-app-tertiary dark:text-slate-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-800 dark:text-indigo-400" />
                  <span>Loading console log...</span>
                </div>
              ) : (
                <pre className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-200 text-[11px] font-mono whitespace-pre-wrap break-words select-text">
                  {activeLogRun.console_logs || activeLogRun.error_message || <span className="text-app-tertiary dark:text-slate-400">No console output recorded.</span>}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

