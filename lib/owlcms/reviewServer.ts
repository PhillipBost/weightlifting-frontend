import { createClient } from '@/lib/supabase/server';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { calculateSha256, getSupabaseAdmin } from './reviewUtils';
import { buildReviewPreview, RESULT_DIFF_FIELDS } from './reviewDiff';

type DB = ReturnType<typeof getSupabaseAdmin>;

export function fail(status: number, code: string, error: string, details = {}): never {
  throw Response.json({ success: false, code, error, ...details }, { status });
}

export async function adminReview(run: (db: DB, actor: string) => Promise<unknown>) {
  let isAdminAuthorized = false;
  try {
    const { data: { user }, error } = await (await createClient()).auth.getUser();
    if (!user || error) fail(401, 'UNAUTHORIZED', 'Sign in to review requests.');
    const db = getSupabaseAdmin();
    const profile = await db.from('profiles').select('role').eq('id', user.id).single();
    if (profile.data?.role !== 'admin') fail(403, 'FORBIDDEN', 'Administrator access required.');
    isAdminAuthorized = true;
    return Response.json(await run(db, user.id), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error('Review operation failed', error);
    if (isAdminAuthorized && error && typeof error === 'object') {
      const errObj = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
      const code = typeof errObj.code === 'string' ? errObj.code : undefined;
      const message = typeof errObj.message === 'string' ? errObj.message : 'Unexpected review service error.';
      const hint = typeof errObj.hint === 'string' ? errObj.hint : undefined;
      const diagnostic = [code ? `[${code}]` : null, message, hint ? `(${hint})` : null]
        .filter(Boolean)
        .join(' ');
      return Response.json(
        { success: false, code: code || 'REVIEW_SERVICE_ERROR', error: diagnostic },
        { status: 500 }
      );
    }
    return Response.json({ success: false, error: 'Review service unavailable. Please retry.' }, { status: 503 });
  }
}

export async function getReview(db: DB, id: string) {
  if (!id || typeof id !== 'string') fail(400, 'INVALID_REQUEST', 'Select a request.');
  const { data, error } = await db.from('owlcms_review_requests').select('*').eq('request_id', id).maybeSingle();
  if (error) throw error;
  if (!data) fail(404, 'REQUEST_NOT_FOUND', 'Review request not found.');
  return data;
}

export function stale(): never {
  fail(409, 'STALE_PREVIEW', 'The file or competition changed. Refresh the comparison before approving.');
}

export async function previewReview(db: DB, row: Awaited<ReturnType<typeof getReview>>) {
  if (row.status !== 'pending') fail(409, 'REQUEST_NOT_PENDING', 'This request is no longer pending.');
  const payload = await readProposal(db, row);
  return buildComparison(db, row, payload);
}

export async function readProposal(db: DB, row: Awaited<ReturnType<typeof getReview>>) {
  const file = await db.storage.from('owlcms-archives').download(row.quarantine_storage_path);
  if (file.error) throw file.error;
  const compressed = Buffer.from(await file.data.arrayBuffer());
  if (row.proposed_storage_hash && calculateSha256(compressed) !== row.proposed_storage_hash) stale();
  const raw = await promisify(gunzip)(compressed);
  if (calculateSha256(raw) !== row.proposed_payload_hash) stale();
  return JSON.parse(raw.toString('utf8'));
}

async function buildComparison(db: DB, row: Awaited<ReturnType<typeof getReview>>, payload: object) {
  const parent = await db.from('owlcms_meets').select('meet_id,revision_version').eq('meet_id', row.parent_meet_id).single();
  if (parent.error) throw parent.error;
  const results = [];
  for (let offset = 0; ; ) {
    const page = await db.from('owlcms_meet_results')
      .select(['result_id', 'lifter_id', 'raw_payload', ...RESULT_DIFF_FIELDS].join(','), { count: 'exact' })
      .eq('meet_id', row.parent_meet_id).order('result_id').range(offset, offset + 499)
      .overrideTypes<Array<Record<string, unknown> & { lifter_id: number }>, { merge: false }>();
    if (page.error) throw page.error;
    results.push(...page.data);
    offset += page.data.length;
    if (offset === page.count) break;
    if (!page.data.length) stale();
  }
  const lifters = [];
  const ids = [...new Set(results.map(r => r.lifter_id).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const page = await db.from('owlcms_lifters')
      .select('lifter_id,athlete_name,gender,exact_birth_date,birth_year,membership_number,club_name,country_code')
      .in('lifter_id', ids.slice(i, i + 100));
    if (page.error) throw page.error;
    lifters.push(...page.data);
  }
  const preview = buildReviewPreview({
    requestId: row.request_id, requestKind: row.request_kind, parentMeet: parent.data,
    existingResults: results, existingLifters: lifters, proposedPayload: payload,
    fileName: row.file_name, fileHash: row.proposed_payload_hash
  });
  const keys = [...preview.addedAthletes, ...preview.ambiguousMatches].map(x => x.proposedKey);
  if (new Set(keys).size !== keys.length) fail(422, 'DUPLICATE_KEYS', 'The export repeats athlete identifiers. Request a corrected export.');
  return preview;
}

export async function pendingCount(db: DB) {
  const { count, error } = await db.from('owlcms_review_requests')
    .select('request_id', { count: 'exact', head: true }).eq('status', 'pending');
  if (error) throw error;
  return count;
}
