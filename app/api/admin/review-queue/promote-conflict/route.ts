import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserWithRole,
  getSupabaseAdmin,
} from '@/lib/reporting/supabaseAdmin';
import { isIdentityConflictCategory } from '@/lib/admin/aliasReview';
import {
  getReviewCategoryLabel,
  getReviewDashboardFilterForCategory,
  isConflictAlertPromotionCategory,
  orderUsawConsolidationPair,
  type ConflictAlertPromotionCategory,
} from '@/lib/reporting/stageReview';

export const dynamic = 'force-dynamic';

interface UsawLifterRow {
  lifter_id: number;
  athlete_name: string;
  membership_number: string | null;
  internal_id: number | null;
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

    const alertId =
      typeof body.alertId === 'string' ? body.alertId.trim() : '';
    const category = body.category as ConflictAlertPromotionCategory;
    const primaryLifterId = Number(body.primaryLifterId);
    const secondaryLifterId =
      body.secondaryLifterId != null &&
      String(body.secondaryLifterId).trim() !== ''
        ? Number(body.secondaryLifterId)
        : null;
    const swapDirection = Boolean(body.swapDirection);
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    if (!alertId) {
      return NextResponse.json(
        { success: false, error: 'alertId is required.' },
        { status: 400 }
      );
    }
    if (!isConflictAlertPromotionCategory(category)) {
      return NextResponse.json(
        { success: false, error: 'Invalid target review stream category.' },
        { status: 400 }
      );
    }
    if (!Number.isInteger(primaryLifterId) || primaryLifterId <= 0) {
      return NextResponse.json(
        { success: false, error: 'A valid primaryLifterId is required.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Verify source conflict alert exists and is still PENDING
    const { data: alert, error: alertErr } = await supabaseAdmin
      .from('admin_review_queue')
      .select('*')
      .eq('id', alertId)
      .single();

    if (alertErr || !alert) {
      return NextResponse.json(
        { success: false, error: 'Conflict alert not found.' },
        { status: 404 }
      );
    }
    if (!isIdentityConflictCategory(alert.category)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Only Membership & Shard Conflict Alerts can be promoted through this endpoint.',
        },
        { status: 400 }
      );
    }
    if (alert.status !== 'PENDING') {
      return NextResponse.json(
        {
          success: false,
          error: `Conflict alert is already ${alert.status}.`,
        },
        { status: 409 }
      );
    }

    // 2. Load authoritative usaw_lifters rows
    const lookupIds = [primaryLifterId];
    if (
      secondaryLifterId &&
      Number.isInteger(secondaryLifterId) &&
      secondaryLifterId > 0 &&
      secondaryLifterId !== primaryLifterId
    ) {
      lookupIds.push(secondaryLifterId);
    }

    const { data: lifterRows, error: liftersErr } = await supabaseAdmin
      .from('usaw_lifters')
      .select('lifter_id, athlete_name, membership_number, internal_id')
      .in('lifter_id', lookupIds);

    if (liftersErr) {
      return NextResponse.json(
        { success: false, error: liftersErr.message },
        { status: 500 }
      );
    }

    const lifterMap = new Map<number, UsawLifterRow>();
    for (const row of lifterRows || []) {
      lifterMap.set(Number(row.lifter_id), {
        lifter_id: Number(row.lifter_id),
        athlete_name: String(row.athlete_name || `USAW Lifter #${row.lifter_id}`),
        membership_number: row.membership_number
          ? String(row.membership_number)
          : null,
        internal_id: row.internal_id != null ? Number(row.internal_id) : null,
      });
    }

    const primaryLifter = lifterMap.get(primaryLifterId);
    if (!primaryLifter) {
      return NextResponse.json(
        {
          success: false,
          error: `USAW lifter_id #${primaryLifterId} was not found in usaw_lifters.`,
        },
        { status: 400 }
      );
    }

    const secondaryLifter =
      secondaryLifterId && secondaryLifterId !== primaryLifterId
        ? lifterMap.get(secondaryLifterId) || null
        : null;

    if (
      secondaryLifterId &&
      secondaryLifterId !== primaryLifterId &&
      !secondaryLifter
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `USAW lifter_id #${secondaryLifterId} was not found in usaw_lifters.`,
        },
        { status: 400 }
      );
    }

    const provenance: Record<string, any> = {
      source_type: 'conflict_alert',
      source_conflict_alert_id: alert.id,
      source_conflict_category: alert.category,
      staged_by: sessionUser.id,
      ...(notes ? { item_notes: notes } : {}),
    };

    let existingPending: any = null;
    let insertPayload: {
      category: ConflictAlertPromotionCategory;
      status: 'PENDING';
      title: string;
      primary_entity_type: 'usaw_lifters';
      primary_entity_id: number;
      candidate_entity_type: 'usaw_lifters' | null;
      candidate_entity_id: number | null;
      confidence_score: number;
      evidence: Record<string, any>;
    };
    let searchHint =
      primaryLifter.membership_number ||
      primaryLifter.athlete_name ||
      String(primaryLifter.lifter_id);

    // 3. Build target payload + pre-insert deduplication per category
    if (
      category === 'duplicate_profile' ||
      category === 'name_change_merge' ||
      category === 'data_hygiene_typo'
    ) {
      if (!secondaryLifter) {
        return NextResponse.json(
          {
            success: false,
            error:
              'USAW consolidation streams require two distinct USAW lifter records.',
          },
          { status: 400 }
        );
      }

      const ordered = orderUsawConsolidationPair(primaryLifter, secondaryLifter);
      const donor = swapDirection ? ordered.survivor : ordered.donor;
      const survivor = swapDirection ? ordered.donor : ordered.survivor;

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

      const sharedMember =
        survivor.membership_number || donor.membership_number || null;
      const memberSuffix = sharedMember ? ` (Member #${sharedMember})` : '';
      const hasDistinctSport80 = Boolean(
        donor.internal_id &&
          survivor.internal_id &&
          String(donor.internal_id) !== String(survivor.internal_id)
      );

      searchHint =
        sharedMember || survivor.athlete_name || String(survivor.lifter_id);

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
          ...(hasDistinctSport80 ? { distinct_internal_id_collision: true } : {}),
          ...provenance,
        },
      };
    } else if (category === 'homonym_split') {
      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', 'homonym_split')
        .eq('status', 'PENDING')
        .eq('primary_entity_id', primaryLifter.lifter_id)
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      const athleteName = primaryLifter.athlete_name;
      searchHint = athleteName;

      insertPayload = {
        category: 'homonym_split',
        status: 'PENDING',
        title: `${athleteName} (Conflict Alert Shared-Name Split)`,
        primary_entity_type: 'usaw_lifters',
        primary_entity_id: primaryLifter.lifter_id,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          athlete_name: athleteName,
          distinct_athletes: 2,
          anchor_lifter_id: primaryLifter.lifter_id,
          ...provenance,
          split_plan: {
            action: 'SPLIT_REQUIRED',
            originalAthleteName: athleteName,
            splits: [
              {
                newAthleteName: `${athleteName} (Person 1)`,
                lifter_id: primaryLifter.lifter_id,
                internal_id: primaryLifter.internal_id ?? null,
                membershipNumber: primaryLifter.membership_number ?? null,
                competitionCount: 0,
                competitions: [],
              },
              {
                newAthleteName: `${secondaryLifter?.athlete_name || athleteName} (Person 2)`,
                lifter_id: secondaryLifter?.lifter_id ?? null,
                internal_id: secondaryLifter?.internal_id ?? null,
                membershipNumber: secondaryLifter?.membership_number ?? null,
                competitionCount: 0,
                competitions: [],
              },
            ],
            unidentifiedCompetitions: [],
          },
        },
      };
    } else {
      // category === 'alias_decouple_review' (standalone — no ticket keys; trigger_snapshot_alias_review builds live graph)
      const { data: existingRows } = await supabaseAdmin
        .from('admin_review_queue')
        .select('*')
        .eq('category', 'alias_decouple_review')
        .eq('status', 'PENDING')
        .eq('primary_entity_type', 'usaw_lifters')
        .eq('primary_entity_id', primaryLifter.lifter_id)
        .limit(1);

      if (existingRows && existingRows.length > 0) {
        existingPending = existingRows[0];
      }

      searchHint = primaryLifter.athlete_name;

      insertPayload = {
        category: 'alias_decouple_review',
        status: 'PENDING',
        title: `Alias Separation Review: ${primaryLifter.athlete_name} (USAW #${primaryLifter.lifter_id})`,
        primary_entity_type: 'usaw_lifters',
        primary_entity_id: primaryLifter.lifter_id,
        candidate_entity_type: null,
        candidate_entity_id: null,
        confidence_score: 100,
        evidence: {
          ...provenance,
        },
      };
    }

    // 4. Insert new review item (or reuse existing PENDING item)
    let targetReview = existingPending;
    let alreadyStaged = Boolean(existingPending);

    if (!targetReview) {
      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('admin_review_queue')
        .insert(insertPayload)
        .select('*')
        .single();

      if (insertErr) {
        if (insertErr.code === '23505') {
          const { data: dupRow } = await supabaseAdmin
            .from('admin_review_queue')
            .select('*')
            .eq('category', insertPayload.category)
            .eq('status', 'PENDING')
            .eq('primary_entity_id', insertPayload.primary_entity_id)
            .limit(1)
            .maybeSingle();
          if (dupRow) {
            targetReview = dupRow;
            alreadyStaged = true;
          }
        }
        if (!targetReview) {
          return NextResponse.json(
            {
              success: false,
              error:
                insertErr.message ||
                'Failed to stage promoted review item in admin_review_queue.',
            },
            { status: 500 }
          );
        }
      } else {
        targetReview = inserted;
      }
    }

    // 5. Mark originating conflict alert as RESOLVED so it clears from PENDING immediately
    const nowIso = new Date().toISOString();
    const alertEv =
      alert.evidence && typeof alert.evidence === 'object' ? alert.evidence : {};

    const { error: clearErr } = await supabaseAdmin
      .from('admin_review_queue')
      .update({
        status: 'RESOLVED',
        resolved_at: nowIso,
        resolved_by: sessionUser.email || sessionUser.id,
        evidence: {
          ...alertEv,
          promoted_to_review: {
            review_id: targetReview.id,
            category: targetReview.category,
            title: targetReview.title,
            already_staged: alreadyStaged,
            promoted_at: nowIso,
            promoted_by: sessionUser.email || sessionUser.id,
          },
        },
      })
      .eq('id', alert.id);

    if (clearErr) {
      return NextResponse.json(
        {
          success: false,
          error: `Staged review card #${targetReview.id}, but failed to clear conflict alert: ${clearErr.message}`,
        },
        { status: 500 }
      );
    }

    const streamLabel = getReviewCategoryLabel(targetReview.category);
    const summaryMessage = alreadyStaged
      ? `Linked to existing pending card in ${streamLabel} and cleared conflict alert.`
      : `Promoted conflict alert to ${streamLabel} and cleared alert.`;

    return NextResponse.json({
      success: true,
      already_staged: alreadyStaged,
      alert_id: alert.id,
      summary_message: summaryMessage,
      review: {
        id: String(targetReview.id),
        category: String(targetReview.category),
        status: String(targetReview.status),
        title: String(targetReview.title || ''),
      },
      dashboard_filter: getReviewDashboardFilterForCategory(
        targetReview.category
      ),
      search_hint: searchHint,
    });
  } catch (err: unknown) {
    console.error('[API /api/admin/review-queue/promote-conflict] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : 'Internal server error promoting conflict alert.',
      },
      { status: 500 }
    );
  }
}
