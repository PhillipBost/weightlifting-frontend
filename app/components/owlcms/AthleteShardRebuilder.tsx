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
  Search,
  User,
  X,
} from 'lucide-react';
import { iwfAthleteSearch } from '@/lib/search/iwfAthleteSearch';
import { usawAthleteSearch } from '@/lib/search/usawAthleteSearch';
import { stripPunctuation } from '@/lib/search/searchUtils';
import {
  pollAdminScriptRun,
  cancelAdminScriptRun,
  isCancellableAdminScriptRunStatus,
  isTerminalAdminScriptRunStatus,
  getAdminScriptRunStatusBadgeClass,
  AdminScriptRunRecord,
} from '@/lib/admin/pollAdminScriptRun';

type FederationKey = 'usaw' | 'iwf' | 'owlcms';

interface SelectedAthleteTarget {
  federation: FederationKey;
  internalId: number;
  name: string;
  subLabel: string;
}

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
    accentClass: 'bg-indigo-500/20 border-indigo-400/60 text-indigo-900 dark:text-indigo-200',
  },
  {
    key: 'iwf',
    shortLabel: 'IWF',
    fullName: 'International Weightlifting Federation',
    accentClass: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-900 dark:text-emerald-200',
  },
  {
    key: 'owlcms',
    shortLabel: 'OWLCMS',
    fullName: 'Open Weightlifting Competition Management System',
    accentClass: 'bg-sky-500/20 border-sky-400/60 text-sky-900 dark:text-sky-200',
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
  const [selectedAthletes, setSelectedAthletes] = useState<SelectedAthleteTarget[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SelectedAthleteTarget[]>([]);
  const [isSearchingAthletes, setIsSearchingAthletes] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [queuedBatchNotice, setQueuedBatchNotice] = useState<string | null>(null);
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
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const isAllSelected = selectedFederations.length === FEDERATION_OPTIONS.length;
  const isSingleFederationSelected = selectedFederations.length === 1;
  const singleFederationKey = isSingleFederationSelected ? selectedFederations[0] : null;
  const hasSelectedAthletes = selectedAthletes.length > 0;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearchingAthletes(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingAthletes(true);
      const cleaned = stripPunctuation(trimmed);
      const searchOptions = { prefix: true, fuzzy: 0.2, limit: 8 };

      try {
        const [owlcmsRes] = await Promise.all([
          fetch(`/api/owlcms/search?q=${encodeURIComponent(cleaned)}`, {
            cache: 'no-store',
          })
            .then((r) => r.json())
            .catch(() => ({ athletes: [] })),
          usawAthleteSearch.init().catch(() => undefined),
          iwfAthleteSearch.init().catch(() => undefined),
        ]);

        if (cancelled) return;

        const candidates: SelectedAthleteTarget[] = [];

        const usawHits = usawAthleteSearch.search(cleaned, searchOptions);
        for (const r of usawHits.slice(0, 6)) {
          const internalId = Number(r.id);
          if (!Number.isInteger(internalId) || internalId <= 0) continue;
          const loc = [r.club, r.wso].filter(Boolean).join(' • ');
          candidates.push({
            federation: 'usaw',
            internalId,
            name: String(r.name || ''),
            subLabel: [
              r.gender,
              loc,
              r.membership_number ? `Mem #${r.membership_number}` : null,
              `ID #${internalId}`,
            ]
              .filter(Boolean)
              .join(' • '),
          });
        }

        const iwfHits = iwfAthleteSearch.search(cleaned, searchOptions);
        for (const r of iwfHits.slice(0, 6)) {
          const internalId = Number(r.id);
          if (!Number.isInteger(internalId) || internalId <= 0) continue;
          candidates.push({
            federation: 'iwf',
            internalId,
            name: String(r.name || ''),
            subLabel: [
              r.gender,
              r.country,
              r.iwfId ? `IWF #${r.iwfId}` : null,
              `DB #${internalId}`,
            ]
              .filter(Boolean)
              .join(' • '),
          });
        }

        for (const r of (owlcmsRes?.athletes || []).slice(0, 6)) {
          const internalId = Number(r.lifter_id);
          if (!Number.isInteger(internalId) || internalId <= 0) continue;
          candidates.push({
            federation: 'owlcms',
            internalId,
            name: String(r.athlete_name || ''),
            subLabel: [r.gender, r.club_name, r.country_code, `ID #${internalId}`]
              .filter(Boolean)
              .join(' • '),
          });
        }

        const seen = new Set(
          selectedAthletes.map((a) => `${a.federation}:${a.internalId}`)
        );
        const deduped = candidates.filter((c) => {
          const key = `${c.federation}:${c.internalId}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        setSearchResults(deduped.slice(0, 14));
        setIsSearchOpen(true);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setIsSearchingAthletes(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, selectedAthletes]);

  const handleAddAthlete = (athlete: SelectedAthleteTarget) => {
    setSelectedAthletes((prev) => {
      if (
        prev.some(
          (a) =>
            a.federation === athlete.federation &&
            a.internalId === athlete.internalId
        )
      ) {
        return prev;
      }
      return [...prev, athlete];
    });
    setSearchQuery('');
    setSearchResults([]);
    setIsSearchOpen(false);
  };

  const handleRemoveAthlete = (federation: FederationKey, internalId: number) => {
    setSelectedAthletes((prev) =>
      prev.filter(
        (a) => !(a.federation === federation && a.internalId === internalId)
      )
    );
  };

  const federationFlagValue = useMemo(() => {
    if (isAllSelected) return 'all';
    return FEDERATION_OPTIONS.map((o) => o.key)
      .filter((k) => selectedFederations.includes(k))
      .join(',');
  }, [isAllSelected, selectedFederations]);

  const plannedJobs = useMemo(() => {
    const manualIdTokens =
      isSingleFederationSelected && idsInput.trim()
        ? idsInput
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    if (selectedAthletes.length > 0) {
      const grouped = new Map<FederationKey, string[]>();
      for (const a of selectedAthletes) {
        const list = grouped.get(a.federation) || [];
        list.push(String(a.internalId));
        grouped.set(a.federation, list);
      }
      if (isSingleFederationSelected && singleFederationKey && manualIdTokens.length > 0) {
        const list = grouped.get(singleFederationKey) || [];
        list.push(...manualIdTokens);
        grouped.set(singleFederationKey, list);
      }

      return FEDERATION_OPTIONS.map((o) => o.key)
        .filter((fed) => grouped.has(fed))
        .map((fed) => {
          const uniqueIds = Array.from(new Set(grouped.get(fed) || []));
          const flags: string[] = [
            `--federation=${fed}`,
            `--ids=${uniqueIds.join(',')}`,
          ];
          if (limitInput.trim()) flags.push(`--limit=${limitInput.trim()}`);
          if (clustersOnly) flags.push('--clusters-only');
          if (refreshBenchmarks) flags.push('--refresh-benchmarks');
          if (dryRun) flags.push('--dry-run');
          return {
            federations: [fed] as FederationKey[] | 'all',
            ids: uniqueIds.join(','),
            flags,
          };
        });
    }

    const flags: string[] = [`--federation=${federationFlagValue || '<select>'}`];
    if (manualIdTokens.length > 0) {
      flags.push(`--ids=${Array.from(new Set(manualIdTokens)).join(',')}`);
    }
    if (limitInput.trim()) {
      flags.push(`--limit=${limitInput.trim()}`);
    }
    if (clustersOnly) flags.push('--clusters-only');
    if (refreshBenchmarks) flags.push('--refresh-benchmarks');
    if (dryRun) flags.push('--dry-run');

    return [
      {
        federations: isAllSelected ? ('all' as const) : selectedFederations,
        ids: manualIdTokens.length > 0 ? Array.from(new Set(manualIdTokens)).join(',') : '',
        flags,
      },
    ];
  }, [
    selectedAthletes,
    isSingleFederationSelected,
    singleFederationKey,
    idsInput,
    federationFlagValue,
    isAllSelected,
    selectedFederations,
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
    setQueuedBatchNotice(null);
    setSummary(null);
    setLogs('');
    setActiveRun(null);

    if (!hasSelectedAthletes && selectedFederations.length === 0) {
      setErrorMsg('Select at least one federation or athlete before queuing a shard rebuild.');
      return;
    }

    try {
      setIsRunning(true);
      const queuedRuns: { runId: number; run: AdminScriptRunRecord | null }[] = [];

      for (const job of plannedJobs) {
        const res = await fetch('/api/admin/rebuild-athlete-shards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            federations: job.federations,
            ids: job.ids,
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
          fetchRecentRuns();
          return;
        }

        queuedRuns.push({
          runId: Number(data.runId),
          run: (data.run as AdminScriptRunRecord) || null,
        });
      }

      if (queuedRuns.length > 1) {
        setQueuedBatchNotice(
          `Queued ${queuedRuns.length} federation-scoped shard rebuild runs (${queuedRuns
            .map((r) => `#${r.runId}`)
            .join(', ')}). Tracking Run #${queuedRuns[0].runId} below; inspect any run from Recent Runs.`
        );
      }

      const primary = queuedRuns[0];
      if (primary?.run) {
        setActiveRun(primary.run);
      }
      fetchRecentRuns();
      if (primary) {
        await attachPollingToRun(primary.runId, primary.run);
      } else {
        setIsRunning(false);
      }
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
      <div className="bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 rounded-2xl p-6 shadow-sm dark:shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-app-primary dark:border-slate-800">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 shrink-0">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-app-primary dark:text-white">Athlete Shard Rebuilder</h2>
              <p className="text-sm text-app-secondary dark:text-slate-400 mt-1">
                Compile and publish precomputed athlete profile shards on demand across USA Weightlifting,
                International Weightlifting Federation, and OWLCMS records via the background admin worker queue.
              </p>
            </div>
          </div>

          {activeRun && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono text-app-secondary dark:text-slate-400">Run #{activeRun.id}</span>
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
              <label className="text-sm font-semibold text-app-primary dark:text-slate-200">
                Federation Scope
              </label>
              <span className="text-xs font-mono text-app-secondary dark:text-slate-400">
                --federation={federationFlagValue}
              </span>
            </div>
            <p className="text-xs text-app-secondary dark:text-slate-400">
              Select All Federations or toggle one or more federations to rebuild together in a single job.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleSelectAll}
                disabled={isRunning}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                  isAllSelected
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-900 dark:text-amber-200 shadow-sm'
                    : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-700/80 text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200 hover:border-[color:var(--border-hover)] dark:hover:border-slate-600'
                }`}
              >
                All Federations
              </button>

              <div className="h-5 w-px bg-app-tertiary dark:bg-slate-800 hidden sm:block" />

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
                        : 'bg-app-primary dark:bg-slate-950/60 border-app-primary dark:border-slate-700/80 text-app-secondary dark:text-slate-400 hover:text-app-primary dark:hover:text-slate-200 hover:border-[color:var(--border-hover)] dark:hover:border-slate-600'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center border text-[10px] ${
                        isSelected
                          ? 'bg-app-secondary border-current text-inherit dark:bg-white/20 dark:border-white/50 dark:text-white'
                          : 'border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900'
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

          {/* Athlete Omnisearch Picker */}
          <div ref={searchContainerRef} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="shard-athlete-omnisearch"
                className="text-sm font-semibold text-app-primary dark:text-slate-200"
              >
                Target Athletes by Name{' '}
                <span className="text-app-tertiary dark:text-slate-500 font-normal">(Omnisearch)</span>
              </label>
              {selectedAthletes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAthletes([])}
                  disabled={isRunning}
                  className="text-xs text-app-secondary dark:text-slate-400 hover:text-rose-900 dark:hover:text-rose-300 transition cursor-pointer disabled:opacity-50"
                >
                  Clear selected ({selectedAthletes.length})
                </button>
              )}
            </div>
            <p className="text-xs text-app-secondary dark:text-slate-400">
              Search USAW, IWF, and OWLCMS athletes by name to target their internal lifter IDs directly.
              Selecting athletes from multiple federations automatically queues one job per federation.
            </p>

            {selectedAthletes.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {selectedAthletes.map((athlete) => {
                  const fedMeta = FEDERATION_OPTIONS.find((f) => f.key === athlete.federation);
                  return (
                    <span
                      key={`${athlete.federation}:${athlete.internalId}`}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs bg-app-primary dark:bg-slate-950/90 border border-app-primary dark:border-slate-700/80 text-app-primary dark:text-slate-100"
                    >
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          fedMeta?.accentClass || 'bg-app-tertiary dark:bg-slate-800 border-[color:var(--border-hover)] dark:border-slate-600 text-app-secondary dark:text-slate-300'
                        }`}
                      >
                        {fedMeta?.shortLabel || athlete.federation.toUpperCase()}
                      </span>
                      <span className="font-medium max-w-[200px] truncate">{athlete.name}</span>
                      <span className="font-mono text-[11px] text-app-secondary dark:text-slate-400">
                        #{athlete.internalId}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveAthlete(athlete.federation, athlete.internalId)}
                        disabled={isRunning}
                        className="text-app-secondary dark:text-slate-400 hover:text-rose-900 dark:hover:text-rose-400 transition cursor-pointer disabled:opacity-50"
                        aria-label={`Remove ${athlete.name}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-app-tertiary dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="shard-athlete-omnisearch"
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!isSearchOpen) setIsSearchOpen(true);
                }}
                onFocus={() => {
                  if (searchResults.length > 0) setIsSearchOpen(true);
                }}
                disabled={isRunning}
                placeholder="Search athlete name across USAW, IWF, and OWLCMS..."
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-700/80 text-sm text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-amber-700 dark:focus:border-amber-400/70 disabled:opacity-50"
              />
              {isSearchingAthletes && (
                <Loader2 className="w-4 h-4 text-app-secondary dark:text-slate-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}

              {isSearchOpen && searchQuery.trim().length >= 2 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-64 overflow-y-auto rounded-xl border border-app-primary dark:border-slate-700 bg-app-secondary dark:bg-slate-900 shadow-md dark:shadow-2xl divide-y divide-[color:var(--border-primary)] dark:divide-slate-800">
                  {searchResults.length === 0 && !isSearchingAthletes ? (
                    <div className="p-3 text-xs text-app-secondary dark:text-slate-400">
                      No matching athletes found for &ldquo;{searchQuery.trim()}&rdquo;.
                    </div>
                  ) : (
                    searchResults.map((item) => {
                      const fedMeta = FEDERATION_OPTIONS.find((f) => f.key === item.federation);
                      return (
                        <button
                          key={`${item.federation}:${item.internalId}`}
                          type="button"
                          onClick={() => handleAddAthlete(item)}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-app-surface dark:hover:bg-slate-800/80 transition flex items-start gap-2.5 cursor-pointer"
                        >
                          <User className="w-4 h-4 mt-0.5 text-app-secondary dark:text-slate-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-app-primary dark:text-white truncate">
                                {item.name}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                                  fedMeta?.accentClass || 'bg-app-tertiary dark:bg-slate-800 border-[color:var(--border-hover)] dark:border-slate-600 text-app-secondary dark:text-slate-300'
                                }`}
                              >
                                {fedMeta?.shortLabel || item.federation.toUpperCase()}
                              </span>
                            </div>
                            {item.subLabel && (
                              <div className="text-xs text-app-secondary dark:text-slate-400 truncate mt-0.5">
                                {item.subLabel}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Optional Lifter IDs & Per-Federation Limit */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="shard-lifter-ids"
                  className="text-sm font-semibold text-app-primary dark:text-slate-200"
                >
                  Specific Internal Lifter IDs <span className="text-app-tertiary dark:text-slate-500 font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-app-tertiary dark:text-slate-500">--ids</span>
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-700/80 text-sm text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-amber-700 dark:focus:border-amber-400/70 disabled:opacity-50 disabled:cursor-not-allowed font-mono"
              />
              <p className="text-xs text-app-secondary dark:text-slate-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-app-tertiary dark:text-slate-500 shrink-0" />
                {isSingleFederationSelected ? (
                  <span>
                    Comma-separated database primary keys:{' '}
                    <code className="text-app-primary dark:text-slate-200">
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
                  className="text-sm font-semibold text-app-primary dark:text-slate-200"
                >
                  Per-Federation Cap <span className="text-app-tertiary dark:text-slate-500 font-normal">(Optional)</span>
                </label>
                <span className="text-[11px] font-mono text-app-tertiary dark:text-slate-500">--limit</span>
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-700/80 text-sm text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-amber-700 dark:focus:border-amber-400/70 disabled:opacity-50 font-mono"
              />
              <p className="text-xs text-app-secondary dark:text-slate-400">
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
                  : 'bg-app-primary dark:bg-slate-950/50 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={refreshBenchmarks}
                onChange={(e) => setRefreshBenchmarks(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-sky-800 dark:text-sky-500 focus:ring-sky-500"
              />
              <div>
                <div className="text-sm font-semibold text-app-primary dark:text-slate-200">
                  Refresh Benchmarks First
                </div>
                <p className="text-xs text-app-secondary dark:text-slate-400 mt-0.5">
                  Regenerates population statistics and historical benchmark reference files before compiling
                  shards (<code className="text-app-secondary dark:text-slate-300">--refresh-benchmarks</code>).
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                clustersOnly
                  ? 'bg-violet-500/10 border-violet-500/40'
                  : 'bg-app-primary dark:bg-slate-950/50 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={clustersOnly}
                onChange={(e) => setClustersOnly(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-violet-800 dark:text-violet-500 focus:ring-violet-500"
              />
              <div>
                <div className="text-sm font-semibold text-app-primary dark:text-slate-200">
                  Linked Clusters Only
                </div>
                <p className="text-xs text-app-secondary dark:text-slate-400 mt-0.5">
                  Rebuilds only athletes participating in cross-federation linked identity clusters (
                  <code className="text-app-secondary dark:text-slate-300">--clusters-only</code>).
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                dryRun
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-app-primary dark:bg-slate-950/50 border-app-primary dark:border-slate-800 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
              } ${isRunning ? 'opacity-60 pointer-events-none' : ''}`}
            >
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                disabled={isRunning}
                className="mt-1 rounded border-[color:var(--border-hover)] dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-amber-800 dark:text-amber-500 focus:ring-amber-500"
              />
              <div>
                <div className="text-sm font-semibold text-app-primary dark:text-slate-200">Dry Run Preview</div>
                <p className="text-xs text-app-secondary dark:text-slate-400 mt-0.5">
                  Counts planned athlete targets per federation without writing any shard files (
                  <code className="text-app-secondary dark:text-slate-300">--dry-run</code>).
                </p>
              </div>
            </label>
          </div>

          {/* Command Preview + Action Buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-app-primary dark:border-slate-800">
            <div className="flex-1 min-w-0 bg-app-primary dark:bg-slate-950/80 border border-app-primary dark:border-slate-800 rounded-xl px-3.5 py-2.5 overflow-x-auto">
              <div className="text-[10px] uppercase tracking-wider text-app-tertiary dark:text-slate-500 font-semibold mb-1">
                {plannedJobs.length > 1
                  ? `Queued Script Commands (${plannedJobs.length} Federation Jobs)`
                  : 'Queued Script Flags'}
              </div>
              <div className="space-y-1">
                {plannedJobs.map((job, idx) => (
                  <div key={idx}>
                    <code className="text-xs text-amber-800 dark:text-amber-300 font-mono whitespace-nowrap">
                      rebuild_athlete_shards {job.flags.join(' ')}
                    </code>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {activeRun && isCancellableAdminScriptRunStatus(activeRun.status) && (
                <button
                  type="button"
                  onClick={handleCancelRun}
                  disabled={isCancelling}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-900 dark:text-rose-200 transition cursor-pointer disabled:opacity-50"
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
                disabled={isRunning || (!hasSelectedAthletes && selectedFederations.length === 0)}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  dryRun
                    ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white'
                    : 'bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white'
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
                    ? plannedJobs.length > 1
                      ? `Queue ${plannedJobs.length} Dry-Run Previews`
                      : 'Queue Dry-Run Preview'
                    : plannedJobs.length > 1
                    ? `Queue ${plannedJobs.length} Shard Rebuilds`
                    : 'Queue Shard Rebuild'}
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Status Alerts */}
        {queuedBatchNotice && (
          <div className="mt-5 p-4 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-500/40 flex items-start gap-3 text-sm text-sky-900 dark:text-sky-200">
            <Info className="w-5 h-5 text-sky-800 dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sky-900 dark:text-sky-100">Multiple Federation Jobs Queued</div>
              <p className="text-xs text-sky-900 dark:text-sky-200/90 mt-0.5">{queuedBatchNotice}</p>
            </div>
          </div>
        )}
        {errorMsg && (
          <div className="mt-5 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-500/40 flex items-start gap-3 text-sm text-rose-900 dark:text-rose-200">
            <XCircle className="w-5 h-5 text-rose-800 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-rose-900 dark:text-rose-100">Rebuild Error</div>
              <p className="text-xs text-rose-900 dark:text-rose-200/90 mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        {cancelledMsg && (
          <div className="mt-5 p-4 rounded-xl bg-app-tertiary dark:bg-slate-800/70 border border-[color:var(--border-hover)] dark:border-slate-600/60 flex items-start gap-3 text-sm text-app-primary dark:text-slate-200">
            <AlertTriangle className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-app-primary dark:text-white">Run Cancelled</div>
              <p className="text-xs text-app-secondary dark:text-slate-300 mt-0.5">{cancelledMsg}</p>
            </div>
          </div>
        )}
      </div>

      {/* Structured Completion Summary */}
      {summary && (
        <div className="bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 rounded-2xl p-6 shadow-sm dark:shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-5 h-5 ${
                  (summary.failures ?? 0) > 0 ? 'text-amber-800 dark:text-amber-400' : 'text-emerald-800 dark:text-emerald-400'
                }`}
              />
              <h3 className="text-lg font-bold text-app-primary dark:text-white">Shard Rebuild Summary</h3>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {summary.isDryRun && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300">
                  Dry Run
                </span>
              )}
              {summary.clustersOnly && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-500/15 border border-violet-500/30 text-violet-800 dark:text-violet-300">
                  Linked Clusters Only
                </span>
              )}
              {summary.refreshBenchmarks && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/15 border border-sky-500/30 text-sky-800 dark:text-sky-300">
                  Benchmarks Refreshed
                </span>
              )}
              {Array.isArray(summary.federations) && summary.federations.length > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-app-tertiary dark:bg-slate-800 border border-app-primary dark:border-slate-700 text-app-secondary dark:text-slate-300">
                  {summary.federations.map((f) => f.toUpperCase()).join(', ')}
                </span>
              )}
            </div>
          </div>

          {/* Top-level KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-xs text-app-secondary dark:text-slate-400">Targets Planned</div>
              <div className="text-2xl font-bold text-app-primary dark:text-white mt-1">
                {(summary.targetsPlanned ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-xs text-app-secondary dark:text-slate-400">Targets Processed</div>
              <div className="text-2xl font-bold text-sky-800 dark:text-sky-300 mt-1">
                {(summary.targetsProcessed ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-xs text-app-secondary dark:text-slate-400">Total Shards Written</div>
              <div className="text-2xl font-bold text-emerald-800 dark:text-emerald-300 mt-1">
                {(summary.totalShardsWritten ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-xs text-app-secondary dark:text-slate-400">Failures</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  (summary.failures ?? 0) > 0 ? 'text-rose-800 dark:text-rose-400' : 'text-app-secondary dark:text-slate-300'
                }`}
              >
                {(summary.failures ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-app-primary dark:bg-slate-950/70 border border-app-primary dark:border-slate-800">
              <div className="text-xs text-app-secondary dark:text-slate-400">Execution Time</div>
              <div className="text-2xl font-bold text-app-primary dark:text-slate-200 mt-1">
                {formatDurationMs(summary.executionTimeMs)}
              </div>
            </div>
          </div>

          {/* Per-Federation Breakdown Table */}
          {byFederationEntries.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-app-primary dark:border-slate-800">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-app-primary dark:bg-slate-950/80 border-b border-app-primary dark:border-slate-800 text-xs uppercase tracking-wider text-app-secondary dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Federation</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Targets</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Processed</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Shards Written</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Failures</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--border-primary)] dark:divide-slate-800/80">
                  {byFederationEntries.map(([fedKey, stats]) => (
                    <tr key={fedKey} className="hover:bg-app-surface dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 px-4 font-medium text-app-primary dark:text-slate-200">
                        {FEDERATION_DISPLAY_NAMES[fedKey.toLowerCase()] || fedKey.toUpperCase()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-app-secondary dark:text-slate-300">
                        {(stats?.targets ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-sky-800 dark:text-sky-300">
                        {(stats?.processed ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-800 dark:text-emerald-300">
                        {(stats?.shardsWritten ?? 0).toLocaleString()}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono ${
                          (stats?.failures ?? 0) > 0 ? 'text-rose-800 dark:text-rose-400 font-semibold' : 'text-app-secondary dark:text-slate-400'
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
        <div className="bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between px-4 py-3 bg-app-primary dark:bg-slate-950/80 border-b border-app-primary dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowLogs((prev) => !prev)}
              className="flex items-center gap-2 text-sm font-semibold text-app-primary dark:text-slate-200 hover:text-app-primary dark:hover:text-white cursor-pointer"
            >
              {showLogs ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              <Terminal className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              <span>Live Worker Console</span>
              {activeRun && (
                <span className="text-xs font-mono text-app-secondary dark:text-slate-400 ml-1">
                  (Run #{activeRun.id})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleCopyLogs}
              disabled={!logs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 transition cursor-pointer disabled:opacity-40"
            >
              {copiedLogs ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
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
              className="bg-app-primary text-app-primary dark:bg-slate-950/90 dark:text-slate-300 p-4 text-xs font-mono max-h-96 overflow-auto whitespace-pre-wrap break-words leading-relaxed"
            >
              {logs || <span className="text-app-tertiary dark:text-slate-400">{isRunning ? 'Waiting for worker output...' : 'No console output recorded.'}</span>}
            </pre>
          )}
        </div>
      )}

      {/* Recent Runs History */}
      <div className="bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
        <div className="flex items-center justify-between px-5 py-3.5 bg-app-primary dark:bg-slate-950/60 border-b border-app-primary dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="flex items-center gap-2 text-sm font-semibold text-app-primary dark:text-slate-200 hover:text-app-primary dark:hover:text-white cursor-pointer"
          >
            {showHistory ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            <History className="w-4 h-4 text-app-secondary dark:text-slate-400" />
            <span>Recent Shard Rebuild Runs</span>
            <span className="text-xs text-app-tertiary dark:text-slate-500 font-normal">({recentRuns.length})</span>
          </button>

          <button
            type="button"
            onClick={fetchRecentRuns}
            disabled={loadingHistory}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {showHistory && (
          <div className="divide-y divide-[color:var(--border-primary)] dark:divide-slate-800/80">
            {recentRuns.length === 0 ? (
              <div className="p-6 text-center text-xs text-app-tertiary dark:text-slate-500">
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
                      isSelected ? 'bg-amber-500/10' : 'hover:bg-app-surface dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-semibold text-app-primary dark:text-white">
                          Run #{run.id}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getAdminScriptRunStatusBadgeClass(
                            run.status
                          )}`}
                        >
                          {run.status}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-app-secondary dark:text-slate-400">
                          <Clock className="w-3 h-3" />
                          {formatEasternTimestamp(run.created_at)}
                        </span>
                        {run.duration_ms !== null && run.duration_ms !== undefined && (
                          <span className="text-xs text-app-tertiary dark:text-slate-500 font-mono">
                            ({formatDurationMs(run.duration_ms)})
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-app-secondary dark:text-slate-400 truncate">
                        {Array.isArray(run.args_json) && run.args_json.length > 0
                          ? run.args_json.join(' ')
                          : run.command_preview || '—'}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs shrink-0">
                      {runSummary && typeof runSummary.totalShardsWritten === 'number' && (
                        <div className="text-right">
                          <span className="text-emerald-800 dark:text-emerald-300 font-mono font-semibold">
                            {runSummary.totalShardsWritten.toLocaleString()}
                          </span>{' '}
                          <span className="text-app-secondary dark:text-slate-400">shards</span>
                          {typeof runSummary.targetsProcessed === 'number' && (
                            <span className="text-app-tertiary dark:text-slate-500 ml-1.5">
                              ({runSummary.targetsProcessed.toLocaleString()} targets)
                            </span>
                          )}
                        </div>
                      )}
                      <span className="text-xs font-medium text-amber-800 dark:text-amber-300">Inspect</span>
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
