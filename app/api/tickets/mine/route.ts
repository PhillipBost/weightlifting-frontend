import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const sessionUser = await getAuthenticatedUserWithRole();
    if (!sessionUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // Reporter-safe projection only
    const { data: tickets, error: ticketsError } = await supabaseAdmin
      .from('issue_tickets')
      .select(
        'id, ticket_number, ticket_type, status, page_data_source, page_entity_type, page_entity_id, page_url, page_title_snapshot, summary_notes, reference_url, public_resolution_note, resolved_at, created_at, updated_at'
      )
      .eq('submitted_by_user_id', sessionUser.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (ticketsError) {
      console.error('[API /api/tickets/mine] Query error:', ticketsError);
      return NextResponse.json(
        { success: false, error: 'Failed to load your submitted tickets.' },
        { status: 500 }
      );
    }

    if (!tickets || tickets.length === 0) {
      return NextResponse.json({ success: true, tickets: [] });
    }

    const ticketIds = tickets.map((t) => t.id);
    const [itemsRes, eventsRes] = await Promise.all([
      supabaseAdmin
        .from('issue_ticket_items')
        .select(
          'id, ticket_id, target_data_source, target_entity_type, target_entity_id, issue_category, item_notes, target_snapshot, related_entities, created_at'
        )
        .in('ticket_id', ticketIds)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('issue_ticket_events')
        .select(
          'id, ticket_id, event_type, from_status, to_status, public_message, is_public, created_at'
        )
        .in('ticket_id', ticketIds)
        .eq('is_public', true)
        .order('created_at', { ascending: true }),
    ]);

    const itemsByTicket = new Map<string, any[]>();
    for (const item of itemsRes.data || []) {
      const list = itemsByTicket.get(item.ticket_id) || [];
      list.push(item);
      itemsByTicket.set(item.ticket_id, list);
    }

    const eventsByTicket = new Map<string, any[]>();
    for (const ev of eventsRes.data || []) {
      const list = eventsByTicket.get(ev.ticket_id) || [];
      list.push(ev);
      eventsByTicket.set(ev.ticket_id, list);
    }

    const enriched = tickets.map((t) => ({
      ...t,
      items: itemsByTicket.get(t.id) || [],
      events: eventsByTicket.get(t.id) || [],
    }));

    return NextResponse.json({ success: true, tickets: enriched });
  } catch (err) {
    console.error('[API /api/tickets/mine] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error.' },
      { status: 500 }
    );
  }
}
