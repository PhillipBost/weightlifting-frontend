import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import {
  RESOLVE_ALIAS_REVIEW_RPC,
  type AliasReviewAction,
  type ResolveAliasReviewResult,
} from '@/lib/admin/aliasReview';

export const dynamic = 'force-dynamic';

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

const VALID_ACTIONS = new Set<AliasReviewAction>([
  'APPROVE_SEPARATION',
  'VERIFY_NO_CHANGE',
]);

function getSupabaseAdmin() {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(
      `${basicAuthUser}:${basicAuthPass}`
    ).toString('base64')}`;
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders },
  });
}

function mapRpcError(error: { code?: string; message?: string }) {
  const code = error.code || '';
  if (code === '42501') {
    return { status: 403, message: error.message || 'Admin access required.' };
  }
  if (code === '22023') {
    return {
      status: 400,
      message: error.message || 'Invalid alias review resolution parameters.',
    };
  }
  if (code === 'P0002') {
    return {
      status: 404,
      message:
        error.message ||
        'Review item or one or more selected profile links were not found.',
    };
  }
  if (code === '23514') {
    return {
      status: 409,
      message:
        error.message ||
        'This review is no longer pending, the linked ticket is closed, or one or more selected profile links have changed since staging.',
    };
  }
  if (code === '42883' || code === 'PGRST202') {
    return {
      status: 503,
      message:
        'The transactional alias resolver is waiting for the backend database migration (add_alias_review_resolution.sql) to be applied. No records were changed.',
    };
  }
  return {
    status: 500,
    message: error.message || 'Failed to resolve alias review.',
  };
}

export async function POST(request: Request) {
  try {
    const serverSupabase = await createServerClient();
    const {
      data: { user },
      error: userError,
    } = await serverSupabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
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
        { success: false, error: 'Admin access required' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const reviewId =
      typeof body.reviewId === 'string'
        ? body.reviewId.trim()
        : String(body.reviewId ?? '').trim();
    const action = body.action as AliasReviewAction;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const rawSelectedAliasId =
      typeof body.selectedAliasId === 'string'
        ? body.selectedAliasId.trim()
        : body.selectedAliasId != null
          ? String(body.selectedAliasId).trim()
          : '';
    const rawSelectedAliasIds: string[] = Array.isArray(body.selectedAliasIds)
      ? body.selectedAliasIds
          .map((id: unknown) =>
            typeof id === 'string'
              ? id.trim()
              : id != null
                ? String(id).trim()
                : ''
          )
          .filter((id: string) => id.length > 0)
      : [];

    const dedupedSelectedAliasIds = Array.from(
      new Set([
        ...rawSelectedAliasIds,
        ...(rawSelectedAliasId ? [rawSelectedAliasId] : []),
      ])
    );

    if (!reviewId) {
      return NextResponse.json(
        { success: false, error: 'reviewId is required.' },
        { status: 400 }
      );
    }

    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json(
        {
          success: false,
          error: 'action must be APPROVE_SEPARATION or VERIFY_NO_CHANGE.',
        },
        { status: 400 }
      );
    }

    if (!reason) {
      return NextResponse.json(
        { success: false, error: 'A resolution reason is required.' },
        { status: 400 }
      );
    }

    if (action === 'APPROVE_SEPARATION' && dedupedSelectedAliasIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Select at least one profile link before approving separation.',
        },
        { status: 400 }
      );
    }

    const rpcSelectedAliasId =
      action === 'APPROVE_SEPARATION' && dedupedSelectedAliasIds.length === 1
        ? dedupedSelectedAliasIds[0]
        : null;
    const rpcSelectedAliasIds =
      action === 'APPROVE_SEPARATION' ? dedupedSelectedAliasIds : null;

    const { data, error } = await supabaseAdmin.rpc(RESOLVE_ALIAS_REVIEW_RPC, {
      p_review_id: reviewId,
      p_action: action,
      p_selected_alias_id: rpcSelectedAliasId,
      p_reason: reason,
      p_actor_id: user.id,
      p_selected_alias_ids: rpcSelectedAliasIds,
    });

    if (error) {
      const mapped = mapRpcError(error);
      return NextResponse.json(
        { success: false, code: error.code || null, error: mapped.message },
        { status: mapped.status }
      );
    }

    const payload = (data || {}) as ResolveAliasReviewResult;
    if (payload.success === false) {
      return NextResponse.json(
        {
          success: false,
          error: payload.error || 'Alias review resolution did not succeed.',
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ...payload,
      success: true,
    });
  } catch (err: unknown) {
    console.error('[API /api/admin/review-queue/resolve-alias] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unexpected error resolving alias review.',
      },
      { status: 500 }
    );
  }
}
