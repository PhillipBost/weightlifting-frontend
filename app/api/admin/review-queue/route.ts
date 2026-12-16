import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import { getOfficialIwfMeetUrl } from '@/lib/utils/iwf-urls';
import {
  ALIAS_REVIEW_BACKEND_ERROR_CODE,
  ALIAS_REVIEW_BACKEND_REQUIRED_MESSAGE,
  ALIAS_REVIEW_CATEGORIES,
  ALIAS_REVIEW_FILTER,
  IDENTITY_CONFLICT_CATEGORIES,
  IDENTITY_CONFLICT_FILTER,
  isAliasReviewCategory,
  makeAliasNodeKey,
  type HydratedAliasMeetLink,
  type HydratedAliasNode,
  type HydratedAliasProfiles,
} from '@/lib/admin/aliasReview';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

function getSupabaseAdmin() {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(`${basicAuthUser}:${basicAuthPass}`).toString('base64')}`;
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders }
  });
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[m][n];
}

function isDuplicateOrTypo(primaryName?: string | null, candidateName?: string | null): boolean {
  if (!primaryName || !candidateName) return false;
  const p = primaryName.trim().toLowerCase(), c = candidateName.trim().toLowerCase();
  if (p === c || p.includes('@') || c.includes('@') || /\d/.test(p) || /\d/.test(c)) return true;
  const pParts = p.split(/\s+/), cParts = c.split(/\s+/);
  if (pParts.length > 1 && cParts.length > 1 && pParts[0] === cParts[0]) {
    const pLast = pParts.slice(1).join(' '), cLast = cParts.slice(1).join(' ');
    if (Math.abs(pLast.length - cLast.length) <= 2 && (pLast.includes(cLast) || cLast.includes(pLast))) return true;
    if (levenshteinDistance(pLast, cLast) <= 1) return true;
  }
  return false;
}

export async function GET(request: Request) {
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode');

    // Fast-path: Audit list of clean partitions for the interactive reconciliation modal
    if (mode === 'clean_audit') {
      const { data: cleanRows, error: cleanErr } = await supabaseAdmin
        .from('admin_review_queue')
        .select('id, title, confidence_score, evidence, created_at')
        .eq('category', 'homonym_split')
        .eq('status', 'PENDING')
        .order('created_at', { ascending: false });

      if (cleanErr) {
        return NextResponse.json({ success: false, error: cleanErr.message }, { status: 500 });
      }

      const cleanItems = (cleanRows || []).filter((r: any) => {
        const un = r.evidence?.split_plan?.unidentifiedCompetitions || [];
        return un.length === 0;
      }).map((r: any) => {
        const sp = r.evidence?.split_plan || {};
        const splits = sp.splits || sp.athletes || [];
        const baseName = r.title ? r.title.replace(/\s*\([^)]*\)$/, '').trim() : (sp.athlete_name || '');
        return {
          id: r.id,
          title: r.title,
          athlete_name: baseName,
          candidate_count: splits.length,
          total_competitions: r.evidence?.total_competitions || splits.reduce((acc: number, s: any) => acc + (s.meets?.length || 0), 0),
          membership_numbers: splits.map((s: any) => s.membershipNumber || s.membership_number).filter(Boolean),
          created_at: r.created_at
        };
      });

      return NextResponse.json({ success: true, count: cleanItems.length, items: cleanItems });
    }
    if (mode === 'approved_homonyms') {
      const { data: approvedRows, error: approvedErr } = await supabaseAdmin
        .from('admin_review_queue')
        .select('id, title, created_at, resolved_at, resolved_by, evidence')
        .eq('category', 'homonym_split')
        .eq('status', 'APPROVED')
        .order('resolved_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(500);

      if (approvedErr) {
        return NextResponse.json({ success: false, error: approvedErr.message }, { status: 500 });
      }

      const approvedItems = (approvedRows || []).map((r: any) => {
        const s80 = r.evidence?.sport80_verification || null;
        return {
          id: r.id,
          title: r.title,
          created_at: r.created_at,
          resolved_at: r.resolved_at || null,
          resolved_by: r.resolved_by || null,
          sport80_status: s80?.status || null,
          sport80_verified_at: s80?.verified_at || null,
          reassignments_count: Array.isArray(s80?.reassignments) ? s80.reassignments.length : null,
          admin_notes: r.evidence?.admin_notes || null,
        };
      });

      return NextResponse.json({ success: true, count: approvedItems.length, items: approvedItems });
    }
    const category = searchParams.get('category') || 'all';
    const status = searchParams.get('status') || 'PENDING';
    const search = (searchParams.get('search') || '').trim();
    const subsegment = searchParams.get('subsegment') || 'all';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '10', 10)));
    const rawCursor = (searchParams.get('cursor') || '').trim();
    const offset = (page - 1) * limit;
    const sport80Status = (searchParams.get('sport80Status') || 'all').trim();
    const needHomonymSubCounts = category === 'all' || category === 'homonym_split';

    // Fetch counts across all review streams and homonym subsegments
    const [
      homonymCountRes,
      homonymCleanCountRes,
      homonymContestedCountRes,
      homonymSport80ReadyCountRes,
      homonymApprovedReadyCountRes,
      homonymUnverifiedCountRes,
      homonymPartialCountRes,
      homonymErrorsCountRes,
      nameChangeCountRes,
      duplicateProfileCountRes,
      dataHygieneCountRes,
      crossFedCountRes,
      iwfDupCountRes,
      aliasDecoupleCountRes,
      transitiveCollisionCountRes,
      sharedMembershipCountRes,
      conflictingShardCountRes,
      evalReviewNeededCountRes
    ] = await Promise.all([
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'homonym_split')
        .eq('status', 'PENDING'),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .filter('evidence->split_plan->unidentifiedCompetitions', 'eq', '[]')
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .filter('evidence->split_plan->unidentifiedCompetitions', 'neq', '[]')
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .filter('evidence->sport80_verification->>batch_approvable', 'eq', 'true')
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'APPROVED')
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .is('evidence->sport80_verification', null)
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .filter('evidence->sport80_verification->>status', 'eq', 'PARTIAL')
        : Promise.resolve({ count: 0 }),
      needHomonymSubCounts
        ? supabaseAdmin
          .from('admin_review_queue')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .in('evidence->sport80_verification->>status', ['MISSING_INTERNAL_IDS', 'SCRAPE_ERROR'])
        : Promise.resolve({ count: 0 }),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'name_change_merge')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'duplicate_profile')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'data_hygiene_typo')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'cross_federation')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'iwf_duplicate')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'alias_decouple_review')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'usaw_transitive_collision')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'shared_membership_number')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('admin_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('category', 'conflicting_shard_write')
        .eq('status', 'PENDING'),
      supabaseAdmin
        .from('athlete_linking_evaluations')
        .select('evaluation_id', { count: 'exact', head: true })
        .eq('status', 'REVIEW_NEEDED')
    ]);

    const combinedCrossFedCount = (crossFedCountRes.count ?? 0) + (evalReviewNeededCountRes.count ?? 0);
    const aliasDecoupleReviewCount = aliasDecoupleCountRes.count ?? 0;
    const usawTransitiveCollisionCount =
      transitiveCollisionCountRes.count ?? 0;
    const aliasDecoupleCount =
      aliasDecoupleReviewCount + usawTransitiveCollisionCount;
    const sharedMembershipNumberCount = sharedMembershipCountRes.count ?? 0;
    const conflictingShardWriteCount = conflictingShardCountRes.count ?? 0;
    const identityConflictCount =
      sharedMembershipNumberCount + conflictingShardWriteCount;

    const counts = {
      homonym_split: homonymCountRes.count ?? 0,
      homonym_clean: homonymCleanCountRes.count ?? 0,
      homonym_contested: homonymContestedCountRes.count ?? 0,
      homonym_sport80_ready: homonymSport80ReadyCountRes.count ?? 0,
      homonym_approved_ready: homonymApprovedReadyCountRes.count ?? 0,
      homonym_unverified: homonymUnverifiedCountRes.count ?? 0,
      homonym_partial: homonymPartialCountRes.count ?? 0,
      homonym_errors: homonymErrorsCountRes.count ?? 0,
      name_change_merge: nameChangeCountRes.count ?? 0,
      duplicate_profile: duplicateProfileCountRes.count ?? 0,
      data_hygiene_typo: dataHygieneCountRes.count ?? 0,
      cross_federation: combinedCrossFedCount,
      iwf_duplicate: iwfDupCountRes.count ?? 0,
      alias_decouple_review: aliasDecoupleReviewCount,
      usaw_transitive_collision: usawTransitiveCollisionCount,
      alias_decouple: aliasDecoupleCount,
      shared_membership_number: sharedMembershipNumberCount,
      conflicting_shard_write: conflictingShardWriteCount,
      identity_conflict: identityConflictCount,
      total:
        (homonymCountRes.count ?? 0) +
        (nameChangeCountRes.count ?? 0) +
        (duplicateProfileCountRes.count ?? 0) +
        (dataHygieneCountRes.count ?? 0) +
        combinedCrossFedCount +
        (iwfDupCountRes.count ?? 0) +
        aliasDecoupleCount +
        identityConflictCount
    };

    const isResolvedSort = status === 'APPROVED' || status === 'REJECTED' || status === 'RESOLVED';
    const expectedCursorMode = isResolvedSort ? 'resolved' : 'pending';

    type QueueCursor = {
      mode: 'resolved' | 'pending';
      v1: string | number | null;
      v2: string | null;
      id: string;
    };

    let parsedCursor: QueueCursor | null = null;
    if (rawCursor) {
      try {
        const decoded = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8'));
        if (
          decoded &&
          decoded.mode === expectedCursorMode &&
          typeof decoded.id === 'string' &&
          decoded.id.length > 0
        ) {
          parsedCursor = {
            mode: decoded.mode,
            v1: decoded.v1 ?? null,
            v2: decoded.v2 ?? null,
            id: decoded.id,
          };
        }
      } catch {
        parsedCursor = null;
      }
    }

    let searchOrFilter: string | null = null;
    if (search) {
      const safeSearch = search.replace(/[(),]/g, ' ').trim();
      const pattern = `%${safeSearch}%`;
      const orClauses: string[] = [
        `title.ilike.${pattern}`,
        `evidence->>primary_name.ilike.${pattern}`,
        `evidence->>former_name.ilike.${pattern}`,
        `evidence->>candidate_name.ilike.${pattern}`,
        `evidence->>canonical_name.ilike.${pattern}`,
        `evidence->>membership_number.ilike.${pattern}`,
        `evidence->>athlete_name.ilike.${pattern}`,
        `evidence->>usaw_name.ilike.${pattern}`,
        `evidence->>iwf_name.ilike.${pattern}`,
        `evidence->>existing_usaw_athlete_name.ilike.${pattern}`,
        `evidence->>incoming_usaw_athlete_name.ilike.${pattern}`,
        `evidence->>item_notes.ilike.${pattern}`,
        `evidence->>shard_key.ilike.${pattern}`,
        `evidence->>conflict_reason.ilike.${pattern}`,
        `evidence->>issue_ticket_number.ilike.${pattern}`,
      ];

      // Also match linked usaw_lifters by athlete_name / membership_number / IDs
      // so both secondary and primary athletes are searchable even if omitted from title
      const isNumericSearch = /^\d+$/.test(safeSearch);
      const lifterOr = isNumericSearch
        ? `athlete_name.ilike.${pattern},membership_number.eq.${safeSearch},lifter_id.eq.${safeSearch},internal_id.eq.${safeSearch}`
        : `athlete_name.ilike.${pattern}`;
      const { data: matchedLifters } = await supabaseAdmin
        .from('usaw_lifters')
        .select('lifter_id')
        .or(lifterOr)
        .limit(200);

      if (matchedLifters && matchedLifters.length > 0) {
        const matchedIds = matchedLifters.map((l: any) => l.lifter_id).filter(Boolean);
        if (matchedIds.length > 0) {
          const idList = matchedIds.join(',');
          orClauses.push(`primary_entity_id.in.(${idList})`);
          orClauses.push(`candidate_entity_id.in.(${idList})`);
        }
      }

      searchOrFilter = orClauses.join(',');
    }

    const applyQueueFilters = (q: any) => {
      if (category === ALIAS_REVIEW_FILTER) {
        q = q.in('category', [...ALIAS_REVIEW_CATEGORIES]);
      } else if (category === IDENTITY_CONFLICT_FILTER) {
        q = q.in('category', [...IDENTITY_CONFLICT_CATEGORIES]);
      } else if (category !== 'all') {
        q = q.eq('category', category);
      }
      if (category === 'homonym_split' && subsegment !== 'all') {
        if (subsegment === 'clean') {
          q = q.filter('evidence->split_plan->unidentifiedCompetitions', 'eq', '[]');
        } else if (subsegment === 'contested') {
          q = q.filter('evidence->split_plan->unidentifiedCompetitions', 'neq', '[]');
        }
      }
      if (category === 'homonym_split' && sport80Status && sport80Status !== 'all') {
        if (sport80Status === 'unverified') {
          q = q.is('evidence->sport80_verification', null);
        } else if (sport80Status === 'batch_approvable') {
          q = q.filter('evidence->sport80_verification->>batch_approvable', 'eq', 'true');
        } else if (sport80Status === 'errors') {
          q = q.in('evidence->sport80_verification->>status', ['MISSING_INTERNAL_IDS', 'SCRAPE_ERROR']);
        } else {
          q = q.filter('evidence->sport80_verification->>status', 'eq', sport80Status);
        }
      }
      if (status !== 'ALL') {
        q = q.eq('status', status);
      }
      if (searchOrFilter) {
        q = q.or(searchOrFilter);
      }
      return q;
    };

    // Query builder for items
    let query = applyQueueFilters(
      supabaseAdmin
        .from('admin_review_queue')
        .select('*', parsedCursor ? undefined : { count: 'exact' })
    );

    if (parsedCursor) {
      const col1 = isResolvedSort ? 'resolved_at' : 'confidence_score';
      const col2 = 'created_at';
      const quotePg = (val: string | number) =>
        typeof val === 'number'
          ? String(val)
          : `"${String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      const qId = quotePg(parsedCursor.id);

      if (parsedCursor.v1 !== null) {
        const q1 = quotePg(parsedCursor.v1);
        const branches: string[] = [`${col1}.lt.${q1}`, `${col1}.is.null`];
        if (parsedCursor.v2 !== null) {
          const q2 = quotePg(parsedCursor.v2);
          branches.push(`and(${col1}.eq.${q1},${col2}.lt.${q2})`);
          branches.push(`and(${col1}.eq.${q1},${col2}.is.null)`);
          branches.push(`and(${col1}.eq.${q1},${col2}.eq.${q2},id.gt.${qId})`);
        } else {
          branches.push(`and(${col1}.eq.${q1},${col2}.is.null,id.gt.${qId})`);
        }
        query = query.or(branches.join(','));
      } else {
        query = query.is(col1, null);
        if (parsedCursor.v2 !== null) {
          const q2 = quotePg(parsedCursor.v2);
          query = query.or(
            [`${col2}.lt.${q2}`, `${col2}.is.null`, `and(${col2}.eq.${q2},id.gt.${qId})`].join(',')
          );
        } else {
          query = query.is(col2, null).gt('id', parsedCursor.id);
        }
      }
    }

    if (isResolvedSort) {
      query = query
        .order('resolved_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: true });
    } else {
      query = query
        .order('confidence_score', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: true });
    }

    query = parsedCursor
      ? query.limit(limit + 1)
      : query.range(offset, offset + limit);

    const [dataRes, totalCountRes] = await Promise.all([
      query,
      parsedCursor
        ? applyQueueFilters(
            supabaseAdmin.from('admin_review_queue').select('id', { count: 'exact', head: true })
          )
        : Promise.resolve(null),
    ]);

    const { data: rawItems, error, count: queryCount } = dataRes;

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const totalCount = parsedCursor ? (totalCountRes?.count ?? 0) : (queryCount ?? 0);
    const fetchedRows = rawItems ?? [];
    const hasMore = fetchedRows.length > limit;
    let items = hasMore ? fetchedRows.slice(0, limit) : fetchedRows;
    const lastRow = items.length > 0 ? items[items.length - 1] : null;
    const nextCursor = lastRow
      ? Buffer.from(
          JSON.stringify({
            mode: expectedCursorMode,
            v1: isResolvedSort ? (lastRow.resolved_at ?? null) : (lastRow.confidence_score ?? null),
            v2: lastRow.created_at ?? null,
            id: String(lastRow.id),
          }),
          'utf8'
        ).toString('base64url')
      : null;

    // Enrich USAW consolidation items (name_change_merge, duplicate_profile, data_hygiene_typo) with live usaw_lifters roster names
    const consolidationCategories = ['name_change_merge', 'duplicate_profile', 'data_hygiene_typo'];
    const consolidationItems = items.filter((item: any) => consolidationCategories.includes(item.category));
    if (consolidationItems.length > 0) {
      const ncLifterIds = new Set<number>();
      consolidationItems.forEach((item: any) => {
        if (item.primary_entity_id) ncLifterIds.add(item.primary_entity_id);
        if (item.candidate_entity_id) ncLifterIds.add(item.candidate_entity_id);
      });

      const ncLifterMap = new Map<number, any>();
      if (ncLifterIds.size > 0) {
        const { data: ncLifters } = await supabaseAdmin
          .from('usaw_lifters')
          .select('lifter_id, athlete_name, membership_number, internal_id')
          .in('lifter_id', Array.from(ncLifterIds));
        (ncLifters || []).forEach((l: any) => ncLifterMap.set(l.lifter_id, l));
      }

      const usawResultsByLifterMap = new Map<number, any[]>();
      if (ncLifterIds.size > 0) {
        const { data: dupResults } = await supabaseAdmin
          .from('usaw_meet_results')
          .select('result_id, lifter_id, meet_id, meet_name, date, weight_class, total, gender, birth_year, wso, club_name, age_category')
          .in('lifter_id', Array.from(ncLifterIds))
          .order('date', { ascending: false });

        for (const r of dupResults || []) {
          const lid = Number(r.lifter_id);
          const arr = usawResultsByLifterMap.get(lid) || [];
          arr.push(r);
          usawResultsByLifterMap.set(lid, arr);
        }
      }

      items = items.map((item: any) => {
        if (!consolidationCategories.includes(item.category)) return item;
        const ev = item.evidence || {};
        const titleMatch = item.title?.match(/(?:Name Change|Data Hygiene Correction):\s*"([^"]+)"\s*[↔→]\s*"([^"]+)"\s*(?:\(Member\s*#(\d+)\))?/)
          || item.title?.match(/Duplicate Profile Records:\s*(.+?)\s*\(Member\s*#(\d+)\)/);
        const primaryLifter = item.primary_entity_id ? ncLifterMap.get(item.primary_entity_id) : null;
        const candidateLifter = item.candidate_entity_id ? ncLifterMap.get(item.candidate_entity_id) : null;
        const secondaryResultsList = item.primary_entity_id ? (usawResultsByLifterMap.get(Number(item.primary_entity_id)) || []) : [];
        const primaryResultsList = item.candidate_entity_id ? (usawResultsByLifterMap.get(Number(item.candidate_entity_id)) || []) : [];
        const secMeta = secondaryResultsList.find((r: any) => r.gender || r.birth_year || r.wso || r.club_name) || secondaryResultsList[0];
        const priMeta = primaryResultsList.find((r: any) => r.gender || r.birth_year || r.wso || r.club_name) || primaryResultsList[0];

        const healedPrimary = primaryLifter?.athlete_name || ev.primary_name || ev.former_name || titleMatch?.[1];
        const healedCandidate = candidateLifter?.athlete_name || ev.candidate_name || ev.canonical_name || (titleMatch?.length === 3 ? titleMatch?.[1] : titleMatch?.[2]);
        const healedMember = candidateLifter?.membership_number || primaryLifter?.membership_number || ev.membership_number || (titleMatch?.length === 3 ? titleMatch?.[2] : titleMatch?.[3]);
        const healedInternalIds = ev.internal_ids || [primaryLifter?.internal_id, candidateLifter?.internal_id].filter(Boolean);

        let cleanTitle = item.title;
        if (item.category === 'duplicate_profile' && healedCandidate) {
          cleanTitle = `Duplicate Profile Records: ${healedCandidate}${healedMember ? ` (Member #${healedMember})` : ''}`;
        } else if (item.category === 'data_hygiene_typo' && healedPrimary && healedCandidate) {
          cleanTitle = `Data Hygiene Correction: "${healedPrimary}" → "${healedCandidate}"${healedMember ? ` (Member #${healedMember})` : ''}`;
        } else if (item.category === 'name_change_merge' && healedPrimary && healedCandidate) {
          cleanTitle = `Name Change: "${healedPrimary}" → "${healedCandidate}"${healedMember ? ` (Member #${healedMember})` : ''}`;
        }
        const hasDistinctSport80Collision = Boolean(
          ev.distinct_internal_id_collision ||
          ev.issue_type === 'membership_number_collision' ||
          (primaryLifter?.internal_id &&
            candidateLifter?.internal_id &&
            String(primaryLifter.internal_id) !== String(candidateLifter.internal_id))
        );
        if (hasDistinctSport80Collision && cleanTitle && !cleanTitle.includes('Distinct Sport80 IDs')) {
          cleanTitle = `${cleanTitle} — Distinct Sport80 IDs`;
        }

        return {
          ...item,
          title: cleanTitle,
          evidence: {
            ...ev,
            primary_name: healedPrimary,
            candidate_name: healedCandidate,
            membership_number: healedMember,
            internal_ids: healedInternalIds.length > 0 ? healedInternalIds : ev.internal_ids,
            former_name: ev.former_name || healedPrimary,
            canonical_name: ev.canonical_name || healedCandidate,
            secondary_lifter: {
              lifter_id: item.primary_entity_id || primaryLifter?.lifter_id || null,
              athlete_name: healedPrimary || null,
              membership_number: primaryLifter?.membership_number || null,
              internal_id: primaryLifter?.internal_id || null,
              gender: secMeta?.gender || null,
              birth_year: secMeta?.birth_year || null,
              wso: secMeta?.wso || null,
              club_name: secMeta?.club_name || null,
            },
            primary_lifter: {
              lifter_id: item.candidate_entity_id || candidateLifter?.lifter_id || null,
              athlete_name: healedCandidate || null,
              membership_number: candidateLifter?.membership_number || null,
              internal_id: candidateLifter?.internal_id || null,
              gender: priMeta?.gender || null,
              birth_year: priMeta?.birth_year || null,
              wso: priMeta?.wso || null,
              club_name: priMeta?.club_name || null,
            },
            ...(item.category === 'duplicate_profile'
              ? {
                  secondary_results: secondaryResultsList,
                  primary_results: primaryResultsList,
                }
              : {}),
          }
        };
      });
    }

    // Option A: Enrich homonym_split items with verified Sport80 internal IDs, IWF IDs, and official meet URLs
    const homonymItems = items.filter((item: any) => item.category === 'homonym_split');
    if (homonymItems.length > 0) {
      const splitLifterIds = new Set<number>();
      const meetIds = new Set<number>();
      const athleteNames = new Set<string>();

      homonymItems.forEach((item: any) => {
        const titleName = item.title ? item.title.replace(/\s*\([^)]*\)$/, '').trim() : '';
        if (titleName) athleteNames.add(titleName);

        const sp = item.evidence?.split_plan;
        if (sp?.athlete_name) athleteNames.add(String(sp.athlete_name).trim());
        if (sp) {
          const splits = sp.splits || sp.athletes || [];
          splits.forEach((s: any) => {
            if (s.lifter_id && !isNaN(Number(s.lifter_id))) {
              splitLifterIds.add(Number(s.lifter_id));
            }
            const sMeets = s.meets || s.competitions || [];
            sMeets.forEach((m: any) => {
              const mId = typeof m === 'number' || typeof m === 'string'
                ? Number(m)
                : Number(m?.meet_id ?? m?.meetId ?? m?.id ?? m?.competition_id ?? m?.competitionId ?? m?.db_meet_id);
              if (mId && !isNaN(mId)) meetIds.add(mId);
            });
          });
          const unMeets = sp.unidentifiedCompetitions || [];
          unMeets.forEach((u: any) => {
            const mId = u.meet_id || u.id;
            if (mId && !isNaN(Number(mId))) meetIds.add(Number(mId));
          });
        }
      });

      // 1. Batch query usaw_lifters strictly keyed by lifter_id (primary key)
      const lifterByIdMap = new Map<number, { internal_id: number | null; lifter_id: number; membership_number?: string | null; athlete_name?: string; club_name?: string | null; wso?: string | null }>();
      const lifterIds: number[] = [];

      if (splitLifterIds.size > 0) {
        const { data: lifters } = await supabaseAdmin
          .from('usaw_lifters')
          .select('membership_number, internal_id, lifter_id, athlete_name, club_name, wso')
          .in('lifter_id', Array.from(splitLifterIds));

        (lifters || []).forEach((l: any) => {
          if (l.lifter_id && !lifterByIdMap.has(Number(l.lifter_id))) {
            const lid = Number(l.lifter_id);
            lifterByIdMap.set(lid, l);
            lifterIds.push(lid);
          }
        });
      }

      // Query all lifters sharing the athlete names to discover unlisted homonym profiles
      if (athleteNames.size > 0) {
        for (const name of Array.from(athleteNames)) {
          const { data: nameLifters } = await supabaseAdmin
            .from('usaw_lifters')
            .select('membership_number, internal_id, lifter_id, athlete_name, club_name, wso')
            .ilike('athlete_name', name);

          (nameLifters || []).forEach((l: any) => {
            const lid = l.lifter_id ? Number(l.lifter_id) : null;
            if (lid && !lifterByIdMap.has(lid)) {
              lifterByIdMap.set(lid, l);
              lifterIds.push(lid);
            }
          });
        }
      }

      // Query live meet counts and meet results for each lifter from usaw_meet_results
      const liveCountsMap = new Map<number, number>();
      const lifterMeetSet = new Set<string>();
      if (lifterIds.length > 0) {
        const { data: resultsData } = await supabaseAdmin
          .from('usaw_meet_results')
          .select('lifter_id, meet_id')
          .in('lifter_id', lifterIds);
        (resultsData || []).forEach((r: any) => {
          if (r.lifter_id) {
            liveCountsMap.set(r.lifter_id, (liveCountsMap.get(r.lifter_id) || 0) + 1);
            if (r.meet_id) {
              lifterMeetSet.add(`${r.lifter_id}_${r.meet_id}`);
            }
          }
        });
      }

      // 2. Batch query athlete_aliases for linked IWF IDs (if not directly on usaw_lifters)
      const aliasMap = new Map<number, number>();
      if (lifterIds.length > 0) {
        const { data: aliases } = await supabaseAdmin
          .from('athlete_aliases')
          .select('usaw_lifter_id, iwf_db_lifter_id')
          .in('usaw_lifter_id', lifterIds);

        (aliases || []).forEach((a: any) => {
          if (a.usaw_lifter_id && a.iwf_db_lifter_id) {
            aliasMap.set(a.usaw_lifter_id, a.iwf_db_lifter_id);
          }
        });
      }

      // 3. Batch query usaw_meets for official Sport80 URL, meet title, and date
      const meetsMap = new Map<number, { URL: string | null; Meet: string | null; Date: string | null }>();
      if (meetIds.size > 0) {
        const { data: meets } = await supabaseAdmin
          .from('usaw_meets')
          .select('meet_id, URL, Meet, Date')
          .in('meet_id', Array.from(meetIds));

        (meets || []).forEach((m: any) => {
          if (m.meet_id) {
            meetsMap.set(m.meet_id, m);
          }
        });
      }

      // Merge enriched attributes into items
      items = items.map((item: any) => {
        if (item.category !== 'homonym_split' || !item.evidence?.split_plan) return item;
        const sp = item.evidence.split_plan;
        const itemAthleteName = item.title ? item.title.replace(/\s*\([^)]*\)$/, '').trim() : (sp.athlete_name || '');
        const existingLifterIds = new Set<number>();

        const baseSplits = (sp.splits || sp.athletes || []).map((s: any) => {
          const resolvedLifterId = s.lifter_id ? Number(s.lifter_id) : null;
          const lifter = resolvedLifterId ? lifterByIdMap.get(resolvedLifterId) : null;
          if (resolvedLifterId) existingLifterIds.add(resolvedLifterId);
          const iwfId = resolvedLifterId ? aliasMap.get(resolvedLifterId) : null;
          const liveCount = resolvedLifterId && lifter ? (liveCountsMap.get(resolvedLifterId) ?? 0) : null;
          const sMeets = (s.meets || s.competitions || []).map((m: any) => {
            const mId = typeof m === 'number' || typeof m === 'string'
              ? Number(m)
              : Number(m?.meet_id ?? m?.meetId ?? m?.id ?? m?.competition_id ?? m?.competitionId ?? m?.db_meet_id);
            const meet = mId ? meetsMap.get(mId) : null;
            return {
              ...(typeof m === 'object' && m !== null ? m : {}),
              meet_id: mId || null,
              meet_name: meet?.Meet ?? (typeof m === 'object' ? m?.meet_name : null),
              date: meet?.Date ?? (typeof m === 'object' ? (m?.date ?? m?.meet_date ?? m?.meetDate) : null),
              meet_url: meet?.URL ?? (typeof m === 'object' ? (m?.sport80Url || m?.sport80_url || m?.meet_url) : null)
            };
          });
          return {
            ...s,
            lifter_id: resolvedLifterId,
            membershipNumber: s.membershipNumber ?? s.membership_number ?? lifter?.membership_number ?? null,
            membership_number: s.membership_number ?? s.membershipNumber ?? lifter?.membership_number ?? null,
            internal_id: s.internal_id ?? (lifter?.internal_id ?? null),
            linked_iwf_id: s.linked_iwf_id ?? (iwfId ?? null),
            club_name: s.club_name ?? (lifter?.club_name ?? null),
            wso: s.wso ?? (lifter?.wso ?? null),
            live_meet_count: liveCount,
            meets: sMeets
          };
        });

        // Dynamically append ALL discovered live sibling lifters sharing this athlete name (strictly deduplicated by lifter_id)
        const unlistedSiblings: any[] = [];
        for (const [lId, lObj] of lifterByIdMap.entries()) {
          if (!existingLifterIds.has(lId) && lObj.athlete_name && lObj.athlete_name.trim().toLowerCase() === itemAthleteName.toLowerCase()) {
            existingLifterIds.add(lId);
            const liveCount = liveCountsMap.get(lId) ?? 0;
            const iwfId = aliasMap.get(lId) ?? null;
            unlistedSiblings.push({
              newAthleteName: lObj.athlete_name,
              membershipNumber: lObj.membership_number,
              membership_number: lObj.membership_number,
              internal_id: lObj.internal_id,
              lifter_id: lId,
              linked_iwf_id: iwfId,
              club_name: lObj.club_name ?? null,
              wso: lObj.wso ?? null,
              live_meet_count: liveCount,
              meets: [],
              is_discovered_sibling: true
            });
          }
        }
        const splits = [...baseSplits, ...unlistedSiblings];

        const unMeets = (sp.unidentifiedCompetitions || []).map((u: any) => {
          const mId = u.meet_id || u.id;
          const meet = mId ? meetsMap.get(Number(mId)) : null;
          let currentLifterId: number | null = null;
          let currentPersonIndex: number | null = null;
          let currentMembership: string | null = null;
          let externalHolder: any = null;

          if (mId) {
            const foundIdx = splits.findIndex((s: any) => {
              const sLifterId = s.lifter_id ? Number(s.lifter_id) : null;
              return sLifterId !== null && lifterMeetSet.has(`${sLifterId}_${mId}`);
            });
            if (foundIdx !== -1) {
              currentPersonIndex = foundIdx;
              const sObj = splits[foundIdx];
              currentLifterId = sObj.lifter_id ? Number(sObj.lifter_id) : null;
              currentMembership = sObj.membershipNumber || sObj.membership_number || null;
            } else {
              // Check if any other lifter sharing the same name holds this meet
              for (const [lId, lObj] of lifterByIdMap.entries()) {
                if (lifterMeetSet.has(`${lId}_${mId}`)) {
                  currentLifterId = lId;
                  externalHolder = {
                    lifter_id: lId,
                    athlete_name: lObj.athlete_name,
                    membership_number: lObj.membership_number,
                    internal_id: lObj.internal_id
                  };
                  break;
                }
              }
            }
          }

          return {
            ...u,
            meet_name: meet?.Meet ?? u.meet_name ?? null,
            date: meet?.Date ?? u.date ?? null,
            meet_url: meet?.URL ?? (u.sport80Url || u.sport80_url || u.meet_url || null),
            current_lifter_id: currentLifterId ?? null,
            from_lifter_id: currentLifterId ?? u.from_lifter_id ?? u.lifter_id ?? null,
            current_person_index: currentPersonIndex,
            current_membership_number: currentMembership,
            external_holder: externalHolder
          };
        });

        return {
          ...item,
          evidence: {
            ...item.evidence,
            split_plan: {
              ...sp,
              splits,
              unidentifiedCompetitions: unMeets
            }
          }
        };
      });
    }

    // Option C: Enrich iwf_duplicate items with verified IWF meet, lifter, and scorecard details
    const iwfDupItems = items.filter((item: any) => item.category === 'iwf_duplicate');
    if (iwfDupItems.length > 0) {
      const dbMeetIds = new Set<number>();
      const titleMeetNames = new Set<string>();
      const athleteNames = new Set<string>();
      const dbLifterIds = new Set<number>();
      const scrapedIwfIds = new Set<number>();
      const bioConflictPrimaryIds = new Set<number>();

      iwfDupItems.forEach((item: any) => {
        const ev = item.evidence || {};
        const isBioConflict = Boolean(
          ev.scraped_bio || ev.db_bio || ev.scraped_iwf_id ||
          (Array.isArray(ev.federations) && ev.federations[0] === 'IWF' && ev.federations[1] === 'IWF')
        );
        if (ev.db_meet_id && !isNaN(Number(ev.db_meet_id))) {
          dbMeetIds.add(Number(ev.db_meet_id));
        }
        if (ev.athlete_name) {
          athleteNames.add(String(ev.athlete_name).trim());
        }
        if (item.primary_entity_id && !isNaN(Number(item.primary_entity_id))) {
          dbLifterIds.add(Number(item.primary_entity_id));
          if (isBioConflict) bioConflictPrimaryIds.add(Number(item.primary_entity_id));
        }
        if (isBioConflict) {
          const sIwfId = Number(ev.scraped_iwf_id || item.candidate_entity_id);
          if (!isNaN(sIwfId) && sIwfId > 0) scrapedIwfIds.add(sIwfId);
          if (ev.other_db_lifter_id && !isNaN(Number(ev.other_db_lifter_id))) {
            dbLifterIds.add(Number(ev.other_db_lifter_id));
            bioConflictPrimaryIds.add(Number(ev.other_db_lifter_id));
          }
          if (ev.db_lifter_id && !isNaN(Number(ev.db_lifter_id))) {
            bioConflictPrimaryIds.add(Number(ev.db_lifter_id));
          }
        } else if (item.candidate_entity_id && !isNaN(Number(item.candidate_entity_id))) {
          dbLifterIds.add(Number(item.candidate_entity_id));
        }
        if (ev.db_lifter_id && !isNaN(Number(ev.db_lifter_id))) {
          dbLifterIds.add(Number(ev.db_lifter_id));
        }
        if (ev.lifter_id && !isNaN(Number(ev.lifter_id))) {
          dbLifterIds.add(Number(ev.lifter_id));
        }
        const titleMatch = item.title?.match(/IWF Same-Meet Duplicate:\s*(.+?)\s*\((.+?)\)/);
        if (titleMatch) {
          const parsedAthlete = titleMatch[1].trim();
          const parsedMeet = titleMatch[2].trim();
          if (parsedAthlete) athleteNames.add(parsedAthlete);
          if (parsedMeet) titleMeetNames.add(parsedMeet);
        }
      });

      const liftersByIwfIdMap = new Map<number, any>();
      if (scrapedIwfIds.size > 0) {
        const { data: existingScrapedLifters } = await supabaseAdmin
          .from('iwf_lifters')
          .select('db_lifter_id, iwf_lifter_id, athlete_name, country_code, birth_year, gender')
          .in('iwf_lifter_id', Array.from(scrapedIwfIds));
        (existingScrapedLifters || []).forEach((l: any) => {
          if (l.iwf_lifter_id) liftersByIwfIdMap.set(Number(l.iwf_lifter_id), l);
        });
      }

      const primaryResultsByLifterMap = new Map<number, any[]>();
      if (bioConflictPrimaryIds.size > 0) {
        const { data: bioResults } = await supabaseAdmin
          .from('iwf_meet_results')
          .select('db_result_id, db_meet_id, db_lifter_id, lifter_name, weight_class, total, best_snatch, best_cj, date, birth_year, competition_age, iwf_meets(meet, date, date_iso, iwf_meet_id)')
          .in('db_lifter_id', Array.from(bioConflictPrimaryIds))
          .order('date', { ascending: false });

        (bioResults || []).forEach((r: any) => {
          const lid = Number(r.db_lifter_id);
          if (!primaryResultsByLifterMap.has(lid)) primaryResultsByLifterMap.set(lid, []);
          primaryResultsByLifterMap.get(lid)!.push(r);
        });
      }

      // Discover authentic meet and lifter IDs directly from iwf_meet_results by permuted athlete names
      if (athleteNames.size > 0) {
        const lifterNameFilters: string[] = [];
        athleteNames.forEach((n: string) => {
          const clean = n.replace(/["'%]/g, '').trim();
          const parts = clean.split(/\s+/).filter((p: string) => p.length >= 2);
          if (parts.length >= 2) {
            lifterNameFilters.push(`lifter_name.ilike.%${parts[0]}%${parts[parts.length - 1]}%`);
            lifterNameFilters.push(`lifter_name.ilike.%${parts[parts.length - 1]}%${parts[0]}%`);
          } else if (clean.length >= 3) {
            lifterNameFilters.push(`lifter_name.ilike.%${clean}%`);
          }
        });
        if (lifterNameFilters.length > 0) {
          const { data: discoveredRows } = await supabaseAdmin
            .from('iwf_meet_results')
            .select('db_lifter_id, lifter_name')
            .or(lifterNameFilters.join(','))
            .limit(25);
          (discoveredRows || []).forEach((row: any) => {
            if (row.db_lifter_id) {
              dbLifterIds.add(Number(row.db_lifter_id));
            }
          });
        }
      }

      // 1. Fetch meet records from iwf_meets (supporting both staged db_meet_id and canonical title lookup)
      const iwfMeetsMap = new Map<number, any>();
      const iwfMeetsByTitleMap = new Map<string, any[]>();
      if (dbMeetIds.size > 0 || titleMeetNames.size > 0) {
        const meetFilters: string[] = [];
        if (dbMeetIds.size > 0) {
          meetFilters.push(`db_meet_id.in.(${Array.from(dbMeetIds).join(',')})`);
        }
        if (titleMeetNames.size > 0) {
          titleMeetNames.forEach((t: string) => {
            const cleanT = t.replace(/["'%]/g, '').trim();
            if (cleanT) meetFilters.push(`meet.ilike.%${cleanT}%`);
          });
        }
        const { data: meets } = await supabaseAdmin
          .from('iwf_meets')
          .select('db_meet_id, iwf_meet_id, meet, date, level, url')
          .or(meetFilters.join(','));
        (meets || []).forEach((m: any) => {
          iwfMeetsMap.set(m.db_meet_id, m);
          if (m.meet) {
            const key = m.meet.trim().toLowerCase();
            if (!iwfMeetsByTitleMap.has(key)) {
              iwfMeetsByTitleMap.set(key, []);
            }
            iwfMeetsByTitleMap.get(key)!.push(m);
          }
        });
      }

      // Resolve effective meet IDs combining staged IDs and title-discovered meets
      const effectiveMeetIds = new Set<number>(dbMeetIds);
      titleMeetNames.forEach((t: string) => {
        const foundList = iwfMeetsByTitleMap.get(t.toLowerCase()) || [];
        foundList.forEach((found: any) => {
          if (found?.db_meet_id) effectiveMeetIds.add(found.db_meet_id);
        });
      });

      // 2. Fetch duplicate scorecards from iwf_meet_results with gender, attempts, and lifter attribution
      const iwfResultsByMeet = new Map<number, any[]>();
      if (effectiveMeetIds.size > 0) {
        const { data: results } = await supabaseAdmin
          .from('iwf_meet_results')
          .select('db_result_id, db_meet_id, db_lifter_id, lifter_name, weight_class, best_snatch, best_cj, total, body_weight_kg, rank, competition_age, gender, country_code, country_name, birth_year, date, manual_override, snatch_lift_1, snatch_lift_2, snatch_lift_3, cj_lift_1, cj_lift_2, cj_lift_3')
          .in('db_meet_id', Array.from(effectiveMeetIds));

        (results || []).forEach((r: any) => {
          if (!iwfResultsByMeet.has(r.db_meet_id)) {
            iwfResultsByMeet.set(r.db_meet_id, []);
          }
          iwfResultsByMeet.get(r.db_meet_id)!.push(r);
          if (r.db_lifter_id) {
            dbLifterIds.add(Number(r.db_lifter_id));
          }
        });
      }

      // 3. Fetch lifters from iwf_lifters by direct db_lifter_id and safe tokenized search
      const iwfLiftersMap = new Map<number, any>();
      const iwfLiftersByNameMap = new Map<string, any[]>();

      // Guaranteed primary-key lookup by known dbLifterIds (avoids PostgREST 400 Bad Request on spaces)
      if (dbLifterIds.size > 0) {
        const { data: idLifters } = await supabaseAdmin
          .from('iwf_lifters')
          .select('db_lifter_id, iwf_lifter_id, athlete_name, country_code, country_name, birth_year, gender, iwf_athlete_url')
          .in('db_lifter_id', Array.from(dbLifterIds));

        (idLifters || []).forEach((l: any) => {
          iwfLiftersMap.set(l.db_lifter_id, l);
          const nameKey = l.athlete_name ? l.athlete_name.trim().toLowerCase() : '';
          if (nameKey) {
            if (!iwfLiftersByNameMap.has(nameKey)) iwfLiftersByNameMap.set(nameKey, []);
            iwfLiftersByNameMap.get(nameKey)!.push(l);
          }
        });
      }

      // Safe tokenized sibling discovery by individual athlete names without broken .or() whitespace
      for (const n of athleteNames) {
        const cleanN = n.replace(/["'%]/g, '').trim();
        if (!cleanN) continue;
        const { data: nameLifters } = await supabaseAdmin
          .from('iwf_lifters')
          .select('db_lifter_id, iwf_lifter_id, athlete_name, country_code, country_name, birth_year, gender, iwf_athlete_url')
          .ilike('athlete_name', `%${cleanN}%`)
          .limit(10);

        (nameLifters || []).forEach((l: any) => {
          iwfLiftersMap.set(l.db_lifter_id, l);
          const nameKey = l.athlete_name ? l.athlete_name.trim().toLowerCase() : '';
          if (nameKey) {
            if (!iwfLiftersByNameMap.has(nameKey)) iwfLiftersByNameMap.set(nameKey, []);
            iwfLiftersByNameMap.get(nameKey)!.push(l);
          }
        });

        const parts = cleanN.split(/\s+/).filter((p: string) => p.length >= 2);
        if (parts.length >= 2) {
          const revName = `${parts[parts.length - 1]} ${parts[0]}`;
          const { data: revLifters } = await supabaseAdmin
            .from('iwf_lifters')
            .select('db_lifter_id, iwf_lifter_id, athlete_name, country_code, country_name, birth_year, gender, iwf_athlete_url')
            .ilike('athlete_name', `%${revName}%`)
            .limit(10);

          (revLifters || []).forEach((l: any) => {
            iwfLiftersMap.set(l.db_lifter_id, l);
            const nameKey = l.athlete_name ? l.athlete_name.trim().toLowerCase() : '';
            if (nameKey) {
              if (!iwfLiftersByNameMap.has(nameKey)) iwfLiftersByNameMap.set(nameKey, []);
              iwfLiftersByNameMap.get(nameKey)!.push(l);
            }
          });
        }
      }

      // 4. Map enriched verification metadata back to items
      items = items.map((item: any) => {
        if (item.category !== 'iwf_duplicate') return item;
        const ev = item.evidence || {};
        const titleMatch = item.title?.match(/IWF Same-Meet Duplicate:\s*(.+?)\s*\((.+?)\)/);
        const athleteName: string = String(ev.athlete_name || titleMatch?.[1]?.trim() || '');
        const nameKey = athleteName.toLowerCase();
        const titleMeet = titleMatch?.[2]?.trim();

        // Token-based case-insensitive scorecard matching
        const normalizeTokens = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(Boolean);
        const targetTokens = normalizeTokens(athleteName);
        const getMatchScorecards = (mId: number | null) => {
          if (!mId) return [];
          const meetResults = iwfResultsByMeet.get(mId) || [];
          return meetResults.filter((sc: any) => {
            if (!sc.lifter_name) return false;
            const scTokens = normalizeTokens(sc.lifter_name);
            return targetTokens.every((t: string) => scTokens.includes(t)) || scTokens.every((t: string) => targetTokens.includes(t));
          });
        };

        // Self-heal meet ID: Check if meet found by title has results or matches
        let meetId = ev.db_meet_id ? Number(ev.db_meet_id) : null;
        let meet = meetId ? iwfMeetsMap.get(meetId) : null;
        let scorecards = getMatchScorecards(meetId);

        // Only attempt title-based meet resolution if no meet record was found by staged db_meet_id
        if (!meet && titleMeet) {
          const candidateMeets = iwfMeetsByTitleMap.get(titleMeet.toLowerCase()) || [];
          for (const titleFoundMeet of candidateMeets) {
            const altScorecards = getMatchScorecards(titleFoundMeet.db_meet_id);
            if (altScorecards.length > 0) {
              meetId = titleFoundMeet.db_meet_id;
              meet = titleFoundMeet;
              scorecards = altScorecards;
              break;
            } else if (!meet) {
              meetId = titleFoundMeet.db_meet_id;
              meet = titleFoundMeet;
            }
          }
        }

        const candidateLifters = iwfLiftersByNameMap.get(nameKey) || [];
        const reversedKey = athleteName.split(/\s+/).reverse().join(' ').toLowerCase();
        const reversedLifters = iwfLiftersByNameMap.get(reversedKey) || [];
        const liftersFound: any[] = [];
        const seenLifterIds = new Set<number>();

        [item.primary_entity_id, item.candidate_entity_id].filter(Boolean).forEach((id: number) => {
          const l = iwfLiftersMap.get(id);
          if (l && !seenLifterIds.has(l.db_lifter_id)) {
            seenLifterIds.add(l.db_lifter_id);
            liftersFound.push(l);
          }
        });

        scorecards.forEach((sc: any) => {
          if (sc.db_lifter_id && !seenLifterIds.has(sc.db_lifter_id)) {
            const l = iwfLiftersMap.get(sc.db_lifter_id);
            if (l) {
              seenLifterIds.add(l.db_lifter_id);
              liftersFound.push(l);
            }
          }
        });

        // Token-based lifter discovery across all fetched iwf_lifters
        for (const l of iwfLiftersMap.values()) {
          if (!l.athlete_name || seenLifterIds.has(l.db_lifter_id)) continue;
          const lTokens = normalizeTokens(l.athlete_name);
          if (targetTokens.length > 0 && (targetTokens.every((t: string) => lTokens.includes(t)) || lTokens.every((t: string) => targetTokens.includes(t)))) {
            seenLifterIds.add(l.db_lifter_id);
            liftersFound.push(l);
          }
        }

        // Fallback: Check if scorecards or primary_entity_id hold a verified db_lifter_id
        let dbLifterId = ev.db_lifter_id
          ? Number(ev.db_lifter_id)
          : (item.primary_entity_id && !isNaN(Number(item.primary_entity_id)) ? Number(item.primary_entity_id) : null);
        if (!dbLifterId && scorecards.length > 0 && scorecards[0].db_lifter_id) {
          dbLifterId = Number(scorecards[0].db_lifter_id);
        }
        if (dbLifterId && !seenLifterIds.has(dbLifterId)) {
          const l = iwfLiftersMap.get(dbLifterId);
          if (l) liftersFound.unshift(l);
        }

        const otherLifter =
          (ev.other_db_lifter_id ? iwfLiftersMap.get(Number(ev.other_db_lifter_id)) : null) ||
          (ev.scraped_iwf_id ? liftersByIwfIdMap.get(Number(ev.scraped_iwf_id)) : null) ||
          null;

        // Prioritize lifter record holding verified iwf_lifter_id
        const primaryLifter = liftersFound.find((l: any) => l.iwf_lifter_id) || liftersFound[0] || (dbLifterId ? iwfLiftersMap.get(dbLifterId) : null);
        const iwfMeetId = meet?.iwf_meet_id || null;
        const iwfLifterId = primaryLifter?.iwf_lifter_id || null;
        dbLifterId = primaryLifter?.db_lifter_id || dbLifterId || null;

        // Determine gender from lifter profile or scorecards
        const resolvedGender = primaryLifter?.gender || scorecards.find((sc: any) => sc.gender)?.gender || null;
        const normalizedGender = resolvedGender
          ? (/^m/i.test(resolvedGender) ? 'Men' : /^w|^f/i.test(resolvedGender) ? 'Women' : resolvedGender)
          : null;

        // 4-tier chronological official IWF meet URL resolution standard
        const iwfMeetUrl = getOfficialIwfMeetUrl(iwfMeetId, meet?.date) || meet?.url || null;
        const iwfAthleteUrl = primaryLifter?.iwf_athlete_url || null;
        const iwfAthleteBios = liftersFound
          .filter((l: any) => l.iwf_athlete_url)
          .map((l: any) => ({
            db_lifter_id: l.db_lifter_id,
            iwf_lifter_id: l.iwf_lifter_id,
            athlete_name: l.athlete_name,
            url: l.iwf_athlete_url
          }));

        // Self-heal weight classes if empty or missing in staged evidence
        const detectedCategories = Array.from(new Set(scorecards.map((sc: any) => sc.weight_class).filter(Boolean)));
        const effectiveWeightClasses = (ev.weight_classes && ev.weight_classes.length > 0)
          ? ev.weight_classes
          : detectedCategories;

        return {
          ...item,
          evidence: {
            ...ev,
            weight_classes: effectiveWeightClasses,
            db_meet_id: meetId || ev.db_meet_id,
            iwf_meet_id: iwfMeetId,
            meet_name: meet?.meet || ev.event_name || ev.meet_name,
            meet_date: meet?.date || null,
            meet_url: iwfMeetUrl,
            owlanalytics_meet_url: (iwfMeetId || meetId) ? `/meet/iwf/${iwfMeetId || meetId}` : null,
            iwf_meet_url: iwfMeetUrl,
            db_lifter_id: dbLifterId,
            iwf_lifter_id: iwfLifterId,
            db_athlete_url: ev.db_athlete_url || primaryLifter?.iwf_athlete_url || null,
            gender: normalizedGender,
            raw_gender: resolvedGender,
            country_code: primaryLifter?.country_code || null,
            country_name: primaryLifter?.country_name || null,
            birth_year: primaryLifter?.birth_year || null,
            owlanalytics_athlete_url: iwfLifterId ? `/athlete/iwf/${iwfLifterId}` : null,
            iwf_athlete_url: iwfAthleteUrl,
            iwf_athlete_bios: iwfAthleteBios,
            other_lifter: otherLifter
              ? {
                  db_lifter_id: otherLifter.db_lifter_id,
                  iwf_lifter_id: otherLifter.iwf_lifter_id,
                  athlete_name: otherLifter.athlete_name,
                  country_code: otherLifter.country_code,
                  country_name: otherLifter.country_name,
                  birth_year: otherLifter.birth_year,
                  gender: otherLifter.gender,
                  iwf_athlete_url: otherLifter.iwf_athlete_url || null,
                }
              : null,
            all_lifters: liftersFound.map((l: any) => ({
              db_lifter_id: l.db_lifter_id,
              iwf_lifter_id: l.iwf_lifter_id,
              athlete_name: l.athlete_name,
              country_code: l.country_code,
              country_name: l.country_name,
              birth_year: l.birth_year,
              gender: l.gender,
              owlanalytics_url: l.iwf_lifter_id ? `/athlete/iwf/${l.iwf_lifter_id}` : null,
              iwf_athlete_url: l.iwf_athlete_url || null,
              iwf_url: l.iwf_athlete_url || null
            })),
            duplicate_scorecards: scorecards,
            primary_results: dbLifterId ? (primaryResultsByLifterMap.get(dbLifterId) || []) : [],
            other_results: ev.other_db_lifter_id
              ? (primaryResultsByLifterMap.get(Number(ev.other_db_lifter_id)) || [])
              : (otherLifter?.db_lifter_id ? (primaryResultsByLifterMap.get(Number(otherLifter.db_lifter_id)) || []) : [])
          }
        };
      });
    }

    // Enrich cross_federation items with live IWF, USAW, and OWLCMS profiles and meet results (supporting all 3 pairings)
    const crossFedItems = items.filter((item: any) => item.category === 'cross_federation');
    if (crossFedItems.length > 0) {
      const cfIwfIds = new Set<number>();
      const cfUsawIds = new Set<number>();
      const cfOwlcmsIds = new Set<number>();

      const extractCrossFedIds = (item: any) => {
        const ev = item.evidence || {};
        const pType = String(item.primary_entity_type || '').toLowerCase();
        const cType = String(item.candidate_entity_type || '').toLowerCase();
        const pId = Number(item.primary_entity_id);
        const cId = Number(item.candidate_entity_id);

        let iwfId: number | null = ev.iwf_athlete?.db_lifter_id ? Number(ev.iwf_athlete.db_lifter_id) : null;
        let usawId: number | null = ev.usaw_athlete?.lifter_id ? Number(ev.usaw_athlete.lifter_id) : null;
        let owlcmsId: number | null = ev.owlcms_athlete?.lifter_id ? Number(ev.owlcms_athlete.lifter_id) : null;

        if (!isNaN(pId) && pId > 0) {
          if (pType === 'iwf_lifters' || pType === 'iwf_lifter') iwfId = iwfId || pId;
          else if (pType === 'usaw_lifters' || pType === 'usaw_lifter') usawId = usawId || pId;
          else if (pType === 'owlcms_lifters' || pType === 'owlcms_lifter') owlcmsId = owlcmsId || pId;
          else if (!iwfId && !usawId && !owlcmsId) iwfId = pId;
        }
        if (!isNaN(cId) && cId > 0) {
          if (cType === 'iwf_lifters' || cType === 'iwf_lifter') iwfId = iwfId || cId;
          else if (cType === 'usaw_lifters' || cType === 'usaw_lifter') usawId = usawId || cId;
          else if (cType === 'owlcms_lifters' || cType === 'owlcms_lifter') owlcmsId = owlcmsId || cId;
          else if (!usawId && !owlcmsId) usawId = cId;
        }

        return { iwfId, usawId, owlcmsId };
      };

      crossFedItems.forEach((item: any) => {
        const { iwfId, usawId, owlcmsId } = extractCrossFedIds(item);
        if (iwfId && !isNaN(iwfId)) cfIwfIds.add(iwfId);
        if (usawId && !isNaN(usawId)) cfUsawIds.add(usawId);
        if (owlcmsId && !isNaN(owlcmsId)) cfOwlcmsIds.add(owlcmsId);
      });

      const [
        iwfLiftersRes,
        iwfResultsRes,
        usawLiftersRes,
        usawResultsRes,
        owlcmsLiftersRes,
        owlcmsResultsRes,
      ] = await Promise.all([
        cfIwfIds.size > 0
          ? supabaseAdmin
              .from('iwf_lifters')
              .select('db_lifter_id, iwf_lifter_id, athlete_name, gender, birth_year, country_code, country_name, iwf_athlete_url')
              .in('db_lifter_id', Array.from(cfIwfIds))
          : Promise.resolve({ data: [] }),
        cfIwfIds.size > 0
          ? supabaseAdmin
              .from('iwf_meet_results')
              .select('db_result_id, db_meet_id, db_lifter_id, weight_class, total, best_snatch, best_cj, date, birth_year, iwf_meets(meet, date, date_iso, iwf_meet_id)')
              .in('db_lifter_id', Array.from(cfIwfIds))
              .order('db_result_id', { ascending: false })
          : Promise.resolve({ data: [] }),
        cfUsawIds.size > 0
          ? supabaseAdmin
              .from('usaw_lifters')
              .select('lifter_id, athlete_name, membership_number, internal_id')
              .in('lifter_id', Array.from(cfUsawIds))
          : Promise.resolve({ data: [] }),
        cfUsawIds.size > 0
          ? supabaseAdmin
              .from('usaw_meet_results')
              .select('result_id, lifter_id, meet_id, meet_name, date, weight_class, total, best_snatch, best_cj, gender, birth_year, wso, club_name')
              .in('lifter_id', Array.from(cfUsawIds))
              .order('date', { ascending: false })
          : Promise.resolve({ data: [] }),
        cfOwlcmsIds.size > 0
          ? supabaseAdmin
              .from('owlcms_lifters')
              .select('lifter_id, athlete_name, gender, birth_year, club_name, membership_number')
              .in('lifter_id', Array.from(cfOwlcmsIds))
          : Promise.resolve({ data: [] }),
        cfOwlcmsIds.size > 0
          ? supabaseAdmin
              .from('owlcms_meet_results')
              .select('result_id, lifter_id, meet_id, category, total, best_snatch, best_cj, birth_year, owlcms_meets(meet_name, start_date)')
              .in('lifter_id', Array.from(cfOwlcmsIds))
              .order('result_id', { ascending: false })
          : Promise.resolve({ data: [] }),
      ]);

      const cfIwfMap = new Map<number, any>((iwfLiftersRes.data || []).map((l: any) => [Number(l.db_lifter_id), l]));
      const cfUsawMap = new Map<number, any>((usawLiftersRes.data || []).map((l: any) => [Number(l.lifter_id), l]));
      const cfOwlcmsMap = new Map<number, any>((owlcmsLiftersRes.data || []).map((l: any) => [Number(l.lifter_id), l]));

      const cfIwfResultsMap = new Map<number, any[]>();
      for (const r of iwfResultsRes.data || []) {
        const lid = Number(r.db_lifter_id);
        const arr = cfIwfResultsMap.get(lid) || [];
        arr.push(r);
        cfIwfResultsMap.set(lid, arr);
      }

      const cfUsawResultsMap = new Map<number, any[]>();
      for (const r of usawResultsRes.data || []) {
        const lid = Number(r.lifter_id);
        const arr = cfUsawResultsMap.get(lid) || [];
        arr.push(r);
        cfUsawResultsMap.set(lid, arr);
      }

      const cfOwlcmsResultsMap = new Map<number, any[]>();
      for (const r of owlcmsResultsRes.data || []) {
        const lid = Number(r.lifter_id);
        const arr = cfOwlcmsResultsMap.get(lid) || [];
        arr.push(r);
        cfOwlcmsResultsMap.set(lid, arr);
      }

      items = items.map((item: any) => {
        if (item.category !== 'cross_federation') return item;
        const ev = item.evidence || {};
        const { iwfId, usawId, owlcmsId } = extractCrossFedIds(item);

        const liveIwf = iwfId ? cfIwfMap.get(iwfId) : null;
        const liveUsaw = usawId ? cfUsawMap.get(usawId) : null;
        const liveOwlcms = owlcmsId ? cfOwlcmsMap.get(owlcmsId) : null;

        const iwfResults = iwfId ? (cfIwfResultsMap.get(iwfId) || []) : [];
        const usawResults = usawId ? (cfUsawResultsMap.get(usawId) || []) : [];
        const owlcmsResults = owlcmsId ? (cfOwlcmsResultsMap.get(owlcmsId) || []) : [];
        const firstUsawWithMeta = usawResults.find((r: any) => r.gender || r.birth_year || r.wso || r.club_name) || usawResults[0];

        const hasIwf = Boolean(iwfId);
        const hasUsaw = Boolean(usawId);
        const hasOwlcms = Boolean(owlcmsId);

        const nextEvidence: Record<string, any> = {
          ...ev,
          ...(hasIwf
            ? {
                iwf_athlete: {
                  ...(ev.iwf_athlete || {}),
                  ...(liveIwf || {}),
                },
                iwf_results: iwfResults,
              }
            : {}),
          ...(hasUsaw
            ? {
                usaw_athlete: {
                  ...(ev.usaw_athlete || {}),
                  ...(liveUsaw || {}),
                  gender: ev.usaw_athlete?.gender || firstUsawWithMeta?.gender || null,
                  birth_year: ev.usaw_athlete?.birth_year || firstUsawWithMeta?.birth_year || null,
                  wso: ev.usaw_athlete?.wso || firstUsawWithMeta?.wso || null,
                  club_name: ev.usaw_athlete?.club_name || firstUsawWithMeta?.club_name || null,
                },
                usaw_results: usawResults,
              }
            : {}),
          ...(hasOwlcms
            ? {
                owlcms_athlete: {
                  ...(ev.owlcms_athlete || {}),
                  ...(liveOwlcms || {}),
                },
                owlcms_results: owlcmsResults,
              }
            : {}),
          candidate_results: hasIwf
            ? (hasOwlcms ? owlcmsResults : usawResults)
            : owlcmsResults,
        };

        return {
          ...item,
          evidence: nextEvidence,
        };
      });
    }

    // Enrich alias separation reviews (alias_decouple_review, usaw_transitive_collision) with live USAW, IWF, and OWLCMS profile metadata
    const aliasReviewItems = items.filter((item: any) => isAliasReviewCategory(item.category));
    if (aliasReviewItems.length > 0) {
      const arUsawIds = new Set<number>();
      const arIwfDbIds = new Set<number>();
      const arOwlcmsIds = new Set<number>();

      const addPositiveId = (set: Set<number>, raw: unknown) => {
        if (raw === null || raw === undefined || raw === '') return;
        const n = Number(raw);
        if (Number.isInteger(n) && n > 0) set.add(n);
      };

      const addTypedEntity = (entityType: unknown, entityId: unknown) => {
        const t = String(entityType || '').toLowerCase();
        if (t.includes('usaw')) addPositiveId(arUsawIds, entityId);
        else if (t.includes('iwf')) addPositiveId(arIwfDbIds, entityId);
        else if (t.includes('owlcms')) addPositiveId(arOwlcmsIds, entityId);
      };

      aliasReviewItems.forEach((item: any) => {
        const ev = item.evidence || {};
        addTypedEntity(item.primary_entity_type, item.primary_entity_id);
        addTypedEntity(item.candidate_entity_type, item.candidate_entity_id);
        addPositiveId(arUsawIds, ev.existing_usaw_lifter_id);
        addPositiveId(arUsawIds, ev.incoming_usaw_lifter_id);
        addTypedEntity(ev.bridge_entity_type, ev.bridge_entity_id);

        if (Array.isArray(ev.usaw_profiles)) {
          ev.usaw_profiles.forEach((p: any) => {
            if (p && typeof p === 'object') {
              addPositiveId(arUsawIds, p.lifter_id ?? p.usaw_lifter_id);
            }
          });
        }
        if (Array.isArray(ev.alias_edges)) {
          ev.alias_edges.forEach((edge: any) => {
            if (!edge || typeof edge !== 'object') return;
            addPositiveId(arUsawIds, edge.usaw_lifter_id);
            addPositiveId(arIwfDbIds, edge.iwf_db_lifter_id);
            addPositiveId(arIwfDbIds, edge.iwf_db_lifter_id_2);
            addPositiveId(arOwlcmsIds, edge.owlcms_lifter_id);
            addPositiveId(arOwlcmsIds, edge.owlcms_lifter_id_2);
          });
        }
      });

      const [
        arUsawLiftersRes,
        arUsawResultsRes,
        arIwfLiftersRes,
        arIwfResultsRes,
        arOwlcmsLiftersRes,
        arOwlcmsResultsRes,
      ] = await Promise.all([
        arUsawIds.size > 0
          ? supabaseAdmin
              .from('usaw_lifters')
              .select('lifter_id, athlete_name, membership_number, internal_id')
              .in('lifter_id', Array.from(arUsawIds))
          : Promise.resolve({ data: [] }),
        arUsawIds.size > 0
          ? supabaseAdmin
              .from('usaw_meet_results')
              .select('lifter_id, gender, birth_year, wso, club_name, date')
              .in('lifter_id', Array.from(arUsawIds))
              .order('date', { ascending: false })
          : Promise.resolve({ data: [] }),
        arIwfDbIds.size > 0
          ? supabaseAdmin
              .from('iwf_lifters')
              .select('db_lifter_id, iwf_lifter_id, athlete_name, gender, birth_year, country_code, country_name, iwf_athlete_url')
              .in('db_lifter_id', Array.from(arIwfDbIds))
          : Promise.resolve({ data: [] }),
        arIwfDbIds.size > 0
          ? supabaseAdmin
              .from('iwf_meet_results')
              .select('db_lifter_id')
              .in('db_lifter_id', Array.from(arIwfDbIds))
          : Promise.resolve({ data: [] }),
        arOwlcmsIds.size > 0
          ? supabaseAdmin
              .from('owlcms_lifters')
              .select('lifter_id, athlete_name, gender, birth_year, club_name, membership_number')
              .in('lifter_id', Array.from(arOwlcmsIds))
          : Promise.resolve({ data: [] }),
        arOwlcmsIds.size > 0
          ? supabaseAdmin
              .from('owlcms_meet_results')
              .select('result_id, lifter_id, meet_id, owlcms_meets(meet_name, start_date)')
              .in('lifter_id', Array.from(arOwlcmsIds))
              .order('result_id', { ascending: false })
          : Promise.resolve({ data: [] }),
      ]);

      const usawMetaMap = new Map<
        number,
        { count: number; gender: string | null; birthYear: number | null; wso: string | null; clubName: string | null }
      >();
      for (const r of arUsawResultsRes.data || []) {
        const lid = Number(r.lifter_id);
        if (!lid) continue;
        const cur = usawMetaMap.get(lid) || {
          count: 0,
          gender: null,
          birthYear: null,
          wso: null,
          clubName: null,
        };
        cur.count += 1;
        if (!cur.gender && r.gender) cur.gender = String(r.gender);
        if (!cur.birthYear && r.birth_year) cur.birthYear = Number(r.birth_year);
        if (!cur.wso && r.wso) cur.wso = String(r.wso);
        if (!cur.clubName && r.club_name) cur.clubName = String(r.club_name);
        usawMetaMap.set(lid, cur);
      }

      const iwfCountMap = new Map<number, number>();
      for (const r of arIwfResultsRes.data || []) {
        const lid = Number(r.db_lifter_id);
        if (lid) iwfCountMap.set(lid, (iwfCountMap.get(lid) || 0) + 1);
      }

      const owlcmsCountMap = new Map<number, number>();
      const owlcmsMeetsByLifter = new Map<number, Map<number, HydratedAliasMeetLink>>();
      for (const r of arOwlcmsResultsRes.data || []) {
        const lid = Number(r.lifter_id);
        if (!lid) continue;
        owlcmsCountMap.set(lid, (owlcmsCountMap.get(lid) || 0) + 1);
        const meetId = Number((r as any).meet_id);
        if (Number.isInteger(meetId) && meetId > 0) {
          let lifterMeets = owlcmsMeetsByLifter.get(lid);
          if (!lifterMeets) {
            lifterMeets = new Map<number, HydratedAliasMeetLink>();
            owlcmsMeetsByLifter.set(lid, lifterMeets);
          }
          if (!lifterMeets.has(meetId)) {
            const rawMeet = Array.isArray((r as any).owlcms_meets)
              ? (r as any).owlcms_meets[0]
              : (r as any).owlcms_meets;
            lifterMeets.set(meetId, {
              meetId,
              meetName: rawMeet?.meet_name ? String(rawMeet.meet_name).trim() : null,
              date: rawMeet?.start_date ? String(rawMeet.start_date).trim() : null,
              url: `/meet/owlcms/${encodeURIComponent(String(meetId))}`,
            });
          }
        }
      }

      const hydratedUsawMap = new Map<number, HydratedAliasNode>();
      for (const l of arUsawLiftersRes.data || []) {
        const dbId = Number(l.lifter_id);
        if (!dbId) continue;
        const meta = usawMetaMap.get(dbId);
        const internalId = l.internal_id != null ? String(l.internal_id).trim() : null;
        hydratedUsawMap.set(dbId, {
          key: makeAliasNodeKey('usaw', dbId),
          source: 'usaw',
          dbId,
          name: l.athlete_name ? String(l.athlete_name).trim() : null,
          membershipNumber: l.membership_number ? String(l.membership_number).trim() : null,
          internalId,
          sport80Url: internalId
            ? `https://usaweightlifting.sport80.com/public/rankings/member/${encodeURIComponent(internalId)}`
            : null,
          birthYear: meta?.birthYear ?? null,
          gender: meta?.gender ?? null,
          clubName: meta?.clubName ?? null,
          wso: meta?.wso ?? null,
          meetCount: meta?.count ?? 0,
          profileUrl: `/athlete/u-${encodeURIComponent(String(dbId))}`,
        });
      }

      const hydratedIwfMap = new Map<number, HydratedAliasNode>();
      for (const l of arIwfLiftersRes.data || []) {
        const dbId = Number(l.db_lifter_id);
        if (!dbId) continue;
        const iwfPublicId = l.iwf_lifter_id != null && !Number.isNaN(Number(l.iwf_lifter_id))
          ? Number(l.iwf_lifter_id)
          : null;
        hydratedIwfMap.set(dbId, {
          key: makeAliasNodeKey('iwf', dbId),
          source: 'iwf',
          dbId,
          name: l.athlete_name ? String(l.athlete_name).trim() : null,
          iwfLifterId: iwfPublicId,
          birthYear: l.birth_year != null && !Number.isNaN(Number(l.birth_year)) ? Number(l.birth_year) : null,
          gender: l.gender ? String(l.gender) : null,
          countryCode: l.country_code ? String(l.country_code).trim() : null,
          countryName: l.country_name ? String(l.country_name).trim() : null,
          meetCount: iwfCountMap.get(dbId) ?? 0,
          profileUrl: iwfPublicId ? `/athlete/iwf/${encodeURIComponent(String(iwfPublicId))}` : null,
          officialBioUrl: l.iwf_athlete_url ? String(l.iwf_athlete_url).trim() : null,
        });
      }

      const hydratedOwlcmsMap = new Map<number, HydratedAliasNode>();
      for (const l of arOwlcmsLiftersRes.data || []) {
        const dbId = Number(l.lifter_id);
        if (!dbId) continue;
        const recentMeets = Array.from(owlcmsMeetsByLifter.get(dbId)?.values() || []).sort((a, b) => {
          const tA = a.date ? new Date(a.date).getTime() : 0;
          const tB = b.date ? new Date(b.date).getTime() : 0;
          if (tA !== tB) return tB - tA;
          return b.meetId - a.meetId;
        });
        hydratedOwlcmsMap.set(dbId, {
          key: makeAliasNodeKey('owlcms', dbId),
          source: 'owlcms',
          dbId,
          name: l.athlete_name ? String(l.athlete_name).trim() : null,
          membershipNumber: l.membership_number ? String(l.membership_number).trim() : null,
          birthYear: l.birth_year != null && !Number.isNaN(Number(l.birth_year)) ? Number(l.birth_year) : null,
          gender: l.gender ? String(l.gender) : null,
          clubName: l.club_name ? String(l.club_name).trim() : null,
          meetCount: owlcmsCountMap.get(dbId) ?? 0,
          recentMeets,
          profileUrl: `/athlete/owlcms/${encodeURIComponent(String(dbId))}`,
        });
      }

      items = items.map((item: any) => {
        if (!isAliasReviewCategory(item.category)) return item;
        const ev = item.evidence || {};
        const itemUsawIds = new Set<number>();
        const itemIwfIds = new Set<number>();
        const itemOwlcmsIds = new Set<number>();

        const addItemTyped = (entityType: unknown, entityId: unknown) => {
          const t = String(entityType || '').toLowerCase();
          if (t.includes('usaw')) addPositiveId(itemUsawIds, entityId);
          else if (t.includes('iwf')) addPositiveId(itemIwfIds, entityId);
          else if (t.includes('owlcms')) addPositiveId(itemOwlcmsIds, entityId);
        };

        addItemTyped(item.primary_entity_type, item.primary_entity_id);
        addItemTyped(item.candidate_entity_type, item.candidate_entity_id);
        addPositiveId(itemUsawIds, ev.existing_usaw_lifter_id);
        addPositiveId(itemUsawIds, ev.incoming_usaw_lifter_id);
        addItemTyped(ev.bridge_entity_type, ev.bridge_entity_id);

        if (Array.isArray(ev.usaw_profiles)) {
          ev.usaw_profiles.forEach((p: any) => {
            if (p && typeof p === 'object') addPositiveId(itemUsawIds, p.lifter_id ?? p.usaw_lifter_id);
          });
        }
        if (Array.isArray(ev.alias_edges)) {
          ev.alias_edges.forEach((edge: any) => {
            if (!edge || typeof edge !== 'object') return;
            addPositiveId(itemUsawIds, edge.usaw_lifter_id);
            addPositiveId(itemIwfIds, edge.iwf_db_lifter_id);
            addPositiveId(itemIwfIds, edge.iwf_db_lifter_id_2);
            addPositiveId(itemOwlcmsIds, edge.owlcms_lifter_id);
            addPositiveId(itemOwlcmsIds, edge.owlcms_lifter_id_2);
          });
        }

        const hydratedProfiles: HydratedAliasProfiles = {
          usaw: {},
          iwf: {},
          owlcms: {},
        };
        itemUsawIds.forEach((id) => {
          const node = hydratedUsawMap.get(id);
          if (node) hydratedProfiles.usaw[String(id)] = node;
        });
        itemIwfIds.forEach((id) => {
          const node = hydratedIwfMap.get(id);
          if (node) hydratedProfiles.iwf[String(id)] = node;
        });
        itemOwlcmsIds.forEach((id) => {
          const node = hydratedOwlcmsMap.get(id);
          if (node) hydratedProfiles.owlcms[String(id)] = node;
        });

        return {
          ...item,
          evidence: {
            ...ev,
            hydrated_profiles: hydratedProfiles,
          },
        };
      });
    }

    return NextResponse.json({
      success: true,
      counts,
      items,
      total: totalCount,
      page,
      limit,
      hasMore,
      nextCursor
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 });
    }

    const body = await request.json();
    const { reviewId, reviewIds, resolution, notes, updatedEvidence } = body;

    if (!['APPROVED', 'REJECTED', 'RESOLVED', 'UPDATE_PLAN', 'PENDING', 'UPDATE_FORMER_NAME_DISPLAY', 'RESCRAPE_IWF_EVENT', 'CHECK_IWF_STATUS', 'BATCH_APPROVE_SPORT80_VERIFIED'].includes(resolution)) {
      return NextResponse.json({ success: false, error: 'Invalid parameters: resolution required' }, { status: 400 });
    }

    if (resolution === 'BATCH_APPROVE_SPORT80_VERIFIED') {
      const now = new Date().toISOString();
      const idsToApprove: string[] = [];
      const pageSize = 1000;
      let offset = 0;

      while (true) {
        const { data: readyRows, error: fetchReadyErr } = await supabaseAdmin
          .from('admin_review_queue')
          .select('id')
          .eq('category', 'homonym_split')
          .eq('status', 'PENDING')
          .filter('evidence->sport80_verification->>batch_approvable', 'eq', 'true')
          .range(offset, offset + pageSize - 1);

        if (fetchReadyErr) {
          return NextResponse.json({ success: false, error: fetchReadyErr.message }, { status: 500 });
        }

        const batchIds = (readyRows || []).map((r: any) => r.id);
        idsToApprove.push(...batchIds);
        if (batchIds.length < pageSize) break;
        offset += pageSize;
      }

      if (idsToApprove.length === 0) {
        return NextResponse.json({
          success: true,
          count: 0,
          message: 'No Sport80-verified homonym splits are currently pending approval.',
        });
      }

      const updateChunkSize = 100;
      for (let i = 0; i < idsToApprove.length; i += updateChunkSize) {
        const chunk = idsToApprove.slice(i, i + updateChunkSize);
        const { error: batchApproveErr } = await supabaseAdmin
          .from('admin_review_queue')
          .update({
            status: 'APPROVED',
            resolved_at: now,
            resolved_by: user.email || user.id,
          })
          .in('id', chunk);

        if (batchApproveErr) {
          return NextResponse.json({ success: false, error: batchApproveErr.message }, { status: 500 });
        }
      }

      return NextResponse.json({
        success: true,
        count: idsToApprove.length,
        message: `Approved ${idsToApprove.length} Sport80-verified homonym split ticket(s). Click "Apply Approved Splits" in Step 3 to apply database moves.`,
      });
    }

    // Batch approval or batch rollback (Undo)
    if (reviewIds && Array.isArray(reviewIds) && reviewIds.length > 0) {
      const { data: aliasReviewRows, error: aliasReviewRowsError } =
        await supabaseAdmin
          .from('admin_review_queue')
          .select('id')
          .in('id', reviewIds)
          .in('category', [...ALIAS_REVIEW_CATEGORIES])
          .limit(1);

      if (aliasReviewRowsError) {
        return NextResponse.json(
          { success: false, error: aliasReviewRowsError.message },
          { status: 500 }
        );
      }
      if (aliasReviewRows && aliasReviewRows.length > 0) {
        return NextResponse.json(
          {
            success: false,
            code: ALIAS_REVIEW_BACKEND_ERROR_CODE,
            error: ALIAS_REVIEW_BACKEND_REQUIRED_MESSAGE,
          },
          { status: 503 }
        );
      }

      const isRevert = resolution === 'PENDING';
      const now = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        status: resolution,
        resolved_at: isRevert ? null : now,
        resolved_by: isRevert ? null : (user.email || user.id)
      };

      const updateChunkSize = 100;
      for (let i = 0; i < reviewIds.length; i += updateChunkSize) {
        const chunk = reviewIds.slice(i, i + updateChunkSize);
        const { error: batchErr } = await supabaseAdmin
          .from('admin_review_queue')
          .update(updatePayload)
          .in('id', chunk);

        if (batchErr) {
          return NextResponse.json({ success: false, error: batchErr.message }, { status: 500 });
        }
      }
      const actionText = isRevert ? 'reverted back to pending' : 'marked as approved';
      return NextResponse.json({ success: true, count: reviewIds.length, message: `Batch ${actionText} (${reviewIds.length} items).` });
    }

    if (!reviewId) {
      return NextResponse.json({ success: false, error: 'reviewId or reviewIds required' }, { status: 400 });
    }

    // 1. Fetch current item for cross-federation alias linking and evidence retention
    const { data: currentItem, error: fetchError } = await supabaseAdmin
      .from('admin_review_queue')
      .select('*')
      .eq('id', reviewId)
      .single();

    if (fetchError || !currentItem) {
      return NextResponse.json({ success: false, error: 'Review item not found' }, { status: 404 });
    }

    if (isAliasReviewCategory(currentItem.category)) {
      return NextResponse.json(
        {
          success: false,
          code: ALIAS_REVIEW_BACKEND_ERROR_CODE,
          error: ALIAS_REVIEW_BACKEND_REQUIRED_MESSAGE,
        },
        { status: 503 }
      );
    }

    // 2. If cross_federation and APPROVED, insert pairwise alias into athlete_aliases (strictly obeying check_alias_type = 2)
    if (currentItem.category === 'cross_federation' && resolution === 'APPROVED') {
      const ev = currentItem.evidence || {};
      const pType = String(currentItem.primary_entity_type || '').toLowerCase();
      const cType = String(currentItem.candidate_entity_type || '').toLowerCase();
      const pId = Number(currentItem.primary_entity_id);
      const cId = Number(currentItem.candidate_entity_id);

      let iwfId: number | null = ev.iwf_athlete?.db_lifter_id ? Number(ev.iwf_athlete.db_lifter_id) : null;
      let usawId: number | null = ev.usaw_athlete?.lifter_id ? Number(ev.usaw_athlete.lifter_id) : null;
      let owlcmsId: number | null = ev.owlcms_athlete?.lifter_id ? Number(ev.owlcms_athlete.lifter_id) : null;

      if (!isNaN(pId) && pId > 0) {
        if (pType === 'iwf_lifters' || pType === 'iwf_lifter') iwfId = iwfId || pId;
        else if (pType === 'usaw_lifters' || pType === 'usaw_lifter') usawId = usawId || pId;
        else if (pType === 'owlcms_lifters' || pType === 'owlcms_lifter') owlcmsId = owlcmsId || pId;
      }
      if (!isNaN(cId) && cId > 0) {
        if (cType === 'iwf_lifters' || cType === 'iwf_lifter') iwfId = iwfId || cId;
        else if (cType === 'usaw_lifters' || cType === 'usaw_lifter') usawId = usawId || cId;
        else if (cType === 'owlcms_lifters' || cType === 'owlcms_lifter') owlcmsId = owlcmsId || cId;
      }

      const aliasPayload: Record<string, any> = {
        match_confidence: currentItem.confidence_score ? Math.round(Number(currentItem.confidence_score)) : 100,
        manual_override: true,
        updated_at: new Date().toISOString(),
      };

      let validPair = false;
      if (usawId && iwfId && !owlcmsId) {
        aliasPayload.usaw_lifter_id = usawId;
        aliasPayload.iwf_db_lifter_id = iwfId;
        validPair = true;
      } else if (iwfId && owlcmsId && !usawId) {
        aliasPayload.iwf_db_lifter_id = iwfId;
        aliasPayload.owlcms_lifter_id = owlcmsId;
        validPair = true;
      } else if (usawId && owlcmsId && !iwfId) {
        aliasPayload.usaw_lifter_id = usawId;
        aliasPayload.owlcms_lifter_id = owlcmsId;
        validPair = true;
      }

      if (!validPair) {
        return NextResponse.json(
          { success: false, error: 'Cannot approve cross-federation link: missing a valid pairwise athlete ID combination.' },
          { status: 400 }
        );
      }

      const { error: aliasInsertErr } = await supabaseAdmin
        .from('athlete_aliases')
        .insert(aliasPayload);

      if (aliasInsertErr && aliasInsertErr.code !== '23505') {
        return NextResponse.json(
          { success: false, error: `Failed to insert cross-federation alias: ${aliasInsertErr.message}` },
          { status: 500 }
        );
      }
    }

    // 2b. Handle standalone former name display toggle for name changes
    if (resolution === 'UPDATE_FORMER_NAME_DISPLAY' && currentItem.category === 'name_change_merge') {
      const currentEv = currentItem.evidence || {};
      const newDisplay = Boolean(updatedEvidence?.display_former_name);
      const titleMatch = currentItem.title?.match(/(?:Name Change|Data Hygiene Correction):\s*"([^"]+)"\s*[↔→]\s*"([^"]+)"\s*(?:\(Member\s*#(\d+)\))?/)
        || currentItem.title?.match(/Duplicate Profile Records:\s*(.+?)\s*\(Member\s*#(\d+)\)/);
      const healedPrimary = currentEv.primary_name || currentEv.former_name || titleMatch?.[1];
      const healedCandidate = currentEv.candidate_name || currentEv.canonical_name || (titleMatch?.length === 3 ? titleMatch?.[1] : titleMatch?.[2]);
      const healedMember = currentEv.membership_number || (titleMatch?.length === 3 ? titleMatch?.[2] : titleMatch?.[3]);
      const updatedEv = {
        ...currentEv,
        primary_name: healedPrimary,
        candidate_name: healedCandidate,
        membership_number: healedMember,
        display_former_name: newDisplay,
        former_name: currentEv.former_name || healedPrimary,
        canonical_name: currentEv.canonical_name || healedCandidate
      };

      const { error: updErr } = await supabaseAdmin
        .from('admin_review_queue')
        .update({ evidence: updatedEv })
        .eq('id', reviewId);

      if (updErr) {
        return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, message: 'Former name display preference updated.' });
    }

    // 2c. Handle IWF duplicate targeted re-scrape, athlete provisioning, scorecard reassignment, purge, or official confirmation
    if (currentItem.category === 'iwf_duplicate') {
      // Real-time database verification for IWF duplicate category presence
      if (resolution === 'CHECK_IWF_STATUS') {
        const currentEv = currentItem.evidence || {};
        const titleMatch = currentItem.title?.match(/IWF Same-Meet Duplicate:\s*(.+?)\s*\((.+?)\)/);
        const athleteName: string = String(currentEv.athlete_name || titleMatch?.[1]?.trim() || '');
        const dbMeetId = currentEv.db_meet_id ? Number(currentEv.db_meet_id) : null;
        const iwfMeetId = currentEv.iwf_meet_id ? String(currentEv.iwf_meet_id) : null;
        const registeredCategories: string[] = currentEv.weight_classes || [];

        let resolvedMeetId = dbMeetId;

        // 1. First query live meet results for athlete across all meets via tokenized matching
        const tokens: string[] = athleteName.replace(/["'%]/g, '').trim().split(/\s+/).filter((t: string) => t.length >= 2);
        const lifterFilters = tokens.map((t: string) => `lifter_name.ilike.%${t}%`);
        const { data: lifterRows } = await supabaseAdmin
          .from('iwf_meet_results')
          .select('db_result_id, db_meet_id, db_lifter_id, lifter_name, weight_class, best_snatch, best_cj, total, body_weight_kg, rank, competition_age, gender, country_code, country_name, birth_year, date, manual_override')
          .or(lifterFilters.join(','));

        const normalizeTokens = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(Boolean);
        const targetTokens: string[] = tokens.map((t: string) => t.toLowerCase());
        const meetGroups = new Map<number, any[]>();
        (lifterRows || []).forEach((sc: any) => {
          if (!sc.lifter_name) return;
          const scTokens = normalizeTokens(sc.lifter_name);
          if (targetTokens.every((t: string) => scTokens.includes(t)) || scTokens.every((t: string) => targetTokens.includes(t))) {
            if (!meetGroups.has(sc.db_meet_id)) meetGroups.set(sc.db_meet_id, []);
            meetGroups.get(sc.db_meet_id)!.push(sc);
          }
        });

        let meetRow: any = null;
        if (resolvedMeetId) {
          const { data: m } = await supabaseAdmin
            .from('iwf_meets')
            .select('db_meet_id, iwf_meet_id, meet, date')
            .eq('db_meet_id', resolvedMeetId)
            .limit(1)
            .maybeSingle();
          meetRow = m;
        }

        if (!resolvedMeetId && iwfMeetId) {
          const { data: m } = await supabaseAdmin
            .from('iwf_meets')
            .select('db_meet_id, iwf_meet_id, meet, date')
            .eq('iwf_meet_id', Number(iwfMeetId))
            .limit(1)
            .maybeSingle();
          if (m?.db_meet_id) {
            resolvedMeetId = m.db_meet_id;
            meetRow = m;
          }
        }

        if (!resolvedMeetId) {
          return NextResponse.json({ success: false, error: 'Could not resolve meet record for status check.' }, { status: 400 });
        }

        const { data: liveResults } = await supabaseAdmin
          .from('iwf_meet_results')
          .select('db_result_id, db_meet_id, db_lifter_id, lifter_name, weight_class, best_snatch, best_cj, total, body_weight_kg, rank, competition_age, gender, country_code, country_name, birth_year, date, manual_override, snatch_lift_1, snatch_lift_2, snatch_lift_3, cj_lift_1, cj_lift_2, cj_lift_3')
          .eq('db_meet_id', resolvedMeetId);

        const matchedScorecards = meetGroups.get(resolvedMeetId) || (liveResults || []).filter((sc: any) => {
          if (!sc.lifter_name) return false;
          const scTokens = normalizeTokens(sc.lifter_name);
          return targetTokens.every((t: string) => scTokens.includes(t)) || scTokens.every((t: string) => targetTokens.includes(t));
        });

        const detectedCategories = Array.from(new Set(matchedScorecards.map((sc: any) => sc.weight_class).filter(Boolean)));
        const effectiveCategories = (registeredCategories.length > 0) ? registeredCategories : detectedCategories;

        const isComplete = effectiveCategories.length > 0 && matchedScorecards.length >= effectiveCategories.length;
        const updatedEv = {
          ...currentEv,
          duplicate_scorecards: matchedScorecards,
          db_meet_id: resolvedMeetId,
          iwf_meet_id: meetRow?.iwf_meet_id || currentEv.iwf_meet_id,
          meet_name: meetRow?.meet || currentEv.meet_name,
          meet_date: meetRow?.date || currentEv.meet_date,
          weight_classes: effectiveCategories,
          db_lifter_id: matchedScorecards[0]?.db_lifter_id || currentEv.db_lifter_id,
          last_status_check: {
            checked_at: new Date().toISOString(),
            checked_by: user.email || user.id,
            scorecards_found: matchedScorecards.length,
            registered_categories: effectiveCategories.length,
            is_complete: isComplete
          }
        };

        await supabaseAdmin
          .from('admin_review_queue')
          .update({ evidence: updatedEv })
          .eq('id', reviewId);

        return NextResponse.json({
          success: true,
          verified: isComplete,
          scorecardsFound: matchedScorecards.length,
          requiredCategories: effectiveCategories.length,
          scorecards: matchedScorecards,
          message: isComplete
            ? `Database verified: All ${matchedScorecards.length} registered weight categories are present in live records.`
            : `Database has ${matchedScorecards.length} of ${effectiveCategories.length} categories present.`
        });
      }

      if (resolution === 'RESCRAPE_IWF_EVENT') {
        const currentEv = currentItem.evidence || {};
        const eventId = String(updatedEvidence?.iwf_meet_id || currentEv.iwf_meet_id || '').trim();
        const year = String(updatedEvidence?.year || '').trim();
        const athleteName = String(updatedEvidence?.athlete_name || currentEv.athlete_name || '').trim();

        if (!eventId || !year) {
          return NextResponse.json(
            { success: false, error: 'Both official IWF event_id and competition year are required for targeted re-scraping.' },
            { status: 400 }
          );
        }

        const githubPat = process.env.GITHUB_PAT;
        if (!githubPat) {
          return NextResponse.json(
            {
              success: false,
              error: `GITHUB_PAT is not configured in .env.local. Add GITHUB_PAT to trigger GitHub Actions automatically, or run iwf-daily-results-pipeline.yml manually with year=${year}, event_id=${eventId}, force=true, athlete_name="${athleteName}".`
            },
            { status: 400 }
          );
        }

        const ghRes = await fetch(
          'https://api.github.com/repos/PhillipBost/weightlifting-database/actions/workflows/iwf-daily-results-pipeline.yml/dispatches',
          {
            method: 'POST',
            headers: {
              'Accept': 'application/vnd.github+json',
              'Authorization': `Bearer ${githubPat}`,
              'X-GitHub-Api-Version': '2022-11-28',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              ref: 'main',
              inputs: {
                year,
                event_id: eventId,
                force: true,
                ...(athleteName ? { athlete_name: athleteName } : {})
              }
            })
          }
        );

        if (!ghRes.ok) {
          const errText = await ghRes.text();
          return NextResponse.json(
            { success: false, error: `GitHub Actions dispatch failed (HTTP ${ghRes.status}): ${errText}` },
            { status: 502 }
          );
        }

        const updatedEv = {
          ...currentEv,
          last_rescrape_dispatch: {
            dispatched_at: new Date().toISOString(),
            dispatched_by: user.email || user.id,
            year,
            event_id: eventId,
            athlete_name: athleteName || null,
            force: true
          }
        };

        await supabaseAdmin
          .from('admin_review_queue')
          .update({ evidence: updatedEv })
          .eq('id', reviewId);

        return NextResponse.json({
          success: true,
          message: `Targeted IWF re-scrape dispatched to GitHub Actions (Event #${eventId}, Year ${year}${athleteName ? `, Athlete: ${athleteName}` : ''}). Missing categories will populate in Supabase within 1–2 minutes.`
        });
      }

      if (resolution === 'APPROVED' || resolution === 'RESOLVED') {
        const currentEv = currentItem.evidence || {};
        const isBioConflict = Boolean(
          currentEv.scraped_bio ||
          currentEv.db_bio ||
          currentEv.scraped_iwf_id ||
          (Array.isArray(currentEv.federations) && currentEv.federations[0] === 'IWF' && currentEv.federations[1] === 'IWF')
        );

        if (isBioConflict) {
          const primaryDbLifterId = Number(currentItem.primary_entity_id || currentEv.db_lifter_id);
          const scrapedIwfId = Number(currentEv.scraped_iwf_id || currentItem.candidate_entity_id);

          if (!primaryDbLifterId || isNaN(primaryDbLifterId) || !scrapedIwfId || isNaN(scrapedIwfId)) {
            return NextResponse.json(
              { success: false, error: 'Missing primary_entity_id (db_lifter_id) or scraped_iwf_id for IWF ↔ IWF linking.' },
              { status: 400 }
            );
          }

          let secondDbLifterId: number | null =
            currentEv.other_db_lifter_id && !isNaN(Number(currentEv.other_db_lifter_id))
              ? Number(currentEv.other_db_lifter_id)
              : null;

          const authoritativeScrapedUrl =
            currentEv.scraped_athlete_url || currentEv.scraped_bio?.url || null;

          if (secondDbLifterId) {
            if (authoritativeScrapedUrl) {
              const { data: existingByDbId } = await supabaseAdmin
                .from('iwf_lifters')
                .select('iwf_athlete_url')
                .eq('db_lifter_id', secondDbLifterId)
                .maybeSingle();

              if (
                existingByDbId &&
                (!existingByDbId.iwf_athlete_url || !existingByDbId.iwf_athlete_url.includes('athlete='))
              ) {
                await supabaseAdmin
                  .from('iwf_lifters')
                  .update({ iwf_athlete_url: authoritativeScrapedUrl })
                  .eq('db_lifter_id', secondDbLifterId);
              }
            }
          } else {
            const { data: existingSecond } = await supabaseAdmin
              .from('iwf_lifters')
              .select('db_lifter_id, iwf_lifter_id, athlete_name, iwf_athlete_url')
              .eq('iwf_lifter_id', scrapedIwfId)
              .limit(1)
              .maybeSingle();

            if (existingSecond?.db_lifter_id) {
              secondDbLifterId = Number(existingSecond.db_lifter_id);
              if (
                authoritativeScrapedUrl &&
                (!existingSecond.iwf_athlete_url || !existingSecond.iwf_athlete_url.includes('athlete='))
              ) {
                await supabaseAdmin
                  .from('iwf_lifters')
                  .update({ iwf_athlete_url: authoritativeScrapedUrl })
                  .eq('db_lifter_id', secondDbLifterId);
              }
            } else {
              const scrapedBio = currentEv.scraped_bio || {};
              const scrapedName = String(currentEv.scraped_name || scrapedBio.name || '').trim();
              if (!scrapedName) {
                return NextResponse.json(
                  { success: false, error: 'Cannot create secondary iwf_lifters profile without scraped_name.' },
                  { status: 400 }
                );
              }
              const parsedBirthYear =
                scrapedBio.birth_year ? Number(scrapedBio.birth_year)
                  : (typeof scrapedBio.dob === 'string' && /^\d{4}/.test(scrapedBio.dob) ? Number(scrapedBio.dob.slice(0, 4)) : null);

              const { data: createdSecond, error: createSecondErr } = await supabaseAdmin
                .from('iwf_lifters')
                .insert({
                  iwf_lifter_id: scrapedIwfId,
                  athlete_name: scrapedName,
                  gender: scrapedBio.gender || null,
                  birth_year: parsedBirthYear && !isNaN(parsedBirthYear) ? parsedBirthYear : null,
                  country_code: scrapedBio.country_code || scrapedBio.country || null,
                  iwf_athlete_url: authoritativeScrapedUrl,
                })
                .select('db_lifter_id')
                .single();

              if (createSecondErr || !createdSecond?.db_lifter_id) {
                return NextResponse.json(
                  { success: false, error: `Failed to create secondary iwf_lifters profile: ${createSecondErr?.message || 'Unknown error'}` },
                  { status: 500 }
                );
              }
              secondDbLifterId = Number(createdSecond.db_lifter_id);
            }
          }

          const nowIso = new Date().toISOString();

          if (secondDbLifterId === primaryDbLifterId) {
            const isMigrateOrSplit =
              updatedEvidence?.repair_action === 'MIGRATE_IWF_PROFILE' ||
              updatedEvidence?.repair_action === 'SPLIT_IWF_PROFILE';

            if (isMigrateOrSplit) {
              return NextResponse.json(
                { success: false, error: 'Cannot migrate or split results when both sides reference the same db_lifter_id.' },
                { status: 400 }
              );
            }

            const shouldUpdateName = updatedEvidence?.repair_action === 'CONFIRM_SAME_PROFILE_UPDATE_NAME';
            const scrapedName = String(currentEv.scraped_name || currentEv.scraped_bio?.name || '').trim();

            if (shouldUpdateName && scrapedName) {
              const { error: nameUpdErr } = await supabaseAdmin
                .from('iwf_lifters')
                .update({
                  athlete_name: scrapedName,
                  updated_at: nowIso,
                })
                .eq('db_lifter_id', primaryDbLifterId);

              if (nameUpdErr) {
                return NextResponse.json(
                  { success: false, error: `Failed to update athlete name: ${nameUpdErr.message}` },
                  { status: 500 }
                );
              }
            }

            const { error: sameUpdErr } = await supabaseAdmin
              .from('admin_review_queue')
              .update({
                status: 'APPROVED',
                resolved_at: nowIso,
                resolved_by: user.email || user.id,
                evidence: {
                  ...currentEv,
                  ...(updatedEvidence || {}),
                  same_profile_confirmed: true,
                  ...(shouldUpdateName && scrapedName ? { updated_athlete_name: scrapedName } : {}),
                  ...(notes ? { admin_notes: notes } : {}),
                },
              })
              .eq('id', reviewId);

            if (sameUpdErr) {
              return NextResponse.json({ success: false, error: sameUpdErr.message }, { status: 500 });
            }

            return NextResponse.json({
              success: true,
              message:
                shouldUpdateName && scrapedName
                  ? `Confirmed same athlete profile (DB #${primaryDbLifterId}) and updated name to "${scrapedName}".`
                  : `Confirmed same athlete profile (DB #${primaryDbLifterId}, IWF #${scrapedIwfId}).`,
            });
          }

          const isMigrateProfile = updatedEvidence?.repair_action === 'MIGRATE_IWF_PROFILE';
          const isSplitProfile = updatedEvidence?.repair_action === 'SPLIT_IWF_PROFILE';
          let migratedBackup: Record<string, any> | null = null;
          let splitBackup: Record<string, any> | null = null;

          if (isSplitProfile) {
            const selectedIds: number[] = Array.isArray(updatedEvidence?.selected_result_ids)
              ? updatedEvidence.selected_result_ids.map(Number).filter((n: number) => !isNaN(n) && n > 0)
              : [];

            if (selectedIds.length === 0) {
              return NextResponse.json(
                { success: false, error: 'Select at least one meet result to reassign.' },
                { status: 400 }
              );
            }

            const isOtherToPrimary = updatedEvidence?.split_direction === 'OTHER_TO_PRIMARY';
            const sourceDbLifterId = isOtherToPrimary ? secondDbLifterId : primaryDbLifterId;
            const targetDbLifterId = isOtherToPrimary ? primaryDbLifterId : secondDbLifterId;
            const targetIwfId = isOtherToPrimary ? currentEv.db_iwf_id : scrapedIwfId;

            const targetBio = isOtherToPrimary ? (currentEv.db_bio || {}) : (currentEv.scraped_bio || {});
            const parsedBirthYear =
              targetBio.birth_year ? Number(targetBio.birth_year)
                : (typeof targetBio.dob === 'string' && /^\d{4}/.test(targetBio.dob) ? Number(targetBio.dob.slice(0, 4)) : null);

            const { data: resultsToSplit, error: fetchSplitErr } = await supabaseAdmin
              .from('iwf_meet_results')
              .select('db_result_id, db_lifter_id, birth_year, competition_age, date, manual_override')
              .in('db_result_id', selectedIds)
              .eq('db_lifter_id', sourceDbLifterId);

            if (fetchSplitErr || !resultsToSplit || resultsToSplit.length === 0) {
              return NextResponse.json(
                { success: false, error: 'No matching meet results found on the source profile to move.' },
                { status: 400 }
              );
            }

            for (const row of resultsToSplit) {
              const resYear = row.date ? new Date(row.date).getFullYear() : null;
              const computedAge =
                parsedBirthYear && resYear && !isNaN(resYear)
                  ? resYear - parsedBirthYear
                  : row.competition_age;

              const { error: splitErr } = await supabaseAdmin
                .from('iwf_meet_results')
                .update({
                  db_lifter_id: targetDbLifterId,
                  birth_year: parsedBirthYear && !isNaN(parsedBirthYear) ? parsedBirthYear : row.birth_year,
                  competition_age: computedAge,
                  manual_override: true,
                  updated_at: nowIso,
                })
                .eq('db_result_id', row.db_result_id);

              if (splitErr) {
                return NextResponse.json(
                  { success: false, error: `Failed to reassign iwf_meet_results #${row.db_result_id}: ${splitErr.message}` },
                  { status: 500 }
                );
              }
            }

            const shouldLinkProfiles = Boolean(updatedEvidence?.link_profiles);
            if (shouldLinkProfiles) {
              const { data: existingAlias } = await supabaseAdmin
                .from('athlete_aliases')
                .select('id')
                .or(
                  `and(iwf_db_lifter_id.eq.${primaryDbLifterId},iwf_db_lifter_id_2.eq.${secondDbLifterId}),and(iwf_db_lifter_id.eq.${secondDbLifterId},iwf_db_lifter_id_2.eq.${primaryDbLifterId})`
                )
                .limit(1)
                .maybeSingle();

              if (!existingAlias) {
                const { error: aliasErr } = await supabaseAdmin
                  .from('athlete_aliases')
                  .insert({
                    iwf_db_lifter_id: primaryDbLifterId,
                    iwf_db_lifter_id_2: secondDbLifterId,
                    match_confidence: currentItem.confidence_score || 100,
                    manual_override: true,
                    updated_at: nowIso,
                  });

                if (aliasErr) {
                  return NextResponse.json(
                    { success: false, error: `Moved results, but failed to link IWF ↔ IWF alias: ${aliasErr.message}` },
                    { status: 500 }
                  );
                }
              }
            }

            splitBackup = {
              moved_results: resultsToSplit,
              from_db_lifter_id: sourceDbLifterId,
              to_db_lifter_id: targetDbLifterId,
              target_iwf_id: targetIwfId,
            };

            const { error: updErr } = await supabaseAdmin
              .from('admin_review_queue')
              .update({
                status: 'APPROVED',
                resolved_at: nowIso,
                resolved_by: user.email || user.id,
                evidence: {
                  ...currentEv,
                  ...(updatedEvidence || {}),
                  split_profile_backup: splitBackup,
                  ...(shouldLinkProfiles ? { linked_second_db_lifter_id: secondDbLifterId } : {}),
                  ...(notes ? { admin_notes: notes } : {}),
                },
              })
              .eq('id', reviewId);

            if (updErr) {
              return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
            }

            return NextResponse.json({
              success: true,
              message: shouldLinkProfiles
                ? `Moved ${resultsToSplit.length} meet result(s) onto IWF #${targetIwfId || targetDbLifterId} (DB #${targetDbLifterId}) and linked both IWF profiles.`
                : `Moved ${resultsToSplit.length} meet result(s) onto IWF #${targetIwfId || targetDbLifterId} (DB #${targetDbLifterId}).`,
            });
          }

          if (isMigrateProfile) {
            const scrapedBio = currentEv.scraped_bio || {};
            const parsedBirthYear =
              scrapedBio.birth_year ? Number(scrapedBio.birth_year)
                : (typeof scrapedBio.dob === 'string' && /^\d{4}/.test(scrapedBio.dob) ? Number(scrapedBio.dob.slice(0, 4)) : null);

            const { data: resultsToMove } = await supabaseAdmin
              .from('iwf_meet_results')
              .select('db_result_id, db_lifter_id, birth_year, manual_override')
              .eq('db_lifter_id', primaryDbLifterId);

            if (resultsToMove && resultsToMove.length > 0) {
              for (const row of resultsToMove) {
                const updateFields: Record<string, any> = {
                  db_lifter_id: secondDbLifterId,
                  updated_at: nowIso,
                };
                if (!row.manual_override && parsedBirthYear && !isNaN(parsedBirthYear)) {
                  updateFields.birth_year = parsedBirthYear;
                }
                const { error: moveErr } = await supabaseAdmin
                  .from('iwf_meet_results')
                  .update(updateFields)
                  .eq('db_result_id', row.db_result_id);

                if (moveErr) {
                  return NextResponse.json(
                    { success: false, error: `Failed to migrate iwf_meet_results #${row.db_result_id}: ${moveErr.message}` },
                    { status: 500 }
                  );
                }
              }
            }

            migratedBackup = {
              moved_results: resultsToMove || [],
              from_db_lifter_id: primaryDbLifterId,
              to_db_lifter_id: secondDbLifterId,
            };
          }

          const { data: existingAlias } = await supabaseAdmin
            .from('athlete_aliases')
            .select('id')
            .or(
              `and(iwf_db_lifter_id.eq.${primaryDbLifterId},iwf_db_lifter_id_2.eq.${secondDbLifterId}),and(iwf_db_lifter_id.eq.${secondDbLifterId},iwf_db_lifter_id_2.eq.${primaryDbLifterId})`
            )
            .limit(1)
            .maybeSingle();

          if (!existingAlias) {
            const { error: aliasErr } = await supabaseAdmin
              .from('athlete_aliases')
              .insert({
                iwf_db_lifter_id: primaryDbLifterId,
                iwf_db_lifter_id_2: secondDbLifterId,
                match_confidence: currentItem.confidence_score || 100,
                manual_override: true,
                updated_at: nowIso,
              });

            if (aliasErr) {
              return NextResponse.json(
                { success: false, error: `Failed to insert IWF ↔ IWF alias: ${aliasErr.message}` },
                { status: 500 }
              );
            }
          }

          const { error: updErr } = await supabaseAdmin
            .from('admin_review_queue')
            .update({
              status: 'APPROVED',
              resolved_at: nowIso,
              resolved_by: user.email || user.id,
              evidence: {
                ...currentEv,
                ...(updatedEvidence || {}),
                linked_second_db_lifter_id: secondDbLifterId,
                ...(migratedBackup ? { migrated_profile_backup: migratedBackup } : {}),
                ...(notes ? { admin_notes: notes } : {}),
              },
            })
            .eq('id', reviewId);

          if (updErr) {
            return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
          }

          return NextResponse.json({
            success: true,
            message: isMigrateProfile
              ? `Migrated results to IWF #${scrapedIwfId} (DB #${secondDbLifterId}) and linked both IWF profiles.`
              : `Linked IWF ↔ IWF athlete pair (DB #${primaryDbLifterId} ↔ DB #${secondDbLifterId}, IWF #${scrapedIwfId}) in athlete_aliases.`,
          });
        }

        const repairAction: string = updatedEvidence?.repair_action || (updatedEvidence?.purge_result_id ? 'SCORECARD_PURGED' : 'CONFIRMED_OFFICIAL');
        const targetResultId = updatedEvidence?.db_result_id ? Number(updatedEvidence.db_result_id) : (updatedEvidence?.purge_result_id ? Number(updatedEvidence.purge_result_id) : null);
        const nowIso = new Date().toISOString();

        let repairExecution: Record<string, any> = {
          action_type: repairAction,
          executed_at: nowIso,
          executed_by: user.email || user.id
        };
        let responseMessage = 'Official primary-source dual entry verified and confirmed.';

        if (repairAction === 'NEW_ATHLETE_CREATED') {
          if (!targetResultId) {
            return NextResponse.json({ success: false, error: 'db_result_id is required to split a scorecard to a new athlete.' }, { status: 400 });
          }
          const newProfile = updatedEvidence?.new_athlete_profile || {};
          const formattedName = String(newProfile.athlete_name || '').trim();
          if (!formattedName) {
            return NextResponse.json({ success: false, error: 'athlete_name is required when provisioning a new IWF athlete profile.' }, { status: 400 });
          }

          // Snapshot original scorecard prior to modification
          const { data: origResult, error: origErr } = await supabaseAdmin
            .from('iwf_meet_results')
            .select('*')
            .eq('db_result_id', targetResultId)
            .single();

          if (origErr || !origResult) {
            return NextResponse.json({ success: false, error: `Scorecard #${targetResultId} not found in iwf_meet_results.` }, { status: 404 });
          }

          const insertLifterPayload: Record<string, any> = {
            athlete_name: formattedName,
            country_code: newProfile.country_code ? String(newProfile.country_code).trim().toUpperCase() : origResult.country_code,
            country_name: newProfile.country_name ? String(newProfile.country_name).trim() : origResult.country_name,
            gender: newProfile.gender ? String(newProfile.gender).trim().toUpperCase() : origResult.gender,
            birth_year: newProfile.birth_year ? Number(newProfile.birth_year) : (origResult.birth_year ?? null),
            iwf_lifter_id: newProfile.iwf_lifter_id ? Number(newProfile.iwf_lifter_id) : null,
            iwf_athlete_url: newProfile.iwf_athlete_url || null
          };

          const { data: createdLifter, error: createErr } = await supabaseAdmin
            .from('iwf_lifters')
            .insert([insertLifterPayload])
            .select('*')
            .single();

          if (createErr || !createdLifter) {
            return NextResponse.json({ success: false, error: createErr?.message || 'Failed to insert new row into iwf_lifters.' }, { status: 500 });
          }

          const newDbLifterId = Number(createdLifter.db_lifter_id);
          const resultYear = origResult.date ? new Date(origResult.date).getFullYear() : null;
          const computedAge = createdLifter.birth_year && resultYear && !isNaN(resultYear)
            ? resultYear - Number(createdLifter.birth_year)
            : origResult.competition_age;

          const { error: reassignErr } = await supabaseAdmin
            .from('iwf_meet_results')
            .update({
              db_lifter_id: newDbLifterId,
              lifter_name: createdLifter.athlete_name,
              country_code: createdLifter.country_code || origResult.country_code,
              country_name: createdLifter.country_name || origResult.country_name,
              birth_year: createdLifter.birth_year ?? origResult.birth_year,
              competition_age: computedAge,
              manual_override: true,
              updated_at: nowIso
            })
            .eq('db_result_id', targetResultId);

          if (reassignErr) {
            return NextResponse.json({ success: false, error: reassignErr.message }, { status: 500 });
          }

          repairExecution = {
            ...repairExecution,
            provisioned_db_lifter_id: newDbLifterId,
            provisioned_lifter_row: createdLifter,
            reassigned_results: [
              {
                db_result_id: targetResultId,
                previous_db_lifter_id: origResult.db_lifter_id,
                new_db_lifter_id: newDbLifterId,
                weight_class: origResult.weight_class,
                previous_row_snapshot: origResult
              }
            ]
          };

          responseMessage = `Provisioned new IWF athlete profile (${createdLifter.athlete_name}, DB #${newDbLifterId}) and reassigned Scorecard #${targetResultId} (${origResult.weight_class}).`;
        } else if (repairAction === 'SCORECARD_REASSIGNED') {
          const targetDbLifterId = updatedEvidence?.target_db_lifter_id ? Number(updatedEvidence.target_db_lifter_id) : null;
          if (!targetResultId || !targetDbLifterId) {
            return NextResponse.json({ success: false, error: 'Both db_result_id and target_db_lifter_id are required for scorecard reassignment.' }, { status: 400 });
          }

          const { data: origResult, error: origErr } = await supabaseAdmin
            .from('iwf_meet_results')
            .select('*')
            .eq('db_result_id', targetResultId)
            .single();

          if (origErr || !origResult) {
            return NextResponse.json({ success: false, error: `Scorecard #${targetResultId} not found.` }, { status: 404 });
          }

          const { data: targetLifter, error: targetErr } = await supabaseAdmin
            .from('iwf_lifters')
            .select('*')
            .eq('db_lifter_id', targetDbLifterId)
            .single();

          if (targetErr || !targetLifter) {
            return NextResponse.json({ success: false, error: `Target IWF lifter #${targetDbLifterId} not found in iwf_lifters.` }, { status: 404 });
          }

          const resultYear = origResult.date ? new Date(origResult.date).getFullYear() : null;
          const computedAge = targetLifter.birth_year && resultYear && !isNaN(resultYear)
            ? resultYear - Number(targetLifter.birth_year)
            : origResult.competition_age;

          const { error: updResErr } = await supabaseAdmin
            .from('iwf_meet_results')
            .update({
              db_lifter_id: targetDbLifterId,
              lifter_name: targetLifter.athlete_name,
              country_code: targetLifter.country_code || origResult.country_code,
              country_name: targetLifter.country_name || origResult.country_name,
              birth_year: targetLifter.birth_year ?? origResult.birth_year,
              competition_age: computedAge,
              manual_override: true,
              updated_at: nowIso
            })
            .eq('db_result_id', targetResultId);

          if (updResErr) {
            return NextResponse.json({ success: false, error: updResErr.message }, { status: 500 });
          }

          repairExecution = {
            ...repairExecution,
            reassigned_results: [
              {
                db_result_id: targetResultId,
                previous_db_lifter_id: origResult.db_lifter_id,
                new_db_lifter_id: targetDbLifterId,
                weight_class: origResult.weight_class,
                previous_row_snapshot: origResult
              }
            ]
          };

          responseMessage = `Reassigned Scorecard #${targetResultId} (${origResult.weight_class}) to ${targetLifter.athlete_name} (DB #${targetDbLifterId}).`;
        } else if (repairAction === 'SCORECARD_PURGED') {
          if (!targetResultId) {
            return NextResponse.json({ success: false, error: 'db_result_id is required to delete an erroneous scorecard.' }, { status: 400 });
          }

          const { data: resultToPurge } = await supabaseAdmin
            .from('iwf_meet_results')
            .select('*')
            .eq('db_result_id', targetResultId)
            .single();

          if (resultToPurge) {
            await supabaseAdmin
              .from('iwf_meet_results')
              .delete()
              .eq('db_result_id', targetResultId);

            repairExecution = {
              ...repairExecution,
              purged_results_backup: [resultToPurge]
            };

            responseMessage = `Deleted erroneous IWF Scorecard #${targetResultId} (${resultToPurge.weight_class}) and backed up row snapshot.`;
          }
        }

        const finalEvidence: Record<string, any> = {
          ...currentEv,
          ...(updatedEvidence || {}),
          verified_official_records: repairAction === 'CONFIRMED_OFFICIAL',
          repair_execution: repairExecution,
          ...(notes ? { admin_notes: notes } : {})
        };

        const updatePayload: Record<string, any> = {
          evidence: finalEvidence,
          status: 'APPROVED',
          resolved_at: nowIso,
          resolved_by: user.email || user.id
        };

        const { error: updErr } = await supabaseAdmin
          .from('admin_review_queue')
          .update(updatePayload)
          .eq('id', reviewId);

        if (updErr) {
          return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, message: responseMessage });
      } else if (resolution === 'PENDING' && (currentItem.evidence?.repair_execution || currentItem.evidence?.merge_backup?.purged_result)) {
        const repairExec = currentItem.evidence?.repair_execution;

        if (repairExec?.reassigned_results?.length > 0) {
          for (const r of repairExec.reassigned_results) {
            if (r.previous_row_snapshot) {
              await supabaseAdmin
                .from('iwf_meet_results')
                .upsert(r.previous_row_snapshot);
            }
          }
        }

        if (repairExec?.provisioned_db_lifter_id) {
          await supabaseAdmin
            .from('iwf_lifters')
            .delete()
            .eq('db_lifter_id', Number(repairExec.provisioned_db_lifter_id));
        }

        if (repairExec?.purged_results_backup?.length > 0) {
          for (const row of repairExec.purged_results_backup) {
            await supabaseAdmin
              .from('iwf_meet_results')
              .upsert(row);
          }
        } else if (currentItem.evidence?.merge_backup?.purged_result) {
          const purgedRow = currentItem.evidence.merge_backup.purged_result;
          await supabaseAdmin
            .from('iwf_meet_results')
            .upsert(purgedRow);
        }

        const currentEv = { ...(currentItem.evidence || {}) };
        delete currentEv.repair_execution;
        delete currentEv.merge_backup;
        if (notes) currentEv.admin_notes = notes;

        await supabaseAdmin
          .from('admin_review_queue')
          .update({
            evidence: currentEv,
            status: 'PENDING',
            resolved_at: null,
            resolved_by: null
          })
          .eq('id', reviewId);

        return NextResponse.json({ success: true, message: 'IWF repair execution rolled back and item reverted to pending.' });
      } else if (
        resolution === 'PENDING' &&
        (currentItem.evidence?.linked_second_db_lifter_id || currentItem.evidence?.split_profile_backup)
      ) {
        const currentEv = { ...(currentItem.evidence || {}) };
        const primaryDbLifterId = Number(currentItem.primary_entity_id || currentEv.db_lifter_id);
        const secondDbLifterId = Number(
          currentEv.linked_second_db_lifter_id || currentEv.split_profile_backup?.to_db_lifter_id
        );

        const movedToRestore =
          currentEv.migrated_profile_backup?.moved_results ||
          currentEv.split_profile_backup?.moved_results ||
          [];

        if (movedToRestore.length > 0) {
          for (const prev of movedToRestore) {
            await supabaseAdmin
              .from('iwf_meet_results')
              .update({
                db_lifter_id: prev.db_lifter_id,
                birth_year: prev.birth_year ?? null,
                competition_age: prev.competition_age ?? null,
                manual_override: prev.manual_override ?? false,
                updated_at: new Date().toISOString(),
              })
              .eq('db_result_id', prev.db_result_id);
          }
        }

        if (currentEv.linked_second_db_lifter_id && primaryDbLifterId && secondDbLifterId) {
          await supabaseAdmin
            .from('athlete_aliases')
            .delete()
            .or(
              `and(iwf_db_lifter_id.eq.${primaryDbLifterId},iwf_db_lifter_id_2.eq.${secondDbLifterId}),and(iwf_db_lifter_id.eq.${secondDbLifterId},iwf_db_lifter_id_2.eq.${primaryDbLifterId})`
            );
        }

        delete currentEv.linked_second_db_lifter_id;
        delete currentEv.migrated_profile_backup;
        delete currentEv.split_profile_backup;
        if (notes) currentEv.admin_notes = notes;

        const { error: revertErr } = await supabaseAdmin
          .from('admin_review_queue')
          .update({
            evidence: currentEv,
            status: 'PENDING',
            resolved_at: null,
            resolved_by: null
          })
          .eq('id', reviewId);

        if (revertErr) {
          return NextResponse.json({ success: false, error: revertErr.message }, { status: 500 });
        }

        return NextResponse.json({
          success: true,
          message: `Removed IWF ↔ IWF alias (DB #${primaryDbLifterId} ↔ DB #${secondDbLifterId}) and reverted item to pending.`
        });
      }
    }

    // 2.9. Single-profile OWLCMS / IWF Name-Typo Review via public.resolve_name_typo_review RPC
    if (
      currentItem.category === 'data_hygiene_typo' &&
      (currentItem.primary_entity_type === 'owlcms_lifters' ||
        currentItem.primary_entity_type === 'iwf_lifters') &&
      (resolution === 'APPROVED' || resolution === 'REJECTED')
    ) {
      const pAction = resolution === 'APPROVED' ? 'APPROVE_CORRECTION' : 'VERIFY_NO_CHANGE';
      const canonicalName =
        resolution === 'APPROVED'
          ? String(
              updatedEvidence?.proposed_canonical_name ??
                currentItem.evidence?.proposed_canonical_name ??
                ''
            ).trim() || null
          : null;

      if (resolution === 'APPROVED' && !canonicalName) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Provide a non-blank canonical display name before approving this name-typo correction.',
          },
          { status: 400 }
        );
      }

      const suppressOriginal =
        updatedEvidence?.suppress_original_name !== undefined
          ? Boolean(updatedEvidence.suppress_original_name)
          : currentItem.evidence?.suppress_original_name !== undefined
            ? Boolean(currentItem.evidence.suppress_original_name)
            : true;
      const reason =
        String(notes ?? currentItem.evidence?.admin_notes ?? '').trim() ||
        (resolution === 'APPROVED'
          ? 'Approved canonical display name'
          : 'Rejected proposal (verified no change needed)');

      const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
        'resolve_name_typo_review',
        {
          p_review_id: String(reviewId),
          p_action: pAction,
          p_canonical_display_name: canonicalName,
          p_suppress_original_name: suppressOriginal,
          p_reason: reason,
          p_actor_id: user.id,
        }
      );

      if (rpcErr) {
        const msg = String(rpcErr.message || '');
        if (
          resolution === 'REJECTED' &&
          msg.toLowerCase().includes('linked open issue ticket')
        ) {
          const { error: fallbackErr } = await supabaseAdmin
            .from('admin_review_queue')
            .update({
              status: 'REJECTED',
              resolved_by: user.id,
              resolved_at: new Date().toISOString(),
              evidence: {
                ...(currentItem.evidence && typeof currentItem.evidence === 'object'
                  ? currentItem.evidence
                  : {}),
                admin_notes: reason,
              },
            })
            .eq('id', reviewId);

          if (fallbackErr) {
            return NextResponse.json(
              { success: false, error: fallbackErr.message || 'Failed to reject review item.' },
              { status: 500 }
            );
          }

          return NextResponse.json({
            success: true,
            message: 'Review proposal rejected (linked ticket was already closed).',
          });
        }

        return NextResponse.json(
          { success: false, error: msg || 'resolve_name_typo_review RPC failed' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        result: rpcData,
        message:
          resolution === 'APPROVED'
            ? `Canonical display name "${canonicalName}" applied and shard rebuild queued.`
            : 'Name-typo review verified with no change.',
      });
    }

    // 3. If USAW consolidation (name_change_merge, duplicate_profile, data_hygiene_typo): execute downstream merge and trigger shard refresh
    if (['name_change_merge', 'duplicate_profile', 'data_hygiene_typo'].includes(currentItem.category)) {
      const primaryLifterId = Number(currentItem.primary_entity_id);
      const candidateLifterId = Number(currentItem.candidate_entity_id);

      if (resolution === 'APPROVED' && primaryLifterId && candidateLifterId) {
        const requestedSourceId = updatedEvidence?.source_lifter_id ? Number(updatedEvidence.source_lifter_id) : primaryLifterId;
        const requestedTargetId = updatedEvidence?.target_lifter_id ? Number(updatedEvidence.target_lifter_id) : candidateLifterId;
        const validPair =
          (requestedSourceId === primaryLifterId && requestedTargetId === candidateLifterId) ||
          (requestedSourceId === candidateLifterId && requestedTargetId === primaryLifterId);
        if (!validPair) {
          return NextResponse.json(
            { success: false, error: 'Invalid source/target lifter direction for this review item.' },
            { status: 400 }
          );
        }
        const sourceLifterId = requestedSourceId;
        const targetLifterId = requestedTargetId;
        const isDirectionReversed = sourceLifterId === candidateLifterId;

        const isSelectiveUsawMove = updatedEvidence?.repair_action === 'SELECTIVE_USAW_MOVE';
        const selectedUsawResultIds: number[] = isSelectiveUsawMove && Array.isArray(updatedEvidence?.selected_result_ids)
          ? updatedEvidence.selected_result_ids.map(Number).filter((n: number) => !isNaN(n) && n > 0)
          : [];

        if (isSelectiveUsawMove && selectedUsawResultIds.length === 0) {
          return NextResponse.json(
            { success: false, error: 'Select at least one meet result to move to the primary profile.' },
            { status: 400 }
          );
        }

        // Archive source lifter row in evidence before removing obsolete row, and inspect target row for internal_id preservation
        const { data: primaryLifterRow } = await supabaseAdmin
          .from('usaw_lifters')
          .select('*')
          .eq('lifter_id', sourceLifterId)
          .single();
        const { data: targetLifterRow } = await supabaseAdmin
          .from('usaw_lifters')
          .select('lifter_id, internal_id')
          .eq('lifter_id', targetLifterId)
          .maybeSingle();

        // 3a. Reassign selected (or all) meet results from source lifter to target lifter
        // Deduplicate rows that collide on meet_results_unique_performance_key (23505) because the target lifter already holds them
        let resultsQuery = supabaseAdmin
          .from('usaw_meet_results')
          .select('*')
          .eq('lifter_id', sourceLifterId);
        if (isSelectiveUsawMove) {
          resultsQuery = resultsQuery.in('result_id', selectedUsawResultIds);
        }
        const { data: resultsToMove } = await resultsQuery;

        const movedResultIds: number[] = [];
        const deletedDuplicateResults: any[] = [];

        if (resultsToMove && resultsToMove.length > 0) {
          for (const row of resultsToMove) {
            const { error: moveResErr } = await supabaseAdmin
              .from('usaw_meet_results')
              .update({ lifter_id: targetLifterId })
              .eq('lifter_id', sourceLifterId)
              .eq('result_id', row.result_id);

            if (moveResErr) {
              const isUniqueCollision =
                moveResErr.code === '23505' ||
                /duplicate key|unique constraint/i.test(moveResErr.message || '');

              if (isUniqueCollision) {
                const { error: delDupErr } = await supabaseAdmin
                  .from('usaw_meet_results')
                  .delete()
                  .eq('lifter_id', sourceLifterId)
                  .eq('result_id', row.result_id);

                if (delDupErr) {
                  return NextResponse.json(
                    { success: false, error: `Failed to deduplicate colliding usaw_meet_results #${row.result_id}: ${delDupErr.message}` },
                    { status: 500 }
                  );
                }
                deletedDuplicateResults.push(row);
              } else {
                return NextResponse.json(
                  { success: false, error: `Failed to reassign usaw_meet_results #${row.result_id}: ${moveResErr.message}` },
                  { status: 500 }
                );
              }
            } else {
              movedResultIds.push(row.result_id);
            }
          }
        }

        let shouldDeletePrimaryLifter = true;
        if (isSelectiveUsawMove) {
          const { count: remainingCount } = await supabaseAdmin
            .from('usaw_meet_results')
            .select('result_id', { count: 'exact', head: true })
            .eq('lifter_id', sourceLifterId);
          shouldDeletePrimaryLifter = (remainingCount ?? 0) === 0;
        }

        // 3b. Migrate athlete_aliases from sourceLifterId to targetLifterId (avoiding duplicate links)
        const movedAliasIds: number[] = [];
        const { data: primaryAliases, error: aliasFetchErr } = shouldDeletePrimaryLifter
          ? await supabaseAdmin
              .from('athlete_aliases')
              .select('id, iwf_db_lifter_id, owlcms_lifter_id')
              .eq('usaw_lifter_id', sourceLifterId)
          : { data: [], error: null };

        if (aliasFetchErr) {
          return NextResponse.json(
            { success: false, error: `Failed to inspect athlete_aliases: ${aliasFetchErr.message}` },
            { status: 500 }
          );
        }

        if (primaryAliases && primaryAliases.length > 0) {
          const { data: candidateAliases } = await supabaseAdmin
            .from('athlete_aliases')
            .select('id, iwf_db_lifter_id, owlcms_lifter_id')
            .eq('usaw_lifter_id', targetLifterId);

          for (const alias of primaryAliases) {
            const isDuplicateOnCandidate = (candidateAliases || []).some(
              (c: any) =>
                (alias.iwf_db_lifter_id && c.iwf_db_lifter_id === alias.iwf_db_lifter_id) ||
                (alias.owlcms_lifter_id && c.owlcms_lifter_id === alias.owlcms_lifter_id)
            );

            if (isDuplicateOnCandidate) {
              const { error: delAliasErr } = await supabaseAdmin
                .from('athlete_aliases')
                .delete()
                .eq('id', alias.id);
              if (delAliasErr) {
                return NextResponse.json(
                  { success: false, error: `Failed to remove duplicate athlete_aliases #${alias.id}: ${delAliasErr.message}` },
                  { status: 500 }
                );
              }
            } else {
              const { error: updAliasErr } = await supabaseAdmin
                .from('athlete_aliases')
                .update({ usaw_lifter_id: targetLifterId, updated_at: new Date().toISOString() })
                .eq('id', alias.id);
              if (updAliasErr) {
                return NextResponse.json(
                  { success: false, error: `Failed to migrate athlete_aliases #${alias.id}: ${updAliasErr.message}` },
                  { status: 500 }
                );
              }
              movedAliasIds.push(alias.id);
            }
          }
        }

        // 3c. Delete obsolete source lifter row only when no results remain on it
        if (shouldDeletePrimaryLifter) {
          const { error: deleteLifterErr } = await supabaseAdmin
            .from('usaw_lifters')
            .delete()
            .eq('lifter_id', sourceLifterId);

          if (deleteLifterErr) {
            return NextResponse.json(
              { success: false, error: `Failed to delete obsolete usaw_lifters #${sourceLifterId}: ${deleteLifterErr.message}` },
              { status: 500 }
            );
          }
        }

        // 3d. Preserve verified Sport80 internal_id if deleted source row had one and surviving target row lacked it
        let transferredInternalId: number | null = null;
        if (shouldDeletePrimaryLifter && primaryLifterRow?.internal_id && !targetLifterRow?.internal_id) {
          const { error: transferIdErr } = await supabaseAdmin
            .from('usaw_lifters')
            .update({ internal_id: primaryLifterRow.internal_id })
            .eq('lifter_id', targetLifterId);
          if (!transferIdErr) {
            transferredInternalId = primaryLifterRow.internal_id;
          }
        }

        // 4. Update status and append reviewer notes to evidence
        const currentEv = currentItem.evidence || {};
        const titleMatch = currentItem.title?.match(/(?:Name Change|Data Hygiene Correction):\s*"([^"]+)"\s*[↔→]\s*"([^"]+)"\s*(?:\(Member\s*#(\d+)\))?/)
          || currentItem.title?.match(/Duplicate Profile Records:\s*(.+?)\s*\(Member\s*#(\d+)\)/);
        const healedPrimary = currentEv.primary_name || currentEv.former_name || titleMatch?.[1] || primaryLifterRow?.athlete_name;
        const healedCandidate = currentEv.candidate_name || currentEv.canonical_name || (titleMatch?.length === 3 ? titleMatch?.[1] : titleMatch?.[2]);
        const healedMember = currentEv.membership_number || (titleMatch?.length === 3 ? titleMatch?.[2] : titleMatch?.[3]);
        const baseEvidence = {
          ...currentEv,
          ...(updatedEvidence || {})
        };
        const finalEvidence: Record<string, any> = {
          ...baseEvidence,
          ...(notes ? { admin_notes: notes } : {})
        };

        // Persist display preference for former name on public profile (strictly for authentic name changes)
        const displayFormerName = currentItem.category === 'name_change_merge'
          ? (updatedEvidence?.display_former_name !== undefined
            ? Boolean(updatedEvidence.display_former_name)
            : (currentEv.display_former_name !== undefined ? Boolean(currentEv.display_former_name) : true))
          : false;
        finalEvidence.display_former_name = displayFormerName;
        finalEvidence.primary_name = healedPrimary;
        finalEvidence.candidate_name = healedCandidate;
        finalEvidence.membership_number = healedMember;
        finalEvidence.former_name = currentEv.former_name || healedPrimary;
        finalEvidence.canonical_name = currentEv.canonical_name || healedCandidate;

        finalEvidence.merge_backup = {
          primary_lifter: shouldDeletePrimaryLifter ? primaryLifterRow : null,
          source_lifter_id: sourceLifterId,
          target_lifter_id: targetLifterId,
          direction_reversed: isDirectionReversed,
          transferred_internal_id: transferredInternalId,
          moved_result_ids: movedResultIds,
          deleted_duplicate_results: deletedDuplicateResults,
          moved_alias_ids: movedAliasIds,
          kept_secondary_lifter: !shouldDeletePrimaryLifter,
          executed_at: new Date().toISOString()
        };

        const updatePayload: Record<string, any> = {
          evidence: finalEvidence,
          status: 'APPROVED',
          resolved_at: new Date().toISOString(),
          resolved_by: user.email || user.id
        };

        const { error: updateError } = await supabaseAdmin
          .from('admin_review_queue')
          .update(updatePayload)
          .eq('id', reviewId);

        if (updateError) {
          return NextResponse.json({ success: false, error: updateError.message }, { status: 500 });
        }

        const dedupSuffix = deletedDuplicateResults.length > 0
          ? ` (${deletedDuplicateResults.length} duplicate result${deletedDuplicateResults.length === 1 ? '' : 's'} deduplicated${shouldDeletePrimaryLifter ? '; empty secondary lifter deleted' : ''})`
          : '';
        const successMessage = currentItem.category === 'duplicate_profile'
          ? `Duplicate profile consolidated in database${dedupSuffix}.`
          : currentItem.category === 'data_hygiene_typo'
            ? `Data hygiene typo sanitized in database${dedupSuffix}.`
            : `Name change merged in database${dedupSuffix}.`;

        return NextResponse.json({ success: true, message: successMessage });
      } else if (resolution === 'PENDING' && currentItem.evidence?.merge_backup) {
        // Rollback: restore original source lifter, reassign moved meet results back, and restore deduplicated results
        const backup = currentItem.evidence.merge_backup;
        const rollbackSourceId = Number(backup.source_lifter_id || primaryLifterId);
        const rollbackTargetId = Number(backup.target_lifter_id || candidateLifterId);
        if (backup.transferred_internal_id && rollbackTargetId) {
          await supabaseAdmin
            .from('usaw_lifters')
            .update({ internal_id: null })
            .eq('lifter_id', rollbackTargetId)
            .eq('internal_id', backup.transferred_internal_id);
        }
        if (backup.primary_lifter) {
          await supabaseAdmin
            .from('usaw_lifters')
            .upsert(backup.primary_lifter);
        }
        if (backup.moved_result_ids && backup.moved_result_ids.length > 0) {
          await supabaseAdmin
            .from('usaw_meet_results')
            .update({ lifter_id: rollbackSourceId })
            .in('result_id', backup.moved_result_ids);
        }
        if (Array.isArray(backup.deleted_duplicate_results) && backup.deleted_duplicate_results.length > 0) {
          await supabaseAdmin
            .from('usaw_meet_results')
            .upsert(backup.deleted_duplicate_results);
        }
        if (backup.moved_alias_ids && backup.moved_alias_ids.length > 0) {
          await supabaseAdmin
            .from('athlete_aliases')
            .update({ usaw_lifter_id: rollbackSourceId, updated_at: new Date().toISOString() })
            .in('id', backup.moved_alias_ids);
        }

        const baseEvidence = updatedEvidence || currentItem.evidence || {};
        const finalEvidence: Record<string, any> = {
          ...baseEvidence,
          ...(notes ? { admin_notes: notes } : {})
        };
        delete finalEvidence.merge_backup;

        const updatePayload: Record<string, any> = {
          evidence: finalEvidence,
          status: 'PENDING',
          resolved_at: null,
          resolved_by: null
        };

        const { error: updateError } = await supabaseAdmin
          .from('admin_review_queue')
          .update(updatePayload)
          .eq('id', reviewId);

        if (updateError) {
          return NextResponse.json({ success: false, error: updateError.message }, { status: 500 });
        }

        const revertMessage = currentItem.category === 'duplicate_profile'
          ? 'Duplicate profile consolidation reverted back to pending.'
          : currentItem.category === 'data_hygiene_typo'
            ? 'Data hygiene correction reverted back to pending.'
            : 'Name change reverted back to pending.';

        return NextResponse.json({ success: true, message: revertMessage });
      }
    }

    // 4. Update status and append reviewer notes to evidence
    const baseEvidence = updatedEvidence || currentItem.evidence || {};
    const finalEvidence = {
      ...baseEvidence,
      ...(notes ? { admin_notes: notes } : {})
    };

    const updatePayload: Record<string, any> = {
      evidence: finalEvidence
    };

    if (resolution === 'PENDING') {
      updatePayload.status = 'PENDING';
      updatePayload.resolved_at = null;
      updatePayload.resolved_by = null;
    } else if (resolution !== 'UPDATE_PLAN') {
      updatePayload.status = resolution === 'RESOLVED' ? 'APPROVED' : resolution;
      updatePayload.resolved_at = new Date().toISOString();
      updatePayload.resolved_by = user.email || user.id;
    }

    const { error: updateError } = await supabaseAdmin
      .from('admin_review_queue')
      .update(updatePayload)
      .eq('id', reviewId);

    if (updateError) {
      return NextResponse.json({ success: false, error: updateError.message }, { status: 500 });
    }

    const successMessage = resolution === 'PENDING'
      ? 'Review item reverted to pending.'
      : resolution === 'UPDATE_PLAN'
        ? 'Review item plan updated.'
        : `Review item marked as ${resolution.toLowerCase()}.`;

    return NextResponse.json({ success: true, message: successMessage });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const { reviewId, notes } = body || {};

    if (!reviewId || typeof reviewId !== 'string') {
      return NextResponse.json({ success: false, error: 'Invalid parameters: reviewId required' }, { status: 400 });
    }

    const { data: existingRow, error: fetchError } = await supabaseAdmin
      .from('admin_review_queue')
      .select('id, evidence')
      .eq('id', reviewId)
      .single();

    if (fetchError || !existingRow) {
      return NextResponse.json({ success: false, error: fetchError?.message || 'Review item not found' }, { status: 404 });
    }

    const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
    const nextEvidence: Record<string, any> = {
      ...(existingRow.evidence && typeof existingRow.evidence === 'object' ? existingRow.evidence : {}),
    };
    if (trimmedNotes) {
      nextEvidence.admin_notes = trimmedNotes;
    } else {
      delete nextEvidence.admin_notes;
    }

    const { error: updateError } = await supabaseAdmin
      .from('admin_review_queue')
      .update({
        evidence: nextEvidence,
      })
      .eq('id', reviewId);

    if (updateError) {
      return NextResponse.json({ success: false, error: updateError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      reviewId,
      admin_notes: trimmedNotes || null,
      message: trimmedNotes ? 'Reviewer note saved.' : 'Reviewer note cleared.',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}
