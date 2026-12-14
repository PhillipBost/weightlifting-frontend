import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import zlib from 'zlib';
import {
  buildOwlcmsCategoryMap,
  resolveOwlcmsAthleteCategory,
} from '@/lib/owlcms/categoryResolver';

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

function normalizeDate(rawDate: any): string | null {
  if (!rawDate) return null;
  if (Array.isArray(rawDate) && rawDate.length >= 3) {
    return `${rawDate[0]}-${String(rawDate[1]).padStart(2, '0')}-${String(rawDate[2]).padStart(2, '0')}`;
  }
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) return `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`;
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const serverSupabase = await createServerClient();
    const { data: { user }, error: userError } = await serverSupabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return NextResponse.json({ success: false, error: 'Admin required' }, { status: 403 });

    const statusFilter = (req.nextUrl.searchParams.get('status') || 'PENDING').toUpperCase();

    const [{ data: qFiles }, { data: hFiles }, { data: rFiles }] = await Promise.all([
      supabaseAdmin.storage
        .from('owlcms-archives')
        .list('quarantine', { limit: 50, sortBy: { column: 'created_at', order: 'desc' } }),
      supabaseAdmin.storage
        .from('owlcms-archives')
        .list('history', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } }),
      supabaseAdmin.storage
        .from('owlcms-archives')
        .list('rejected', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })
    ]);

    const validQuarantine = (qFiles || []).filter((f) => f.name.endsWith('.json.gz') || f.name.endsWith('.json'));
    const validHistory = (hFiles || []).filter((f) => f.name.endsWith('.json'));
    const validRejected = (rFiles || []).filter((f) => f.name.endsWith('.json.gz') || f.name.endsWith('.json'));

    const parseJsonBuffer = (fileName: string, buffer: Buffer) => {
      const decompressed = fileName.endsWith('.gz') ? zlib.gunzipSync(buffer).toString('utf-8') : buffer.toString('utf-8');
      return JSON.parse(decompressed);
    };

    const buildMeetPreview = async (
      fileName: string,
      storagePath: string,
      buffer: Buffer,
      createdAt: string,
      sizeBytes?: number
    ) => {
      const json = parseJsonBuffer(fileName, buffer);
      const comp = json.competition || {};
      const meetName = (comp.competitionName || comp.name || json.competitionName || fileName).trim();
      const startDate = normalizeDate(comp.competitionDate || comp.localizedCompetitionDate || json.startDate);
      const endDate = normalizeDate(comp.competitionEndDate || comp.competitionDate || json.endDate);
      const city = comp.competitionCity || json.city || null;
      const venue = comp.competitionSite || json.venue || null;
      const country = comp.country || json.country || null;
      const formatVersion = (json.formatVersion || json.version || '1.0').toString();

      const athletes = Array.isArray(json.athletes)
        ? json.athletes
        : (Array.isArray(json.competitors) ? json.competitors : []);
      const categoryMap = buildOwlcmsCategoryMap(json);

      const parts = fileName.split('_');
      let parentMeetId: number | null = null;
      let fileHash: string | null = null;
      if (parts.length >= 3 && !isNaN(Number(parts[0]))) {
        parentMeetId = Number(parts[0]);
        fileHash = parts[1];
      }

      let parentMeet = null;
      if (parentMeetId) {
        const { data: pData } = await supabaseAdmin
          .from('owlcms_meets')
          .select('meet_id, meet_name, start_date, format_version, created_at')
          .eq('meet_id', parentMeetId)
          .maybeSingle();
        parentMeet = pData;
      }

      return {
        storage_file_name: fileName,
        storage_path: storagePath,
        storage_bytes: sizeBytes || buffer.byteLength,
        raw_payload_hash: fileHash,
        created_at: createdAt,
        meet_name: meetName,
        start_date: startDate,
        end_date: endDate,
        city,
        venue,
        country,
        format_version: formatVersion,
        athlete_count: athletes.length,
        parent_meet_id: parentMeetId,
        parent_meet: parentMeet,
        athletes_preview: athletes.slice(0, 50).map((a: any) => ({
          name: `${a.firstName || ''} ${a.lastName || ''}`.trim() || 'Unknown Athlete',
          gender: a.gender || null,
          category: resolveOwlcmsAthleteCategory(a, categoryMap, '') || null,
          birthYear: a.isoBirthDate ? a.isoBirthDate.split('-')[0] : (a.yearOfBirth || a.birthYear || null)
        }))
      };
    };

    const historyManifests = (
      await Promise.all(
        validHistory.map(async (file) => {
          try {
            const { data: blob } = await supabaseAdmin.storage
              .from('owlcms-archives')
              .download(`history/${file.name}`);
            if (!blob) return null;
            const manifest = JSON.parse(await blob.text());
            return { ...manifest, history_file_name: file.name };
          } catch {
            return null;
          }
        })
      )
    ).filter((m): m is any => Boolean(m));

    const manifestArchivePaths = new Set(historyManifests.map((m) => m.archive_path).filter(Boolean));
    const legacyRejectedFiles = validRejected.filter((f) => !manifestArchivePaths.has(`rejected/${f.name}`));

    const counts = {
      pending: validQuarantine.length,
      approved: historyManifests.filter((m) => m.status === 'APPROVED').length,
      rejected: historyManifests.filter((m) => m.status === 'REJECTED').length + legacyRejectedFiles.length,
      all: validQuarantine.length + historyManifests.length + legacyRejectedFiles.length,
    };

    const pendingMeets = (statusFilter === 'PENDING' || statusFilter === 'ALL')
      ? (
          await Promise.all(
            validQuarantine.map(async (file) => {
              try {
                const filePath = `quarantine/${file.name}`;
                const { data: blob, error: downloadError } = await supabaseAdmin.storage
                  .from('owlcms-archives')
                  .download(filePath);
                if (downloadError || !blob) return null;
                const buffer = Buffer.from(await blob.arrayBuffer());
                const base = await buildMeetPreview(
                  file.name,
                  filePath,
                  buffer,
                  file.created_at || new Date().toISOString(),
                  file.metadata?.size
                );
                return { ...base, status: 'PENDING' as const, can_revert: false };
              } catch {
                return null;
              }
            })
          )
        ).filter((m) => m !== null)
      : [];

    const historyMeets = (statusFilter === 'APPROVED' || statusFilter === 'REJECTED' || statusFilter === 'ALL')
      ? historyManifests
          .filter((m) => statusFilter === 'ALL' || m.status === statusFilter)
          .map((m) => ({
            storage_file_name: m.original_file_name,
            storage_path: m.archive_path,
            storage_bytes: m.storage_bytes || 0,
            raw_payload_hash: m.file_hash || null,
            created_at: m.resolved_at || new Date().toISOString(),
            meet_name: m.meet_name || m.original_file_name,
            start_date: m.start_date || null,
            end_date: m.end_date || null,
            city: m.city || null,
            country: m.country || null,
            format_version: m.format_version || '1.0',
            athlete_count: m.athlete_count || 0,
            parent_meet_id: m.parent_meet_id || null,
            parent_meet: null,
            athletes_preview: Array.isArray(m.athletes_preview) ? m.athletes_preview : [],
            status: m.status as 'APPROVED' | 'REJECTED',
            resolution_action: m.action,
            resolved_at: m.resolved_at,
            resolved_by: m.resolved_by,
            resolved_meet_id: m.meet_id || null,
            history_file_name: m.history_file_name,
            can_revert: Boolean(m.archive_path),
          }))
      : [];

    const legacyRejectedMeets = (statusFilter === 'REJECTED' || statusFilter === 'ALL')
      ? (
          await Promise.all(
            legacyRejectedFiles.map(async (file) => {
              try {
                const filePath = `rejected/${file.name}`;
                const { data: blob } = await supabaseAdmin.storage
                  .from('owlcms-archives')
                  .download(filePath);
                if (!blob) return null;
                const buffer = Buffer.from(await blob.arrayBuffer());
                const base = await buildMeetPreview(
                  file.name,
                  filePath,
                  buffer,
                  file.created_at || new Date().toISOString(),
                  file.metadata?.size
                );
                return {
                  ...base,
                  status: 'REJECTED' as const,
                  resolution_action: 'reject_keep',
                  resolved_at: file.created_at || null,
                  can_revert: true,
                };
              } catch {
                return null;
              }
            })
          )
        ).filter((m) => m !== null)
      : [];

    const meets = [...pendingMeets, ...historyMeets, ...legacyRejectedMeets].sort(
      (a: any, b: any) => new Date(b.resolved_at || b.created_at).getTime() - new Date(a.resolved_at || a.created_at).getTime()
    );

    return NextResponse.json({ success: true, counts, meets });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
