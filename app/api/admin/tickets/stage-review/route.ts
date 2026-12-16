import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';
import {
  getReviewDashboardFilterForCategory,
  isStageableReviewCategory,
  orderUsawConsolidationPair,
  type StageableReviewCategory,
  type SupportedAthleteSource,
} from '@/lib/reporting/stageReview';
import type { StagedReviewSummary } from '@/lib/reporting/types';

export const dynamic = 'force-dynamic';

type SupabaseAdminClient = ReturnType<typeof getSupabaseAdmin>;

interface UsawResolvedLifter {
  source: 'usaw';
  entityType: 'usaw_lifters';
  dbId: number;
  lifter_id: number;
  athlete_name: string;
  membership_number: string | null;
  internal_id: number | null;
}

interface IwfResolvedLifter {
  source: 'iwf';
  entityType: 'iwf_lifters';
  dbId: number;
  db_lifter_id: number;
  iwf_lifter_id: number | null;
  athlete_name: string;
  gender: string | null;
  birth_year: number | null;
  country_code: string | null;
  country_name: string | null;
  iwf_athlete_url: string | null;
}

interface OwlcmsResolvedLifter {
  source: 'owlcms';
  entityType: 'owlcms_lifters';
  dbId: number;
  lifter_id: number;
  athlete_name: string;
  gender: string | null;
  birth_year: number | null;
  club_name: string | null;
  membership_number: string | null;
}

type ResolvedAthlete =
  | UsawResolvedLifter
  | IwfResolvedLifter
  | OwlcmsResolvedLifter;

interface AmbiguousCandidate {
  db_id: number;
  athlete_name: string;
  membership_number?: string | null;
  internal_id?: number | null;
  iwf_lifter_id?: number | null;
  country_code?: string | null;
  birth_year?: number | null;
  gender?: string | null;
  result_count?: number;
}

type ResolutionOutcome =
  | { status: 'resolved'; athlete: ResolvedAthlete }
  | { status: 'ambiguous'; candidates: AmbiguousCandidate[] }
  | { status: 'not_found'; message: string };

function normalizeSource(raw: unknown): SupportedAthleteSource | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'usaw' || s === 'iwf' || s === 'owlcms') return s;
  return null;
}

function toReviewSummary(row: any): StagedReviewSummary {
  const ev = row?.evidence && typeof row.evidence === 'object' ? row.evidence : {};
  return {
    id: String(row.id),
    category: String(row.category),
    status: String(row.status),
    title: String(row.title || ''),
    issue_ticket_item_id:
      typeof ev.issue_ticket_item_id === 'string'
        ? ev.issue_ticket_item_id
        : null,
    primary_entity_type: String(row.primary_entity_type || ''),
    primary_entity_id:
      row.primary_entity_id != null ? Number(row.primary_entity_id) : null,
    candidate_entity_type: row.candidate_entity_type
      ? String(row.candidate_entity_type)
      : null,
    candidate_entity_id:
      row.candidate_entity_id != null ? Number(row.candidate_entity_id) : null,
    created_at: String(row.created_at),
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
  };
}

async function resolveAthleteEntity(
  supabaseAdmin: SupabaseAdminClient,
  source: SupportedAthleteSource,
  rawEntityId: string,
  explicitDbId?: number | null
): Promise<ResolutionOutcome> {
  const cleaned = String(rawEntityId || '').trim().replace(/^#/, '');

  if (source === 'usaw') {
    if (explicitDbId && Number.isInteger(explicitDbId) && explicitDbId > 0) {
      const { data } = await supabaseAdmin
        .from('usaw_lifters')
        .select('lifter_id, athlete_name, membership_number, internal_id')
        .eq('lifter_id', explicitDbId)
        .maybeSingle();
      if (!data) {
        return {
          status: 'not_found',
          message: `USAW lifter_id #${explicitDbId} was not found in usaw_lifters.`,
        };
      }
      return {
        status: 'resolved',
        athlete: {
          source: 'usaw',
          entityType: 'usaw_lifters',
          dbId: Number(data.lifter_id),
          lifter_id: Number(data.lifter_id),
          athlete_name: String(data.athlete_name || `USAW Lifter #${data.lifter_id}`),
          membership_number: data.membership_number ? String(data.membership_number) : null,
          internal_id: data.internal_id != null ? Number(data.internal_id) : null,
        },
      };
    }

    if (!cleaned) {
      return { status: 'not_found', message: 'USAW athlete identifier is empty.' };
    }

    if (/^u-\d+$/i.test(cleaned)) {
      const numericId = Number(cleaned.slice(2));
      const { data } = await supabaseAdmin
        .from('usaw_lifters')
        .select('lifter_id, athlete_name, membership_number, internal_id')
        .eq('lifter_id', numericId)
        .maybeSingle();
      if (!data) {
        return {
          status: 'not_found',
          message: `USAW lifter_id #${numericId} (${cleaned}) was not found in usaw_lifters.`,
        };
      }
      return {
        status: 'resolved',
        athlete: {
          source: 'usaw',
          entityType: 'usaw_lifters',
          dbId: Number(data.lifter_id),
          lifter_id: Number(data.lifter_id),
          athlete_name: String(data.athlete_name || `USAW Lifter #${data.lifter_id}`),
          membership_number: data.membership_number ? String(data.membership_number) : null,
          internal_id: data.internal_id != null ? Number(data.internal_id) : null,
        },
      };
    }

    if (/^\d+$/.test(cleaned)) {
      const { data: byMember } = await supabaseAdmin
        .from('usaw_lifters')
        .select('lifter_id, athlete_name, membership_number, internal_id')
        .eq('membership_number', cleaned);

      if (byMember && byMember.length === 1) {
        const row = byMember[0];
        return {
          status: 'resolved',
          athlete: {
            source: 'usaw',
            entityType: 'usaw_lifters',
            dbId: Number(row.lifter_id),
            lifter_id: Number(row.lifter_id),
            athlete_name: String(row.athlete_name || `USAW Lifter #${row.lifter_id}`),
            membership_number: row.membership_number ? String(row.membership_number) : null,
            internal_id: row.internal_id != null ? Number(row.internal_id) : null,
          },
        };
      }

      if (byMember && byMember.length > 1) {
        const lifterIds = byMember.map((r: any) => Number(r.lifter_id));
        const { data: resRows } = await supabaseAdmin
          .from('usaw_meet_results')
          .select('lifter_id')
          .in('lifter_id', lifterIds);
        const countMap = new Map<number, number>();
        for (const r of resRows || []) {
          const lid = Number(r.lifter_id);
          countMap.set(lid, (countMap.get(lid) || 0) + 1);
        }
        return {
          status: 'ambiguous',
          candidates: byMember.map((r: any) => ({
            db_id: Number(r.lifter_id),
            athlete_name: String(r.athlete_name || `USAW Lifter #${r.lifter_id}`),
            membership_number: r.membership_number ? String(r.membership_number) : null,
            internal_id: r.internal_id != null ? Number(r.internal_id) : null,
            result_count: countMap.get(Number(r.lifter_id)) || 0,
          })),
        };
      }

      const numericId = Number(cleaned);
      const { data: byPk } = await supabaseAdmin
        .from('usaw_lifters')
        .select('lifter_id, athlete_name, membership_number, internal_id')
        .eq('lifter_id', numericId)
        .maybeSingle();

      if (byPk) {
        return {
          status: 'resolved',
          athlete: {
            source: 'usaw',
            entityType: 'usaw_lifters',
            dbId: Number(byPk.lifter_id),
            lifter_id: Number(byPk.lifter_id),
            athlete_name: String(byPk.athlete_name || `USAW Lifter #${byPk.lifter_id}`),
            membership_number: byPk.membership_number ? String(byPk.membership_number) : null,
            internal_id: byPk.internal_id != null ? Number(byPk.internal_id) : null,
          },
        };
      }
    }

    return {
      status: 'not_found',
      message: `Could not resolve USAW athlete "${cleaned}" to a record in usaw_lifters.`,
    };
  }

  if (source === 'iwf') {
    if (explicitDbId && Number.isInteger(explicitDbId) && explicitDbId > 0) {
      const { data } = await supabaseAdmin
        .from('iwf_lifters')
        .select('db_lifter_id, iwf_lifter_id, athlete_name, gender, birth_year, country_code, country_name, iwf_athlete_url')
        .eq('db_lifter_id', explicitDbId)
        .maybeSingle();
      if (!data) {
        return {
          status: 'not_found',
          message: `IWF db_lifter_id #${explicitDbId} was not found in iwf_lifters.`,
        };
      }
      return {
        status: 'resolved',
        athlete: {
          source: 'iwf',
          entityType: 'iwf_lifters',
          dbId: Number(data.db_lifter_id),
          db_lifter_id: Number(data.db_lifter_id),
          iwf_lifter_id: data.iwf_lifter_id != null ? Number(data.iwf_lifter_id) : null,
          athlete_name: String(data.athlete_name || `IWF Lifter #${data.db_lifter_id}`),
          gender: data.gender ? String(data.gender) : null,
          birth_year: data.birth_year != null ? Number(data.birth_year) : null,
          country_code: data.country_code ? String(data.country_code) : null,
          country_name: data.country_name ? String(data.country_name) : null,
          iwf_athlete_url: data.iwf_athlete_url ? String(data.iwf_athlete_url) : null,
        },
      };
    }

    const stripped = cleaned.replace(/^iwf-/i, '');
    if (!/^\d+$/.test(stripped)) {
      return {
        status: 'not_found',
        message: `Invalid IWF athlete identifier "${cleaned}".`,
      };
    }

    const numericId = Number(stripped);
    const { data: byIwfId } = await supabaseAdmin
      .from('iwf_lifters')
      .select('db_lifter_id, iwf_lifter_id, athlete_name, gender, birth_year, country_code, country_name, iwf_athlete_url')
      .eq('iwf_lifter_id', numericId);

    if (byIwfId && byIwfId.length === 1) {
      const row = byIwfId[0];
      return {
        status: 'resolved',
        athlete: {
          source: 'iwf',
          entityType: 'iwf_lifters',
          dbId: Number(row.db_lifter_id),
          db_lifter_id: Number(row.db_lifter_id),
          iwf_lifter_id: row.iwf_lifter_id != null ? Number(row.iwf_lifter_id) : null,
          athlete_name: String(row.athlete_name || `IWF Lifter #${row.db_lifter_id}`),
          gender: row.gender ? String(row.gender) : null,
          birth_year: row.birth_year != null ? Number(row.birth_year) : null,
          country_code: row.country_code ? String(row.country_code) : null,
          country_name: row.country_name ? String(row.country_name) : null,
          iwf_athlete_url: row.iwf_athlete_url ? String(row.iwf_athlete_url) : null,
        },
      };
    }

    if (byIwfId && byIwfId.length > 1) {
      return {
        status: 'ambiguous',
        candidates: byIwfId.map((r: any) => ({
          db_id: Number(r.db_lifter_id),
          athlete_name: String(r.athlete_name || `IWF Lifter #${r.db_lifter_id}`),
          iwf_lifter_id: r.iwf_lifter_id != null ? Number(r.iwf_lifter_id) : null,
          country_code: r.country_code ? String(r.country_code) : null,
          birth_year: r.birth_year != null ? Number(r.birth_year) : null,
          gender: r.gender ? String(r.gender) : null,
        })),
      };
    }

    const { data: byDbId } = await supabaseAdmin
      .from('iwf_lifters')
      .select('db_lifter_id, iwf_lifter_id, athlete_name, gender, birth_year, country_code, country_name, iwf_athlete_url')
      .eq('db_lifter_id', numericId)
      .maybeSingle();

    if (byDbId) {
      return {
        status: 'resolved',
        athlete: {
          source: 'iwf',
          entityType: 'iwf_lifters',
          dbId: Number(byDbId.db_lifter_id),
          db_lifter_id: Number(byDbId.db_lifter_id),
          iwf_lifter_id: byDbId.iwf_lifter_id != null ? Number(byDbId.iwf_lifter_id) : null,
          athlete_name: String(byDbId.athlete_name || `IWF Lifter #${byDbId.db_lifter_id}`),
          gender: byDbId.gender ? String(byDbId.gender) : null,
          birth_year: byDbId.birth_year != null ? Number(byDbId.birth_year) : null,
          country_code: byDbId.country_code ? String(byDbId.country_code) : null,
          country_name: byDbId.country_name ? String(byDbId.country_name) : null,
          iwf_athlete_url: byDbId.iwf_athlete_url ? String(byDbId.iwf_athlete_url) : null,
        },
      };
    }

    return {
      status: 'not_found',
      message: `Could not resolve IWF athlete "${cleaned}" to a record in iwf_lifters.`,
    };
  }

  // source === 'owlcms'
  const owlcmsId =
    explicitDbId && Number.isInteger(explicitDbId) && explicitDbId > 0
      ? explicitDbId
      : Number(cleaned.replace(/^owlcms-/i, ''));

  if (!Number.isInteger(owlcmsId) || owlcmsId <= 0) {
    return {
      status: 'not_found',
      message: `Invalid OWLCMS athlete identifier "${cleaned}".`,
    };
  }

  const { data: owlcmsRow } = await supabaseAdmin
    .from('owlcms_lifters')
    .select('lifter_id, athlete_name, gender, birth_year, club_name, membership_number')
    .eq('lifter_id', owlcmsId)
    .maybeSingle();

  if (!owlcmsRow) {
    return {
      status: 'not_found',
      message: `OWLCMS lifter_id #${owlcmsId} was not found in owlcms_lifters.`,
    };
  }

  return {
    status: 'resolved',
    athlete: {
      source: 'owlcms',
      entityType: 'owlcms_lifters',
      dbId: Number(owlcmsRow.lifter_id),
      lifter_id: Number(owlcmsRow.lifter_id),
      athlete_name: String(owlcmsRow.athlete_name || `OWLCMS Lifter #${owlcmsRow.lifter_id}`),
      gender: owlcmsRow.gender ? String(owlcmsRow.gender) : null,
      birth_year: owlcmsRow.birth_year != null ? Number(owlcmsRow.birth_year) : null,
      club_name: owlcmsRow.club_name ? String(owlcmsRow.club_name) : null,
      membership_number: owlcmsRow.membership_number ? String(owlcmsRow.membership_number) : null,
    },
  };
}

async function syncTicketToUnderReview(
  supabaseAdmin: SupabaseAdminClient,
  ticket: { id: string; status: string },
  actorUserId: string
): Promise<string> {
  if (ticket.status !== 'open') return ticket.status;

  const { error: updErr } = await supabaseAdmin
    .from('issue_tickets')
    .update({ status: 'under_review' })
    .eq('id', ticket.id);

  if (updErr) {
    console.error('[API /api/admin/tickets/stage-review] Failed to transition ticket status:', updErr);
    return ticket.status;
  }

  const { error: evErr } = await supabaseAdmin.from('issue_ticket_events').insert({
    ticket_id: ticket.id,
    event_type: 'status_changed',
    from_status: 'open',
    to_status: 'under_review',
    public_message: 'Status updated to Under Review.',
    is_public: true,
    actor_user_id: actorUserId,
    actor_role: 'admin',
  });

  if (evErr) {
    console.error('[API /api/admin/tickets/stage-review] Failed to insert status_changed event:', evErr);
  }

  return 'under_review';
}

export async function POST(request: Request) {
  try {
    const sessionUser = await getAuthenticatedUserWithRole();
    if (!sessionUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }
    if (sessionUser.role !== 'admin') {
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

    const ticketId =
      typeof body.ticket_id === 'string' ? body.ticket_id.trim() : '';
    const requestedItemId =
      typeof body.item_id === 'string' && body.item_id.trim()
        ? body.item_id.trim()
        : null;
    const category = body.category as StageableReviewCategory;
    const swapUsawDirection = Boolean(body.swap_usaw_direction);
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const rawMeetId =
      body.meet_id != null && String(body.meet_id).trim() !== ''
        ? Number(body.meet_id)
        : null;

    if (!ticketId) {
      return NextResponse.json(
        { success: false, error: 'ticket_id is required.' },
        { status: 400 }
      );
    }

    if (!isStageableReviewCategory(category)) {
      return NextResponse.json(
        { success: false, error: 'Invalid target review category.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { data: ticket, error: ticketErr } = await supabaseAdmin
      .from('issue_tickets')
      .select(
        'id, ticket_number, status, page_data_source, page_entity_type, page_entity_id, page_title_snapshot, summary_notes'
      )
      .eq('id', ticketId)
      .single();

    if (ticketErr || !ticket) {
      return NextResponse.json(
        { success: false, error: 'Issue ticket not found.' },
        { status: 404 }
      );
    }

    const { data: ticketItems } = await supabaseAdmin
      .from('issue_ticket_items')
      .select('*')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true });

    const allItems = ticketItems || [];
    const selectedItem = requestedItemId
      ? allItems.find((i: any) => i.id === requestedItemId) || null
      : allItems[0] || null;

    if (requestedItemId && !selectedItem) {
      return NextResponse.json(
        { success: false, error: 'Selected ticket item does not belong to this ticket.' },
        { status: 400 }
      );
    }

    // Alias separation resolver requires linked tickets to remain open
    if (
      category === 'alias_decouple_review' &&
      (ticket.status === 'resolved' || ticket.status === 'verified_no_change')
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Reopen this ticket before pushing to Alias Separation Reviews (closed tickets cannot be linked to resolve_alias_review).',
        },
        { status: 409 }
      );
    }

    // Determine primary athlete input
    const primaryInput = body.primary && typeof body.primary === 'object' ? body.primary : null;
    const primarySource = normalizeSource(
      primaryInput?.data_source ||
        (ticket.page_entity_type === 'athlete'
          ? ticket.page_data_source
          : selectedItem?.target_data_source)
    );
    const primaryRawId =
      primaryInput?.entity_id != null && String(primaryInput.entity_id).trim() !== ''
        ? String(primaryInput.entity_id).trim()
        : ticket.page_entity_type === 'athlete'
          ? String(ticket.page_entity_id || '').trim()
          : selectedItem?.target_snapshot?.lifter_id
            ? `u-${selectedItem.target_snapshot.lifter_id}`
            : selectedItem?.target_snapshot?.db_lifter_id
              ? String(selectedItem.target_snapshot.db_lifter_id)
              : '';
    const primaryExplicitDbId =
      primaryInput?.db_id != null && Number.isInteger(Number(primaryInput.db_id))
        ? Number(primaryInput.db_id)
        : null;

    if (!primarySource || (!primaryRawId && !primaryExplicitDbId)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Select a valid primary athlete profile (USAW, IWF, or OWLCMS) before pushing to the review dashboard.',
        },
        { status: 400 }
      );
    }

    const primaryRes = await resolveAthleteEntity(
      supabaseAdmin,
      primarySource,
      primaryRawId,
      primaryExplicitDbId
    );
    if (primaryRes.status === 'ambiguous') {
      return NextResponse.json(
        {
          success: false,
          code: 'AMBIGUOUS_ENTITY',
          slot: 'primary',
          source: primarySource,
          raw_entity_id: primaryRawId,
          candidates: primaryRes.candidates,
          error: `Multiple ${primarySource.toUpperCase()} database records match "${primaryRawId}". Select the exact profile below.`,
        },
        { status: 409 }
      );
    }
    if (primaryRes.status === 'not_found') {
      return NextResponse.json(
        { success: false, error: primaryRes.message },
        { status: 400 }
      );
    }
    const primaryAthlete = primaryRes.athlete;

    // Determine optional secondary athlete input
    const secondaryInput =
      body.secondary && typeof body.secondary === 'object' ? body.secondary : null;
    let secondaryAthlete: ResolvedAthlete | null = null;

    if (
      secondaryInput &&
      (String(secondaryInput.entity_id || '').trim() !== '' ||
        secondaryInput.db_id != null)
    ) {
      const secSource = normalizeSource(secondaryInput.data_source);
      if (!secSource) {
        return NextResponse.json(
          { success: false, error: 'Second athlete must belong to USAW, IWF, or OWLCMS.' },
          { status: 400 }
        );
      }
      const secRawId = String(secondaryInput.entity_id || '').trim();
      const secExplicitDbId =
        secondaryInput.db_id != null && Number.isInteger(Number(secondaryInput.db_id))
          ? Number(secondaryInput.db_id)
          : null;

      const secRes = await resolveAthleteEntity(
        supabaseAdmin,
        secSource,
        secRawId,
        secExplicitDbId
      );
      if (secRes.status === 'ambiguous') {
        return NextResponse.json(
          {
            success: false,
            code: 'AMBIGUOUS_ENTITY',
            slot: 'secondary',
            source: secSource,
            raw_entity_id: secRawId,
            candidates: secRes.candidates,
            error: `Multiple ${secSource.toUpperCase()} database records match "${secRawId}". Select the exact profile below.`,
          },
          { status: 409 }
        );
      }
      if (secRes.status === 'not_found') {
        return NextResponse.json(
          { success: false, error: secRes.message },
          { status: 400 }
        );
      }
      secondaryAthlete = secRes.athlete;
    }

    const provenance: Record<string, any> = {
      source_type: 'user_report',
      issue_ticket_id: ticket.id,
      issue_ticket_number: ticket.ticket_number,
      staged_by: sessionUser.id,
      ...(selectedItem ? { issue_ticket_item_id: selectedItem.id } : {}),
      ...(notes || selectedItem?.item_notes || ticket.summary_notes
        ? { item_notes: notes || selectedItem?.item_notes || ticket.summary_notes }
        : {}),
    };

    let insertPayload: {
      category: StageableReviewCategory;
      status: 'PENDING';
      title: string;
      primary_entity_type: 'usaw_lifters' | 'iwf_lifters' | 'owlcms_lifters';
      primary_entity_id: number;
      candidate_entity_type: 'usaw_lifters' | 'iwf_lifters' | 'owlcms_lifters' | null;
      candidate_entity_id: number | null;
      confidence_score: number;
      evidence: Record<string, any>;
    };

    let existingPending: any = null;

    // Stream 1-3: Name Typo (single-profile OWLCMS/IWF OR two-profile USAW) & USAW Consolidation
    if (
      category === 'data_hygiene_typo' &&
      (primaryAthlete.source === 'owlcms' || primaryAthlete.source === 'iwf')
    ) {
      const proposedCanonicalName = String(
        body.proposed_canonical_name ?? selectedItem?.item_notes ?? ''
      ).trim();
      if (!proposedCanonicalName) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Enter the proposed canonical display name before pushing an OWLCMS/IWF name-typo correction.',
          },
          { status: 400 }
        );
      }

      const suppressOriginalName =
        body.suppress_original_name === undefined
          ? true
          : Boolean(body.suppress_original_name);

      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', 'data_hygiene_typo')
        .eq('status', 'PENDING')
        .eq('primary_entity_type', primaryAthlete.entityType)
        .eq('primary_entity_id', primaryAthlete.dbId)
        .is('candidate_entity_id', null)
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      const sourceLabel = primaryAthlete.source.toUpperCase();
      insertPayload = {
        category: 'data_hygiene_typo',
        status: 'PENDING',
        title: `Name Typo Correction (${sourceLabel}): "${primaryAthlete.athlete_name}" → "${proposedCanonicalName}"`,
        primary_entity_type: primaryAthlete.entityType,
        primary_entity_id: primaryAthlete.dbId,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          issue_ticket_id: ticket.id,
          issue_ticket_item_id: selectedItem?.id || null,
          current_name: primaryAthlete.athlete_name,
          proposed_canonical_name: proposedCanonicalName,
          suppress_original_name: suppressOriginalName,
          ...provenance,
        },
      };
    } else if (
      category === 'duplicate_profile' ||
      category === 'name_change_merge' ||
      category === 'data_hygiene_typo'
    ) {
      if (primaryAthlete.source !== 'usaw' || secondaryAthlete?.source !== 'usaw') {
        return NextResponse.json(
          {
            success: false,
            error:
              'USAW consolidation streams require two USAW athlete profiles. Attach the second USAW profile first.',
          },
          { status: 400 }
        );
      }
      if (primaryAthlete.lifter_id === secondaryAthlete.lifter_id) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Both selected USAW profiles resolve to the same database lifter_id. Choose two distinct records.',
          },
          { status: 400 }
        );
      }

      const ordered = orderUsawConsolidationPair(primaryAthlete, secondaryAthlete);
      const donor = swapUsawDirection ? ordered.survivor : ordered.donor;
      const survivor = swapUsawDirection ? ordered.donor : ordered.survivor;

      // Deduplication check across both directions
      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', category)
        .eq('status', 'PENDING')
        .or(
          `and(primary_entity_id.eq.${donor.lifter_id},candidate_entity_id.eq.${survivor.lifter_id}),and(primary_entity_id.eq.${survivor.lifter_id},candidate_entity_id.eq.${donor.lifter_id})`
        )
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      const sharedMember = survivor.membership_number || donor.membership_number || null;
      const memberSuffix = sharedMember ? ` (Member #${sharedMember})` : '';
      const title =
        category === 'duplicate_profile'
          ? `Duplicate Profile Records: ${survivor.athlete_name}${memberSuffix}`
          : category === 'name_change_merge'
            ? `Name Change: "${donor.athlete_name}" → "${survivor.athlete_name}"${memberSuffix}`
            : `Data Hygiene Correction: "${donor.athlete_name}" → "${survivor.athlete_name}"${memberSuffix}`;

      insertPayload = {
        category,
        status: 'PENDING',
        title,
        primary_entity_type: 'usaw_lifters',
        primary_entity_id: donor.lifter_id,
        candidate_entity_type: 'usaw_lifters',
        candidate_entity_id: survivor.lifter_id,
        confidence_score: 100,
        evidence: {
          primary_name: donor.athlete_name,
          candidate_name: survivor.athlete_name,
          former_name: donor.athlete_name,
          canonical_name: survivor.athlete_name,
          membership_number: sharedMember,
          internal_ids: [donor.internal_id, survivor.internal_id].filter(Boolean),
          display_former_name: category === 'name_change_merge',
          staged_direction_preferred: true,
          ...provenance,
        },
      };
    } else if (category === 'cross_federation') {
      if (!secondaryAthlete) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Cross-Federation Athlete Linking requires two athlete profiles from different federations or platforms.',
          },
          { status: 400 }
        );
      }
      if (primaryAthlete.source === secondaryAthlete.source) {
        if (primaryAthlete.source === 'usaw') {
          return NextResponse.json(
            {
              success: false,
              error:
                'Both profiles belong to USAW. Use USAW Fractured Athlete Profiles or USAW Athlete Name Changes for USAW ↔ USAW consolidation.',
            },
            { status: 400 }
          );
        }
        if (primaryAthlete.dbId === secondaryAthlete.dbId) {
          return NextResponse.json(
            {
              success: false,
              error: `Both selected ${primaryAthlete.source.toUpperCase()} profiles resolve to the same database record (#${primaryAthlete.dbId}). Choose two distinct records.`,
            },
            { status: 400 }
          );
        }
      }

      // Normalize ordering: same-platform canonicalized to LEAST/GREATEST; cross-platform IWF primary if present, else USAW primary + OWLCMS candidate
      let left: ResolvedAthlete = primaryAthlete;
      let right: ResolvedAthlete = secondaryAthlete;
      if (primaryAthlete.source === secondaryAthlete.source) {
        if (primaryAthlete.dbId > secondaryAthlete.dbId) {
          left = secondaryAthlete;
          right = primaryAthlete;
        }
      } else if (secondaryAthlete.source === 'iwf') {
        left = secondaryAthlete;
        right = primaryAthlete;
      } else if (primaryAthlete.source === 'owlcms' && secondaryAthlete.source === 'usaw') {
        left = secondaryAthlete;
        right = primaryAthlete;
      }

      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', 'cross_federation')
        .eq('status', 'PENDING')
        .or(
          `and(primary_entity_type.eq.${left.entityType},primary_entity_id.eq.${left.dbId},candidate_entity_type.eq.${right.entityType},candidate_entity_id.eq.${right.dbId}),and(primary_entity_type.eq.${right.entityType},primary_entity_id.eq.${right.dbId},candidate_entity_type.eq.${left.entityType},candidate_entity_id.eq.${left.dbId})`
        )
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      const buildEvidenceAthlete = (a: ResolvedAthlete) => {
        if (a.source === 'iwf') {
          return {
            iwf_athlete: {
              db_lifter_id: a.db_lifter_id,
              iwf_lifter_id: a.iwf_lifter_id,
              athlete_name: a.athlete_name,
              gender: a.gender,
              birth_year: a.birth_year,
              country_code: a.country_code,
              country_name: a.country_name,
              iwf_athlete_url: a.iwf_athlete_url,
            },
          };
        }
        if (a.source === 'usaw') {
          return {
            usaw_athlete: {
              lifter_id: a.lifter_id,
              athlete_name: a.athlete_name,
              membership_number: a.membership_number,
              internal_id: a.internal_id,
            },
          };
        }
        return {
          owlcms_athlete: {
            lifter_id: a.lifter_id,
            athlete_name: a.athlete_name,
            gender: a.gender,
            birth_year: a.birth_year,
            club_name: a.club_name,
            membership_number: a.membership_number,
          },
        };
      };

      insertPayload = {
        category: 'cross_federation',
        status: 'PENDING',
        title: `Cross-Federation Link (${left.source.toUpperCase()} ↔ ${right.source.toUpperCase()}): ${left.athlete_name} ↔ ${right.athlete_name}`,
        primary_entity_type: left.entityType,
        primary_entity_id: left.dbId,
        candidate_entity_type: right.entityType,
        candidate_entity_id: right.dbId,
        confidence_score: 100,
        evidence: {
          ...buildEvidenceAthlete(left),
          ...buildEvidenceAthlete(right),
          reason:
            notes ||
            selectedItem?.item_notes ||
            ticket.summary_notes ||
            `Manually staged from ticket ${ticket.ticket_number}`,
          ...provenance,
        },
      };
    } else if (category === 'alias_decouple_review') {
      // Check existing PENDING row by issue_ticket_item_id first (guards against trigger_stage_reported_alias_review duplicates)
      if (selectedItem?.id) {
        const { data: existingByItem } = await supabaseAdmin
          .from('admin_review_queue')
          .select('*')
          .eq('category', 'alias_decouple_review')
          .eq('status', 'PENDING')
          .filter('evidence->>issue_ticket_item_id', 'eq', selectedItem.id)
          .limit(1);
        if (existingByItem && existingByItem.length > 0) {
          existingPending = existingByItem[0];
        }
      }

      if (!existingPending) {
        const { data: existingByEntity } = await supabaseAdmin
          .from('admin_review_queue')
          .select('*')
          .eq('category', 'alias_decouple_review')
          .eq('status', 'PENDING')
          .eq('primary_entity_type', primaryAthlete.entityType)
          .eq('primary_entity_id', primaryAthlete.dbId)
          .limit(1);
        if (existingByEntity && existingByEntity.length > 0) {
          existingPending = existingByEntity[0];
        }
      }

      // Do NOT build usaw_profiles or alias_edges here — trigger_snapshot_alias_review populates them authoritatively on INSERT
      insertPayload = {
        category: 'alias_decouple_review',
        status: 'PENDING',
        title: `Alias Separation Review: ${primaryAthlete.athlete_name} (${primaryAthlete.source.toUpperCase()} #${primaryAthlete.dbId})`,
        primary_entity_type: primaryAthlete.entityType,
        primary_entity_id: primaryAthlete.dbId,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          ...(selectedItem?.target_snapshot
            ? { target_snapshot: selectedItem.target_snapshot }
            : {}),
          ...provenance,
        },
      };
    } else if (category === 'homonym_split') {
      if (primaryAthlete.source !== 'usaw') {
        return NextResponse.json(
          {
            success: false,
            error: 'USAW Athletes Sharing a Name requires a USAW athlete profile.',
          },
          { status: 400 }
        );
      }

      const siblingUsaw =
        secondaryAthlete &&
        secondaryAthlete.source === 'usaw' &&
        secondaryAthlete.lifter_id !== primaryAthlete.lifter_id
          ? secondaryAthlete
          : null;

      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', 'homonym_split')
        .eq('status', 'PENDING')
        .eq('primary_entity_id', primaryAthlete.lifter_id)
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      const athleteName = primaryAthlete.athlete_name;

      insertPayload = {
        category: 'homonym_split',
        status: 'PENDING',
        title: `${athleteName} (Reported Shared-Name Split)`,
        primary_entity_type: 'usaw_lifters',
        primary_entity_id: primaryAthlete.lifter_id,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          athlete_name: athleteName,
          distinct_athletes: 2,
          anchor_lifter_id: primaryAthlete.lifter_id,
          ...provenance,
          split_plan: {
            action: 'SPLIT_REQUIRED',
            originalAthleteName: athleteName,
            splits: [
              {
                newAthleteName: `${athleteName} (Person 1)`,
                lifter_id: primaryAthlete.lifter_id,
                internal_id: primaryAthlete.internal_id ?? null,
                membershipNumber: primaryAthlete.membership_number ?? null,
                competitionCount: 0,
                competitions: [],
              },
              {
                newAthleteName: `${siblingUsaw?.athlete_name || athleteName} (Person 2)`,
                lifter_id: siblingUsaw?.lifter_id ?? null,
                internal_id: siblingUsaw?.internal_id ?? null,
                membershipNumber: siblingUsaw?.membership_number ?? null,
                competitionCount: 0,
                competitions: [],
              },
            ],
            unidentifiedCompetitions: [],
          },
        },
      };
    } else {
      // category === 'iwf_duplicate'
      if (primaryAthlete.source !== 'iwf') {
        return NextResponse.json(
          {
            success: false,
            error: 'IWF Multi-Result Athlete Reviews requires an IWF athlete profile.',
          },
          { status: 400 }
        );
      }

      if (secondaryAthlete) {
        if (secondaryAthlete.source !== 'iwf') {
          return NextResponse.json(
            {
              success: false,
              error:
                'When linking two profiles under IWF Multi-Result Athlete Reviews, both profiles must be IWF profiles. For cross-federation links, choose Cross-Federation Athlete Linking.',
            },
            { status: 400 }
          );
        }
        if (primaryAthlete.db_lifter_id === secondaryAthlete.db_lifter_id) {
          return NextResponse.json(
            {
              success: false,
              error:
                'Both selected IWF profiles resolve to the same db_lifter_id. Choose two distinct IWF records or specify a meet ID for same-meet review.',
            },
            { status: 400 }
          );
        }

        const { data: existingRows } = await supabaseAdmin
          .from('admin_review_queue')
          .select('*')
          .eq('category', 'iwf_duplicate')
          .eq('status', 'PENDING')
          .or(
            `and(primary_entity_id.eq.${primaryAthlete.db_lifter_id},candidate_entity_id.eq.${secondaryAthlete.db_lifter_id}),and(primary_entity_id.eq.${secondaryAthlete.db_lifter_id},candidate_entity_id.eq.${primaryAthlete.db_lifter_id})`
          )
          .limit(1);

        if (existingRows && existingRows.length > 0) {
          existingPending = existingRows[0];
        }

        insertPayload = {
          category: 'iwf_duplicate',
          status: 'PENDING',
          title: `${primaryAthlete.athlete_name} ↔ ${secondaryAthlete.athlete_name} (IWF ↔ IWF Profile Review)`,
          primary_entity_type: 'iwf_lifters',
          primary_entity_id: primaryAthlete.db_lifter_id,
          candidate_entity_type: 'iwf_lifters',
          candidate_entity_id: secondaryAthlete.db_lifter_id,
          confidence_score: 100,
          evidence: {
            federations: ['IWF', 'IWF'],
            db_lifter_id: primaryAthlete.db_lifter_id,
            db_iwf_id: primaryAthlete.iwf_lifter_id,
            other_db_lifter_id: secondaryAthlete.db_lifter_id,
            scraped_iwf_id: secondaryAthlete.iwf_lifter_id,
            db_name: primaryAthlete.athlete_name,
            scraped_name: secondaryAthlete.athlete_name,
            db_athlete_url: primaryAthlete.iwf_athlete_url,
            scraped_athlete_url: secondaryAthlete.iwf_athlete_url,
            db_bio: {
              name: primaryAthlete.athlete_name,
              gender: primaryAthlete.gender,
              birth_year: primaryAthlete.birth_year,
              country_code: primaryAthlete.country_code,
              country_name: primaryAthlete.country_name,
              url: primaryAthlete.iwf_athlete_url,
            },
            scraped_bio: {
              name: secondaryAthlete.athlete_name,
              gender: secondaryAthlete.gender,
              birth_year: secondaryAthlete.birth_year,
              country_code: secondaryAthlete.country_code,
              country_name: secondaryAthlete.country_name,
              url: secondaryAthlete.iwf_athlete_url,
            },
            ...provenance,
          },
        };
      } else {
        const snapshotMeetId =
          selectedItem?.target_snapshot?.db_meet_id ??
          selectedItem?.target_snapshot?.meet_id ??
          null;
        const resolvedMeetId =
          rawMeetId && Number.isInteger(rawMeetId) && rawMeetId > 0
            ? rawMeetId
            : snapshotMeetId && Number.isInteger(Number(snapshotMeetId)) && Number(snapshotMeetId) > 0
              ? Number(snapshotMeetId)
              : null;

        if (!resolvedMeetId) {
          return NextResponse.json(
            {
              success: false,
              error:
                'For IWF Multi-Result Athlete Reviews, either attach a second IWF athlete profile (IWF ↔ IWF) or enter an IWF database meet ID.',
            },
            { status: 400 }
          );
        }

        const { data: existingRows } = await supabaseAdmin
          .from('admin_review_queue')
          .select('*')
          .eq('category', 'iwf_duplicate')
          .eq('status', 'PENDING')
          .eq('primary_entity_id', primaryAthlete.db_lifter_id)
          .filter('evidence->>db_meet_id', 'eq', String(resolvedMeetId))
          .limit(1);

        if (existingRows && existingRows.length > 0) {
          existingPending = existingRows[0];
        }

        insertPayload = {
          category: 'iwf_duplicate',
          status: 'PENDING',
          title: `IWF Same-Meet Duplicate: ${primaryAthlete.athlete_name} (Meet #${resolvedMeetId})`,
          primary_entity_type: 'iwf_lifters',
          primary_entity_id: primaryAthlete.db_lifter_id,
          candidate_entity_type: null,
          candidate_entity_id: null,
          confidence_score: 100,
          evidence: {
            db_meet_id: resolvedMeetId,
            db_lifter_id: primaryAthlete.db_lifter_id,
            athlete_name: primaryAthlete.athlete_name,
            ...provenance,
          },
        };
      }
    }

    if (existingPending) {
      // Ensure the existing row carries ticket provenance if it was previously auto-staged without it
      const existingEv =
        existingPending.evidence && typeof existingPending.evidence === 'object'
          ? existingPending.evidence
          : {};
      if (!existingEv.issue_ticket_id) {
        const { data: patched } = await supabaseAdmin
          .from('admin_review_queue')
          .update({
            evidence: {
              ...existingEv,
              issue_ticket_id: ticket.id,
              issue_ticket_number: ticket.ticket_number,
              ...(selectedItem ? { issue_ticket_item_id: selectedItem.id } : {}),
            },
          })
          .eq('id', existingPending.id)
          .select('*')
          .single();
        if (patched) existingPending = patched;
      }

      const nextStatus = await syncTicketToUnderReview(
        supabaseAdmin,
        ticket,
        sessionUser.id
      );

      return NextResponse.json({
        success: true,
        already_staged: true,
        review: toReviewSummary(existingPending),
        ticket_status: nextStatus,
        dashboard_filter: getReviewDashboardFilterForCategory(
          existingPending.category
        ),
        search_hint: ticket.ticket_number,
      });
    }

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('admin_review_queue')
      .insert(insertPayload)
      .select('*')
      .single();

    if (insertErr) {
      // Handle partial unique index collision (uq_admin_review_iwf_duplicate_pending) gracefully
      if (insertErr.code === '23505') {
        const dbMeetVal = insertPayload.evidence?.db_meet_id;
        let fallbackQuery = supabaseAdmin
          .from('admin_review_queue')
          .select('*')
          .eq('category', insertPayload.category)
          .eq('status', 'PENDING')
          .eq('primary_entity_id', insertPayload.primary_entity_id);
        if (dbMeetVal != null) {
          fallbackQuery = fallbackQuery.filter(
            'evidence->>db_meet_id',
            'eq',
            String(dbMeetVal)
          );
        }
        const { data: dupRow } = await fallbackQuery.limit(1).maybeSingle();
        if (dupRow) {
          const nextStatus = await syncTicketToUnderReview(
            supabaseAdmin,
            ticket,
            sessionUser.id
          );
          return NextResponse.json({
            success: true,
            already_staged: true,
            review: toReviewSummary(dupRow),
            ticket_status: nextStatus,
            dashboard_filter: getReviewDashboardFilterForCategory(
              dupRow.category
            ),
            search_hint: ticket.ticket_number,
          });
        }
      }

      console.error('[API /api/admin/tickets/stage-review] Insert error:', insertErr);
      return NextResponse.json(
        {
          success: false,
          error: insertErr.message || 'Failed to stage item into admin_review_queue.',
        },
        { status: 500 }
      );
    }

    const nextStatus = await syncTicketToUnderReview(
      supabaseAdmin,
      ticket,
      sessionUser.id
    );

    return NextResponse.json(
      {
        success: true,
        already_staged: false,
        review: toReviewSummary(inserted),
        ticket_status: nextStatus,
        dashboard_filter: getReviewDashboardFilterForCategory(inserted.category),
        search_hint: ticket.ticket_number,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error('[API /api/admin/tickets/stage-review] Unexpected error:', err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : 'Internal server error staging review item.',
      },
      { status: 500 }
    );
  }
}
