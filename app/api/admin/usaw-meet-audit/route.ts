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

const SUMMARY_JSON_PREFIX = '__MEET_DIFF_SUMMARY_JSON__:';

const globalForAuditLock = globalThis as typeof globalThis & {
  __usawMeetAuditActiveRun?: { startedAt: string; userId: string } | null;
};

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

function runSpawnStream({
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
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<{ code: number; stdout: string; stderr: string; aborted: boolean }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let aborted = Boolean(signal?.aborted);
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env,
      windowsHide: true,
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
      stdout += text;
      onChunk(text);
    });

    child.stderr.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      stderr += text;
      onChunk(text);
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ code: code ?? 0, stdout, stderr, aborted });
    });
  });
}

function stripSummaryMarkerLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith(SUMMARY_JSON_PREFIX))
    .join('\n');
}

function parseAuditSummary(logs: string): Record<string, any> | null {
  const lines = logs.split(/\r?\n/);
  const summaryLine = [...lines].reverse().find((line) => line.trimStart().startsWith(SUMMARY_JSON_PREFIX));
  if (!summaryLine) return null;
  try {
    const rawJson = summaryLine.trimStart().slice(SUMMARY_JSON_PREFIX.length).trim();
    const parsed = JSON.parse(rawJson);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  let lockAcquired = false;

  try {
    const serverSupabase = await createServerClient();
    const {
      data: { user },
      error: userError,
    } = await serverSupabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin authentication required.' },
        { status: 401 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Admin access required.' },
        { status: 403 }
      );
    }

    if (globalForAuditLock.__usawMeetAuditActiveRun) {
      return NextResponse.json(
        {
          success: false,
          error: `A Meet Differential Audit run is already in progress (started ${globalForAuditLock.__usawMeetAuditActiveRun.startedAt}). Wait for it to finish or stop it before starting another.`,
        },
        { status: 409 }
      );
    }

    const body = await req.json();
    const {
      scopeType = 'year',
      meetIds = '',
      year = '',
      startDate = '',
      endDate = '',
      limit = '',
      offset = '',
      delay = '500',
      countsOnly = false,
      onlyMismatches = true,
      stageReview = false,
      stream = false,
    } = body || {};

    const cliArgs: string[] = [];

    if (scopeType === 'meetIds') {
      const tokens = String(meetIds)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const valid = tokens.filter((s) => /^\d+$/.test(s) && Number(s) > 0);
      if (tokens.length === 0 || valid.length !== tokens.length) {
        return NextResponse.json(
          { success: false, error: 'Provide one or more valid positive integer database meet IDs (comma-separated).' },
          { status: 400 }
        );
      }
      cliArgs.push(`--meet-ids=${valid.join(',')}`);
    } else if (scopeType === 'year') {
      const cleanYear = String(year).trim();
      if (!/^\d{4}$/.test(cleanYear)) {
        return NextResponse.json(
          { success: false, error: 'Provide a valid 4-digit year (e.g. 2026).' },
          { status: 400 }
        );
      }
      cliArgs.push(`--year=${cleanYear}`);
    } else if (scopeType === 'dateRange') {
      const cleanStart = String(startDate).trim();
      const cleanEnd = String(endDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStart) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanEnd)) {
        return NextResponse.json(
          { success: false, error: 'Provide valid Start Date and End Date in YYYY-MM-DD format.' },
          { status: 400 }
        );
      }
      cliArgs.push(`--start-date=${cleanStart}`, `--end-date=${cleanEnd}`);
    } else if (scopeType === 'all') {
      const parsedLimit = Number(limit);
      const parsedOffset = Number(offset || '0');
      if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
        return NextResponse.json(
          { success: false, error: 'Provide a positive batch size (--limit) for chunked All Meets scanning.' },
          { status: 400 }
        );
      }
      cliArgs.push('--all', `--limit=${Math.floor(parsedLimit)}`);
      if (Number.isFinite(parsedOffset) && parsedOffset >= 0) {
        cliArgs.push(`--offset=${Math.floor(parsedOffset)}`);
      }
    } else {
      return NextResponse.json(
        { success: false, error: 'Invalid scopeType. Expected meetIds, year, dateRange, or all.' },
        { status: 400 }
      );
    }

    if (scopeType === 'dateRange' || scopeType === 'year') {
      const parsedLimit = Number(limit);
      if (String(limit).trim() !== '' && Number.isFinite(parsedLimit) && parsedLimit > 0) {
        cliArgs.push(`--limit=${Math.floor(parsedLimit)}`);
      }
      const parsedOffset = Number(offset);
      if (String(offset).trim() !== '' && Number.isFinite(parsedOffset) && parsedOffset >= 0) {
        cliArgs.push(`--offset=${Math.floor(parsedOffset)}`);
      }
    }

    if (countsOnly) cliArgs.push('--counts-only');
    if (onlyMismatches) cliArgs.push('--only-mismatches');
    if (stageReview) cliArgs.push('--stage-review');

    const parsedDelay = Number(delay);
    if (String(delay).trim() !== '' && Number.isFinite(parsedDelay) && parsedDelay >= 0) {
      cliArgs.push(`--delay=${Math.floor(parsedDelay)}`);
    }

    const repoRoot =
      process.env.WEIGHTLIFTING_DB_REPO_PATH ||
      'C:\\Users\\PB\\Desktop\\Bost Laboratory Services\\Weightlifting\\weightlifting-database';
    const scriptPath = path.join(repoRoot, 'scripts', 'production', 'audit-meet-differentials.js');

    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };

    globalForAuditLock.__usawMeetAuditActiveRun = {
      startedAt: new Date().toISOString(),
      userId: user.id,
    };
    lockAcquired = true;

    const wantsStream = stream || req.headers.get('accept')?.includes('text/event-stream');

    if (wantsStream) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          let closed = false;
          const sendEvent = (event: string, data: unknown) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            } catch {
              closed = true;
            }
          };

          sendEvent('log', {
            chunk: `Command: node scripts/production/audit-meet-differentials.js ${cliArgs.join(' ')}\n\n`,
          });

          try {
            const { code, stdout, stderr, aborted } = await runSpawnStream({
              scriptPath,
              args: cliArgs,
              cwd: repoRoot,
              env: childEnv,
              onChunk: (text) => {
                const cleaned = stripSummaryMarkerLines(text);
                if (cleaned) sendEvent('log', { chunk: cleaned });
              },
              signal: req.signal,
            });

            const combinedLogs = `${stdout}\n${stderr}`.trim();
            const summary = parseAuditSummary(combinedLogs);

            if (aborted) {
              sendEvent('done', {
                success: false,
                cancelled: true,
                summary,
                error: 'Audit cancelled by administrator.',
              });
            } else if (code !== 0) {
              sendEvent('done', {
                success: false,
                exitCode: code,
                summary,
                error: `audit-meet-differentials.js exited with code ${code}.`,
              });
            } else {
              sendEvent('done', {
                success: true,
                exitCode: 0,
                summary,
              });
            }
          } catch (err: any) {
            sendEvent('error', {
              error: err?.message || 'Failed to execute audit-meet-differentials.js',
            });
          } finally {
            globalForAuditLock.__usawMeetAuditActiveRun = null;
            if (!closed) {
              closed = true;
              controller.close();
            }
          }
        },
        cancel() {
          globalForAuditLock.__usawMeetAuditActiveRun = null;
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    const { code, stdout, stderr, aborted } = await runSpawnStream({
      scriptPath,
      args: cliArgs,
      cwd: repoRoot,
      env: childEnv,
      onChunk: () => {},
      signal: req.signal,
    });
    globalForAuditLock.__usawMeetAuditActiveRun = null;
    lockAcquired = false;

    const combinedLogs = `${stdout}\n${stderr}`.trim();
    const summary = parseAuditSummary(combinedLogs);

    return NextResponse.json({
      success: !aborted && code === 0,
      cancelled: aborted,
      exitCode: code,
      summary,
      logs: stripSummaryMarkerLines(combinedLogs).trim(),
    });
  } catch (err: any) {
    if (lockAcquired) {
      globalForAuditLock.__usawMeetAuditActiveRun = null;
    }
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
