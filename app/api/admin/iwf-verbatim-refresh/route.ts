import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'child_process';
import path from 'path';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

function getSupabaseAdmin() {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(`${basicAuthUser}:${basicAuthPass}`).toString('base64')}`;
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders },
  });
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

function parseOptionalNonNegInt(value: unknown): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
}

function buildRefreshArgs(body: Record<string, any>): {
  args: string[];
  meta: {
    scopeType: 'event_id' | 'year' | 'year_range' | 'all';
    scopeLabel: string;
    eventId: string | null;
    year: number | null;
    fromYear: number | null;
    toYear: number | null;
    offset: number | null;
    limit: number | null;
    delay: number | null;
    dryRun: boolean;
    skipLifterSync: boolean;
  };
  error?: string;
} {
  const scopeType = (body?.scopeType || 'event_id') as 'event_id' | 'year' | 'year_range' | 'all';
  const dryRun = body?.dryRun !== false;
  const skipLifterSync = Boolean(body?.skipLifterSync);

  const args: string[] = [];
  let eventId: string | null = null;
  let year: number | null = null;
  let fromYear: number | null = null;
  let toYear: number | null = null;
  let scopeLabel = '';

  const emptyMeta = {
    scopeType,
    scopeLabel: '',
    eventId: null,
    year: null,
    fromYear: null,
    toYear: null,
    offset: null,
    limit: null,
    delay: null,
    dryRun,
    skipLifterSync,
  };

  switch (scopeType) {
    case 'event_id': {
      const cleanId = extractEventId(body?.event_id);
      if (!cleanId || !/^\d+$/.test(cleanId)) {
        return {
          args: [],
          meta: emptyMeta,
          error: 'A valid numeric IWF Event ID or iwf.sport event URL is required for Event ID scope.',
        };
      }
      eventId = cleanId;
      scopeLabel = `Event #${cleanId}`;
      args.push('--event-id', cleanId);
      break;
    }
    case 'year': {
      const parsedYear = Number(body?.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > 2100) {
        return {
          args: [],
          meta: emptyMeta,
          error: 'A valid 4-digit year (1990–2100) is required for Single Year scope.',
        };
      }
      year = parsedYear;
      scopeLabel = `Year ${parsedYear}`;
      args.push('--year', String(parsedYear));
      break;
    }
    case 'year_range': {
      const rawFrom = body?.fromYear !== undefined && String(body.fromYear).trim() !== '' ? Number(body.fromYear) : null;
      const rawTo = body?.toYear !== undefined && String(body.toYear).trim() !== '' ? Number(body.toYear) : null;
      if (rawFrom === null && rawTo === null) {
        return {
          args: [],
          meta: emptyMeta,
          error: 'Provide at least a From Year or To Year for Year Range scope.',
        };
      }
      if (rawFrom !== null && (!Number.isInteger(rawFrom) || rawFrom < 1990 || rawFrom > 2100)) {
        return { args: [], meta: emptyMeta, error: 'From Year must be a valid 4-digit year (1990–2100).' };
      }
      if (rawTo !== null && (!Number.isInteger(rawTo) || rawTo < 1990 || rawTo > 2100)) {
        return { args: [], meta: emptyMeta, error: 'To Year must be a valid 4-digit year (1990–2100).' };
      }
      if (rawFrom !== null && rawTo !== null && rawFrom > rawTo) {
        return { args: [], meta: emptyMeta, error: 'From Year must be less than or equal to To Year.' };
      }
      fromYear = rawFrom;
      toYear = rawTo;
      if (fromYear !== null) args.push('--from-year', String(fromYear));
      if (toYear !== null) args.push('--to-year', String(toYear));
      scopeLabel =
        fromYear !== null && toYear !== null
          ? `Years ${fromYear}–${toYear}`
          : fromYear !== null
            ? `From ${fromYear}+`
            : `Through ${toYear}`;
      break;
    }
    case 'all': {
      scopeLabel = 'All Historical Events';
      break;
    }
    default:
      return { args: [], meta: emptyMeta, error: `Unsupported scopeType: ${String(scopeType)}` };
  }

  const offset = parseOptionalNonNegInt(body?.offset);
  if (offset !== null && Number.isNaN(offset)) {
    return { args: [], meta: emptyMeta, error: 'Offset must be a non-negative integer.' };
  }
  if (offset !== null) args.push('--offset', String(offset));

  const limit = parseOptionalNonNegInt(body?.limit);
  if (limit !== null && (Number.isNaN(limit) || limit < 1)) {
    return { args: [], meta: emptyMeta, error: 'Limit must be a positive integer.' };
  }
  if (limit !== null) args.push('--limit', String(limit));

  const delay = parseOptionalNonNegInt(body?.delay);
  if (delay !== null && Number.isNaN(delay)) {
    return { args: [], meta: emptyMeta, error: 'Delay must be a non-negative integer (milliseconds).' };
  }
  if (delay !== null) args.push('--delay', String(delay));

  args.push(dryRun ? '--dry-run' : '--live');
  if (skipLifterSync) args.push('--skip-lifter-sync');

  return {
    args,
    meta: {
      scopeType,
      scopeLabel,
      eventId,
      year,
      fromYear,
      toYear,
      offset,
      limit,
      delay,
      dryRun,
      skipLifterSync,
    },
  };
}

function parseRefreshSummary(rawLogs: string) {
  const eventsProcessedMatch = rawLogs.match(/Events\s+(?:processed|scanned|scraped):\s*(\d+)/i);
  const resultsUpdatedMatch = rawLogs.match(/(?:Results|Rows)\s+(?:updated|would\s+update|changed):\s*(\d+)/i);
  const liftersSyncedMatch = rawLogs.match(/(?:Lifters|Roster\s+names)\s+(?:synced|updated|would\s+update):\s*(\d+)/i);
  const lockedSkippedMatch = rawLogs.match(/(?:manual_override|locked)\s+(?:skipped|preserved):\s*(\d+)/i);
  const errorsMatch = rawLogs.match(/Errors:\s*(\d+)/i);

  return {
    eventsProcessed: eventsProcessedMatch ? Number(eventsProcessedMatch[1]) : undefined,
    resultsUpdated: resultsUpdatedMatch ? Number(resultsUpdatedMatch[1]) : undefined,
    liftersSynced: liftersSyncedMatch ? Number(liftersSyncedMatch[1]) : undefined,
    lockedSkipped: lockedSkippedMatch ? Number(lockedSkippedMatch[1]) : undefined,
    errors: errorsMatch ? Number(errorsMatch[1]) : undefined,
  };
}

function killChildProcessTree(child: ReturnType<typeof spawn>) {
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore process cleanup errors
  }
}

function runRefreshProcess({
  scriptPath,
  args,
  cwd,
  env,
  onChunk,
  signal,
}: {
  scriptPath: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  onChunk?: (text: string) => void;
  signal?: AbortSignal;
}): Promise<{ code: number; combinedLogs: string; aborted: boolean }> {
  return new Promise((resolve, reject) => {
    let combinedLogs = '';
    let aborted = Boolean(signal?.aborted);
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env,
      windowsHide: false,
    });

    const onAbort = () => {
      aborted = true;
      killChildProcessTree(child);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    child.stdout.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      combinedLogs += text;
      onChunk?.(text);
    });

    child.stderr.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      combinedLogs += text;
      onChunk?.(text);
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ code: code ?? 0, combinedLogs, aborted });
    });
  });
}

/**
 * Runs scripts/maintenance/refresh-iwf-verbatim-names.js via the local headful Chrome
 * session (1-click Cloudflare verification), streaming live logs over SSE and persisting
 * run audit records in public.iwf_pipeline_runs.
 */
export async function POST(req: NextRequest) {
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Admin authentication required.' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Forbidden: Admin access required.' }, { status: 403 });
    }

    const body = await req.json();
    const { args, meta, error: argError } = buildRefreshArgs(body);
    if (argError) {
      return NextResponse.json({ success: false, error: argError }, { status: 400 });
    }

    const repoRoot =
      process.env.WEIGHTLIFTING_DB_REPO_PATH ||
      'C:\\Users\\PB\\Desktop\\Bost Laboratory Services\\Weightlifting\\weightlifting-database';
    const refreshScript = path.join(repoRoot, 'scripts', 'maintenance', 'refresh-iwf-verbatim-names.js');

    const childEnv = {
      ...process.env,
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      IWF_HEADLESS: 'false',
    };

    const mode: 'single_event' | 'full_year' = meta.scopeType === 'event_id' ? 'single_event' : 'full_year';
    const startTime = Date.now();

    let runId: number | null = null;
    try {
      const { data: runRecord, error: insertError } = await supabaseAdmin
        .from('iwf_pipeline_runs')
        .insert({
          mode,
          event_id: meta.eventId,
          url: null,
          year: meta.year ?? meta.fromYear ?? null,
          athlete_name: null,
          dry_run: meta.dryRun,
          force: false,
          status: 'RUNNING',
          triggered_by: user.id,
          import_stats: {
            verbatimNameRefresh: true,
            scopeType: meta.scopeType,
            scopeLabel: meta.scopeLabel,
            fromYear: meta.fromYear,
            toYear: meta.toYear,
            offset: meta.offset,
            limit: meta.limit,
            delay: meta.delay,
            skipLifterSync: meta.skipLifterSync,
            args,
          },
        })
        .select('id')
        .single();

      if (insertError) {
        console.error('[IWF_VERBATIM_REFRESH] Initial insert error in iwf_pipeline_runs:', insertError);
      } else if (runRecord?.id) {
        runId = runRecord.id;
      }
    } catch (insertErr) {
      console.warn('[IWF_VERBATIM_REFRESH] Failed to initialize iwf_pipeline_runs record:', insertErr);
    }

    const recordRunCompletion = async ({
      status,
      exitCode,
      combinedLogs,
      errorMessage,
    }: {
      status: 'SUCCESS' | 'FAILED' | 'CANCELLED';
      exitCode?: number;
      combinedLogs?: string;
      errorMessage?: string;
    }) => {
      try {
        const durationSeconds = Number(((Date.now() - startTime) / 1000).toFixed(2));
        const sanitizedLogs = (combinedLogs || '').replace(/\u0000/g, '').trim();
        const parsedCounts = parseRefreshSummary(sanitizedLogs);
        const importStats = {
          verbatimNameRefresh: true,
          scopeType: meta.scopeType,
          scopeLabel: meta.scopeLabel,
          fromYear: meta.fromYear,
          toYear: meta.toYear,
          offset: meta.offset,
          limit: meta.limit,
          delay: meta.delay,
          skipLifterSync: meta.skipLifterSync,
          args,
          ...parsedCounts,
        };

        const updatePayload = {
          status,
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          duration_seconds: durationSeconds,
          exit_code: exitCode ?? (status === 'SUCCESS' ? 0 : 1),
          error_message: errorMessage || null,
          import_stats: importStats,
          logs: sanitizedLogs || errorMessage || '',
        };

        if (runId) {
          const { error: updateError } = await supabaseAdmin
            .from('iwf_pipeline_runs')
            .update(updatePayload)
            .eq('id', runId);
          if (!updateError) return;
          console.error('[IWF_VERBATIM_REFRESH] Update error in recordRunCompletion:', updateError);
        }

        await supabaseAdmin.from('iwf_pipeline_runs').insert({
          mode,
          event_id: meta.eventId,
          url: null,
          year: meta.year ?? meta.fromYear ?? null,
          athlete_name: null,
          dry_run: meta.dryRun,
          force: false,
          triggered_by: user.id,
          ...updatePayload,
        });
      } catch (err) {
        console.warn('[IWF_VERBATIM_REFRESH] Failed to persist iwf_pipeline_runs completion:', err);
      }
    };

    const wantsStream = Boolean(body?.stream) || req.headers.get('accept')?.includes('text/event-stream');

    if (!wantsStream) {
      const res = await runRefreshProcess({ scriptPath: refreshScript, args, cwd: repoRoot, env: childEnv });
      const parsedCounts = parseRefreshSummary(res.combinedLogs);
      if (res.code !== 0) {
        const errMsg = `Verbatim name refresh exited with code ${res.code}`;
        await recordRunCompletion({ status: 'FAILED', exitCode: res.code, combinedLogs: res.combinedLogs, errorMessage: errMsg });
        return NextResponse.json(
          { success: false, error: errMsg, args, summary: parsedCounts, logs: res.combinedLogs, runId },
          { status: 500 }
        );
      }
      await recordRunCompletion({ status: 'SUCCESS', exitCode: 0, combinedLogs: res.combinedLogs });
      return NextResponse.json({ success: true, args, summary: parsedCounts, logs: res.combinedLogs, runId });
    }

    const encoder = new TextEncoder();
    const streamInstance = new ReadableStream({
      async start(controller) {
        let streamClosed = false;
        const safeClose = () => {
          if (!streamClosed) {
            streamClosed = true;
            try {
              controller.close();
            } catch {
              // ignore already closed
            }
          }
        };
        const sendEvent = (event: string, data: any) => {
          if (streamClosed || req.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            streamClosed = true;
          }
        };

        try {
          sendEvent('status', {
            stage: 'RUNNING',
            message: `Running refresh-iwf-verbatim-names.js ${args.join(' ')} (visible Chrome session for Cloudflare verification)`,
          });

          const res = await runRefreshProcess({
            scriptPath: refreshScript,
            args,
            cwd: repoRoot,
            env: childEnv,
            signal: req.signal,
            onChunk: (text) => {
              if (text) {
                sendEvent('log', { text });
              }
            },
          });

          const parsedCounts = parseRefreshSummary(res.combinedLogs);

          if (res.aborted || req.signal.aborted) {
            await recordRunCompletion({
              status: 'CANCELLED',
              exitCode: res.code,
              combinedLogs: res.combinedLogs,
              errorMessage: 'Aborted by admin',
            });
            safeClose();
            return;
          }

          if (res.code !== 0) {
            const errMsg = `Verbatim name refresh exited with code ${res.code}`;
            await recordRunCompletion({
              status: 'FAILED',
              exitCode: res.code,
              combinedLogs: res.combinedLogs,
              errorMessage: errMsg,
            });
            sendEvent('error', { error: errMsg, args, summary: parsedCounts, logs: res.combinedLogs, runId });
            safeClose();
            return;
          }

          await recordRunCompletion({
            status: 'SUCCESS',
            exitCode: 0,
            combinedLogs: res.combinedLogs,
          });
          sendEvent('done', { success: true, args, summary: parsedCounts, logs: res.combinedLogs, runId });
          safeClose();
        } catch (err: any) {
          const errMsg = req.signal.aborted
            ? 'Aborted by admin'
            : (err?.message || 'Unexpected verbatim name refresh failure');
          await recordRunCompletion({
            status: req.signal.aborted ? 'CANCELLED' : 'FAILED',
            exitCode: 1,
            errorMessage: errMsg,
          });
          sendEvent('error', { error: errMsg, runId });
          safeClose();
        }
      },
    });

    return new Response(streamInstance, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to start IWF verbatim name refresh' },
      { status: 500 }
    );
  }
}
