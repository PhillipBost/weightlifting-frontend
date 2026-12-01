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

// Singleton process lock to prevent overlapping evaluator drains
let activeEvaluatorPromise: Promise<any> | null = null;

function getSupabaseAdmin() {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(`${basicAuthUser}:${basicAuthPass}`).toString('base64')}`;
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders }
  });
}

function runEvaluatorProcess({
  scriptPath,
  args,
  cwd,
  env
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
      windowsHide: true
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

export async function GET(request: Request) {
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

    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('id');

    if (idParam) {
      const runId = Number(idParam);
      if (isNaN(runId)) {
        return NextResponse.json({ success: false, error: 'Invalid run id' }, { status: 400 });
      }
      const { data: run, error } = await supabaseAdmin
        .from('cross_federation_drain_runs')
        .select('*')
        .eq('id', runId)
        .single();
      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 404 });
      }
      return NextResponse.json({ success: true, run });
    }

    const { data: runs, error } = await supabaseAdmin
      .from('cross_federation_drain_runs')
      .select(
        'id, created_at, completed_at, duration_ms, triggered_by, status, exit_code, dry_run, re_evaluate, batch_limit, source_federation, target_federation, evaluations_processed, matched_count, review_needed_count, isolated_count, error_message'
      )
      .order('created_at', { ascending: false })
      .limit(25);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, runs: runs || [] });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load drain run history' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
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

    const body = await request.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body?.ids)
      ? body.ids.map(Number).filter((n: number) => !isNaN(n) && n > 0)
      : [];

    if (ids.length === 0) {
      return NextResponse.json({ success: false, error: 'No run IDs provided' }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from('cross_federation_drain_runs')
      .delete()
      .in('id', ids);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, deletedCount: ids.length });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete drain runs' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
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

    if (activeEvaluatorPromise) {
      return NextResponse.json(
        { success: false, error: '409 Conflict: Pipeline worker already running' },
        { status: 409 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const limit = Math.min(1000, Math.max(1, parseInt(String(body.limit || '100'), 10)));
    const dryRun = Boolean(body.dryRun);
    const sourceFed = body.sourceFed ? String(body.sourceFed).trim() : '';
    const targetFed = body.targetFed ? String(body.targetFed).trim() : '';
    const reEvaluate = Boolean(body.reEvaluate);

    const repoRoot =
      process.env.WEIGHTLIFTING_DB_REPO_PATH ||
      'C:\\Users\\PB\\Desktop\\Bost Laboratory Services\\Weightlifting\\weightlifting-database';

    const scriptPath = path.join(repoRoot, 'scripts', 'production', 'run-athlete-linking-evaluator.js');
    const args: string[] = [`--limit=${limit}`];
    if (dryRun) args.push('--dry-run');
    if (sourceFed && sourceFed !== 'ALL') args.push(`--source-fed=${sourceFed}`);
    if (targetFed && targetFed !== 'ALL') args.push(`--target-fed=${targetFed}`);
    if (reEvaluate) args.push('--re-evaluate');

    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
    };

    const startTime = Date.now();
    let runId: number | null = null;
    try {
      const { data: insertedRun } = await supabaseAdmin
        .from('cross_federation_drain_runs')
        .insert({
          triggered_by: user.email || user.id,
          status: 'RUNNING',
          dry_run: dryRun,
          re_evaluate: reEvaluate,
          batch_limit: limit,
          source_federation: sourceFed || 'ALL',
          target_federation: targetFed || 'ALL',
        })
        .select('id')
        .single();
      if (insertedRun?.id) runId = Number(insertedRun.id);
    } catch {
      // Do not block execution if run logging fails
    }

    activeEvaluatorPromise = runEvaluatorProcess({ scriptPath, args, cwd: repoRoot, env: childEnv });

    let result: { code: number; stdout: string; stderr: string };
    try {
      result = await activeEvaluatorPromise;
    } catch (spawnErr: any) {
      if (runId) {
        await supabaseAdmin
          .from('cross_federation_drain_runs')
          .update({
            status: 'FAILED',
            completed_at: new Date().toISOString(),
            duration_ms: Date.now() - startTime,
            exit_code: 1,
            error_message: spawnErr?.message || 'Failed to spawn evaluator worker',
          })
          .eq('id', runId);
      }
      throw spawnErr;
    } finally {
      activeEvaluatorPromise = null;
    }

    const combinedOutput = `${result.stdout}\n${result.stderr}`.trim();
    const summaryLine = result.stdout
      .split('\n')
      .find((line) => line.startsWith('__ATHLETE_EVALUATOR_SUMMARY_JSON__:'));

    const durationMs = Date.now() - startTime;
    let summary = {
      evaluationsProcessed: 0,
      matchedCount: 0,
      reviewNeededCount: 0,
      isolatedCount: 0,
      isDryRun: dryRun,
      isReEvaluate: reEvaluate,
      executionTimeMs: durationMs
    };

    if (summaryLine) {
      try {
        const jsonPart = summaryLine.replace('__ATHLETE_EVALUATOR_SUMMARY_JSON__:', '').trim();
        summary = { ...summary, ...JSON.parse(jsonPart) };
      } catch {
        // Keep fallback summary if JSON parse fails
      }
    }

    const cleanLogs = combinedOutput
      .split('\n')
      .filter((line) => !line.startsWith('__ATHLETE_EVALUATOR_SUMMARY_JSON__:'))
      .join('\n')
      .trim();

    if (runId) {
      await supabaseAdmin
        .from('cross_federation_drain_runs')
        .update({
          status: result.code === 0 ? 'SUCCESS' : 'FAILED',
          completed_at: new Date().toISOString(),
          duration_ms: summary.executionTimeMs || durationMs,
          exit_code: result.code,
          evaluations_processed: summary.evaluationsProcessed ?? 0,
          matched_count: summary.matchedCount ?? 0,
          review_needed_count: summary.reviewNeededCount ?? 0,
          isolated_count: summary.isolatedCount ?? 0,
          summary_json: summary,
          console_logs: cleanLogs,
          error_message: result.code !== 0 ? `Evaluator worker exited with code ${result.code}` : null,
        })
        .eq('id', runId);
    }

    if (result.code !== 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Evaluator worker exited with code ${result.code}`,
          runId,
          summary,
          logs: cleanLogs
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      runId,
      summary,
      logs: cleanLogs
    });
  } catch (err: any) {
    activeEvaluatorPromise = null;
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to execute evaluator worker' },
      { status: 500 }
    );
  }
}

