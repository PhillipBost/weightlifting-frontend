import { NextResponse } from 'next/server';
import {
  ALL_ISSUE_CATEGORIES,
  DATA_SOURCE_SLUG_REGEX,
  TARGET_ENTITY_TYPE_VALUES,
  type IssueCategory,
  type PageEntityType,
  type TargetEntityType,
  type TicketType,
} from '@/lib/reporting/types';
import {
  canUseIssueReporting,
  getServerReportingAccessLevel,
} from '@/lib/reporting/access';
import { generateTrackingCode, hashTrackingCode } from '@/lib/reporting/tokens';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

const VALID_PAGE_ENTITY_TYPES = new Set<PageEntityType>(['athlete', 'meet']);
const VALID_TARGET_ENTITY_TYPES = new Set<TargetEntityType>(
  TARGET_ENTITY_TYPE_VALUES
);
const VALID_ISSUE_CATEGORIES = new Set<IssueCategory>(ALL_ISSUE_CATEGORIES);
const VALID_TICKET_TYPES = new Set<TicketType>([
  'data_correction',
  'privacy_request',
]);

function normalizeSlug(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function sanitizeUrl(raw: unknown): string | null {
  const text = sanitizeOptionalText(raw, 1000);
  if (!text) return null;
  try {
    const parsed = new URL(text);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const sessionUser = await getAuthenticatedUserWithRole();
    const accessLevel = getServerReportingAccessLevel();

    if (!canUseIssueReporting(sessionUser, accessLevel)) {
      return NextResponse.json(
        {
          success: false,
          error:
            accessLevel === 'admin'
              ? 'Issue reporting is currently restricted to administrators.'
              : 'Please sign in to submit an issue report.',
        },
        { status: sessionUser ? 403 : 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const pageDataSource = normalizeSlug(body.page_data_source);
    if (!DATA_SOURCE_SLUG_REGEX.test(pageDataSource)) {
      return NextResponse.json(
        { success: false, error: 'Invalid page_data_source slug.' },
        { status: 400 }
      );
    }

    const pageEntityType = body.page_entity_type as PageEntityType;
    if (!VALID_PAGE_ENTITY_TYPES.has(pageEntityType)) {
      return NextResponse.json(
        { success: false, error: 'Invalid page_entity_type.' },
        { status: 400 }
      );
    }

    const pageEntityId =
      typeof body.page_entity_id === 'string'
        ? body.page_entity_id.trim()
        : String(body.page_entity_id ?? '').trim();
    if (!pageEntityId) {
      return NextResponse.json(
        { success: false, error: 'page_entity_id is required.' },
        { status: 400 }
      );
    }

    const pageUrl =
      typeof body.page_url === 'string' ? body.page_url.trim() : '';
    if (!pageUrl || !pageUrl.startsWith('/')) {
      return NextResponse.json(
        { success: false, error: 'Valid relative page_url is required.' },
        { status: 400 }
      );
    }

    const ticketType: TicketType = VALID_TICKET_TYPES.has(body.ticket_type)
      ? body.ticket_type
      : 'data_correction';

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return NextResponse.json(
        {
          success: false,
          error: 'Please select between 1 and 50 items to report.',
        },
        { status: 400 }
      );
    }

    const sanitizedItems = [];
    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      if (!item || typeof item !== 'object') {
        return NextResponse.json(
          { success: false, error: `Item #${i + 1} is invalid.` },
          { status: 400 }
        );
      }

      const targetDataSource = normalizeSlug(
        item.target_data_source || pageDataSource
      );
      if (!DATA_SOURCE_SLUG_REGEX.test(targetDataSource)) {
        return NextResponse.json(
          {
            success: false,
            error: `Item #${i + 1} has an invalid target_data_source.`,
          },
          { status: 400 }
        );
      }

      const targetEntityType = item.target_entity_type as TargetEntityType;
      if (!VALID_TARGET_ENTITY_TYPES.has(targetEntityType)) {
        return NextResponse.json(
          {
            success: false,
            error: `Item #${i + 1} has an invalid target_entity_type.`,
          },
          { status: 400 }
        );
      }

      const issueCategory = item.issue_category as IssueCategory;
      if (!VALID_ISSUE_CATEGORIES.has(issueCategory)) {
        return NextResponse.json(
          {
            success: false,
            error: `Item #${i + 1} is missing a valid issue_category.`,
          },
          { status: 400 }
        );
      }

      // Database check: target_entity_id is nullable, non-empty trimmed when present
      const rawTargetId =
        item.target_entity_id !== null && item.target_entity_id !== undefined
          ? String(item.target_entity_id).trim()
          : '';
      const targetEntityId = rawTargetId.length > 0 ? rawTargetId : null;

      // Database check: target_snapshot must be a JSON object
      const targetSnapshot =
        item.target_snapshot &&
        typeof item.target_snapshot === 'object' &&
        !Array.isArray(item.target_snapshot)
          ? item.target_snapshot
          : {};

      // Database check: related_entities must be a JSON array
      const relatedEntities = Array.isArray(item.related_entities)
        ? item.related_entities
            .filter(
              (ref: any) =>
                ref &&
                typeof ref === 'object' &&
                typeof ref.entity_id === 'string' &&
                ref.entity_id.trim().length > 0 &&
                typeof ref.label === 'string' &&
                ref.label.trim().length > 0
            )
            .slice(0, 10)
            .map((ref: any) => ({
              data_source: normalizeSlug(ref.data_source || 'usaw'),
              entity_type: ref.entity_type === 'meet' ? 'meet' : 'athlete',
              entity_id: String(ref.entity_id).trim(),
              label: String(ref.label).trim().slice(0, 200),
              sub_label:
                typeof ref.sub_label === 'string'
                  ? ref.sub_label.trim().slice(0, 200)
                  : undefined,
              url:
                typeof ref.url === 'string' && ref.url.startsWith('/')
                  ? ref.url.trim().slice(0, 300)
                  : '/',
            }))
        : [];

      sanitizedItems.push({
        target_data_source: targetDataSource,
        target_entity_type: targetEntityType,
        target_entity_id: targetEntityId,
        issue_category: issueCategory,
        item_notes: sanitizeOptionalText(item.item_notes, 2000),
        target_snapshot: targetSnapshot,
        related_entities: relatedEntities,
      });
    }

    const summaryNotes = sanitizeOptionalText(body.summary_notes, 4000);
    const referenceUrl = sanitizeUrl(body.reference_url);
    const pageTitleSnapshot = sanitizeOptionalText(
      body.page_title_snapshot,
      300
    );

    const hasOtherCategory = sanitizedItems.some(
      (i) => i.issue_category === 'other'
    );
    if (
      hasOtherCategory &&
      !summaryNotes &&
      !sanitizedItems.some((i) => i.issue_category === 'other' && i.item_notes)
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Please provide a brief explanation when selecting "Other data issue".',
        },
        { status: 400 }
      );
    }

    const trackingCode = generateTrackingCode();
    const lookupTokenHash = hashTrackingCode(trackingCode);
    const supabaseAdmin = getSupabaseAdmin();

    const { data: ticket, error: ticketError } = await supabaseAdmin
      .from('issue_tickets')
      .insert({
        lookup_token_hash: lookupTokenHash,
        ticket_type: ticketType,
        status: 'open',
        page_data_source: pageDataSource,
        page_entity_type: pageEntityType,
        page_entity_id: pageEntityId,
        page_url: pageUrl,
        page_title_snapshot: pageTitleSnapshot,
        summary_notes: summaryNotes,
        reference_url: referenceUrl,
        submitted_by_user_id: sessionUser?.id ?? null,
        submitted_by_role: sessionUser?.role ?? 'anonymous',
      })
      .select('id, ticket_number, status, created_at')
      .single();

    if (ticketError || !ticket) {
      console.error('[API /api/tickets] Insert ticket failed:', ticketError);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to create issue ticket. Please try again.',
        },
        { status: 500 }
      );
    }

    const itemRows = sanitizedItems.map((item) => ({
      ...item,
      ticket_id: ticket.id,
    }));

    const { error: itemsError } = await supabaseAdmin
      .from('issue_ticket_items')
      .insert(itemRows);

    if (itemsError) {
      console.error('[API /api/tickets] Insert items failed:', itemsError);
      await supabaseAdmin.from('issue_tickets').delete().eq('id', ticket.id);
      const submittedExternalProfileLink = sanitizedItems.some(
        (item) => item.target_entity_type === 'external_profile_link'
      );
      return NextResponse.json(
        {
          success: false,
          error:
            submittedExternalProfileLink && itemsError.code === '23514'
              ? 'External profile-link reporting is waiting for the backend target-type migration. No issue report was saved.'
              : 'Failed to save flagged items. Please try again.',
        },
        {
          status:
            submittedExternalProfileLink && itemsError.code === '23514'
              ? 503
              : 500,
        }
      );
    }

    const { error: eventError } = await supabaseAdmin
      .from('issue_ticket_events')
      .insert({
        ticket_id: ticket.id,
        event_type: 'submitted',
        from_status: null,
        to_status: 'open',
        public_message: `Issue report received with ${sanitizedItems.length} flagged item${
          sanitizedItems.length === 1 ? '' : 's'
        } and queued for review.`,
        is_public: true,
        actor_user_id: sessionUser?.id ?? null,
        actor_role: sessionUser?.role ?? 'anonymous',
      });

    if (eventError) {
      console.error('[API /api/tickets] Insert event warning:', eventError);
    }

    return NextResponse.json(
      {
        success: true,
        ticket_id: ticket.id,
        ticket_number: ticket.ticket_number,
        tracking_code: trackingCode,
        status: ticket.status,
        created_at: ticket.created_at,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[API /api/tickets] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error.' },
      { status: 500 }
    );
  }
}
