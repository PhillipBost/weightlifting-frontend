import { NextResponse } from 'next/server';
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

const globalForHomonymLock = globalThis as typeof globalThis & {
  __homonymVerifierActive?: { action: string; startedAt: string } | null;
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

function runNodeScript({
  scriptPath,
  args,
  cwd,
  env,
}: {
  scriptPath: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env,
      windowsHide: true,
    });

    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
  });
}

export async function POST(request: Request) {
  let lockAcquired = false;
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    if (globalForHomonymLock.__homonymVerifierActive) {
      return NextResponse.json(
        {
          success: false,
          error: `A homonym ${globalForHomonymLock.__homonymVerifierActive.action} job is already running (started ${globalForHomonymLock.__homonymVerifierActive.startedAt}).`,
        },
        { status: 409 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = body.action === 'execute_approved' ? 'execute_approved' : 'verify';
    const dryRun = Boolean(body.dryRun);

    const repoRoot =
      process.env.WEIGHTLIFTING_DB_REPO_PATH ||
      'C:\\Users\\PB\\Desktop\\Bost Laboratory Services\\Weightlifting\\weightlifting-database';

    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };

    let scriptPath: string;
    const args: string[] = [];

    if (action === 'execute_approved') {
      scriptPath = path.join(repoRoot, 'scripts', 'production', 'execute-approved-homonym-splits.js');
      if (dryRun) args.push('--dry-run');
    } else {
      scriptPath = path.join(repoRoot, 'scripts', 'production', 'verify-homonym-splits-sport80.js');
      const limit = Math.min(50, Math.max(1, parseInt(String(body.limit || '15'), 10)));
      const delay = Math.max(0, parseInt(String(body.delay ?? '1000'), 10));
      const queueId = body.queueId ? String(body.queueId).trim() : '';
      const athleteName = body.athleteName ? String(body.athleteName).trim() : '';
      const reVerify = Boolean(body.reVerify);

      if (queueId) {
        args.push(`--queue-id=${queueId}`);
      } else {
        args.push(`--limit=${limit}`);
      }
      if (athleteName) args.push(`--athlete-name=${athleteName}`);
      if (dryRun) args.push('--dry-run');
      if (reVerify) args.push('--re-verify');
      if (!isNaN(delay)) args.push(`--delay=${delay}`);
    }

    globalForHomonymLock.__homonymVerifierActive = {
      action,
      startedAt: new Date().toISOString(),
    };
    lockAcquired = true;

    const startTime = Date.now();
    const result = await runNodeScript({ scriptPath, args, cwd: repoRoot, env: childEnv });
    globalForHomonymLock.__homonymVerifierActive = null;
    lockAcquired = false;

    const combinedOutput = `${result.stdout}\n${result.stderr}`.trim();
    const summaryLine = result.stdout
      .split('\n')
      .find((line) => line.startsWith('__HOMONYM_VERIFY_SUMMARY_JSON__:'));

    let summary: Record<string, any> | null = null;
    if (summaryLine) {
      try {
        summary = JSON.parse(summaryLine.replace('__HOMONYM_VERIFY_SUMMARY_JSON__:', '').trim());
      } catch {
        summary = null;
      }
    }

    const cleanLogs = combinedOutput
      .split('\n')
      .filter((line) => !line.startsWith('__HOMONYM_VERIFY_SUMMARY_JSON__:'))
      .join('\n')
      .trim();

    if (result.code !== 0) {
      return NextResponse.json(
        {
          success: false,
          action,
          error: `${path.basename(scriptPath)} exited with code ${result.code}`,
          summary,
          logs: cleanLogs,
          executionTimeMs: Date.now() - startTime,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      action,
      summary,
      logs: cleanLogs,
      executionTimeMs: Date.now() - startTime,
    });
  } catch (err: any) {
    if (lockAcquired) {
      globalForHomonymLock.__homonymVerifierActive = null;
    }
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to run homonym verification script' },
      { status: 500 }
    );
  }
}
