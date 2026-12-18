import { adminReview, fail, pendingCount } from '@/lib/owlcms/reviewServer';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return adminReview(async db => {
    const params = new URL(req.url).searchParams;
    const name = params.get('athlete')?.trim();
    if (name && name.length >= 2) {
      const profiles = await db.from('owlcms_lifters').select('lifter_id,athlete_name,birth_year,club_name')
        .ilike('athlete_name', '%' + name.replace(/[\\%_]/g, '\\$&') + '%').order('athlete_name').limit(25);
      if (profiles.error) throw profiles.error;
      return { athletes: profiles.data };
    }
    const status = (params.get('status') || 'pending').toLowerCase();
    const page = Number(params.get('page') || 0);
    if (!['pending','approved','rejected','rolled_back','all'].includes(status) || !Number.isSafeInteger(page) || page < 0)
      fail(400, 'INVALID_FILTER', 'Invalid review filter.');
    let query = db.from('owlcms_review_requests').select(
      'requestId:request_id,requestKind:request_kind,submitterName:submitter_name,submitterEmail:submitter_email,explanation,parentMeetId:parent_meet_id,createdAt:created_at,fileName:file_name,status,decisionNotes:decision_notes,appliedVersion:applied_meet_version,archivePath:archive_storage_path,createdMeetId:created_meet_id,parent:owlcms_meets!parent_meet_id(meet_name,start_date,revision_version)',
      { count: 'exact' });
    if (status !== 'all') query = query.eq('status', status);
    const { data, count, error } = await query.order('created_at', { ascending: false })
      .order('request_id').range(page * 25, page * 25 + 24);
    if (error) throw error;
    return { success: true, requests: data, count, pendingCount: await pendingCount(db) };
  });
}
