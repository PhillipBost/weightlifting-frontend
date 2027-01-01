import { publicationFields } from './municipality';
import type { SupabaseClient } from '@supabase/supabase-js';
import { importResults, triggerPipeline } from './importResults';
import { fail, getReview, readProposal } from './reviewServer';
import { normalizeDate } from './reviewUtils';
import { validateCompetitionResults } from './validateCompetitionResults';

type Review = Awaited<ReturnType<typeof getReview>>;

// The RPC records a new meet ID. Never accept that ID from the browser.
export async function approveSeparate(db: SupabaseClient, row: Review, actor: string, key: string,
  version: number, notes: string) {
  const payload = await readProposal(db, row);
  const athletes = payload.athletes ?? payload.competitors;
  if (!Array.isArray(athletes) || !validateCompetitionResults(athletes).has_results)
    fail(422, 'NO_LIFTING_RESULTS', 'Cannot publish a competition without recorded lifts.');
  const comp = payload.competition || {};
  const start = normalizeDate(comp.competitionDate || comp.localizedCompetitionDate || payload.startDate);
  let federation = null;
  if (comp.federation) {
    const matches = await db.rpc('search_federations', { query_text: String(comp.federation).trim(), as_of_date: start });
    if (matches.error) throw matches.error;
    if (matches.data?.[0]?.match_rank >= 80) federation = matches.data[0].id;
  }
  const { fields } = publicationFields(payload, row.uploader_selections ?? null);
  const marker = 'Separate meet review ' + row.request_id;
  const staged = await db.from('owlcms_meets').insert({
    meet_name: (comp.competitionName || comp.name || payload.competitionName || 'owlcms Competition').trim(),
    start_date: start, end_date: normalizeDate(comp.competitionEndDate || comp.competitionDate || payload.endDate),
    ...fields,
    organizer: comp.competitionOrganizer || comp.federation || payload.organizer || null,
    federation_id: federation, format_version: String(payload.formatVersion || payload.version || '1.0'),
    source_file_name: row.file_name, uploaded_by: row.uploaded_by, submitter_name: row.submitter_name,
    submission_source: row.submission_source, uploader_email: row.submitter_email, uploader_ip: row.uploader_ip,
    raw_payload: payload, raw_payload_hash: row.proposed_payload_hash, status: 'pending_review', revision_notes: marker
  }).select('meet_id').single();
  if (staged.error) throw staged.error;
  const id = staged.data.meet_id;
  const discard = async () => {
    const discarded = await db.from('owlcms_meets').delete().eq('meet_id', id)
      .eq('status', 'pending_review').eq('revision_notes', marker);
    if (discarded.error) throw discarded.error;
  };
  try {
    await importResults(db, payload, id, federation, fields.organizer_federation_id);
  } catch (error) {
    await discard();
    throw error;
  }
  const result = await db.rpc('approve_owlcms_review_as_separate_meet', {
    p_request_id: row.request_id, p_expected_parent_version: version, p_expected_file_hash: row.proposed_payload_hash,
    p_idempotency_key: key, p_actor: actor, p_created_meet_id: id, p_decision_notes: notes || null, p_archive_path: null
  });
  // A transport failure can happen after commit. Only discard a known losing staging row.
  if (result.error) {
    const current = await getReview(db, row.request_id);
    if (current.created_meet_id === id && current.status === 'approved')
      return { data: current.last_apply_result, error: null };
    if (result.error.code === 'P0001' || current.status !== 'pending') await discard();
  } else if (result.data.created_meet_id !== id) {
    await discard();
  }
  return result;
}

export async function publishSeparate(db: SupabaseClient, row: Review, path: string) {
  const result = await db.from('owlcms_meets').update({
    status: 'published', raw_storage_path: path, raw_storage_bytes: row.proposed_storage_bytes,
    raw_storage_hash: row.proposed_storage_hash
  }).eq('meet_id', row.created_meet_id).eq('status', 'pending_review')
    .eq('raw_payload_hash', row.proposed_payload_hash).select('meet_id').maybeSingle();
  if (result.error) throw result.error;
  if (result.data) triggerPipeline(result.data.meet_id);
  else {
    const published = await db.from('owlcms_meets').select('meet_id').eq('meet_id', row.created_meet_id)
      .eq('status', 'published').eq('raw_storage_path', path).single();
    if (published.error) throw published.error;
  }
}
