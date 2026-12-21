import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';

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

async function requireAdmin() {
  const serverSupabase = await createServerClient();
  const {
    data: { user },
    error: userError,
  } = await serverSupabase.auth.getUser();

  if (userError || !user) {
    return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (profile?.role !== 'admin') {
    return { error: NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 }) };
  }

  return { supabaseAdmin, user };
}

const ALLOWED_STATUSES = new Set(['detected', 'confirmed', 'rejected']);

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if ('error' in auth) return auth.error;
    const { supabaseAdmin } = auth;

    const { searchParams } = new URL(request.url);
    const countsOnly = searchParams.get('counts_only') === 'true';
    const statusParam = (searchParams.get('status') || 'detected').toLowerCase();

    const [detectedRes, confirmedRes, rejectedRes] = await Promise.all([
      supabaseAdmin
        .from('cross_federation_meet_links')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'detected'),
      supabaseAdmin
        .from('cross_federation_meet_links')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'confirmed'),
      supabaseAdmin
        .from('cross_federation_meet_links')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'rejected'),
    ]);

    const counts = {
      detected: detectedRes.count ?? 0,
      confirmed: confirmedRes.count ?? 0,
      rejected: rejectedRes.count ?? 0,
    };

    if (countsOnly) {
      return NextResponse.json({ success: true, counts });
    }

    let query = supabaseAdmin
      .from('cross_federation_meet_links')
      .select('*')
      .order('exact_snatch_cj_matches', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200);

    if (statusParam !== 'all' && ALLOWED_STATUSES.has(statusParam)) {
      query = query.eq('status', statusParam);
    }

    const { data: rows, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      counts,
      links: rows || [],
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load meet links' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if ('error' in auth) return auth.error;
    const { supabaseAdmin } = auth;

    const body = await request.json().catch(() => ({}));
    const id = body?.link_id ?? body?.id;
    const action = body?.action;

    if (id === undefined || id === null || (action !== 'confirm' && action !== 'reject')) {
      return NextResponse.json(
        { success: false, error: 'Valid link_id and action ("confirm" | "reject") are required.' },
        { status: 400 }
      );
    }

    const nextStatus = action === 'confirm' ? 'confirmed' : 'rejected';

    const { data: updated, error } = await supabaseAdmin
      .from('cross_federation_meet_links')
      .update({
        status: nextStatus,
        manual_override: true,
      })
      .eq('link_id', id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      link: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update meet link' },
      { status: 500 }
    );
  }
}
