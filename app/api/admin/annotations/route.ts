import { NextResponse } from 'next/server';
import {
  ANNOTATION_TYPE_VALUES,
  DATA_SOURCE_SLUG_REGEX,
  type AnnotationDisplayScope,
  type AnnotationType,
} from '@/lib/reporting/types';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

const VALID_ANNOTATION_TYPES = new Set<AnnotationType>(ANNOTATION_TYPE_VALUES);
const VALID_ENTITY_TYPES = new Set(['athlete', 'meet', 'competition_result']);
const VALID_PARENT_ENTITY_TYPES = new Set(['athlete', 'meet']);
const VALID_DISPLAY_SCOPES = new Set<AnnotationDisplayScope>([
  'inline',
  'page_banner',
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

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.response) return auth.response;

    const { searchParams } = new URL(request.url);
    const ticketId = (searchParams.get('ticket_id') || '').trim();
    const supabaseAdmin = getSupabaseAdmin();

    let query = supabaseAdmin
      .from('public_record_annotations')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (ticketId) {
      query = query.eq('ticket_id', ticketId);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, annotations: data || [] });
  } catch (err) {
    console.error('[API /api/admin/annotations GET] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.response || !auth.user) return auth.response!;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body.' },
        { status: 400 }
      );
    }

    const dataSource =
      typeof body.data_source === 'string'
        ? body.data_source.trim().toLowerCase()
        : '';
    const entityType =
      typeof body.entity_type === 'string' ? body.entity_type.trim() : '';
    const entityId =
      body.entity_id !== null && body.entity_id !== undefined
        ? String(body.entity_id).trim()
        : '';
    const annotationType = body.annotation_type as AnnotationType;
    const displayScope: AnnotationDisplayScope = VALID_DISPLAY_SCOPES.has(
      body.display_scope
    )
      ? body.display_scope
      : entityType === 'competition_result'
        ? 'inline'
        : 'page_banner';
    const publicMessage =
      typeof body.public_message === 'string'
        ? body.public_message.trim().slice(0, 1000)
        : '';
    const ticketId =
      typeof body.ticket_id === 'string' && body.ticket_id.trim().length > 0
        ? body.ticket_id.trim()
        : null;

    if (!DATA_SOURCE_SLUG_REGEX.test(dataSource)) {
      return NextResponse.json(
        { success: false, error: 'Invalid data_source slug.' },
        { status: 400 }
      );
    }
    if (!VALID_ENTITY_TYPES.has(entityType) || !entityId) {
      return NextResponse.json(
        { success: false, error: 'Valid entity_type and entity_id are required.' },
        { status: 400 }
      );
    }
    if (!VALID_ANNOTATION_TYPES.has(annotationType)) {
      return NextResponse.json(
        { success: false, error: 'Invalid annotation_type.' },
        { status: 400 }
      );
    }
    if (!publicMessage) {
      return NextResponse.json(
        { success: false, error: 'public_message cannot be empty.' },
        { status: 400 }
      );
    }

    // Strictly honor chk_public_record_annotations_parent_tuple:
    // parent_data_source, parent_entity_type, parent_entity_id must be ALL non-null or ALL null.
    const rawParentDs =
      typeof body.parent_data_source === 'string'
        ? body.parent_data_source.trim().toLowerCase()
        : '';
    const rawParentType =
      typeof body.parent_entity_type === 'string'
        ? body.parent_entity_type.trim()
        : '';
    const rawParentId =
      body.parent_entity_id !== null && body.parent_entity_id !== undefined
        ? String(body.parent_entity_id).trim()
        : '';

    const hasValidParentTuple =
      DATA_SOURCE_SLUG_REGEX.test(rawParentDs) &&
      VALID_PARENT_ENTITY_TYPES.has(rawParentType) &&
      rawParentId.length > 0;

    const supabaseAdmin = getSupabaseAdmin();

    const { data: annotation, error: insertError } = await supabaseAdmin
      .from('public_record_annotations')
      .insert({
        ticket_id: ticketId,
        data_source: dataSource,
        entity_type: entityType,
        entity_id: entityId,
        parent_data_source: hasValidParentTuple ? rawParentDs : null,
        parent_entity_type: hasValidParentTuple ? rawParentType : null,
        parent_entity_id: hasValidParentTuple ? rawParentId : null,
        annotation_type: annotationType,
        display_scope: displayScope,
        public_message: publicMessage,
        is_active: true,
        created_by_user_id: auth.user.id,
      })
      .select('*')
      .single();

    if (insertError || !annotation) {
      console.error('[API /api/admin/annotations POST] Insert error:', insertError);
      return NextResponse.json(
        {
          success: false,
          error: insertError?.message || 'Failed to create public annotation.',
        },
        { status: 500 }
      );
    }

    if (ticketId) {
      await supabaseAdmin.from('issue_ticket_events').insert({
        ticket_id: ticketId,
        event_type: 'annotation_published',
        from_status: null,
        to_status: null,
        public_message: `Published ${annotationType} notice on ${dataSource.toUpperCase()} ${entityType} #${entityId}.`,
        is_public: false,
        actor_user_id: auth.user.id,
        actor_role: 'admin',
      });
    }

    return NextResponse.json(
      { success: true, annotation },
      { status: 201 }
    );
  } catch (err) {
    console.error('[API /api/admin/annotations POST] Unexpected error:', err);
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
    const annotationId =
      typeof body?.id === 'string' ? body.id.trim() : '';

    if (!annotationId) {
      return NextResponse.json(
        { success: false, error: 'Annotation id is required.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from('public_record_annotations')
      .select('*')
      .eq('id', annotationId)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json(
        { success: false, error: 'Annotation not found.' },
        { status: 404 }
      );
    }

    const updates: Record<string, any> = {};
    if (typeof body.is_active === 'boolean') {
      updates.is_active = body.is_active;
      updates.deactivated_at = body.is_active
        ? null
        : new Date().toISOString();
    }

    if (typeof body.public_message === 'string') {
      const trimmed = body.public_message.trim().slice(0, 1000);
      if (!trimmed) {
        return NextResponse.json(
          { success: false, error: 'public_message cannot be empty.' },
          { status: 400 }
        );
      }
      updates.public_message = trimmed;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ success: true, annotation: existing });
    }

    const { data: updated, error: updateError } = await supabaseAdmin
      .from('public_record_annotations')
      .update(updates)
      .eq('id', annotationId)
      .select('*')
      .single();

    if (updateError || !updated) {
      console.error('[API /api/admin/annotations PATCH] Update error:', updateError);
      return NextResponse.json(
        {
          success: false,
          error: updateError?.message || 'Failed to update annotation.',
        },
        { status: 500 }
      );
    }

    if (existing.ticket_id && typeof body.is_active === 'boolean' && body.is_active !== existing.is_active) {
      await supabaseAdmin.from('issue_ticket_events').insert({
        ticket_id: existing.ticket_id,
        event_type: body.is_active ? 'annotation_published' : 'annotation_removed',
        from_status: null,
        to_status: null,
        public_message: `${body.is_active ? 'Reactivated' : 'Deactivated'} ${existing.annotation_type} notice on ${existing.data_source.toUpperCase()} ${existing.entity_type} #${existing.entity_id}.`,
        is_public: false,
        actor_user_id: auth.user.id,
        actor_role: 'admin',
      });
    }

    return NextResponse.json({ success: true, annotation: updated });
  } catch (err) {
    console.error('[API /api/admin/annotations PATCH] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
