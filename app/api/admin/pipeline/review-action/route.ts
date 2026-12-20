import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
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
      return NextResponse.json({ success: false, error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    const body = await request.json();
    const {
      evaluationId,
      action,
      notes,
      canonicalDisplayName,
      suppressAlternateName,
      allowOverrideRejected
    } = body;

    if (!evaluationId || !['CONFIRM_MATCH', 'REJECT_BLACKLIST', 'DISMISS_ISOLATED', 'REOPEN_REVIEW'].includes(action)) {
      return NextResponse.json(
        { success: false, error: 'Invalid parameters: evaluationId and valid action are required.' },
        { status: 400 }
      );
    }

    // 1. Fetch evaluation record
    const { data: evalRow, error: fetchErr } = await supabaseAdmin
      .from('athlete_linking_evaluations')
      .select('*')
      .eq('evaluation_id', Number(evaluationId))
      .single();

    if (fetchErr || !evalRow) {
      return NextResponse.json({ success: false, error: 'Evaluation task not found.' }, { status: 404 });
    }

    // 2. Load federation short codes
    const { data: federations } = await supabaseAdmin
      .from('federation_registry')
      .select('id, short_code')
      .in('id', [evalRow.source_federation_id, evalRow.target_federation_id]);

    const fedMap = new Map<string, string>();
    (federations || []).forEach((f: any) => fedMap.set(f.id, (f.short_code || '').toUpperCase()));

    const sCode = fedMap.get(evalRow.source_federation_id) || '';
    const tCode = fedMap.get(evalRow.target_federation_id) || '';
    const sourceId = Number(evalRow.source_athlete_id);
    const targetId = evalRow.target_athlete_id
      ? Number(evalRow.target_athlete_id)
      : (evalRow.evidence_breakdown?.target?.id ? Number(evalRow.evidence_breakdown.target.id) : null);

    const nowIso = new Date().toISOString();
    const resolvedNotes = notes !== undefined ? String(notes).trim() : evalRow.reviewer_notes;
    const currentEb = evalRow.evidence_breakdown || {};

    if (action === 'CONFIRM_MATCH') {
      if (!targetId) {
        return NextResponse.json(
          { success: false, error: 'Cannot confirm match: target_athlete_id is null on this evaluation.' },
          { status: 400 }
        );
      }

      const rawCanonical =
        canonicalDisplayName !== undefined && canonicalDisplayName !== null
          ? String(canonicalDisplayName).trim()
          : '';
      if (
        canonicalDisplayName !== undefined &&
        canonicalDisplayName !== null &&
        typeof canonicalDisplayName === 'string' &&
        rawCanonical === ''
      ) {
        return NextResponse.json(
          { success: false, error: 'canonicalDisplayName must be non-blank when provided.' },
          { status: 400 }
        );
      }

      const normalizedCanonicalName: string | null = rawCanonical || null;
      const normalizedSuppressAlternate: boolean =
        normalizedCanonicalName !== null ? Boolean(suppressAlternateName) : false;

      const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('confirm_athlete_match', {
        p_evaluation_id: Number(evaluationId),
        p_actor_id: user.id,
        p_notes: resolvedNotes || null,
        p_allow_override_rejected: Boolean(allowOverrideRejected)
      });

      if (rpcErr) {
        return NextResponse.json(
          { success: false, error: `confirm_athlete_match RPC failed: ${rpcErr.message}` },
          { status: 500 }
        );
      }

      if (!rpcData || typeof rpcData !== 'object') {
        return NextResponse.json(
          { success: false, error: 'confirm_athlete_match RPC returned an empty response.' },
          { status: 500 }
        );
      }

      if (rpcData.blocked_by_rejection === true) {
        return NextResponse.json(
          {
            success: false,
            alreadyMatched: false,
            blockedByRejection: true,
            error:
              rpcData.error ||
              'Merge conflicts with rejected_athlete_aliases entries in the target cluster.',
            rejectedConflicts: Array.isArray(rpcData.rejected_conflicts)
              ? rpcData.rejected_conflicts
              : []
          },
          { status: 409 }
        );
      }

      if (!rpcData.success) {
        return NextResponse.json(
          {
            success: false,
            error: rpcData.error || 'Failed to confirm cross-federation match.'
          },
          { status: 400 }
        );
      }

      // Preserve existing same-federation Display Name & Alternate Spelling policy on the alias row
      const aliasId: string | null = rpcData.alias_id ?? null;
      if (normalizedCanonicalName !== null && aliasId) {
        const { error: namePolicyErr } = await supabaseAdmin
          .from('athlete_aliases')
          .update({
            canonical_display_name: normalizedCanonicalName,
            suppress_alternate_name: normalizedSuppressAlternate,
            updated_at: nowIso
          })
          .eq('id', aliasId);

        if (namePolicyErr) {
          return NextResponse.json(
            {
              success: false,
              error: `Match confirmed, but failed to persist display name policy: ${namePolicyErr.message}`
            },
            { status: 500 }
          );
        }
      }

      const closedReverseIds: number[] = Array.isArray(rpcData.closed_reverse_evaluation_ids)
        ? rpcData.closed_reverse_evaluation_ids.map((id: any) => Number(id)).filter(Boolean)
        : [];
      const closedTransitiveIds: number[] = Array.isArray(rpcData.closed_transitive_evaluation_ids)
        ? rpcData.closed_transitive_evaluation_ids.map((id: any) => Number(id)).filter(Boolean)
        : [];
      const rejectedConflicts: any[] = Array.isArray(rpcData.rejected_conflicts)
        ? rpcData.rejected_conflicts
        : [];
      const clusterSize = Number(rpcData.cluster_size ?? 0);
      const shardsEnqueued = Number(rpcData.shards_enqueued ?? 0);
      const alreadyMatched = Boolean(rpcData.already_matched);

      const detailParts: string[] = [];
      if (closedReverseIds.length > 0) {
        detailParts.push(
          `auto-closed ${closedReverseIds.length} reverse evaluation(s): #${closedReverseIds.join(', #')}`
        );
      }
      if (closedTransitiveIds.length > 0) {
        detailParts.push(
          `auto-closed ${closedTransitiveIds.length} redundant transitive evaluation(s): #${closedTransitiveIds.join(', #')}`
        );
      }
      if (clusterSize > 0) {
        detailParts.push(`cluster size: ${clusterSize}`);
      }
      if (shardsEnqueued > 0) {
        detailParts.push(`${shardsEnqueued} shard(s) queued`);
      }

      const baseMsg = alreadyMatched
        ? `Evaluation #${evaluationId} was already matched (${sCode} #${sourceId} ↔ ${tCode} #${targetId}); cleanup ran`
        : `Confirmed cross-federation link (${sCode} #${sourceId} ↔ ${tCode} #${targetId}) in athlete_aliases`;

      const message =
        detailParts.length > 0 ? `${baseMsg} (${detailParts.join('; ')}).` : `${baseMsg}.`;

      return NextResponse.json({
        success: true,
        evaluationId: Number(evaluationId),
        newStatus: 'MATCHED',
        alreadyMatched,
        blockedByRejection: false,
        aliasId,
        closedReverseEvaluationIds: closedReverseIds,
        closedTransitiveEvaluationIds: closedTransitiveIds,
        clusterSize,
        clusterNodes: Array.isArray(rpcData.cluster_nodes) ? rpcData.cluster_nodes : [],
        rejectedConflicts,
        shardsEnqueued,
        message
      });
    }

    if (action === 'REJECT_BLACKLIST') {
      if (!targetId || !sCode || !tCode) {
        return NextResponse.json(
          {
            success: false,
            error: 'Cannot blacklist pairing: missing source federation, target federation, or target athlete ID.'
          },
          { status: 400 }
        );
      }

      const resolutionPayload = {
        action: 'REJECT_BLACKLIST',
        rejected_candidate_id: targetId,
        resolved_by: user.email || user.id,
        resolved_at: nowIso
      };

      const validFeds = new Set(['iwf', 'owlcms', 'usaw']);
      const srcFedLower = sCode.trim().toLowerCase();
      const tgtFedLower = tCode.trim().toLowerCase();
      if (!validFeds.has(srcFedLower) || !validFeds.has(tgtFedLower)) {
        return NextResponse.json(
          {
            success: false,
            error: `Unsupported federation code(s) for rejected_athlete_aliases: ${sCode}, ${tCode}`
          },
          { status: 400 }
        );
      }

      const isSelfPair = srcFedLower === tgtFedLower && sourceId === targetId;
      if (isSelfPair) {
        return NextResponse.json(
          { success: false, error: 'Cannot blacklist an athlete against themselves.' },
          { status: 400 }
        );
      }

      const isInOrder =
        srcFedLower < tgtFedLower ||
        (srcFedLower === tgtFedLower && sourceId < targetId);
      const federationA = isInOrder ? srcFedLower : tgtFedLower;
      const entityIdA = isInOrder ? sourceId : targetId;
      const federationB = isInOrder ? tgtFedLower : srcFedLower;
      const entityIdB = isInOrder ? targetId : sourceId;
      const blacklistReason =
        (resolvedNotes || '').trim() ||
        'Rejected cross-federation candidate pairing from admin review queue';

      // 1. Insert canonical bidirectional blacklist entry into public.rejected_athlete_aliases
      const { error: blacklistErr } = await supabaseAdmin
        .from('rejected_athlete_aliases')
        .insert({
          federation_a: federationA,
          entity_id_a: entityIdA,
          federation_b: federationB,
          entity_id_b: entityIdB,
          review_id: `eval:${Number(evaluationId)}`,
          reason: blacklistReason,
          rejected_by: user.id
        });

      if (blacklistErr && blacklistErr.code !== '23505') {
        return NextResponse.json(
          { success: false, error: `Failed to insert rejected_athlete_aliases entry: ${blacklistErr.message}` },
          { status: 500 }
        );
      }

      // 2. Update forward evaluation row (per-pair rejection keeps is_blacklisted = false)
      const existingRejected = Array.isArray(currentEb.rejected_candidate_ids)
        ? currentEb.rejected_candidate_ids.map((id: any) => Number(id)).filter(Boolean)
        : [];
      const rejectedSet = new Set<number>(existingRejected);
      rejectedSet.add(targetId);

      const { error: updErr } = await supabaseAdmin
        .from('athlete_linking_evaluations')
        .update({
          status: 'VETTED_ISOLATED',
          is_blacklisted: false,
          reviewer_notes: resolvedNotes || null,
          evaluated_at: nowIso,
          evidence_breakdown: {
            ...currentEb,
            rejected_candidate_ids: Array.from(rejectedSet),
            admin_resolution: resolutionPayload
          }
        })
        .eq('evaluation_id', Number(evaluationId));

      if (updErr) {
        return NextResponse.json(
          { success: false, error: `Failed to update forward evaluation row #${evaluationId}: ${updErr.message}` },
          { status: 500 }
        );
      }

      // 3. Symmetrically update reverse evaluation row(s) if present
      const { data: reverseRows, error: revFetchErr } = await supabaseAdmin
        .from('athlete_linking_evaluations')
        .select('evaluation_id, status, target_athlete_id, evidence_breakdown')
        .eq('source_federation_id', evalRow.target_federation_id)
        .eq('source_athlete_id', targetId)
        .eq('target_federation_id', evalRow.source_federation_id);

      if (revFetchErr) {
        return NextResponse.json(
          { success: false, error: `Failed to query reverse evaluation rows: ${revFetchErr.message}` },
          { status: 500 }
        );
      }

      for (const revRow of reverseRows || []) {
        const revEb = revRow.evidence_breakdown || {};
        const revExisting = Array.isArray(revEb.rejected_candidate_ids)
          ? revEb.rejected_candidate_ids.map((id: any) => Number(id)).filter(Boolean)
          : [];
        const revRejectedSet = new Set<number>(revExisting);
        revRejectedSet.add(sourceId);

        const matchesRejectedPair =
          revRow.target_athlete_id !== null &&
          revRow.target_athlete_id !== undefined &&
          Number(revRow.target_athlete_id) === sourceId;

        const nextRevEb: Record<string, any> = {
          ...revEb,
          rejected_candidate_ids: Array.from(revRejectedSet)
        };
        const revUpdate: Record<string, any> = {
          evidence_breakdown: nextRevEb
        };

        if (matchesRejectedPair && revRow.status === 'REVIEW_NEEDED') {
          revUpdate.status = 'VETTED_ISOLATED';
          revUpdate.evaluated_at = nowIso;
          nextRevEb.admin_resolution = {
            action: 'REJECT_BLACKLIST',
            rejected_candidate_id: sourceId,
            resolved_by: user.email || user.id,
            resolved_at: nowIso
          };
        }

        const { error: revUpdErr } = await supabaseAdmin
          .from('athlete_linking_evaluations')
          .update(revUpdate)
          .eq('evaluation_id', revRow.evaluation_id);

        if (revUpdErr) {
          return NextResponse.json(
            { success: false, error: `Failed to update reverse evaluation row #${revRow.evaluation_id}: ${revUpdErr.message}` },
            { status: 500 }
          );
        }
      }

      return NextResponse.json({
        success: true,
        evaluationId: Number(evaluationId),
        newStatus: 'VETTED_ISOLATED',
        message: `Pairing ${sCode} #${sourceId} ↔ ${tCode} #${targetId} recorded in rejected_athlete_aliases and task marked VETTED_ISOLATED.`
      });
    }

    if (action === 'DISMISS_ISOLATED') {
      const { error: updErr } = await supabaseAdmin
        .from('athlete_linking_evaluations')
        .update({
          status: 'VETTED_ISOLATED',
          is_blacklisted: false,
          reviewer_notes: resolvedNotes || null,
          evaluated_at: nowIso,
          evidence_breakdown: {
            ...currentEb,
            admin_resolution: {
              action: 'DISMISS_ISOLATED',
              resolved_by: user.email || user.id,
              resolved_at: nowIso
            }
          }
        })
        .eq('evaluation_id', Number(evaluationId));

      if (updErr) {
        return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        evaluationId: Number(evaluationId),
        newStatus: 'VETTED_ISOLATED',
        message: `Task #${evaluationId} dismissed as VETTED_ISOLATED without blacklisting.`
      });
    }

    if (action === 'REOPEN_REVIEW') {
      const { error: updErr } = await supabaseAdmin
        .from('athlete_linking_evaluations')
        .update({
          status: 'REVIEW_NEEDED',
          is_blacklisted: false,
          reviewer_notes: resolvedNotes || null
        })
        .eq('evaluation_id', Number(evaluationId));

      if (updErr) {
        return NextResponse.json({ success: false, error: updErr.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        evaluationId: Number(evaluationId),
        newStatus: 'REVIEW_NEEDED',
        message: `Task #${evaluationId} restored to REVIEW_NEEDED.`
      });
    }

    return NextResponse.json({ success: false, error: 'Unhandled action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to execute review action' },
      { status: 500 }
    );
  }
}

