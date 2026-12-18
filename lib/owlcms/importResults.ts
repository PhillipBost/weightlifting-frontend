import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeAttempt, normalizeDate } from './reviewUtils';
import {
  buildOwlcmsCategoryMap,
  enrichOwlcmsParticipations,
  resolveOwlcmsAthleteCategory,
} from '@/lib/owlcms/categoryResolver';
import {
  resolveIssuingFederationId,
  resolveOrInsertOwlcmsLifters,
} from '@/lib/owlcms/lifterResolver';

function normalizeTimestamp(rawTime: any): string | null {
  if (!rawTime || typeof rawTime !== 'string') return null;
  const parsed = new Date(rawTime.trim());
  return isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeNumber(val: any): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return isNaN(num) ? null : num;
}

export async function importResults(
  supabaseAdmin: SupabaseClient, payload: Record<string, any>, meetId: number,
  resolvedFederationId: string | null, organizerFederationId: string | null
) {
  const teams = Array.isArray(payload.teams) ? payload.teams : [];
  const athletes = payload.athletes ?? payload.competitors ?? [];
  const teamMap = new Map<string, string>();
  for (const t of teams) {
    if (t && t.id !== undefined && t.name) {
      teamMap.set(String(t.id), t.name);
    }
  }

  // 5. Resolve or Bulk Insert Lifters (federation-scoped membership + demographic + name guard)
  const membershipFederationId = await resolveIssuingFederationId(
    supabaseAdmin,
    resolvedFederationId,
    organizerFederationId
  );

  const resolvedLifters = await resolveOrInsertOwlcmsLifters(supabaseAdmin, {
    athletes,
    teamMap,
    membershipFederationId,
    normalizeDate,
  });


  function resolveBestLift(provided: any, a1: number | null, a2: number | null, a3: number | null): number | null {
    const norm = normalizeNumber(provided);
    if (norm !== null) return norm;
    const valid = [a1, a2, a3].filter((a): a is number => a !== null && a > 0);
    if (valid.length > 0) return Math.max(...valid);
    const anyAttempt = [a1, a2, a3].some((a) => a !== null && a !== 0);
    return anyAttempt ? 0 : null;
  }

  // 6. Bulk Insert Platform Results (Mapped directly to resolved lifter IDs)
  const categoryMap = buildOwlcmsCategoryMap(payload);
  const results = athletes.map((ath: any, i: number) => {
    const exactBirthDate = normalizeDate(ath.isoBirthDate || ath.fullBirthDate || ath.birthDate);
    const birthYear = exactBirthDate
      ? parseInt(exactBirthDate.split('-')[0], 10)
      : (ath.yearOfBirth || ath.birthYear || null);

    const s1 = normalizeAttempt(ath.snatch1ActualLift ?? ath.snatch1);
    const s2 = normalizeAttempt(ath.snatch2ActualLift ?? ath.snatch2);
    const s3 = normalizeAttempt(ath.snatch3ActualLift ?? ath.snatch3);
    const bestSnatch = resolveBestLift(ath.bestSnatch, s1, s2, s3);

    const cj1 = normalizeAttempt(ath.cleanJerk1ActualLift ?? ath.cj1 ?? ath.cleanJerk1);
    const cj2 = normalizeAttempt(ath.cleanJerk2ActualLift ?? ath.cj2 ?? ath.cleanJerk2);
    const cj3 = normalizeAttempt(ath.cleanJerk3ActualLift ?? ath.cj3 ?? ath.cleanJerk3);
    const bestCj = resolveBestLift(ath.bestCleanJerk ?? ath.bestCj, cj1, cj2, cj3);

    let total = normalizeNumber(ath.total);
    if (total === null && bestSnatch !== null && bestCj !== null) {
      total = bestSnatch + bestCj;
    }

    const category = resolveOwlcmsAthleteCategory(ath, categoryMap, 'OPEN');
    const sessionName = ath.sessionName || ath.sessionPattern || null;

    return {
      meet_id: meetId,
      lifter_id: resolvedLifters.lifterIdsByIndex[i] ?? null,
      country_code: resolvedLifters.countryCodesByIndex[i] ?? null,
      gender: ath.gender?.trim().toUpperCase() || null,
      birth_year: birthYear,
      body_weight_kg: normalizeNumber(ath.bodyWeight ?? ath.presumedBodyWeight),
      scale_weight_kg: normalizeNumber(ath.scaleWeight),
      category,
      session_name: sessionName,
      lot_number: ath.lotNumber ? parseInt(String(ath.lotNumber), 10) : null,
      start_number: ath.startNumber ? parseInt(String(ath.startNumber), 10) : null,
      snatch_1: s1,
      snatch_2: s2,
      snatch_3: s3,
      best_snatch: bestSnatch,
      snatch_1_time: normalizeTimestamp(ath.snatch1LiftTime),
      snatch_2_time: normalizeTimestamp(ath.snatch2LiftTime),
      snatch_3_time: normalizeTimestamp(ath.snatch3LiftTime),
      cj_1: cj1,
      cj_2: cj2,
      cj_3: cj3,
      best_cj: bestCj,
      cj_1_time: normalizeTimestamp(ath.cleanJerk1LiftTime),
      cj_2_time: normalizeTimestamp(ath.cleanJerk2LiftTime),
      cj_3_time: normalizeTimestamp(ath.cleanJerk3LiftTime),
      total,
      eligible_for_individual_ranking: ath.eligibleForIndividualRanking !== false,
      ranking_status_reason: ath.rankingStatusReason || null,
      participations: enrichOwlcmsParticipations(ath, categoryMap),
      raw_payload: ath
    };
  });

  if (results.length > 0) {
    const { error: rError } = await supabaseAdmin
      .from('owlcms_meet_results')
      .insert(results);

    if (rError) {
      throw new Error(`Bulk results insert error: ${rError.message}`);
    }
  }

  return { ...resolvedLifters, results };
}

export function triggerPipeline(meetId: number) {
  // Trigger backend post-ingestion pipeline runner (non-blocking)
  const pipelineUrl = process.env.OWLCMS_PIPELINE_TRIGGER_URL || process.env.HETZNER_PIPELINE_URL;
  if (pipelineUrl && meetId) {
    fetch(pipelineUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'MEET_INGESTED',
        meet_id: meetId,
        timestamp: new Date().toISOString()
      }),
      signal: AbortSignal.timeout(5000)
    }).catch((err: any) => {
      console.warn(`[Pipeline Trigger] Background runner notice failed: ${err?.message || err}`);
    });
  }
}
