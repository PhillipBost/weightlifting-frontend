export type AdminScriptRunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'SUCCESS'
  | 'FAILED';

export function isTerminalAdminScriptRunStatus(status?: AdminScriptRunStatus | null): boolean {
  return status === 'SUCCESS' || status === 'FAILED' || status === 'CANCELLED';
}

export function isCancellableAdminScriptRunStatus(status?: AdminScriptRunStatus | null): boolean {
  return status === 'QUEUED' || status === 'RUNNING';
}

export function getAdminScriptRunStatusBadgeClass(status?: AdminScriptRunStatus | null): string {
  switch (status) {
    case 'SUCCESS':
      return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
    case 'FAILED':
      return 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30';
    case 'CANCEL_REQUESTED':
      return 'bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/30';
    case 'CANCELLED':
      return 'bg-slate-500/15 text-app-secondary dark:text-slate-300 border-slate-500/30';
    case 'QUEUED':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
    case 'RUNNING':
    default:
      return 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30';
  }
}

export async function cancelAdminScriptRun(runId: number): Promise<AdminScriptRunRecord> {
  const res = await fetch('/api/admin/script-runs/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.run) {
    throw new Error(data.error || `Failed to cancel Run #${runId} (HTTP ${res.status})`);
  }
  return data.run as AdminScriptRunRecord;
}

export interface AdminScriptRunRecord {
  id: number;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  duration_ms?: number | null;
  triggered_by?: string | null;
  script_key: string;
  args_json?: string[];
  command_preview?: string | null;
  status: AdminScriptRunStatus;
  exit_code?: number | null;
  summary_json?: Record<string, any> | null;
  console_logs?: string | null;
  error_message?: string | null;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function pollAdminScriptRun({
  endpoint,
  runId,
  initialRun,
  intervalMs = 2000,
  timeoutMs = 20 * 60 * 1000,
  signal,
  onUpdate,
}: {
  endpoint: string;
  runId: number;
  initialRun?: AdminScriptRunRecord | null;
  intervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onUpdate?: (run: AdminScriptRunRecord) => void;
}): Promise<AdminScriptRunRecord> {
  const deadline = Date.now() + timeoutMs;
  let latestRun: AdminScriptRunRecord | null = initialRun ?? null;

  if (latestRun && onUpdate) {
    onUpdate(latestRun);
  }
  if (latestRun && isTerminalAdminScriptRunStatus(latestRun.status)) {
    return latestRun;
  }

  while (true) {
    await sleepWithAbort(intervalMs, signal);

    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for background Run #${runId} to finish.`);
    }

    try {
      const res = await fetch(`${endpoint}?runId=${runId}`, {
        cache: 'no-store',
        signal,
      });
      const data = await res.json();
      if (res.ok && data.success && data.run) {
        latestRun = data.run as AdminScriptRunRecord;
        onUpdate?.(latestRun);

        if (isTerminalAdminScriptRunStatus(latestRun.status)) {
          return latestRun;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      // Keep polling through transient network glitches
    }
  }
}
