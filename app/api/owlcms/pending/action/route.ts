import { revalidatePath } from 'next/cache';
import { adminReview, fail, getReview, previewReview, stale } from '@/lib/owlcms/reviewServer';
import { approveSeparate, publishSeparate } from '@/lib/owlcms/separateMeet';
import { calculateSha256 } from '@/lib/owlcms/reviewUtils';
import { buildApplyMutations } from '@/lib/owlcms/reviewDiff';

export const maxDuration = 60;

function checkRpc(error: { message: string } | null) {
  if (!error) return;
  const code = error.message.split(':')[0];
  if (code === 'STALE_PREVIEW' || code === 'FILE_HASH_MISMATCH') stale();
  if (code === 'NO_APPLICABLE_CHANGES') fail(422, code, 'No changes to apply. Reject the request to close it without changing results.');
  if (code === 'EXACT_DUPLICATE_NEW_MEET_FORBIDDEN') fail(409, code, 'An exact duplicate cannot create a new competition.');
  if (code === 'ROLLBACK_NOT_LATEST') fail(409, code, 'Undo newer revisions first.');
  if (code.startsWith('REQUEST_NOT_')) fail(409, code, 'This request changed. Refresh the queue.');
  throw error;
}

export function POST(req: Request) {
  return adminReview(async (db, actor) => {
    const body = await req.json();
    const { action, requestId, idempotencyKey, expectedParentVersion, expectedFileHash, previewDigest } = body;
    const row = await getReview(db, requestId);
    const args = { p_request_id: requestId, p_actor: actor };
    const notes = typeof body.decisionNotes === 'string' ? body.decisionNotes.trim() : '';
    const bucket = db.storage.from('owlcms-archives');
    const source = row.quarantine_storage_path;
    const refresh = () => {
      revalidatePath('/meet/owlcms/' + row.parent_meet_id);
      if (row.created_meet_id) revalidatePath('/meet/owlcms/' + row.created_meet_id);
      revalidatePath('/archive');
    };

    async function archiveApproval(approval: Record<string, any>, repair = false) {
      const created = approval.created_meet_id;
      const path = created ? 'meets/' + created + '/' + row.file_name :
        'meets/' + row.parent_meet_id + '/revisions/v' + approval.new_version + '_' + row.file_name;
      try {
        const copied = await bucket.copy(source, path);
        if (copied.error) {
          // A previous attempt may have copied successfully but failed to record the path.
          const existing = await bucket.download(path);
          if (existing.error || !row.proposed_storage_hash ||
              calculateSha256(Buffer.from(await existing.data.arrayBuffer())) !== row.proposed_storage_hash) throw copied.error;
        }
        if (created) await publishSeparate(db, { ...row, created_meet_id: created }, path);
        const saved = repair
          ? await db.rpc('mark_owlcms_review_storage_repaired', { ...args, p_archive_path: path })
          : await db.from('owlcms_review_requests').update({ archive_storage_path: path, quarantine_storage_path: null })
            .eq('request_id', requestId).eq('status', 'approved').select('request_id').single();
        if (saved.error) throw saved.error;
      } catch {
        return { ...approval, storageSyncPending: true };
      }
      const cleanup = await bucket.remove([source]).catch(() => ({ error: true }));
      if (cleanup.error) console.warn('Review archive saved but quarantine cleanup failed', requestId);
      refresh();
      return { ...approval, storageSyncPending: false };
    }

    if (action === 'repair_storage') {
      if (row.status !== 'approved' || row.archive_storage_path || !source || !row.last_apply_result)
        fail(409, 'REPAIR_UNAVAILABLE', 'Refresh the request to check its archive status.');
      return archiveApproval(row.last_apply_result, true);
    }
    if (action === 'accept_upload' && row.request_kind === 'exact_duplicate')
      fail(409, 'EXACT_DUPLICATE_NEW_MEET_FORBIDDEN', 'An exact duplicate cannot create a new competition.');
    if (action === 'rollback') {
      if (!notes) fail(400, 'REASON_REQUIRED', 'Explain why this revision needs to be undone.');
      const result = await db.rpc('rollback_owlcms_review_request', { ...args, p_reason: notes });
      checkRpc(result.error);
      refresh();
      return result.data;
    }
    if (action === 'reject_delete' || action === 'reject_keep') {
      if (row.status !== 'pending') fail(409, 'REQUEST_NOT_PENDING', 'Request already resolved.');
      const archive = action === 'reject_keep' ? 'rejected/' + row.proposed_payload_hash + '.json.gz' : null;
      const result = await db.rpc('reject_owlcms_review_request', {
        ...args, p_decision_notes: notes || null, p_archive_path: archive
      });
      checkRpc(result.error);
      try {
        if (archive && (await bucket.copy(source, archive)).error) return { ...result.data, storageSyncPending: true };
        const removed = await bucket.remove([source]);
        return { ...result.data, storageSyncPending: Boolean(removed.error) };
      } catch { return { ...result.data, storageSyncPending: true }; }
    }
    if (!['accept_enrich', 'accept_upload'].includes(action) || typeof idempotencyKey !== 'string' || !idempotencyKey.trim())
      fail(400, 'INVALID_ACTION', 'An approval key and valid action are required.');
    if (row.status === 'approved' && row.idempotency_key === idempotencyKey)
      return { ...row.last_apply_result, idempotent_replay: true, storageSyncPending: !row.archive_storage_path };

    const preview = await previewReview(db, row);
    if (preview.parentMeetId !== body.parentMeetId || preview.parentVersion !== expectedParentVersion ||
        preview.fileHash !== expectedFileHash || preview.previewDigest !== previewDigest) stale();

    if (action === 'accept_upload') {
      const result = await approveSeparate(db, row, actor, idempotencyKey, expectedParentVersion, notes);
      checkRpc(result.error);
      if (result.data.idempotent_replay) return result.data;
      return archiveApproval(result.data);
    }

    const options = body.options ?? {};
    const resolutions = body.resolutions ?? {};
    for (const key of ['applyMetadataBackfills','applyResultCorrections','applyAddedAthletes']) {
      if (options[key] !== undefined && typeof options[key] !== 'boolean')
        fail(400, 'INVALID_OPTIONS', 'Invalid approval options.');
    }
    const unresolvedKeys = preview.ambiguousMatches.filter(item => {
      const choice = resolutions[item.proposedKey];
      return choice?.mode !== 'skip' && !(choice?.mode === 'map_result' && options.applyResultCorrections !== false &&
        item.candidateResults.some((candidate: { resultId: number }) => candidate.resultId === choice.resultId));
    }).map(item => item.proposedKey);
    if (unresolvedKeys.length) fail(422, 'UNRESOLVED_AMBIGUITIES', 'Choose a listed result or skip each match.', { unresolvedKeys });
    if (options.applyAddedAthletes) {
      for (const item of preview.addedAthletes) {
        const choice = resolutions[item.proposedKey];
        if (choice?.mode === 'skip') continue;
        if (choice?.mode !== 'map_lifter' || !Number.isSafeInteger(choice.lifterId) || choice.lifterId < 1)
          fail(422, 'INVALID_LIFTER', 'Select an existing athlete or skip each addition.');
        const lifter = await db.from('owlcms_lifters').select('lifter_id').eq('lifter_id', choice.lifterId).maybeSingle();
        if (lifter.error) throw lifter.error;
        if (!lifter.data) fail(422, 'INVALID_LIFTER', 'Athlete profile not found for ' + item.athleteName);
      }
    }
    const mutations = buildApplyMutations(preview, options, resolutions);
    const ids = mutations.result_updates.map(r => r.result_id);
    if (new Set(ids).size !== ids.length) fail(422, 'REPEATED_RESULT', 'Multiple changes target the same result. Check the selected matches.');
    const result = await db.rpc('apply_owlcms_review_request', {
      ...args, p_expected_parent_version: expectedParentVersion, p_expected_file_hash: expectedFileHash,
      p_preview_digest: previewDigest, p_idempotency_key: idempotencyKey, p_decision_notes: notes || null,
      p_diff_summary: preview.summary, p_mutations: mutations
    });
    checkRpc(result.error);
    if (result.data.idempotent_replay) return result.data;
    refresh();
    return archiveApproval(result.data);
  });
}
