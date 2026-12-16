import { NextRequest, NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';
import { requireAdminUser } from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

type EntityType = 'usaw_lifters' | 'iwf_lifters' | 'owlcms_lifters';

interface ManualFormerNameInput {
  name: string;
  start_year: number | null;
  end_year: number | null;
  kind: 'former' | 'federation_name';
}

async function resolveAthleteEntity(
  supabaseAdmin: SupabaseClient,
  source: string,
  rawEntityId: string
): Promise<
  | { entityType: EntityType; entityId: number; currentName: string }
  | { error: string; status: number }
> {
  const cleanSource = source.trim().toLowerCase();
  const cleanId = rawEntityId.trim();

  if (cleanSource !== 'usaw' && cleanSource !== 'iwf' && cleanSource !== 'owlcms') {
    return {
      error: 'Unsupported source. Expected "usaw", "iwf", or "owlcms".',
      status: 400,
    };
  }

  if (!cleanId) {
    return { error: 'Provide a valid athlete entityId.', status: 400 };
  }

  if (cleanSource === 'owlcms') {
    const numericId = Number(cleanId.replace(/^owlcms-/i, ''));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return { error: 'Provide a valid positive numeric OWLCMS lifter ID.', status: 400 };
    }
    const { data: lifter, error } = await supabaseAdmin
      .from('owlcms_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', numericId)
      .maybeSingle();

    if (error || !lifter) {
      return { error: error?.message || `OWLCMS lifter #${numericId} not found.`, status: 404 };
    }
    return {
      entityType: 'owlcms_lifters',
      entityId: Number(lifter.lifter_id),
      currentName: String(lifter.athlete_name || '').trim(),
    };
  }

  if (cleanSource === 'iwf') {
    const numericId = Number(cleanId.replace(/^iwf-/i, ''));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return { error: 'Provide a valid positive numeric IWF lifter ID.', status: 400 };
    }
    let { data: lifter, error } = await supabaseAdmin
      .from('iwf_lifters')
      .select('db_lifter_id, iwf_lifter_id, athlete_name')
      .eq('iwf_lifter_id', numericId)
      .maybeSingle();

    if (!lifter && !error) {
      const fallback = await supabaseAdmin
        .from('iwf_lifters')
        .select('db_lifter_id, iwf_lifter_id, athlete_name')
        .eq('db_lifter_id', numericId)
        .maybeSingle();
      lifter = fallback.data;
      error = fallback.error;
    }

    if (error || !lifter) {
      return { error: error?.message || `IWF lifter #${numericId} not found.`, status: 404 };
    }
    return {
      entityType: 'iwf_lifters',
      entityId: Number(lifter.db_lifter_id),
      currentName: String(lifter.athlete_name || '').trim(),
    };
  }

  // USAW: supports "u-<lifter_id>", raw membership_number, or raw lifter_id fallback
  const isExplicitLifterId = /^u-\d+$/i.test(cleanId);
  if (isExplicitLifterId) {
    const lifterId = Number(cleanId.slice(2));
    const { data: lifter, error } = await supabaseAdmin
      .from('usaw_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', lifterId)
      .maybeSingle();

    if (error || !lifter) {
      return { error: error?.message || `USAW lifter #${lifterId} not found.`, status: 404 };
    }
    return {
      entityType: 'usaw_lifters',
      entityId: Number(lifter.lifter_id),
      currentName: String(lifter.athlete_name || '').trim(),
    };
  }

  let { data: lifter, error } = await supabaseAdmin
    .from('usaw_lifters')
    .select('lifter_id, athlete_name')
    .eq('membership_number', cleanId)
    .order('lifter_id', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!lifter && !error && /^\d+$/.test(cleanId)) {
    const fallback = await supabaseAdmin
      .from('usaw_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', Number(cleanId))
      .maybeSingle();
    lifter = fallback.data;
    error = fallback.error;
  }

  if (error || !lifter) {
    return { error: error?.message || `USAW lifter "${cleanId}" not found.`, status: 404 };
  }
  return {
    entityType: 'usaw_lifters',
    entityId: Number(lifter.lifter_id),
    currentName: String(lifter.athlete_name || '').trim(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    const { searchParams } = new URL(req.url);
    const source = searchParams.get('source') || '';
    const entityId = searchParams.get('entityId') || '';

    const resolved = await resolveAthleteEntity(supabaseAdmin, source, entityId);
    if ('error' in resolved) {
      return NextResponse.json(
        { success: false, error: resolved.error },
        { status: resolved.status }
      );
    }

    const { data: overrideRow, error: ovErr } = await supabaseAdmin
      .from('athlete_name_overrides')
      .select('canonical_display_name, suppressed_names, manual_former_names, updated_at')
      .eq('entity_type', resolved.entityType)
      .eq('entity_id', resolved.entityId)
      .maybeSingle();

    if (ovErr) {
      return NextResponse.json(
        { success: false, error: ovErr.message || 'Failed to read athlete_name_overrides.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      entityType: resolved.entityType,
      entityId: resolved.entityId,
      currentName: resolved.currentName,
      overrides: {
        canonical_display_name: overrideRow?.canonical_display_name ?? null,
        suppressed_names: Array.isArray(overrideRow?.suppressed_names)
          ? overrideRow.suppressed_names
          : [],
        manual_former_names: Array.isArray(overrideRow?.manual_former_names)
          ? overrideRow.manual_former_names
          : [],
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await req.json().catch(() => ({}));
    const source = String(body?.source || '').trim().toLowerCase();
    const rawEntityId = String(body?.entityId ?? '').trim();
    const reason = String(body?.reason ?? '').trim();

    if (!reason) {
      return NextResponse.json(
        { success: false, error: 'A non-empty audit reason is required.' },
        { status: 400 }
      );
    }

    const resolved = await resolveAthleteEntity(supabaseAdmin, source, rawEntityId);
    if ('error' in resolved) {
      return NextResponse.json(
        { success: false, error: resolved.error },
        { status: resolved.status }
      );
    }

    const canonicalDisplayName =
      body?.canonicalDisplayName === null || body?.canonicalDisplayName === undefined
        ? null
        : String(body.canonicalDisplayName).trim() || null;

    let suppressedNames: string[] | null = null;
    if (body?.suppressedNames !== undefined && body?.suppressedNames !== null) {
      if (!Array.isArray(body.suppressedNames)) {
        return NextResponse.json(
          { success: false, error: 'suppressedNames must be an array of strings or null.' },
          { status: 400 }
        );
      }
      suppressedNames = Array.from(
        new Set(
          body.suppressedNames
            .map((s: unknown) => String(s ?? '').trim())
            .filter(Boolean)
        )
      );
    }

    let manualFormerNames: ManualFormerNameInput[] | null = null;
    if (body?.manualFormerNames !== undefined && body?.manualFormerNames !== null) {
      if (!Array.isArray(body.manualFormerNames)) {
        return NextResponse.json(
          { success: false, error: 'manualFormerNames must be an array or null.' },
          { status: 400 }
        );
      }

      const normalizedList: ManualFormerNameInput[] = [];
      for (const entry of body.manualFormerNames) {
        const name = String(entry?.name ?? '').trim();
        if (!name) continue;

        const parseYear = (val: unknown): number | null | 'invalid' => {
          if (val === null || val === undefined || String(val).trim() === '') return null;
          const n = Number(val);
          if (!Number.isInteger(n) || n < 1890 || n > 2100) return 'invalid';
          return n;
        };

        const startYear = parseYear(entry?.start_year);
        const endYear = parseYear(entry?.end_year);
        if (startYear === 'invalid' || endYear === 'invalid') {
          return NextResponse.json(
            {
              success: false,
              error: `Invalid competition year for former name "${name}". Use a 4-digit year or leave blank.`,
            },
            { status: 400 }
          );
        }
        if (startYear !== null && endYear !== null && startYear > endYear) {
          return NextResponse.json(
            {
              success: false,
              error: `Start year (${startYear}) cannot be after end year (${endYear}) for "${name}".`,
            },
            { status: 400 }
          );
        }

        const kind = entry?.kind === 'federation_name' ? 'federation_name' : 'former';
        normalizedList.push({
          name,
          start_year: startYear,
          end_year: endYear,
          kind,
        });
      }
      manualFormerNames = normalizedList;
    }

    const reviewId = body?.reviewId ? String(body.reviewId).trim() : null;
    const ticketId = body?.ticketId ? String(body.ticketId).trim() : null;

    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
      'upsert_athlete_name_overrides',
      {
        p_entity_type: resolved.entityType,
        p_entity_id: resolved.entityId,
        p_canonical_display_name: canonicalDisplayName,
        p_suppressed_names: suppressedNames,
        p_manual_former_names: manualFormerNames,
        p_reason: reason,
        p_actor_id: user.id,
        p_review_id: reviewId,
        p_ticket_id: ticketId,
      }
    );

    if (rpcErr) {
      return NextResponse.json(
        { success: false, error: rpcErr.message || 'upsert_athlete_name_overrides RPC failed.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      entityType: resolved.entityType,
      entityId: resolved.entityId,
      result: rpcData,
      message: `Saved athlete name overrides and queued ${rpcData?.shards_enqueued ?? 1} shard rebuild(s).`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
