import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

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

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawQ = searchParams.get('q')?.trim() || '';
  const q = rawQ.replace(/\(?\bowlcms\b\)?/gi, '').trim();

  if (!q || q.length < 2) {
    return NextResponse.json({ success: true, athletes: [], meets: [] });
  }

  try {
    const supabase = getSupabaseAdmin();

    const tokens = q.split(/[\s,]+/).filter(t => t.length > 0);
    const orFilters: string[] = [];

    // Direct multi-word substring match
    orFilters.push(`athlete_name.ilike.%${q}%`);

    if (tokens.length === 1) {
      orFilters.push(`first_name.ilike.%${tokens[0]}%`);
      orFilters.push(`last_name.ilike.%${tokens[0]}%`);
    } else {
      // Inverted multi-word substring match (handles "Last, First" or "Last First")
      const reversedQ = tokens.slice().reverse().join(' ');
      orFilters.push(`athlete_name.ilike.%${reversedQ}%`);

      // First & Last cross-token wildcard
      const firstTok = tokens[0];
      const lastTok = tokens[tokens.length - 1];
      orFilters.push(`athlete_name.ilike.%${firstTok}%${lastTok}%`);
      orFilters.push(`athlete_name.ilike.%${lastTok}%${firstTok}%`);

      // AND combinations for split first_name / last_name columns
      orFilters.push(`and(first_name.ilike.%${firstTok}%,last_name.ilike.%${lastTok}%)`);
      orFilters.push(`and(last_name.ilike.%${firstTok}%,first_name.ilike.%${lastTok}%)`);
    }

    const [athletesRes, meetsRes] = await Promise.all([
      supabase
        .from('owlcms_lifters')
        .select('lifter_id, athlete_name, first_name, last_name, gender, country_code, club_name, birth_year, membership_number, membership_federation_id')
        .or(orFilters.join(','))
        .limit(20),
      supabase
        .from('owlcms_meets')
        .select('meet_id, meet_name, start_date, city, country')
        .ilike('meet_name', `%${q}%`)
        .limit(6)
    ]);

    if (athletesRes.error) {
      console.error('[OWLCMS SEARCH LIFTER QUERY ERROR]:', athletesRes.error);
    }

    const rawAthletes = athletesRes.data || [];
    let athletes: any[] = [];

    if (rawAthletes.length > 0) {
      const lifterIds = rawAthletes.map((a: any) => a.lifter_id);
      const matchedIdSet = new Set<number>(lifterIds);

      // Step 1: Traverse athlete_aliases (both intra-OWLCMS owlcms_lifter_id <-> owlcms_lifter_id_2
      // and cross-federation shared usaw_lifter_id / iwf_db_lifter_id) to find full connected clusters.
      const seenOwlcmsIds = new Set<number>(lifterIds);
      const seenUsawIds = new Set<number>();
      const seenIwfIds = new Set<number>();
      const allAliasesMap = new Map<string, any>();

      let frontierOwlcms = Array.from(seenOwlcmsIds);
      let frontierUsaw: number[] = [];
      let frontierIwf: number[] = [];

      for (let hop = 0; hop < 3; hop++) {
        const orConditions: string[] = [];
        if (frontierOwlcms.length > 0) {
          const list = frontierOwlcms.join(',');
          orConditions.push(`owlcms_lifter_id.in.(${list})`);
          orConditions.push(`owlcms_lifter_id_2.in.(${list})`);
        }
        if (frontierUsaw.length > 0) {
          orConditions.push(`usaw_lifter_id.in.(${frontierUsaw.join(',')})`);
        }
        if (frontierIwf.length > 0) {
          orConditions.push(`iwf_db_lifter_id.in.(${frontierIwf.join(',')})`);
        }
        if (orConditions.length === 0) break;

        const { data: aliasRows } = await supabase
          .from('athlete_aliases')
          .select('owlcms_lifter_id, owlcms_lifter_id_2, usaw_lifter_id, iwf_db_lifter_id')
          .or(orConditions.join(','));

        const nextOwlcms: number[] = [];
        const nextUsaw: number[] = [];
        const nextIwf: number[] = [];

        for (const row of aliasRows || []) {
          const key = `${row.owlcms_lifter_id ?? ''}|${row.owlcms_lifter_id_2 ?? ''}|${row.usaw_lifter_id ?? ''}|${row.iwf_db_lifter_id ?? ''}`;
          allAliasesMap.set(key, row);

          for (const oid of [row.owlcms_lifter_id, row.owlcms_lifter_id_2]) {
            if (typeof oid === 'number' && !seenOwlcmsIds.has(oid)) {
              seenOwlcmsIds.add(oid);
              nextOwlcms.push(oid);
            }
          }
          if (typeof row.usaw_lifter_id === 'number' && !seenUsawIds.has(row.usaw_lifter_id)) {
            seenUsawIds.add(row.usaw_lifter_id);
            nextUsaw.push(row.usaw_lifter_id);
          }
          if (typeof row.iwf_db_lifter_id === 'number' && !seenIwfIds.has(row.iwf_db_lifter_id)) {
            seenIwfIds.add(row.iwf_db_lifter_id);
            nextIwf.push(row.iwf_db_lifter_id);
          }
        }

        frontierOwlcms = nextOwlcms;
        frontierUsaw = nextUsaw;
        frontierIwf = nextIwf;
        if (frontierOwlcms.length === 0 && frontierUsaw.length === 0 && frontierIwf.length === 0) {
          break;
        }
      }

      // Step 2: Fetch any sibling OWLCMS lifters not in the initial search results
      const missingSiblingIds = Array.from(seenOwlcmsIds).filter((id) => !matchedIdSet.has(id));
      const allLifterPool: any[] = [...rawAthletes];
      if (missingSiblingIds.length > 0) {
        const { data: siblingLifters } = await supabase
          .from('owlcms_lifters')
          .select('lifter_id, athlete_name, first_name, last_name, gender, country_code, club_name, birth_year, membership_number, membership_federation_id')
          .in('lifter_id', missingSiblingIds);

        if (siblingLifters && siblingLifters.length > 0) {
          allLifterPool.push(...siblingLifters);
        }
      }

      // Fetch latest meet date per lifter in pool (to pick single most recent club),
      // enrich with v_owlcms_search_index_athletes view metadata, and resolve federation codes.
      const poolLifterIds = Array.from(new Set(allLifterPool.map((a: any) => a.lifter_id)));
      const fedIds = Array.from(
        new Set(allLifterPool.map((a: any) => a.membership_federation_id).filter(Boolean))
      );

      const [latestMeetsRes, fedRegistryRes, fedLocRes, viewEnrichRes] = await Promise.all([
        poolLifterIds.length > 0
          ? supabase
              .from('owlcms_meet_results')
              .select('lifter_id, meet:owlcms_meets(start_date)')
              .in('lifter_id', poolLifterIds)
          : Promise.resolve({ data: [] as any[] }),
        fedIds.length > 0
          ? supabase
              .from('federation_registry')
              .select('id, short_code, canonical_name')
              .in('id', fedIds)
          : Promise.resolve({ data: [] as any[] }),
        fedIds.length > 0
          ? supabase
              .from('federation_localizations')
              .select('federation_id, acronym, full_name, is_active')
              .in('federation_id', fedIds)
              .eq('is_active', true)
          : Promise.resolve({ data: [] as any[] }),
        poolLifterIds.length > 0
          ? supabase
              .from('v_owlcms_search_index_athletes')
              .select('*')
              .in('lifter_id', poolLifterIds)
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);

      if ((viewEnrichRes as any)?.error) {
        console.warn('[OWLCMS SEARCH VIEW ENRICH WARNING]:', (viewEnrichRes as any).error);
      }
      const viewByLifterId = new Map<number, any>();
      for (const row of (viewEnrichRes as any)?.data || []) {
        if (row && row.lifter_id != null) {
          viewByLifterId.set(Number(row.lifter_id), row);
        }
      }
      for (let i = 0; i < allLifterPool.length; i++) {
        const base = allLifterPool[i];
        const enriched = viewByLifterId.get(Number(base.lifter_id));
        if (enriched) {
          allLifterPool[i] = {
            ...base,
            country_code: enriched.country_code ?? base.country_code,
            recent_club: enriched.recent_club ?? base.recent_club ?? null,
            all_clubs: Array.isArray(enriched.all_clubs) ? enriched.all_clubs : base.all_clubs,
            membership_number: enriched.membership_number ?? base.membership_number,
            membership_federation_code: enriched.membership_federation_code ?? base.membership_federation_code ?? null,
          };
        }
      }

      const latestDateByLifter = new Map<number, string>();
      for (const row of latestMeetsRes.data || []) {
        const meet = Array.isArray((row as any).meet) ? (row as any).meet[0] : (row as any).meet;
        const startDate = typeof meet?.start_date === 'string' ? meet.start_date : '';
        if (!startDate) continue;
        const prev = latestDateByLifter.get((row as any).lifter_id) || '';
        if (startDate > prev) latestDateByLifter.set((row as any).lifter_id, startDate);
      }

      const fedCodeMap = new Map<string, string>();
      const canonicalByFed = new Map<string, string>();
      for (const f of fedRegistryRes.data || []) {
        if ((f as any).canonical_name) canonicalByFed.set((f as any).id, (f as any).canonical_name);
        if ((f as any).short_code) fedCodeMap.set((f as any).id, String((f as any).short_code).trim());
      }
      for (const loc of fedLocRes.data || []) {
        const fid = (loc as any).federation_id;
        const acronym = typeof (loc as any).acronym === 'string' ? (loc as any).acronym.trim() : '';
        if (!fid || !acronym) continue;
        const matchesCanonical = canonicalByFed.get(fid) && (loc as any).full_name === canonicalByFed.get(fid);
        if (!fedCodeMap.has(fid) || matchesCanonical) {
          fedCodeMap.set(fid, acronym);
        }
      }

      // Step 3: Build Union-Find connected components across all OWLCMS lifters
      const parent = new Map<number, number>();
      const find = (x: number): number => {
        let p = parent.get(x);
        if (p === undefined) {
          parent.set(x, x);
          return x;
        }
        while (p !== (parent.get(p) ?? p)) {
          p = parent.get(p)!;
        }
        parent.set(x, p);
        return p;
      };
      const union = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) {
          if (ra < rb) parent.set(rb, ra);
          else parent.set(ra, rb);
        }
      };

      const usawOwner = new Map<number, number>();
      const iwfOwner = new Map<number, number>();

      for (const row of allAliasesMap.values()) {
        const o1 = typeof row.owlcms_lifter_id === 'number' ? row.owlcms_lifter_id : null;
        const o2 = typeof row.owlcms_lifter_id_2 === 'number' ? row.owlcms_lifter_id_2 : null;
        if (o1 !== null && o2 !== null) {
          union(o1, o2);
        }
        if (o1 !== null && typeof row.usaw_lifter_id === 'number') {
          const prev = usawOwner.get(row.usaw_lifter_id);
          if (prev !== undefined) union(prev, o1);
          else usawOwner.set(row.usaw_lifter_id, o1);
        }
        if (o1 !== null && typeof row.iwf_db_lifter_id === 'number') {
          const prev = iwfOwner.get(row.iwf_db_lifter_id);
          if (prev !== undefined) union(prev, o1);
          else iwfOwner.set(row.iwf_db_lifter_id, o1);
        }
      }

      const grouped = new Map<number, any[]>();
      const seenPoolIds = new Set<number>();
      for (const a of allLifterPool) {
        if (seenPoolIds.has(a.lifter_id)) continue;
        seenPoolIds.add(a.lifter_id);
        const root = find(a.lifter_id);
        const bucket = grouped.get(root) || [];
        bucket.push(a);
        grouped.set(root, bucket);
      }

      const normalizeName = (s?: string | null) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
      const deduped: any[] = [];
      grouped.forEach((siblings) => {
        const hasMatchedMember = siblings.some((s: any) => matchedIdSet.has(s.lifter_id));
        if (!hasMatchedMember) return;

        siblings.sort((a, b) => a.lifter_id - b.lifter_id);
        const primary = { ...siblings[0] };
        const primaryNameKey = normalizeName(primary.athlete_name);
        const altNameMap = new Map<string, string>();
        for (const s of siblings) {
          const name = (s.athlete_name || '').trim();
          const key = normalizeName(name);
          if (key && key !== primaryNameKey && !altNameMap.has(key)) {
            altNameMap.set(key, name);
          }
        }
        primary.alternate_names = Array.from(altNameMap.values());
        primary.country_codes = Array.from(new Set(siblings.map((s: any) => s.country_code).filter(Boolean)));
        primary.all_clubs = Array.from(
          new Set(
            siblings
              .flatMap((s: any) => [
                ...(Array.isArray(s.all_clubs) ? s.all_clubs : []),
                s.recent_club,
                s.club_name,
              ])
              .map((c: any) => (typeof c === 'string' ? c.trim() : ''))
              .filter(Boolean)
          )
        );

        // Pick single most recent club across siblings (by latest meet date, then highest lifter_id)
        const siblingsByRecency = [...siblings].sort((a, b) => {
          const dateA = latestDateByLifter.get(a.lifter_id) || '';
          const dateB = latestDateByLifter.get(b.lifter_id) || '';
          if (dateB !== dateA) return dateB.localeCompare(dateA);
          return b.lifter_id - a.lifter_id;
        });
        const mostRecentClubRow = siblingsByRecency.find(
          (s: any) =>
            (s.recent_club && String(s.recent_club).trim() !== '') ||
            (s.club_name && String(s.club_name).trim() !== '')
        );
        primary.recent_club = mostRecentClubRow
          ? String(mostRecentClubRow.recent_club || mostRecentClubRow.club_name).trim()
          : null;

        // Pick membership number & issuing federation code across siblings
        const membershipRow = siblingsByRecency.find(
          (s: any) => s.membership_number !== null && s.membership_number !== undefined && String(s.membership_number).trim() !== ''
        );
        primary.membership_number = membershipRow ? String(membershipRow.membership_number).trim() : null;
        primary.membership_federation_code =
          (membershipRow?.membership_federation_code && String(membershipRow.membership_federation_code).trim()) ||
          (membershipRow?.membership_federation_id
            ? (fedCodeMap.get(membershipRow.membership_federation_id) || null)
            : null);

        deduped.push(primary);
      });

      athletes = deduped.slice(0, 10);
    }

    return NextResponse.json(
      {
        success: true,
        athletes,
        meets: meetsRes.data || []
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          'Pragma': 'no-cache',
          'Expires': '0'
        }
      }
    );
  } catch (err: any) {
    console.error('[OWLCMS SEARCH ROUTE ERROR]:', err);
    return NextResponse.json({ success: false, error: err.message, athletes: [], meets: [] }, { status: 500 });
  }
}
