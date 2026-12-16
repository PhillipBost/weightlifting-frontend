import { NextRequest, NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await req.json().catch(() => ({}));
    const source = String(body?.source || '').trim().toLowerCase();
    const rawEntityId = String(body?.entityId ?? '').trim();
    const canonicalDisplayName = String(body?.canonicalDisplayName ?? '').trim();
    const suppressOriginalName =
      body?.suppressOriginalName === undefined ? true : Boolean(body.suppressOriginalName);
    const reason = String(body?.reason ?? '').trim() || 'Inline admin name correction';

    if (source !== 'iwf' && source !== 'owlcms') {
      return NextResponse.json(
        { success: false, error: 'Inline name editing is supported for IWF and OWLCMS athletes.' },
        { status: 400 }
      );
    }

    const numericId = Number(rawEntityId.replace(/^(iwf-|owlcms-)/i, ''));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Provide a valid positive numeric athlete ID.' },
        { status: 400 }
      );
    }

    if (!canonicalDisplayName) {
      return NextResponse.json(
        { success: false, error: 'Canonical display name cannot be blank.' },
        { status: 400 }
      );
    }

    let primaryEntityType: 'owlcms_lifters' | 'iwf_lifters';
    let primaryEntityId: number;
    let currentName: string;

    if (source === 'owlcms') {
      const { data: lifter, error: fetchErr } = await supabaseAdmin
        .from('owlcms_lifters')
        .select('lifter_id, athlete_name')
        .eq('lifter_id', numericId)
        .maybeSingle();

      if (fetchErr || !lifter) {
        return NextResponse.json(
          { success: false, error: fetchErr?.message || `OWLCMS lifter #${numericId} not found.` },
          { status: 404 }
        );
      }

      primaryEntityType = 'owlcms_lifters';
      primaryEntityId = Number(lifter.lifter_id);
      currentName = String(lifter.athlete_name || body?.currentName || '').trim();
    } else {
      // IWF URLs use iwf_lifter_id (public IWF ID); fall back to db_lifter_id if needed
      let { data: lifter, error: fetchErr } = await supabaseAdmin
        .from('iwf_lifters')
        .select('db_lifter_id, iwf_lifter_id, athlete_name')
        .eq('iwf_lifter_id', numericId)
        .maybeSingle();

      if (!lifter && !fetchErr) {
        const fallback = await supabaseAdmin
          .from('iwf_lifters')
          .select('db_lifter_id, iwf_lifter_id, athlete_name')
          .eq('db_lifter_id', numericId)
          .maybeSingle();
        lifter = fallback.data;
        fetchErr = fallback.error;
      }

      if (fetchErr || !lifter) {
        return NextResponse.json(
          { success: false, error: fetchErr?.message || `IWF lifter #${numericId} not found.` },
          { status: 404 }
        );
      }

      primaryEntityType = 'iwf_lifters';
      primaryEntityId = Number(lifter.db_lifter_id);
      currentName = String(lifter.athlete_name || body?.currentName || '').trim();
    }

    // 1. Insert audit record into admin_review_queue
    const sourceLabel = source.toUpperCase();
    const { data: stagedRow, error: insertErr } = await supabaseAdmin
      .from('admin_review_queue')
      .insert({
        category: 'data_hygiene_typo',
        status: 'PENDING',
        title: `Name Typo Correction (${sourceLabel}): "${currentName}" → "${canonicalDisplayName}"`,
        primary_entity_type: primaryEntityType,
        primary_entity_id: primaryEntityId,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          current_name: currentName,
          proposed_canonical_name: canonicalDisplayName,
          suppress_original_name: suppressOriginalName,
          inline_admin_edit: true,
          admin_notes: reason,
        },
      })
      .select('id')
      .single();

    if (insertErr || !stagedRow?.id) {
      return NextResponse.json(
        { success: false, error: insertErr?.message || 'Failed to stage name correction audit record.' },
        { status: 500 }
      );
    }

    // 2. Immediately execute transactional RPC to apply canonical name & queue shard rebuild
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
      'resolve_name_typo_review',
      {
        p_review_id: String(stagedRow.id),
        p_action: 'APPROVE_CORRECTION',
        p_canonical_display_name: canonicalDisplayName,
        p_suppress_original_name: suppressOriginalName,
        p_reason: reason,
        p_actor_id: user.id,
      }
    );

    if (rpcErr) {
      return NextResponse.json(
        { success: false, error: rpcErr.message || 'resolve_name_typo_review RPC failed.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      reviewId: stagedRow.id,
      primaryEntityType,
      primaryEntityId,
      canonicalDisplayName,
      suppressOriginalName,
      result: rpcData,
      message: `Updated canonical name to "${canonicalDisplayName}" and queued shard rebuild.`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
