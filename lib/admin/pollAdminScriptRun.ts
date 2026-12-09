export type AdminScriptRunStatus = 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED';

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

        if (latestRun.status === 'SUCCESS' || latestRun.status === 'FAILED') {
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
