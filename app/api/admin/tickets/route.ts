import { NextResponse } from 'next/server';
import {
  TICKET_STATUS_META,
  TICKET_STATUS_VALUES,
  type AdminTicketCounts,
  type StagedReviewSummary,
  type TicketStatus,
} from '@/lib/reporting/types';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set<TicketStatus>(TICKET_STATUS_VALUES);
const TERMINAL_STATUSES = new Set<TicketStatus>([
  'resolved',
  'verified_no_change',
]);

async function requireAdmin() {
  const sessionUser = await getAuthenticatedUserWithRole();
  if (!sessionUser) {
    return {
      user: null,
      response: NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      ),
    };
  }
  if (sessionUser.role !== 'admin') {
    return {
      user: null,
      response: NextResponse.json(
        { success: false, error: 'Admin access required' },
        { status: 403 }
      ),
    };
  }
  return { user: sessionUser, response: null };
}

async function fetchStatusCounts(supabaseAdmin: ReturnType<typeof getSupabaseAdmin>): Promise<AdminTicketCounts> {
  const { data } = await supabaseAdmin
    .from('issue_tickets')
    .select('status');

  const counts: AdminTicketCounts = {
    open: 0,
    under_review: 0,
    needs_info: 0,
    resolved: 0,
    verified_no_change: 0,
    active_total: 0,
    total: 0,
  };

  for (const row of data || []) {
    const st = row.status as TicketStatus;
    if (st in counts) {
      counts[st] += 1;
    }
    counts.total += 1;
  }

  counts.active_total = counts.open + counts.under_review + counts.needs_info;
  return counts;
}

async function fetchStagedReviewsMap(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  ticketIds: string[]
): Promise<Map<string, StagedReviewSummary[]>> {
  const map = new Map<string, StagedReviewSummary[]>();
  if (ticketIds.length === 0) return map;

  try {
    const { data, error } = await supabaseAdmin
      .from('admin_review_queue')
      .select(
        'id, category, status, title, primary_entity_type, primary_entity_id, candidate_entity_type, candidate_entity_id, created_at, resolved_at, evidence'
      )
      .in('evidence->>issue_ticket_id', ticketIds)
      .order('created_at', { ascending: false });

    if (error || !data) return map;

    for (const row of data) {
      const ev =
        row.evidence && typeof row.evidence === 'object' ? row.evidence : {};
      const tid =
        typeof ev.issue_ticket_id === 'string' ? ev.issue_ticket_id : null;
      if (!tid) continue;
      const summary: StagedReviewSummary = {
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
          row.candidate_entity_id != null
            ? Number(row.candidate_entity_id)
            : null,
        created_at: String(row.created_at),
        resolved_at: row.resolved_at ? String(row.resolved_at) : null,
      };
      const arr = map.get(tid) || [];
      arr.push(summary);
      map.set(tid, arr);
    }
  } catch (err) {
    console.error('[API /api/admin/tickets] Failed to load staged reviews:', err);
  }

  return map;
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.response) return auth.response;

    const { searchParams } = new URL(request.url);
    const countsOnly = searchParams.get('counts_only') === 'true';
    const supabaseAdmin = getSupabaseAdmin();

    const counts = await fetchStatusCounts(supabaseAdmin);

    if (countsOnly) {
      return NextResponse.json({ success: true, counts });
    }

    const statusParam = (searchParams.get('status') || 'active').trim().toLowerCase();
    const dataSourceParam = (searchParams.get('data_source') || '').trim().toLowerCase();
    const categoryParam = (searchParams.get('category') || '').trim().toLowerCase();
    const searchParam = (searchParams.get('search') || '').trim().toLowerCase();
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '25', 10) || 25, 1), 100);
    const offset = Math.max(parseInt(searchParams.get('offset') || '0', 10) || 0, 0);

    let ticketIdsByCategory: string[] | null = null;
    if (categoryParam && categoryParam !== 'all') {
      const { data: matchingItems } = await supabaseAdmin
        .from('issue_ticket_items')
        .select('ticket_id')
        .eq('issue_category', categoryParam);
      ticketIdsByCategory = Array.from(
        new Set((matchingItems || []).map((r: any) => r.ticket_id))
      );
      if (ticketIdsByCategory.length === 0) {
        return NextResponse.json({
          success: true,
          tickets: [],
          counts,
          pagination: { total: 0, limit, offset },
        });
      }
    }

    let query = supabaseAdmin
      .from('issue_tickets')
      .select(
        'id, ticket_number, ticket_type, status, page_data_source, page_entity_type, page_entity_id, page_url, page_title_snapshot, summary_notes, reference_url, submitted_by_user_id, submitted_by_role, admin_internal_notes, public_resolution_note, resolved_by_user_id, resolved_at, created_at, updated_at',
        { count: 'exact' }
      );

    if (statusParam === 'active') {
      query = query.in('status', ['open', 'under_review', 'needs_info']);
    } else if (statusParam !== 'all' && VALID_STATUSES.has(statusParam as TicketStatus)) {
      query = query.eq('status', statusParam);
    }

    if (dataSourceParam && dataSourceParam !== 'all') {
      query = query.eq('page_data_source', dataSourceParam);
    }

    if (ticketIdsByCategory) {
      query = query.in('id', ticketIdsByCategory);
    }

    if (searchParam) {
      const escaped = searchParam.replace(/[%_]/g, '');
      query = query.or(
        `ticket_number.ilike.%${escaped}%,page_title_snapshot.ilike.%${escaped}%,page_entity_id.ilike.%${escaped}%,summary_notes.ilike.%${escaped}%`
      );
    }

    const { data: tickets, error: ticketsError, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (ticketsError) {
      console.error('[API /api/admin/tickets GET] Query error:', ticketsError);
      return NextResponse.json(
        { success: false, error: ticketsError.message },
        { status: 500 }
      );
    }

    if (!tickets || tickets.length === 0) {
      return NextResponse.json({
        success: true,
        tickets: [],
        counts,
        pagination: { total: count || 0, limit, offset },
      });
    }

    const ticketIds = tickets.map((t) => t.id);

    const [itemsRes, eventsRes, annotationsRes, stagedReviewsMap] =
      await Promise.all([
        supabaseAdmin
          .from('issue_ticket_items')
          .select('*')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: true }),
        supabaseAdmin
          .from('issue_ticket_events')
          .select('*')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: true }),
        supabaseAdmin
          .from('public_record_annotations')
          .select('*')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: false }),
        fetchStagedReviewsMap(supabaseAdmin, ticketIds),
      ]);

    const itemsMap = new Map<string, any[]>();
    for (const item of itemsRes.data || []) {
      const arr = itemsMap.get(item.ticket_id) || [];
      arr.push(item);
      itemsMap.set(item.ticket_id, arr);
    }

    const eventsMap = new Map<string, any[]>();
    for (const ev of eventsRes.data || []) {
      const arr = eventsMap.get(ev.ticket_id) || [];
      arr.push(ev);
      eventsMap.set(ev.ticket_id, arr);
    }

    const annotationsMap = new Map<string, any[]>();
    for (const ann of annotationsRes.data || []) {
      if (!ann.ticket_id) continue;
      const arr = annotationsMap.get(ann.ticket_id) || [];
      arr.push(ann);
      annotationsMap.set(ann.ticket_id, arr);
    }

    const enriched = tickets.map((t) => ({
      ...t,
      items: itemsMap.get(t.id) || [],
      events: eventsMap.get(t.id) || [],
      annotations: annotationsMap.get(t.id) || [],
      staged_reviews: stagedReviewsMap.get(t.id) || [],
    }));

    return NextResponse.json({
      success: true,
      tickets: enriched,
      counts,
      pagination: { total: count || 0, limit, offset },
    });
  } catch (err) {
    console.error('[API /api/admin/tickets GET] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.response || !auth.user) return auth.response!;

    const body = await request.json().catch(() => null);
    const ticketId = typeof body?.ticket_id === 'string' ? body.ticket_id.trim() : '';
    if (!ticketId) {
      return NextResponse.json(
        { success: false, error: 'ticket_id is required.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from('issue_tickets')
      .select(
        'id, status, admin_internal_notes, public_resolution_note, resolved_at, resolved_by_user_id'
      )
      .eq('id', ticketId)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json(
        { success: false, error: 'Ticket not found.' },
        { status: 404 }
      );
    }

    const updates: Record<string, any> = {};
    const eventsToInsert: Array<Record<string, any>> = [];

    // Status transition
    if (body.status !== undefined) {
      const nextStatus = String(body.status) as TicketStatus;
      if (!VALID_STATUSES.has(nextStatus)) {
        return NextResponse.json(
          { success: false, error: 'Invalid ticket status.' },
          { status: 400 }
        );
      }
      if (nextStatus !== existing.status) {
        updates.status = nextStatus;
        if (TERMINAL_STATUSES.has(nextStatus)) {
          updates.resolved_at = new Date().toISOString();
          updates.resolved_by_user_id = auth.user.id;
        } else if (TERMINAL_STATUSES.has(existing.status as TicketStatus)) {
          updates.resolved_at = null;
          updates.resolved_by_user_id = null;
        }

        const statusLabel = TICKET_STATUS_META[nextStatus].label;
        eventsToInsert.push({
          ticket_id: ticketId,
          event_type: 'status_changed',
          from_status: existing.status,
          to_status: nextStatus,
          public_message: `Status updated to ${statusLabel}.`,
          is_public: true,
          actor_user_id: auth.user.id,
          actor_role: 'admin',
        });
      }
    }

    // Public resolution note (visible to reporter via tracking code)
    if (body.public_resolution_note !== undefined) {
      const nextPublicNote =
        typeof body.public_resolution_note === 'string' &&
        body.public_resolution_note.trim().length > 0
          ? body.public_resolution_note.trim().slice(0, 4000)
          : null;

      if (nextPublicNote !== (existing.public_resolution_note ?? null)) {
        updates.public_resolution_note = nextPublicNote;
        if (nextPublicNote) {
          eventsToInsert.push({
            ticket_id: ticketId,
            event_type: 'resolution_posted',
            from_status: null,
            to_status: updates.status ?? existing.status,
            public_message: nextPublicNote,
            is_public: true,
            actor_user_id: auth.user.id,
            actor_role: 'admin',
          });
        }
      }
    }

    // Internal admin notes (strictly is_public = false per chk_issue_ticket_events_internal_never_public)
    if (body.admin_internal_notes !== undefined) {
      const nextInternalNote =
        typeof body.admin_internal_notes === 'string' &&
        body.admin_internal_notes.trim().length > 0
          ? body.admin_internal_notes.trim().slice(0, 4000)
          : null;

      if (nextInternalNote !== (existing.admin_internal_notes ?? null)) {
        updates.admin_internal_notes = nextInternalNote;
        eventsToInsert.push({
          ticket_id: ticketId,
          event_type: 'internal_note_added',
          from_status: null,
          to_status: null,
          public_message: null,
          is_public: false,
          actor_user_id: auth.user.id,
          actor_role: 'admin',
        });
      }
    }

    if (Object.keys(updates).length > 0) {
      const { error: updateError } = await supabaseAdmin
        .from('issue_tickets')
        .update(updates)
        .eq('id', ticketId);

      if (updateError) {
        console.error('[API /api/admin/tickets PATCH] Update error:', updateError);
        return NextResponse.json(
          { success: false, error: updateError.message },
          { status: 500 }
        );
      }
    }

    if (eventsToInsert.length > 0) {
      const { error: eventErr } = await supabaseAdmin
        .from('issue_ticket_events')
        .insert(eventsToInsert);
      if (eventErr) {
        console.error('[API /api/admin/tickets PATCH] Event insert error:', eventErr);
      }
    }

    const [ticketRes, itemsRes, eventsRes, annotationsRes, counts, stagedReviewsMap] =
      await Promise.all([
        supabaseAdmin
          .from('issue_tickets')
          .select(
            'id, ticket_number, ticket_type, status, page_data_source, page_entity_type, page_entity_id, page_url, page_title_snapshot, summary_notes, reference_url, submitted_by_user_id, submitted_by_role, admin_internal_notes, public_resolution_note, resolved_by_user_id, resolved_at, created_at, updated_at'
          )
          .eq('id', ticketId)
          .single(),
        supabaseAdmin
          .from('issue_ticket_items')
          .select('*')
          .eq('ticket_id', ticketId)
          .order('created_at', { ascending: true }),
        supabaseAdmin
          .from('issue_ticket_events')
          .select('*')
          .eq('ticket_id', ticketId)
          .order('created_at', { ascending: true }),
        supabaseAdmin
          .from('public_record_annotations')
          .select('*')
          .eq('ticket_id', ticketId)
          .order('created_at', { ascending: false }),
        fetchStatusCounts(supabaseAdmin),
        fetchStagedReviewsMap(supabaseAdmin, [ticketId]),
      ]);

    return NextResponse.json({
      success: true,
      ticket: {
        ...ticketRes.data,
        items: itemsRes.data || [],
        events: eventsRes.data || [],
        annotations: annotationsRes.data || [],
        staged_reviews: stagedReviewsMap.get(ticketId) || [],
      },
      counts,
    });
  } catch (err) {
    console.error('[API /api/admin/tickets PATCH] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
