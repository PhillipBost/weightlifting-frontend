import { NextResponse } from 'next/server';
import {
  DATA_SOURCE_SLUG_REGEX,
  type PublicRecordAnnotation,
} from '@/lib/reporting/types';
import { getSupabaseAdmin } from '@/lib/reporting/supabaseAdmin';

export const dynamic = 'force-dynamic';

const PUBLIC_ANNOTATION_COLUMNS =
  'id, ticket_id, data_source, entity_type, entity_id, parent_data_source, parent_entity_type, parent_entity_id, annotation_type, display_scope, public_message, is_active, created_at, updated_at, deactivated_at';

function groupAnnotations(rows: PublicRecordAnnotation[]) {
  const seenIds = new Set<string>();
  const pageBanners: PublicRecordAnnotation[] = [];
  const resultBadges: Record<string, PublicRecordAnnotation[]> = {};

  for (const row of rows) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);

    if (row.entity_type === 'competition_result') {
      const key = `${row.data_source}:${row.entity_id}`;
      if (!resultBadges[key]) resultBadges[key] = [];
      resultBadges[key].push(row);
    }

    if (
      row.display_scope === 'page_banner' ||
      row.entity_type === 'athlete' ||
      row.entity_type === 'meet'
    ) {
      pageBanners.push(row);
    }
  }

  return { pageBanners, resultBadges };
}

/**
 * GET /api/annotations?data_source=usaw&entity_type=meet&entity_id=1234
 * Single cacheable Meet-page lookup using:
 * - idx_public_record_annotations_active_entity
 * - idx_public_record_annotations_active_parent
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const dataSource = (searchParams.get('data_source') || '')
      .trim()
      .toLowerCase();
    const entityType = (searchParams.get('entity_type') || '').trim();
    const entityId = (searchParams.get('entity_id') || '').trim();

    if (
      !DATA_SOURCE_SLUG_REGEX.test(dataSource) ||
      (entityType !== 'meet' && entityType !== 'athlete') ||
      !entityId
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'Valid data_source, entity_type, and entity_id are required.',
        },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const [entityRes, parentRes] = await Promise.all([
      supabaseAdmin
        .from('public_record_annotations')
        .select(PUBLIC_ANNOTATION_COLUMNS)
        .eq('is_active', true)
        .eq('data_source', dataSource)
        .eq('entity_type', entityType)
        .eq('entity_id', entityId)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('public_record_annotations')
        .select(PUBLIC_ANNOTATION_COLUMNS)
        .eq('is_active', true)
        .eq('parent_data_source', dataSource)
        .eq('parent_entity_type', entityType)
        .eq('parent_entity_id', entityId)
        .order('created_at', { ascending: false }),
    ]);

    if (entityRes.error || parentRes.error) {
      console.error(
        '[API /api/annotations GET] Query error:',
        entityRes.error || parentRes.error
      );
      return NextResponse.json(
        { success: false, error: 'Failed to load annotations.' },
        { status: 500 }
      );
    }

    const combined = [
      ...((entityRes.data || []) as PublicRecordAnnotation[]),
      ...((parentRes.data || []) as PublicRecordAnnotation[]),
    ];

    const { pageBanners, resultBadges } = groupAnnotations(combined);

    return NextResponse.json(
      { success: true, pageBanners, resultBadges },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
        },
      }
    );
  } catch (err) {
    console.error('[API /api/annotations GET] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/annotations
 * Multi-source Athlete-page lookup accepting linked athlete pageEntities and
 * per-source competition result IDs without URL length limits.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body.' },
        { status: 400 }
      );
    }

    const pageEntities: Array<{
      data_source: string;
      entity_type: 'athlete' | 'meet';
      entity_id: string;
    }> = Array.isArray(body.pageEntities) ? body.pageEntities : [];

    const resultEntities: Array<{
      data_source: string;
      entity_ids: string[];
    }> = Array.isArray(body.resultEntities) ? body.resultEntities : [];

    const supabaseAdmin = getSupabaseAdmin();
    const queries: Promise<PublicRecordAnnotation[]>[] = [];

    // Group pageEntities by (data_source, entity_type)
    const pageGroups = new Map<string, Set<string>>();
    for (const pe of pageEntities.slice(0, 20)) {
      const ds = typeof pe?.data_source === 'string' ? pe.data_source.trim().toLowerCase() : '';
      const et = pe?.entity_type === 'meet' ? 'meet' : 'athlete';
      const eid = pe?.entity_id !== undefined && pe?.entity_id !== null ? String(pe.entity_id).trim() : '';
      if (!DATA_SOURCE_SLUG_REGEX.test(ds) || !eid) continue;
      const key = `${ds}|${et}`;
      if (!pageGroups.has(key)) pageGroups.set(key, new Set());
      pageGroups.get(key)!.add(eid);
    }

    for (const [key, idSet] of pageGroups.entries()) {
      const [ds, et] = key.split('|');
      const ids = Array.from(idSet);
      queries.push(
        (async () => {
          const { data } = await supabaseAdmin
            .from('public_record_annotations')
            .select(PUBLIC_ANNOTATION_COLUMNS)
            .eq('is_active', true)
            .eq('data_source', ds)
            .eq('entity_type', et)
            .in('entity_id', ids)
            .order('created_at', { ascending: false });
          return (data || []) as PublicRecordAnnotation[];
        })()
      );
    }

    // Group resultEntities by data_source
    const resultGroups = new Map<string, Set<string>>();
    for (const re of resultEntities.slice(0, 10)) {
      const ds = typeof re?.data_source === 'string' ? re.data_source.trim().toLowerCase() : '';
      if (!DATA_SOURCE_SLUG_REGEX.test(ds) || !Array.isArray(re.entity_ids)) continue;
      if (!resultGroups.has(ds)) resultGroups.set(ds, new Set());
      const set = resultGroups.get(ds)!;
      for (const rawId of re.entity_ids.slice(0, 500)) {
        const eid = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
        if (eid) set.add(eid);
      }
    }

    for (const [ds, idSet] of resultGroups.entries()) {
      const ids = Array.from(idSet);
      if (ids.length === 0) continue;
      queries.push(
        (async () => {
          const { data } = await supabaseAdmin
            .from('public_record_annotations')
            .select(PUBLIC_ANNOTATION_COLUMNS)
            .eq('is_active', true)
            .eq('data_source', ds)
            .eq('entity_type', 'competition_result')
            .in('entity_id', ids)
            .order('created_at', { ascending: false });
          return (data || []) as PublicRecordAnnotation[];
        })()
      );
    }

    if (queries.length === 0) {
      return NextResponse.json({
        success: true,
        pageBanners: [],
        resultBadges: {},
      });
    }

    const results = await Promise.all(queries);
    const flat = results.flat();
    const { pageBanners, resultBadges } = groupAnnotations(flat);

    return NextResponse.json({ success: true, pageBanners, resultBadges });
  } catch (err) {
    console.error('[API /api/annotations POST] Unexpected error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error.' },
      { status: 500 }
    );
  }
}
