import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

const VALID_FEDERATIONS = new Set(['ALL', 'IWF', 'USAW', 'OWLCMS']);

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

async function requireAdmin() {
  const serverSupabase = await createServerClient();
  const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
  if (userError || !user) {
    return { errorResponse: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (profile?.role !== 'admin') {
    return { errorResponse: NextResponse.json({ success: false, error: 'Forbidden: Admin access required' }, { status: 403 }) };
  }

  return { user, supabaseAdmin };
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('runId') ?? searchParams.get('id');

    if (idParam) {
      const runId = Number(idParam);
      if (!Number.isInteger(runId) || runId <= 0) {
        return NextResponse.json({ success: false, error: 'Invalid runId' }, { status: 400 });
      }
      const { data: run, error } = await supabaseAdmin
        .from('cross_federation_drain_runs')
        .select('*')
        .eq('id', runId)
        .single();
      if (error || !run) {
        return NextResponse.json({ success: false, error: error?.message || 'Run not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true, run });
    }

    const { data: runs, error } = await supabaseAdmin
      .from('cross_federation_drain_runs')
      .select(
        'id, created_at, started_at, completed_at, duration_ms, triggered_by, status, exit_code, dry_run, re_evaluate, batch_limit, source_federation, target_federation, evaluations_processed, matched_count, review_needed_count, isolated_count, orphans_pruned, summary_json, error_message'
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
    const auth = await requireAdmin();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { supabaseAdmin } = auth;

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
    const auth = await requireAdmin();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await request.json().catch(() => ({}));
    const rawLimit = body.batchLimit ?? body.limit ?? 100;
    const parsedLimit = parseInt(String(rawLimit), 10);
    const clampedBatchLimit = Number.isFinite(parsedLimit)
      ? Math.min(10000, Math.max(1, parsedLimit))
      : 100;

    const rawSource = String(body.sourceFederation ?? body.sourceFed ?? 'ALL').trim().toUpperCase();
    const sourceFederation = rawSource || 'ALL';
    if (!VALID_FEDERATIONS.has(sourceFederation)) {
      return NextResponse.json(
        { success: false, error: `Invalid sourceFederation: ${sourceFederation}` },
        { status: 400 }
      );
    }

    const rawTarget = String(body.targetFederation ?? body.targetFed ?? 'ALL').trim().toUpperCase();
    const targetFederation = rawTarget || 'ALL';
    if (!VALID_FEDERATIONS.has(targetFederation)) {
      return NextResponse.json(
        { success: false, error: `Invalid targetFederation: ${targetFederation}` },
        { status: 400 }
      );
    }

    const dryRun = Boolean(body.dryRun);
    const reEvaluate = Boolean(body.reEvaluate);

    const { data: row, error: insertError } = await supabaseAdmin
      .from('cross_federation_drain_runs')
      .insert({
        triggered_by: user.email ?? user.id,
        status: 'QUEUED',
        dry_run: dryRun,
        re_evaluate: reEvaluate,
        batch_limit: clampedBatchLimit,
        source_federation: sourceFederation,
        target_federation: targetFederation,
      })
      .select('*')
      .single();

    if (insertError || !row) {
      return NextResponse.json(
        { success: false, error: insertError?.message || 'Failed to enqueue drain run' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        runId: Number(row.id),
        status: 'QUEUED',
        run: row,
      },
      { status: 202 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to enqueue evaluator drain run' },
      { status: 500 }
    );
  }
}
