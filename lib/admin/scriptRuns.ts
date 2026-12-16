import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export type AdminScriptRunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'SUCCESS'
  | 'FAILED';

export interface AdminScriptRunRow {
  id: number;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  duration_ms?: number | null;
  triggered_by?: string | null;
  script_key: string;
  args_json: string[];
  command_preview?: string | null;
  status: AdminScriptRunStatus;
  exit_code?: number | null;
  summary_json?: Record<string, any> | null;
  console_logs?: string | null;
  error_message?: string | null;
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

export function getAdminSupabaseClient(): SupabaseClient {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(`${basicAuthUser}:${basicAuthPass}`).toString('base64')}`;
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders },
  });
}

export async function requireAdminUser(): Promise<
  | { user: { id: string; email?: string | null }; supabaseAdmin: SupabaseClient }
  | { errorResponse: NextResponse }
> {
  const serverSupabase = await createServerClient();
  const {
    data: { user },
    error: userError,
  } = await serverSupabase.auth.getUser();

  if (userError || !user) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Unauthorized: Admin authentication required.' },
        { status: 401 }
      ),
    };
  }

  const supabaseAdmin = getAdminSupabaseClient();
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (profile?.role !== 'admin') {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Forbidden: Admin access required.' },
        { status: 403 }
      ),
    };
  }

  return { user, supabaseAdmin };
}

export async function enqueueAdminScriptRun(
  supabaseAdmin: SupabaseClient,
  params: {
    scriptKey: string;
    args: string[];
    commandPreview: string;
    triggeredBy: string;
  }
): Promise<{ row: AdminScriptRunRow | null; error: string | null }> {
  const { data, error } = await supabaseAdmin
    .from('admin_script_runs')
    .insert({
      script_key: params.scriptKey,
      args_json: params.args,
      command_preview: params.commandPreview,
      triggered_by: params.triggeredBy,
      status: 'QUEUED',
    })
    .select('*')
    .single();

  if (error || !data) {
    return { row: null, error: error?.message || 'Failed to enqueue admin script run.' };
  }

  return { row: data as AdminScriptRunRow, error: null };
}

export async function cancelAdminScriptRun(
  supabaseAdmin: SupabaseClient,
  runId: number
): Promise<{ row: AdminScriptRunRow | null; statusCode: number; error: string | null }> {
  // 1. Atomic cancel if still QUEUED (not yet picked up by worker)
  const { data: queuedCancelled, error: queuedErr } = await supabaseAdmin
    .from('admin_script_runs')
    .update({
      status: 'CANCELLED',
      completed_at: new Date().toISOString(),
      error_message: 'Cancelled before execution',
    })
    .eq('id', runId)
    .eq('status', 'QUEUED')
    .select('*')
    .maybeSingle();

  if (queuedErr) {
    return { row: null, statusCode: 500, error: queuedErr.message };
  }
  if (queuedCancelled) {
    return { row: queuedCancelled as AdminScriptRunRow, statusCode: 200, error: null };
  }

  // 2. Atomic cancel request if RUNNING (also handles race from QUEUED -> RUNNING)
  const { data: runningCancelled, error: runningErr } = await supabaseAdmin
    .from('admin_script_runs')
    .update({
      status: 'CANCEL_REQUESTED',
    })
    .eq('id', runId)
    .eq('status', 'RUNNING')
    .select('*')
    .maybeSingle();

  if (runningErr) {
    return { row: null, statusCode: 500, error: runningErr.message };
  }
  if (runningCancelled) {
    return { row: runningCancelled as AdminScriptRunRow, statusCode: 200, error: null };
  }

  // 3. Check current state for idempotent or already-terminal runs
  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from('admin_script_runs')
    .select('*')
    .eq('id', runId)
    .maybeSingle();

  if (fetchErr) {
    return { row: null, statusCode: 500, error: fetchErr.message };
  }
  if (!existing) {
    return { row: null, statusCode: 404, error: `Admin script run #${runId} not found.` };
  }

  const existingRow = existing as AdminScriptRunRow;
  if (existingRow.status === 'CANCEL_REQUESTED' || existingRow.status === 'CANCELLED') {
    return { row: existingRow, statusCode: 200, error: null };
  }

  return {
    row: existingRow,
    statusCode: 409,
    error: `Run #${runId} has already finished with status ${existingRow.status}.`,
  };
}

export async function getAdminScriptRun(supabaseAdmin: SupabaseClient, runId: number) {
  return supabaseAdmin.from('admin_script_runs').select('*').eq('id', runId).single<AdminScriptRunRow>();
}

export async function handleGetAdminScriptRuns(
  request: Request,
  supabaseAdmin: SupabaseClient,
  defaultScriptKey: string,
  transformRun?: (run: AdminScriptRunRow) => AdminScriptRunRow
): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const runIdParam = searchParams.get('runId') ?? searchParams.get('id');

  if (runIdParam) {
    const runId = Number(runIdParam);
    if (!Number.isInteger(runId) || runId <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid runId' }, { status: 400 });
    }

    const { data, error } = await getAdminScriptRun(supabaseAdmin, runId);

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Admin script run not found' },
        { status: 404 }
      );
    }

    const run = transformRun ? transformRun(data as AdminScriptRunRow) : (data as AdminScriptRunRow);
    return NextResponse.json({ success: true, run });
  }

  const scriptKey = searchParams.get('scriptKey') || defaultScriptKey;
  const { data, error } = await supabaseAdmin
    .from('admin_script_runs')
    .select(
      'id, created_at, started_at, completed_at, duration_ms, triggered_by, script_key, args_json, command_preview, status, exit_code, summary_json, error_message'
    )
    .eq('script_key', scriptKey)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, runs: data || [] });
}
