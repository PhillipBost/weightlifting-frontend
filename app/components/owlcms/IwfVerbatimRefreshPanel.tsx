"use client";

import React, { useState, useRef, useEffect } from 'react';
import { LocalhostBadge, LocalhostNotice, useIsLocalhost } from './LocalExecution';
import {
  FileText,
  Play,
  Square,
  Loader2,
  Terminal,
  Copy,
  Check,
  CheckCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Info,
} from 'lucide-react';

type RefreshScopeType = 'event_id' | 'year' | 'year_range' | 'all';

interface VerbatimRefreshSummary {
  eventsProcessed?: number;
  resultsUpdated?: number;
  liftersSynced?: number;
  lockedSkipped?: number;
  errors?: number;
}

/**
 * Local headful Chrome runner for scripts/maintenance/refresh-iwf-verbatim-names.js.
 * Re-scrapes IWF events over a single shared Chrome session (with 1-click Cloudflare
 * verification), updates iwf_meet_results.lifter_name verbatim per competition
 * (respecting manual_override = true), and syncs iwf_lifters.athlete_name from each
 * lifter's chronologically latest competition.
 */
export function IwfVerbatimRefreshPanel({ onRunComplete }: { onRunComplete?: () => void }) {
  const isLocalhost = useIsLocalhost();
  const currentYear = new Date().getFullYear().toString();
  const [scopeType, setScopeType] = useState<RefreshScopeType>('event_id');
  const [eventId, setEventId] = useState<string>('');
  const [year, setYear] = useState<string>(currentYear);
  const [fromYear, setFromYear] = useState<string>('2018');
  const [toYear, setToYear] = useState<string>(currentYear);
  const [offset, setOffset] = useState<string>('');
  const [limit, setLimit] = useState<string>('');
  const [delay, setDelay] = useState<string>('');
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [skipLifterSync, setSkipLifterSync] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveLogs, setLiveLogs] = useState<string>('');
  const [summary, setSummary] = useState<VerbatimRefreshSummary | null>(null);
  const [completedArgs, setCompletedArgs] = useState<string[] | null>(null);
  const [showLogs, setShowLogs] = useState<boolean>(true);
  const [copiedLogs, setCopiedLogs] = useState<boolean>(false);
  const [autoScrollLogs, setAutoScrollLogs] = useState<boolean>(true);

  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const lastScrollTopRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const el = logContainerRef.current;
    if (autoScrollLogs && el) {
      isProgrammaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  }, [liveLogs, autoScrollLogs]);

  const handleLogScroll = () => {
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

  const jumpToBottom = () => {
    setAutoScrollLogs(true);
    const el = logContainerRef.current;
    if (el) {
      isProgrammaticScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  };

  const handleCopyLogs = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!liveLogs) return;
    try {
      await navigator.clipboard.writeText(liveLogs);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAbort = () => {
    abortControllerRef.current?.abort();
  };

  const handleRun = async () => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsRunning(true);
    setErrorMessage(null);
    setSummary(null);
    setCompletedArgs(null);
    setLiveLogs('');
    setAutoScrollLogs(true);
    setShowLogs(true);
    setStatusMessage('Launching local headful Chrome session for IWF verbatim name refresh...');

    try {
      const res = await fetch('/api/admin/iwf-verbatim-refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        body: JSON.stringify({
          scopeType,
          event_id: eventId.trim(),
          year: year.trim(),
          fromYear: fromYear.trim(),
          toYear: toYear.trim(),
          offset: offset.trim(),
          limit: limit.trim(),
          delay: delay.trim(),
          dryRun,
          skipLifterSync,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream')) {
        const data = await res.json();
        if (!res.ok || !data.success) {
          setErrorMessage(data.error || 'Verbatim name refresh failed.');
        } else {
          setSummary(data.summary || null);
          setCompletedArgs(data.args || null);
          setLiveLogs(data.logs || '');
        }
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        setErrorMessage('Failed to attach to verbatim name refresh log stream.');
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          const payloadStr = dataLines.join('\n');
          let payload: any = null;
          try {
            payload = JSON.parse(payloadStr);
          } catch {
            continue;
          }

          if (eventName === 'status') {
            setStatusMessage(payload.message || 'Running verbatim name refresh...');
          } else if (eventName === 'log') {
            setLiveLogs((prev) => prev + (payload.text || ''));
          } else if (eventName === 'error') {
            setErrorMessage(payload.error || 'Verbatim name refresh failed.');
            if (payload.summary) setSummary(payload.summary);
          } else if (eventName === 'done') {
            setSummary(payload.summary || {});
            setCompletedArgs(payload.args || null);
            setStatusMessage(null);
            if (payload.logs && !liveLogs) {
              setLiveLogs(payload.logs);
            }
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setStatusMessage(null);
        setErrorMessage('Verbatim name refresh cancelled by admin.');
      } else {
        setErrorMessage(err?.message || 'Unexpected error during verbatim name refresh.');
      }
    } finally {
      setIsRunning(false);
      setStatusMessage(null);
      abortControllerRef.current = null;
      onRunComplete?.();
    }
  };

  const hasSummaryMetrics =
    summary !== null &&
    (summary.eventsProcessed !== undefined ||
      summary.resultsUpdated !== undefined ||
      summary.liftersSynced !== undefined ||
      summary.lockedSkipped !== undefined ||
      summary.errors !== undefined);

  return (
    <div className="p-5 rounded-2xl bg-app-secondary dark:bg-slate-900/90 border border-app-primary dark:border-slate-800 space-y-4 shadow-sm dark:shadow-xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-300 dark:border-teal-800/60 text-teal-800 dark:text-teal-400 mt-0.5">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-app-primary dark:text-white flex items-center gap-2 flex-wrap">
              <span>Historical IWF Verbatim Name Refresh</span>
              <LocalhostBadge />
            </h3>
            <p className="text-xs text-app-secondary dark:text-slate-400 mt-0.5 max-w-3xl">
              Re-scrapes historical IWF events over a single shared Chrome window (1-click Cloudflare verification) to preserve exact verbatim token order and casing on{' '}
              <code className="text-app-secondary dark:text-slate-300">iwf_meet_results.lifter_name</code> (respecting{' '}
              <code className="text-app-secondary dark:text-slate-300">manual_override = true</code>) and sync{' '}
              <code className="text-app-secondary dark:text-slate-300">iwf_lifters.athlete_name</code> from each lifter&apos;s latest competition.
            </p>
          </div>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Scope & Target */}
        <div className="lg:col-span-5 p-4 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800/80 space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-app-secondary dark:text-slate-400 mb-1.5">
              Event Scope
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'event_id', label: 'Event ID' },
                  { id: 'year', label: 'Single Year' },
                  { id: 'year_range', label: 'Year Range' },
                  { id: 'all', label: 'All Events' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setScopeType(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                    scopeType === opt.id
                      ? 'bg-teal-700 dark:bg-teal-600/90 text-white border-teal-500 shadow'
                      : 'bg-app-secondary dark:bg-slate-900 text-app-secondary dark:text-slate-400 border-app-primary dark:border-slate-800 hover:text-app-primary dark:hover:text-slate-200 hover:border-[color:var(--border-hover)] dark:hover:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {scopeType === 'event_id' && (
            <div>
              <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                IWF Event ID or URL (<code className="text-app-secondary dark:text-slate-400">--event-id</code>)
              </label>
              <input
                type="text"
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                disabled={isRunning}
                placeholder="e.g. 661 or https://iwf.sport/results/results-by-events/?event_id=661"
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
              />
            </div>
          )}

          {scopeType === 'year' && (
            <div>
              <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                Competition Year (<code className="text-app-secondary dark:text-slate-400">--year</code>)
              </label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                disabled={isRunning}
                min={1990}
                max={2100}
                placeholder="2025"
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
              />
            </div>
          )}

          {scopeType === 'year_range' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  From Year (<code className="text-app-secondary dark:text-slate-400">--from-year</code>)
                </label>
                <input
                  type="number"
                  value={fromYear}
                  onChange={(e) => setFromYear(e.target.value)}
                  disabled={isRunning}
                  min={1990}
                  max={2100}
                  placeholder="2018"
                  className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                  To Year (<code className="text-app-secondary dark:text-slate-400">--to-year</code>)
                </label>
                <input
                  type="number"
                  value={toYear}
                  onChange={(e) => setToYear(e.target.value)}
                  disabled={isRunning}
                  min={1990}
                  max={2100}
                  placeholder={currentYear}
                  className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
                />
              </div>
            </div>
          )}

          {scopeType === 'all' && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Scans all historical IWF events in order. Pair with <strong>Offset</strong> and <strong>Limit</strong> to process large backfills in safe batches.
              </span>
            </div>
          )}
        </div>

        {/* Batching & Execution Options */}
        <div className="lg:col-span-7 p-4 rounded-xl bg-app-primary dark:bg-slate-950/60 border border-app-primary dark:border-slate-800/80 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                Offset (<code className="text-app-secondary dark:text-slate-400">--offset</code>)
              </label>
              <input
                type="number"
                value={offset}
                onChange={(e) => setOffset(e.target.value)}
                disabled={isRunning}
                min={0}
                placeholder="Optional (0)"
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                Limit (<code className="text-app-secondary dark:text-slate-400">--limit</code>)
              </label>
              <input
                type="number"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                disabled={isRunning}
                min={1}
                placeholder="Optional (all)"
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-app-secondary dark:text-slate-300 mb-1">
                Delay ms (<code className="text-app-secondary dark:text-slate-400">--delay</code>)
              </label>
              <input
                type="number"
                value={delay}
                onChange={(e) => setDelay(e.target.value)}
                disabled={isRunning}
                min={0}
                placeholder="Script default"
                className="w-full px-3 py-2 rounded-xl bg-app-primary dark:bg-slate-950 border border-app-primary dark:border-slate-800 text-xs text-app-primary dark:text-white placeholder-[color:var(--text-tertiary)] dark:placeholder-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-500"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-app-primary dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                disabled={isRunning}
                className="mt-0.5 rounded border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 text-amber-800 dark:text-amber-500 focus:ring-0"
              />
              <div className="text-xs">
                <span className="font-semibold text-app-primary dark:text-slate-200">
                  Dry Run ({dryRun ? '--dry-run' : '--live'})
                </span>
                <p className="text-[11px] text-app-secondary dark:text-slate-400">
                  Default safe mode. Uncheck to pass <code className="text-app-secondary dark:text-slate-300">--live</code> and write verbatim names to Supabase.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipLifterSync}
                onChange={(e) => setSkipLifterSync(e.target.checked)}
                disabled={isRunning}
                className="mt-0.5 rounded border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 text-teal-800 dark:text-teal-500 focus:ring-0"
              />
              <div className="text-xs">
                <span className="font-semibold text-app-primary dark:text-slate-200">
                  Skip Lifter Roster Sync (<code className="text-app-secondary dark:text-slate-400">--skip-lifter-sync</code>)
                </span>
                <p className="text-[11px] text-app-secondary dark:text-slate-400">
                  Updates <code className="text-app-secondary dark:text-slate-300">iwf_meet_results.lifter_name</code> only without syncing <code className="text-app-secondary dark:text-slate-300">iwf_lifters.athlete_name</code>.
                </p>
              </div>
            </label>
          </div>

          {!isLocalhost && <LocalhostNotice />}
          <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
            <span className="text-[11px] text-app-secondary dark:text-slate-400">
              Runs <code className="text-app-secondary dark:text-slate-300">scripts/maintenance/refresh-iwf-verbatim-names.js</code> and logs to Pipeline Run History.
            </span>

            <div className="flex items-center gap-2">
              {isRunning && (
                <button
                  type="button"
                  onClick={handleAbort}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-700 dark:bg-rose-600/90 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRun}
                disabled={!isLocalhost || isRunning}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white transition shadow cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  dryRun
                    ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500'
                    : 'bg-teal-700 dark:bg-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500'
                }`}
              >
                {isRunning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Running Refresh...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{dryRun ? 'Run Verbatim Refresh (Dry Run)' : 'Run Verbatim Refresh (Live)'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Live Status / Error / Completion Banner */}
      {statusMessage && (
        <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-300 dark:border-teal-800/60 text-xs text-teal-900 dark:text-teal-200 flex items-center gap-2">
          <Loader2 className="w-4 h-4 text-teal-800 dark:text-teal-400 animate-spin shrink-0" />
          <span className="font-mono break-all">{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800/60 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {!isRunning && !errorMessage && completedArgs && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle className="w-4 h-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
            <span>
              IWF Verbatim Name Refresh completed ({dryRun ? 'Dry Run' : 'Live Write'})
            </span>
          </div>
          {hasSummaryMetrics && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-emerald-900 dark:text-emerald-100/90 pl-6">
              {summary?.eventsProcessed !== undefined && (
                <span>Events: <strong>{summary.eventsProcessed}</strong></span>
              )}
              {summary?.resultsUpdated !== undefined && (
                <span>Results updated: <strong>{summary.resultsUpdated}</strong></span>
              )}
              {summary?.liftersSynced !== undefined && (
                <span>Lifters synced: <strong>{summary.liftersSynced}</strong></span>
              )}
              {summary?.lockedSkipped !== undefined && (
                <span>Locked skipped: <strong>{summary.lockedSkipped}</strong></span>
              )}
              {summary?.errors !== undefined && (
                <span>Errors: <strong>{summary.errors}</strong></span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Streaming Console Output */}
      {(liveLogs || isRunning) && (
        <div className="rounded-xl bg-app-primary dark:bg-slate-950/90 border border-app-primary dark:border-slate-800 overflow-hidden">
          <div
            onClick={() => setShowLogs((prev) => !prev)}
            className="px-3.5 py-2 bg-app-secondary dark:bg-slate-900/90 border-b border-app-primary dark:border-slate-800 flex items-center justify-between cursor-pointer select-none"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-app-secondary dark:text-slate-300">
              {showLogs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <Terminal className="w-3.5 h-3.5 text-teal-800 dark:text-teal-400" />
              <span>Live Verbatim Name Refresh Console</span>
            </div>
            <div className="flex items-center gap-2">
              {!autoScrollLogs && showLogs && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    jumpToBottom();
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-semibold bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-800/70 hover:bg-teal-100 dark:hover:bg-teal-900/80 transition cursor-pointer"
                >
                  Jump to Latest
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyLogs}
                disabled={!liveLogs}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-app-tertiary dark:bg-slate-800 hover:bg-app-surface dark:hover:bg-slate-700 text-app-secondary dark:text-slate-300 transition cursor-pointer disabled:opacity-40"
              >
                {copiedLogs ? <Check className="w-3 h-3 text-emerald-800 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLogs ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {showLogs && (
            <pre
              ref={logContainerRef}
              onScroll={handleLogScroll}
              className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-300 p-3.5 text-[11px] font-mono max-h-72 overflow-y-auto whitespace-pre-wrap break-all leading-relaxed select-text cursor-text"
            >
              {liveLogs || <span className="text-app-tertiary dark:text-slate-400">Waiting for script output...</span>}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
