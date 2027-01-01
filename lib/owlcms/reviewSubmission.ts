import type { SupabaseClient } from '@supabase/supabase-js';
import type { UploaderSelections } from '../../types/federation';

type Submission = {
  uploaderSelections: UploaderSelections | null;
  meetName: string; startDate: string | null; rawPayloadHash: string;
  rawStorageHash: string; compressedBuffer: Buffer; sanitizedFileName: string;
  dryRun: boolean; batchMode: boolean; validation: unknown;
  submitterName: string | null; submitterEmail: string | null;
  submissionSource: string; clientIp: string; userId: string | null;
  request: { parentMeetId: number; explanation: string; fileName: string } | null;
};

export async function checkCollision(db: SupabaseClient, input: Submission) {
  const { rawPayloadHash: hash, request, dryRun, validation, submitterName, submitterEmail } = input;
  const fail = (status: number, code: string, error: string) => ({ status, body: { success: false, code, error } });
  const unavailable = fail(503, 'REVIEW_UNAVAILABLE', 'Could not verify review status. Please retry.');
  const bucket = db.storage.from('owlcms-archives');
  const lookup = () => db.from('owlcms_meets')
    .select('meet_id,meet_name,start_date,revision_version,raw_payload_hash')
    .eq('status', 'published').order('meet_id', { ascending: false }).limit(1);
  let match = await lookup().eq('raw_payload_hash', hash).maybeSingle();
  if (match.error) return unavailable;
  // A rejected request can be blocklisted even while its storage copy is pending.
  const [rejected, blocked] = await Promise.all([
    bucket.list('rejected', { search: hash }),
    db.from('owlcms_review_requests').select('request_id').eq('status', 'rejected')
      .eq('proposed_payload_hash', hash).like('archive_storage_path', 'rejected/%').limit(1)
  ]);
  if (rejected.error || blocked.error) return unavailable;
  if (rejected.data.length || blocked.data.length) return { status: 409, body: {
    success: false, collisionType: 'rejected_hash', error: 'This export was previously rejected and blocklisted.'
  }};
  if (!match.data) {
    if (input.startDate && input.meetName) {
      match = await lookup().ilike('meet_name', input.meetName.replace(/[\\%_]/g, '\\$&'))
        .eq('start_date', input.startDate).maybeSingle();
      if (match.error) return unavailable;
    }
  }
  const parent = match.data;
  if (!parent) return request ? fail(409, 'NO_COLLISION', 'Run the file check again. The competition match changed.') : null;

  const { meet_id, meet_name, start_date } = parent;
  const exact = parent.raw_payload_hash === hash;
  const collisionType = exact ? 'exact_duplicate' : 'revision';
  const pending = () => db.from('owlcms_review_requests').select('request_id')
    .eq('parent_meet_id', meet_id).eq('proposed_payload_hash', hash).eq('status', 'pending').maybeSingle();
  const current = await pending();
  if (current.error) return unavailable;
  if (!request) {
    const success = dryRun || (exact && input.batchMode);
    return { status: success ? 200 : 409, body: {
      success, dryRun, validation, collisionType, existingMeet: { meet_id, meet_name, start_date },
      pendingReview: Boolean(current.data), meet_id, meet_name, start_date,
      isExactDuplicate: exact, skipped: exact, isRevision: !exact,
      ...(!success && { error: exact ? 'This file was already imported.' : 'This name and start date match an existing competition.' })
    }};
  }

  const explanation = typeof request.explanation === 'string' ? request.explanation.trim() : '';
  if (request.parentMeetId !== meet_id || !request.fileName?.trim() || !submitterName || submitterName.length < 2 ||
      !submitterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail) || explanation.length < 10) {
    return fail(400, 'INVALID_REQUEST', 'Check the matching meet, file, name, email and explanation (at least 10 characters).');
  }
  const duplicate = (existingRequestId: string) => ({ status: 409, body: {
    success: false, code: 'DUPLICATE_PENDING_REQUEST', existingRequestId, error: 'Review already pending.'
  }});
  if (current.data) return duplicate(current.data.request_id);

  const path = 'quarantine/' + meet_id + '_' + hash + '_' + input.sanitizedFileName;
  const storageFailure = fail(503, 'STORAGE_UPLOAD_FAILED', 'Could not store the file. No request was created.');
  try {
    const { error } = await bucket.upload(path, input.compressedBuffer, { contentType: 'application/gzip', upsert: true });
    if (error) return storageFailure;
  } catch { return storageFailure; }

  const { data, error } = await db.rpc('submit_owlcms_review_request', {
    p_parent_meet_id: meet_id, p_file_name: input.sanitizedFileName, p_quarantine_storage_path: path,
    p_proposed_payload_hash: hash, p_proposed_storage_hash: input.rawStorageHash,
    p_proposed_storage_bytes: input.compressedBuffer.length, p_submitter_name: submitterName,
    p_submitter_email: submitterEmail, p_explanation: explanation, p_submission_source: input.submissionSource,
    p_uploader_ip: input.clientIp, p_uploaded_by: input.userId,
    p_uploader_selections: input.uploaderSelections ?? null
  });
  if (error?.code === '23505') {
    const other = await pending();
    return duplicate(other.data?.request_id);
  }
  if (error || !data?.request_id) return fail(503, 'REQUEST_FAILED', 'Could not register the review. Please retry.');
  return { status: 201, body: { success: true, pendingReview: true, requestId: data.request_id }};
}
