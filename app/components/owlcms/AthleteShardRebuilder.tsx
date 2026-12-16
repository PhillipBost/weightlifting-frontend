"use client";

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Play,
  Square,
  Terminal,
  Layers,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  Info,
  History,
  ChevronDown,
  ChevronRight,
  Clock,
} from 'lucide-react';
import {
  pollAdminScriptRun,
  cancelAdminScriptRun,
  isCancellableAdminScriptRunStatus,
  isTerminalAdminScriptRunStatus,
  getAdminScriptRunStatusBadgeClass,
  AdminScriptRunRecord,
} from '@/lib/admin/pollAdminScriptRun';

type FederationKey = 'usaw' | 'iwf' | 'owlcms';

interface FederationBreakdown {
  targets: number;
  processed: number;
  shardsWritten: number;
  failures: number;
}

interface ShardRebuildSummary {
  federations?: string[];
  isDryRun?: boolean;
  clustersOnly?: boolean;
  refreshBenchmarks?: boolean;
  targetsPlanned?: number;
  targetsProcessed?: number;
  totalShardsWritten?: number;
  failures?: number;
  byFederation?: Record<string, FederationBreakdown>;
  executionTimeMs?: number;
}

const FEDERATION_OPTIONS: {
  key: FederationKey;
  shortLabel: string;
  fullName: string;
  accentClass: string;
}[] = [
  {
    key: 'usaw',
    shortLabel: 'USAW',
    fullName: 'USA Weightlifting',
    accentClass: 'bg-indigo-500/20 border-indigo-400/60 text-indigo-200',
  },
  {
    key: 'iwf',
    shortLabel: 'IWF',
    fullName: 'International Weightlifting Federation',
    accentClass: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
  },
  {
    key: 'owlcms',
    shortLabel: 'OWLCMS',
    fullName: 'Open Weightlifting Competition Management System',
    accentClass: 'bg-sky-500/20 border-sky-400/60 text-sky-200',
  },
];

const FEDERATION_DISPLAY_NAMES: Record<string, string> = {
  usaw: 'USA Weightlifting (USAW)',
  iwf: 'International Weightlifting Federation (IWF)',
  owlcms: 'OWLCMS',
};

function formatDurationMs(ms?: number | null): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds % 60).toFixed(1);
  return `${minutes}m ${seconds}s`;
}

function formatEasternTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AthleteShardRebuilder() {
  const [selectedFederations, setSelectedFederations] = useState<FederationKey[]>([
    'usaw',
    'iwf',
    'owlcms',
  ]);
  const [idsInput, setIdsInput] = useState<string>('');
  const [limitInput, setLimitInput] = useState<string>('');
  const [refreshBenchmarks, setRefreshBenchmarks] = useState<boolean>(false);
  const [clustersOnly, setClustersOnly] = useState<boolean>(false);
  const [dryRun, setDryRun] = useState<boolean>(true);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [activeRun, setActiveRun] = useState<AdminScriptRunRecord | null>(null);
  const [logs, setLogs] = useState<string>('');
  const [showLogs, setShowLogs] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cancelledMsg, setCancelledMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<ShardRebuildSummary | null>(null);
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);

  const [recentRuns, setRecentRuns] = useState<AdminScriptRunRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(true);

  const abortControllerRef = useRef<AbortController | null>(null);
  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef<boolean>(true);

  const isAllSelected = selectedFederations.length === FEDERATION_OPTIONS.length;
  const isSingleFederationSelected = selectedFederations.length === 1;
  const singleFederationKey = isSingleFederationSelected ? selectedFederations[0] : null;

  const federationFlagValue = useMemo(() => {
    if (isAllSelected) return 'all';
    return FEDERATION_OPTIONS.map((o) => o.key)
      .filter((k) => selectedFederations.includes(k))
      .join(',');
  }, [isAllSelected, selectedFederations]);

  const previewFlags = useMemo(() => {
    const flags: string[] = [`--federation=${federationFlagValue || '<select>'}`];
    if (isSingleFederationSelected && idsInput.trim()) {
      const normalizedIds = idsInput
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(',');
      if (normalizedIds) flags.push(`--ids=${normalizedIds}`);
    }
    if (limitInput.trim()) {
      flags.push(`--limit=${limitInput.trim()}`);
    }
    if (clustersOnly) flags.push('--clusters-only');
    if (refreshBenchmarks) flags.push('--refresh-benchmarks');
    if (dryRun) flags.push('--dry-run');
    return flags;
  }, [
    federationFlagValue,
    isSingleFederationSelected,
    idsInput,
    limitInput,
    clustersOnly,
    refreshBenchmarks,
    dryRun,
  ]);

  const fetchRecentRuns = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/admin/rebuild-athlete-shards', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.runs)) {
        setRecentRuns(data.runs as AdminScriptRunRecord[]);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    fetchRecentRuns();
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [fetchRecentRuns]);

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

  const handleSelectAll = () => {
    setSelectedFederations(['usaw', 'iwf', 'owlcms']);
  };

  const handleToggleFederation = (key: FederationKey) => {
    setSelectedFederations((prev) => {
      if (prev.includes(key)) {
        // Keep at least one federation selected
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== key);
      }
      return [...prev, key];
    });
  };

  const attachPollingToRun = useCallback(
    async (runId: number, initialRun?: AdminScriptRunRecord | null) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsRunning(true);
      setIsCancelling(false);
      setErrorMsg(null);
      setCancelledMsg(null);
      stickToBottomRef.current = true;
      setShowLogs(true);

      try {
        const finalRun = await pollAdminScriptRun({
          endpoint: '/api/admin/rebuild-athlete-shards',
          runId,
          initialRun,
          intervalMs: 2000,
          signal: controller.signal,
          onUpdate: (run) => {
            setActiveRun(run);
            if (typeof run.console_logs === 'string') {
              setLogs(run.console_logs);
            }
            if (run.summary_json && Object.keys(run.summary_json).length > 0) {
              setSummary(run.summary_json as ShardRebuildSummary);
            }
          },
        });

        setActiveRun(finalRun);
        if (typeof finalRun.console_logs === 'string') {
          setLogs(finalRun.console_logs);
        }
        if (finalRun.summary_json && Object.keys(finalRun.summary_json).length > 0) {
          setSummary(finalRun.summary_json as ShardRebuildSummary);
        }

        if (finalRun.status === 'FAILED') {
          setErrorMsg(
            finalRun.error_message ||
              `Shard rebuild Run #${finalRun.id} failed (exit code ${finalRun.exit_code ?? 'unknown'}).`
          );
        } else if (finalRun.status === 'CANCELLED') {
          setCancelledMsg(
            finalRun.error_message || `Shard rebuild Run #${finalRun.id} was cancelled.`
          );
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setErrorMsg(err?.message || 'Lost connection while polling shard rebuild run.');
        }
      } finally {
        setIsRunning(false);
        setIsCancelling(false);
        fetchRecentRuns();
      }
    },
    [fetchRecentRuns]
  );

  const handleQueueRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning) return;

    setErrorMsg(null);
    setCancelledMsg(null);
    setSummary(null);
    setLogs('');
    setActiveRun(null);

    if (selectedFederations.length === 0) {
      setErrorMsg('Select at least one federation before queuing a shard rebuild.');
      return;
    }

    try {
      setIsRunning(true);
      const res = await fetch('/api/admin/rebuild-athlete-shards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          federations: isAllSelected ? 'all' : selectedFederations,
          ids: isSingleFederationSelected ? idsInput.trim() : '',
          limit: limitInput.trim(),
          clustersOnly,
          refreshBenchmarks,
          dryRun,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.runId) {
        setIsRunning(false);
        setErrorMsg(data.error || `Failed to enqueue shard rebuild (HTTP ${res.status}).`);
        return;
      }

      const queuedRun = (data.run as AdminScriptRunRecord) || null;
      if (queuedRun) {
        setActiveRun(queuedRun);
      }
      fetchRecentRuns();
      await attachPollingToRun(Number(data.runId), queuedRun);
    } catch (err: any) {
      setIsRunning(false);
      setErrorMsg(err?.message || 'Failed to enqueue shard rebuild.');
    }
  };

  const handleCancelRun = async () => {
    if (!activeRun || isCancelling || !isCancellableAdminScriptRunStatus(activeRun.status)) return;
    setIsCancelling(true);
    setErrorMsg(null);
    try {
      const updated = await cancelAdminScriptRun(activeRun.id);
      setActiveRun(updated);
      if (updated.status === 'CANCEL_REQUESTED') {
        setLogs(
          (prev) =>
            `${prev}\n[Cancellation requested for Run #${updated.id}. Waiting for worker to terminate process...]\n`
        );
      } else if (updated.status === 'CANCELLED') {
        setCancelledMsg(updated.error_message || `Run #${updated.id} cancelled before execution.`);
      }
      fetchRecentRuns();
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to cancel Run #${activeRun.id}.`);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleInspectRun = async (runId: number) => {
    setErrorMsg(null);
    setCancelledMsg(null);
    try {
      const res = await fetch(`/api/admin/rebuild-athlete-shards?runId=${runId}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.run) {
        setErrorMsg(data.error || `Could not load Run #${runId}.`);
        return;
      }

      const loadedRun = data.run as AdminScriptRunRecord;
      setActiveRun(loadedRun);
      setLogs(loadedRun.console_logs || '');
      setSummary((loadedRun.summary_json as ShardRebuildSummary) || null);
      setShowLogs(true);

      if (loadedRun.status === 'FAILED') {
        setErrorMsg(loadedRun.error_message || `Run #${loadedRun.id} failed.`);
      } else if (loadedRun.status === 'CANCELLED') {
        setCancelledMsg(loadedRun.error_message || `Run #${loadedRun.id} was cancelled.`);
      } else if (!isTerminalAdminScriptRunStatus(loadedRun.status)) {
        await attachPollingToRun(loadedRun.id, loadedRun);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to load Run #${runId}.`);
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

  const byFederationEntries = useMemo(() => {
    if (!summary?.byFederation) return [];
    return Object.entries(summary.byFederation);
  }, [summary]);

  return (
    <div className="space-y-6">
      {/* Main Configuration Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-800">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Athlete Shard Rebuilder</h2>
              <p className="text-sm text-slate-400 mt-1">
                Compile and publish precomputed athlete profile shards on demand across USA Weightlifting,
                International Weightlifting Federation, and OWLCMS records via the background admin worker queue.
              </p>
            </div>
          </div>

          {activeRun && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono text-slate-400">Run #{activeRun.id}</span>
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${getAdminScriptRunStatusBadgeClass(
                  activeRun.status
                )}`}
              >
                {activeRun.status}
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleQueueRun} className="mt-6 space-y-6">
          {/* Federation Multi-Select */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-sm font-semibold text-slate-200">
                Federation Scope
              </label>
              <span className="text-xs font-mono text-slate-400">
                --federation={federationFlagValue}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Select All Federations or toggle one or more federations to rebuild together in a single job.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleSelectAll}
                disabled={isRunning}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                  isAllSelected
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 shadow-sm'
                    : 'bg-slate-950/60 border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                }`}
              >
                All Federations
              </button>

              <div className="h-5 w-px bg-slate-800 hidden sm:block" />

              {FEDERATION_OPTIONS.map((fed) => {
                const isSelected = selectedFederations.includes(fed.key);
                return (
                  <button
                    key={fed.key}
                    type="button"
                    onClick={() => handleToggleFederation(fed.key)}
                    disabled={isRunning}
                    title={fed.fullName}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                      isSelected
                        ? fed.accentClass
                        : 'bg-slate-950/60 border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center border text-[10px] ${
                        isSelected
                          ? 'bg-white/20 border-white/50 text-white'
                          : 'border-slate-600 bg-slate-900'
                      }`}
                    >
                      {isSelected ? '✓' : ''}
                    </span>
                    <span>{fed.shortLabel}</span>
                    <span className="hidden md:inline text-[11px] opacity-75 font-normal">
                      ({fed.fullName})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Lifter IDs & Per-Federation Limit */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="shard-lifter-ids"
                  className="text-sm font-semibold text-slate-200"
                >
                  Specific Internal Lifter IDs <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-slate-500">--ids</span>
              </div>
              <input
                id="shard-lifter-ids"
                type="text"
                value={idsInput}
                onChange={(e) => setIdsInput(e.target.value)}
                disabled={isRunning || !isSingleFederationSelected}
                placeholder={
                  isSingleFederationSelected
                    ? `e.g. 10421, 10895, 11203 (${singleFederationKey?.toUpperCase()} lifter IDs)`
                    : 'Select exactly one federation above to target specific lifter IDs'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700/80 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400/70 disabled:opacity-50 disabled:cursor-not-allowed font-mono"
              />
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {isSingleFederationSelected ? (
                  <span>
                    Comma-separated database primary keys:{' '}
                    <code className="text-slate-200">
                      {singleFederationKey === 'iwf'
                        ? 'iwf_lifters.db_lifter_id'
                        : singleFederationKey === 'usaw'
                        ? 'usaw_lifters.lifter_id'
                        : 'owlcms_lifters.lifter_id'}
                    </code>
                    {singleFederationKey === 'iwf'
                      ? ' (not the public /athlete/iwf/<id> IWF ID).'
                      : singleFederationKey === 'usaw'
                      ? ' (not membership number or Sport80 ID).'
                      : '.'}{' '}
                    Leave blank to rebuild all matching athletes in this federation.
                  </span>
                ) : (
                  <span>
                    Disabled when multiple federations are selected — internal lifter IDs are scoped to a single
                    federation.
                  </span>
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="shard-limit"
                  className="text-sm font-semibold text-slate-200"
                >
                  Per-Federation Cap <span className="text-slate-500 font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-slate-500">--limit</span>
              </div>
              <input
                id="shard-limit"
                type="number"
                min={1}
                step={1}
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                disabled={isRunning}
                placeholder="No limit"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700/80 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400/70 disabled:opacity-50 font-mono"
              />
              <p className="text-xs text-slate-400">
                Maximum athlete targets processed per federation (useful for bounded test runs).
              </p>
            </div>
          </div>

          {/* Execution Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                refreshBenchmarks
                  ? 'bg-sky-500/10 border-sky-500/40'
                  : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={refreshBenchmarks}
                onChange={(e) => setRefreshBenchmarks(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
              />
              <div>
                <div className="text-sm font-semibold text-slate-200">
                  Refresh Benchmarks First
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Regenerates population statistics and historical benchmark reference files before compiling
                  shards (<code className="text-slate-300">--refresh-benchmarks</code>).
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                clustersOnly
                  ? 'bg-violet-500/10 border-violet-500/40'
                  : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={clustersOnly}
                onChange={(e) => setClustersOnly(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-slate-600 bg-slate-900 text-violet-500 focus:ring-violet-500"
              />
              <div>
                <div className="text-sm font-semibold text-slate-200">
                  Linked Clusters Only
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Rebuilds only athletes participating in cross-federation linked identity clusters (
                  <code className="text-slate-300">--clusters-only</code>).
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                dryRun
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
              />
              <div>
                <div className="text-sm font-semibold text-slate-200">Dry Run Preview</div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Counts planned athlete targets per federation without writing any shard files (
                  <code className="text-slate-300">--dry-run</code>).
                </p>
              </div>
            </label>
          </div>

          {/* Command Preview + Action Buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-slate-800">
            <div className="flex-1 min-w-0 bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2.5 overflow-x-auto">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">
                Queued Script Flags
              </div>
              <code className="text-xs text-amber-300 font-mono whitespace-nowrap">
                rebuild_athlete_shards {previewFlags.join(' ')}
              </code>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {activeRun && isCancellableAdminScriptRunStatus(activeRun.status) && (
                <button
                  type="button"
                  onClick={handleCancelRun}
                  disabled={isCancelling}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-200 transition cursor-pointer disabled:opacity-50"
                >
                  {isCancelling ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4 fill-current" />
                  )}
                  <span>{isCancelling ? 'Cancelling...' : 'Cancel Run'}</span>
                </button>
              )}

              <button
                type="submit"
                disabled={isRunning || selectedFederations.length === 0}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  dryRun
                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                <span>
                  {isRunning
                    ? activeRun?.status === 'CANCEL_REQUESTED'
                      ? 'Cancelling...'
                      : activeRun?.status === 'QUEUED'
                      ? 'Queued (Waiting for Worker)...'
                      : 'Running Rebuild...'
                    : dryRun
                    ? 'Queue Dry-Run Preview'
                    : 'Queue Shard Rebuild'}
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Status Alerts */}
        {errorMsg && (
          <div className="mt-5 p-4 rounded-xl bg-rose-950/50 border border-rose-500/40 flex items-start gap-3 text-sm text-rose-200">
            <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-rose-100">Rebuild Error</div>
              <p className="text-xs text-rose-200/90 mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        {cancelledMsg && (
          <div className="mt-5 p-4 rounded-xl bg-slate-800/70 border border-slate-600/60 flex items-start gap-3 text-sm text-slate-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-white">Run Cancelled</div>
              <p className="text-xs text-slate-300 mt-0.5">{cancelledMsg}</p>
            </div>
          </div>
        )}
      </div>

      {/* Structured Completion Summary */}
      {summary && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-5 h-5 ${
                  (summary.failures ?? 0) > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              />
              <h3 className="text-lg font-bold text-white">Shard Rebuild Summary</h3>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {summary.isDryRun && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-300">
                  Dry Run
                </span>
              )}
              {summary.clustersOnly && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-500/15 border border-violet-500/30 text-violet-300">
                  Linked Clusters Only
                </span>
              )}
              {summary.refreshBenchmarks && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/15 border border-sky-500/30 text-sky-300">
                  Benchmarks Refreshed
                </span>
              )}
              {Array.isArray(summary.federations) && summary.federations.length > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-slate-800 border border-slate-700 text-slate-300">
                  {summary.federations.map((f) => f.toUpperCase()).join(', ')}
                </span>
              )}
            </div>
          </div>

          {/* Top-level KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="text-xs text-slate-400">Targets Planned</div>
              <div className="text-2xl font-bold text-white mt-1">
                {(summary.targetsPlanned ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="text-xs text-slate-400">Targets Processed</div>
              <div className="text-2xl font-bold text-sky-300 mt-1">
                {(summary.targetsProcessed ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="text-xs text-slate-400">Total Shards Written</div>
              <div className="text-2xl font-bold text-emerald-300 mt-1">
                {(summary.totalShardsWritten ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="text-xs text-slate-400">Failures</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  (summary.failures ?? 0) > 0 ? 'text-rose-400' : 'text-slate-300'
                }`}
              >
                {(summary.failures ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="text-xs text-slate-400">Execution Time</div>
              <div className="text-2xl font-bold text-slate-200 mt-1">
                {formatDurationMs(summary.executionTimeMs)}
              </div>
            </div>
          </div>

          {/* Per-Federation Breakdown Table */}
          {byFederationEntries.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Federation</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Targets</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Processed</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Shards Written</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Failures</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {byFederationEntries.map(([fedKey, stats]) => (
                    <tr key={fedKey} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 px-4 font-medium text-slate-200">
                        {FEDERATION_DISPLAY_NAMES[fedKey.toLowerCase()] || fedKey.toUpperCase()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-300">
                        {(stats?.targets ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-sky-300">
                        {(stats?.processed ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-300">
                        {(stats?.shardsWritten ?? 0).toLocaleString()}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono ${
                          (stats?.failures ?? 0) > 0 ? 'text-rose-400 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {(stats?.failures ?? 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Live Console Output */}
      {(activeRun || logs) && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="flex items-center justify-between px-4 py-3 bg-slate-950/80 border-b border-slate-800">
            <button
              type="button"
              onClick={() => setShowLogs((prev) => !prev)}
              className="flex items-center gap-2 text-sm font-semibold text-slate-200 hover:text-white cursor-pointer"
            >
              {showLogs ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              <Terminal className="w-4 h-4 text-amber-400" />
              <span>Live Worker Console</span>
              {activeRun && (
                <span className="text-xs font-mono text-slate-400 ml-1">
                  (Run #{activeRun.id})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleCopyLogs}
              disabled={!logs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer disabled:opacity-40"
            >
              {copiedLogs ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Logs</span>
                </>
              )}
            </button>
          </div>

          {showLogs && (
            <pre
              ref={logContainerRef}
              onScroll={handleLogScroll}
              className="p-4 text-xs font-mono text-slate-300 bg-slate-950/90 max-h-96 overflow-auto whitespace-pre-wrap break-words leading-relaxed"
            >
              {logs || (isRunning ? 'Waiting for worker output...' : 'No console output recorded.')}
            </pre>
          )}
        </div>
      )}

      {/* Recent Runs History */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-950/60 border-b border-slate-800">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="flex items-center gap-2 text-sm font-semibold text-slate-200 hover:text-white cursor-pointer"
          >
            {showHistory ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            <History className="w-4 h-4 text-slate-400" />
            <span>Recent Shard Rebuild Runs</span>
            <span className="text-xs text-slate-500 font-normal">({recentRuns.length})</span>
          </button>

          <button
            type="button"
            onClick={fetchRecentRuns}
            disabled={loadingHistory}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {showHistory && (
          <div className="divide-y divide-slate-800/80">
            {recentRuns.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {loadingHistory
                  ? 'Loading recent shard rebuild runs...'
                  : 'No shard rebuild runs have been queued yet.'}
              </div>
            ) : (
              recentRuns.map((run) => {
                const runSummary = run.summary_json as ShardRebuildSummary | null | undefined;
                const isSelected = activeRun?.id === run.id;
                return (
                  <div
                    key={run.id}
                    onClick={() => handleInspectRun(run.id)}
                    className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-amber-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-semibold text-white">
                          Run #{run.id}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getAdminScriptRunStatusBadgeClass(
                            run.status
                          )}`}
                        >
                          {run.status}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                          <Clock className="w-3 h-3" />
                          {formatEasternTimestamp(run.created_at)}
                        </span>
                        {run.duration_ms !== null && run.duration_ms !== undefined && (
                          <span className="text-xs text-slate-500 font-mono">
                            ({formatDurationMs(run.duration_ms)})
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-400 truncate">
                        {Array.isArray(run.args_json) && run.args_json.length > 0
                          ? run.args_json.join(' ')
                          : run.command_preview || '—'}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs shrink-0">
                      {runSummary && typeof runSummary.totalShardsWritten === 'number' && (
                        <div className="text-right">
                          <span className="text-emerald-300 font-mono font-semibold">
                            {runSummary.totalShardsWritten.toLocaleString()}
                          </span>{' '}
                          <span className="text-slate-400">shards</span>
                          {typeof runSummary.targetsProcessed === 'number' && (
                            <span className="text-slate-500 ml-1.5">
                              ({runSummary.targetsProcessed.toLocaleString()} targets)
                            </span>
                          )}
                        </div>
                      )}
                      <span className="text-xs font-medium text-amber-300">Inspect</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
