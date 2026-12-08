import { NextResponse } from 'next/server';
import { hashTrackingCode, normalizeTrackingCode } from '@/lib/reporting/tokens';
import { getSupabaseAdmin } from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const rawCode = typeof body?.code === 'string' ? body.code : '';
    const normalized = normalizeTrackingCode(rawCode);

    if (normalized.length < 8 || normalized.length > 32) {
      return NextResponse.json(
        {
          success: false,
          error: 'Please enter a valid ticket tracking code.',
        },
        { status: 400 }
      );
    }

    const tokenHash = hashTrackingCode(normalized);
    const supabaseAdmin = getSupabaseAdmin();

    // Strictly project reporter-safe columns only (never admin_internal_notes or lookup_token_hash)
    const { data: ticket, error: ticketError } = await supabaseAdmin
      .from('issue_tickets')
      .select(
        'id, ticket_number, ticket_type, status, page_data_source, page_entity_type, page_entity_id, page_url, page_title_snapshot, summary_notes, reference_url, public_resolution_note, resolved_at, created_at, updated_at'
      )
      .eq('lookup_token_hash', tokenHash)
      .maybeSingle();

    if (ticketError) {
      console.error('[API /api/tickets/lookup] Query error:', ticketError);
      return NextResponse.json(
        { success: false, error: 'Unable to look up ticket right now.' },
        { status: 500 }
      );
    }

    if (!ticket) {
      return NextResponse.json(
        {
          success: false,
          error: 'No ticket found for that tracking code.',
        },
        { status: 404 }
      );
    }

    const [itemsRes, eventsRes] = await Promise.all([
      supabaseAdmin
        .from('issue_ticket_items')
        .select(
          'id, ticket_id, target_data_source, target_entity_type, target_entity_id, issue_category, item_notes, target_snapshot, related_entities, created_at'
        )
        .eq('ticket_id', ticket.id)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('issue_ticket_events')
        .select(
          'id, ticket_id, event_type, from_status, to_status, public_message, is_public, created_at'
        )
        .eq('ticket_id', ticket.id)
        .eq('is_public', true)
        .order('created_at', { ascending: true }),
    ]);

    return NextResponse.json({
      success: true,
      ticket: {
        ...ticket,
        items: itemsRes.data || [],
        events: eventsRes.data || [],
      },
    });
  } catch (err) {
    console.error('[API /api/tickets/lookup] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error.' },
      { status: 500 }
    );
  }
}
