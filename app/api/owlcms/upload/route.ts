import { validateCompetitionResults } from '@/lib/owlcms/validateCompetitionResults';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { calculateSha256, compressPayload, getSupabaseAdmin, normalizeDate } from '@/lib/owlcms/reviewUtils';
import { checkCollision } from '@/lib/owlcms/reviewSubmission';
import { importResults, triggerPipeline } from '@/lib/owlcms/importResults';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-Submitter-Name, X-Submitter-Email, X-Dry-Run, X-File-Name, X-Batch-Mode',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

function jsonResponse(data: any, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  for (const [key, val] of Object.entries(corsHeaders)) {
    headers.set(key, val);
  }
  return NextResponse.json(data, { ...init, headers });
}

export async function POST(req: NextRequest) {
  const overallStartTime = performance.now();
  const supabaseAdmin = getSupabaseAdmin();

  try {
    // 1. Attribution Check (API Key, Supabase Session, or Anonymous-with-attribution)
    const apiKeyHeader = req.headers.get('x-api-key') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    const configuredApiKey = process.env.OWLCMS_API_KEY;

    // `user` is the authenticated account backing the `uploaded_by` uuid column.
    // It is null for API-key and anonymous uploads — attribution identity is
    // captured separately via submitter_name / submitter_email / submission_source.
    let user: { id: string | null; email: string | null } = { id: null, email: null };
    let submissionSource: 'api' | 'site' = 'site';

    if (configuredApiKey && apiKeyHeader && apiKeyHeader === configuredApiKey) {
      // External integration path — attribution comes from the wrapper's submitter fields.
      submissionSource = 'api';
    } else {
      const serverSupabase = await createServerClient();
      const { data: authData, error: userError } = await serverSupabase.auth.getUser();

      if (authData?.user && !userError) {
        user = { id: authData.user.id, email: authData.user.email || null };
      }
      // No session and no matching API key: anonymous-with-attribution path.
      // submitterName / submitterEmail are enforced after the body is parsed (below).
    }

    // 2. Parse & Validate Payload (Supports both raw OWLCMS JSON and UI wrapper)
    const body = await req.json();
    const isWrapper = body && typeof body === 'object' && 'payload' in body;

    if (body?.mode === 'request_review' && !isWrapper) {
      return jsonResponse({ success: false, error: 'A competition file payload is required.' }, { status: 400 });
    }
    const payload = isWrapper ? body.payload : body;
    const fileName = isWrapper ? body.fileName : (req.headers.get('x-file-name') || 'owlcms_export.json');
    const dryRun = Boolean(body?.dryRun || req.headers.get('x-dry-run') === 'true' || req.nextUrl.searchParams.get('dryRun') === 'true');
    const batchMode = Boolean(isWrapper ? body.batchMode : req.headers.get('x-batch-mode') === 'true');
    const requestReview = isWrapper && body.mode === 'request_review';
    if (requestReview && dryRun) {
      return jsonResponse({ success: false, error: 'Review submission is separate from a dry run.' }, { status: 400 });
    }
    let adminBypass = false;
    if (isWrapper && !requestReview && user.id && (body.parentMeetId || body.forceUpload === true)) {
      const { data } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).single();
      adminBypass = data?.role === 'admin';
    }
    const explicitParentMeetId = adminBypass ? body.parentMeetId : null;
    const explicitRevisionNotes = isWrapper ? (body.revisionNotes || body.uploaderSelections?.additional_notes || null) : null;
    const forceUpload = adminBypass && body.forceUpload === true;
    const federationId = isWrapper ? (body.federationId || null) : null;
    const submitterName = (isWrapper ? body.submitterName : null)?.toString().trim()
      || req.headers.get('x-submitter-name')?.trim()
      || null;
    const submitterEmail = (isWrapper ? body.submitterEmail : null)?.toString().trim()
      || req.headers.get('x-submitter-email')?.trim()
      || null;
    const rawUploaderSelections = isWrapper ? body.uploaderSelections : null;
    const uploaderSelections = rawUploaderSelections && typeof rawUploaderSelections === 'object' ? {
      continent_id: rawUploaderSelections.continent_id || null,
      country_id: rawUploaderSelections.country_id || null,
      organizer_id: rawUploaderSelections.organizer_id || null,
      host_country_code: rawUploaderSelections.host_country_code || null,
      competition_scope: rawUploaderSelections.competition_scope || null,
      additional_notes: typeof rawUploaderSelections.additional_notes === 'string' ? rawUploaderSelections.additional_notes.trim() || null : null,
      cleared: Array.isArray(rawUploaderSelections.cleared) ? rawUploaderSelections.cleared : []
    } : null;

    // 3. Server-side attribution enforcement: anonymous uploads (no session account)
    // must carry submitter name and contact email before any live ingestion proceeds.
    if (!user.id && !dryRun) {
      if (!submitterName) {
        return jsonResponse({ success: false, error: 'Submitter name is required for anonymous uploads.' }, { status: 400 });
      }
      if (!submitterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
        return jsonResponse({ success: false, error: 'A valid contact email is required for anonymous uploads.' }, { status: 400 });
      }
    }

    if (!payload || typeof payload !== 'object' || (!payload.competition && !payload.athletes && !payload.competitors && !payload.formatVersion && !payload.version)) {
      return jsonResponse({ success: false, error: 'Invalid or missing OWLCMS JSON payload' }, { status: 400 });
    }

    // Support both modern v2.0+ and legacy/pre-v2 OWLCMS export files
    const rawVersion = payload.formatVersion || payload.version;
    const version = rawVersion ? String(rawVersion) : '1.0';

    const comp = payload.competition || {};
    const athleteRecords = payload.athletes ?? payload.competitors ?? [];
    if (!Array.isArray(athleteRecords)) {
      return jsonResponse({ success: false, error: 'Competition athletes must be an array.' }, { status: 400 });
    }
    const athletes = athleteRecords;

    // Reject preliminary exports before collision checks, quarantine, or database writes.
    const validation = validateCompetitionResults(athletes);
    if (!validation.has_results) {
      return jsonResponse({
        success: false,
        code: 'NO_LIFTING_RESULTS',
        error: validation.rejection_reason,
        validation
      }, { status: 422 });
    }
    const teams = Array.isArray(payload.teams) ? payload.teams : [];

    const meetName = (comp.competitionName || comp.name || payload.competitionName || 'owlcms Competition').trim();
    const startDate = normalizeDate(comp.competitionDate || comp.localizedCompetitionDate || payload.startDate);
    const endDate = normalizeDate(comp.competitionEndDate || comp.competitionDate || payload.endDate);
    const city = comp.competitionCity || payload.city || null;
    const venue = comp.competitionSite || payload.venue || null;
    const country = comp.country || payload.country || null;
    const organizer = comp.competitionOrganizer || comp.federation || payload.organizer || null;

    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      '127.0.0.1';

    // Step 1 Benchmark: Gzip compression & Hash calculation
    const storageStartTime = performance.now();
    const rawPayloadString = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const rawPayloadHash = calculateSha256(rawPayloadString);
    const compressedBuffer = await compressPayload(rawPayloadString);
    const rawStorageBytes = compressedBuffer.length;
    const rawStorageHash = calculateSha256(compressedBuffer);

    let sanitizedFileName = (fileName || 'export.json').replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!sanitizedFileName.endsWith('.gz')) sanitizedFileName += '.gz';

    const parentMeetId = explicitParentMeetId;
    const revisionNotes = explicitRevisionNotes;
    const isRevision = Boolean(parentMeetId);

    if (!forceUpload && !parentMeetId) {
      const collision = await checkCollision(supabaseAdmin, {
        meetName, startDate, rawPayloadHash, rawStorageHash, compressedBuffer, sanitizedFileName,
        dryRun, batchMode, validation, submitterName, submitterEmail, submissionSource,
        clientIp, userId: user.id, request: requestReview ? body : null
      });
      if (collision) return jsonResponse(collision.body, { status: collision.status });
    }

    if (dryRun) {
      const storageDurationMs = Math.round(performance.now() - storageStartTime);
      const totalDurationMs = Math.round(performance.now() - overallStartTime);
      return jsonResponse({
        success: true,
        validation,
        dryRun: true,
        meet_name: meetName,
        start_date: startDate,
        end_date: endDate,
        city,
        venue,
        country,
        organizer,
        host_country_code: uploaderSelections?.host_country_code || null,
        organizer_federation_id: uploaderSelections?.organizer_id || null,
        competition_scope: uploaderSelections?.competition_scope || null,
        uploader_selections: uploaderSelections,
        status: parentMeetId ? 'pending_review' : 'published',
        parent_meet_id: parentMeetId || null,
        revision_notes: revisionNotes || null,
        isRevision,
        quarantined: Boolean(parentMeetId),
        athletes_found: athletes.length,
        teams_found: teams.length,
        format_version: String(version),
        uploaded_by: user.id,
        submitter_name: submitterName,
        submission_source: submissionSource,
        uploader_email: submitterEmail || user.email || null,
        uploader_ip: clientIp,
        raw_payload_bytes: Buffer.byteLength(rawPayloadString, 'utf-8'),
        compressed_bytes: rawStorageBytes,
        compression_ratio: `${((1 - rawStorageBytes / Buffer.byteLength(rawPayloadString, 'utf-8')) * 100).toFixed(1)}%`,
        raw_payload_hash: rawPayloadHash,
        raw_storage_hash: rawStorageHash,
        timings: {
          compression_and_storage_ms: storageDurationMs,
          bulk_insert_ms: 0,
          total_ms: totalDurationMs
        }
      });
    }

    // Step 2 Benchmark: Database Inserts
    const dbStartTime = performance.now();

    // Resolve federation_id: Use explicit federationId or auto-resolve from raw federation string
    let resolvedFederationId = federationId || null;
    if (!resolvedFederationId && comp.federation) {
      try {
        const { data: searchMatches } = await supabaseAdmin.rpc('search_federations', {
          query_text: String(comp.federation).trim(),
          as_of_date: startDate || null
        });
        if (searchMatches && searchMatches.length > 0 && searchMatches[0].match_rank >= 80) {
          resolvedFederationId = searchMatches[0].id;
        }
      } catch (fedErr) {
        console.warn('[OWLCMS_UPLOAD] Federation auto-resolve warning:', fedErr);
      }
    }

    // 3. Insert Meet Record
    const hostCountryCode = uploaderSelections?.host_country_code || null;
    const organizerFederationId = uploaderSelections?.organizer_id || null;
    const competitionScope = uploaderSelections?.competition_scope || null;

    const meetInsertData: Record<string, any> = {
      meet_name: meetName,
      start_date: startDate,
      end_date: endDate,
      city,
      venue,
      country,
      host_country_code: hostCountryCode,
      organizer,
      organizer_federation_id: organizerFederationId,
      competition_scope: competitionScope,
      uploader_selections: uploaderSelections,
      federation_id: resolvedFederationId,
      format_version: String(version),
      source_file_name: fileName || 'upload.json',
      uploaded_by: user.id,
      submitter_name: submitterName,
      submission_source: submissionSource,
      uploader_email: submitterEmail || user.email || null,
      uploader_ip: clientIp,
      raw_payload: payload,
      raw_payload_hash: rawPayloadHash,
      status: parentMeetId ? 'pending_review' : 'published',
      parent_meet_id: parentMeetId || null,
      revision_notes: revisionNotes || null
    };

    let { data: meetRecord, error: meetError } = await supabaseAdmin
      .from('owlcms_meets')
      .insert(meetInsertData)
      .select('meet_id')
      .single();

    // Fallback if revision/status or new cascade columns are not yet applied via migration.
    // federation_id is intentionally NOT dropped here — a missing-column error
    // must never silently discard the resolved federation.
    if (meetError && (meetError.message.includes('column') || meetError.code === 'PGRST204')) {
      delete meetInsertData.status;
      delete meetInsertData.parent_meet_id;
      delete meetInsertData.revision_notes;
      delete meetInsertData.submitter_name;
      delete meetInsertData.submission_source;
      delete meetInsertData.venue;
      delete meetInsertData.host_country_code;
      delete meetInsertData.organizer_federation_id;
      delete meetInsertData.competition_scope;
      delete meetInsertData.uploader_selections;
      const fallback = await supabaseAdmin
        .from('owlcms_meets')
        .insert(meetInsertData)
        .select('meet_id')
        .single();
      meetRecord = fallback.data;
      meetError = fallback.error;
    }

    if (meetError || !meetRecord) {
      return jsonResponse({ success: false, error: `Meet creation failed: ${meetError?.message}` }, { status: 500 });
    }

    const meetId = meetRecord.meet_id;
    const storagePath = `meets/${meetId}/${sanitizedFileName}`;

    // 4. Archive compressed payload to Hetzner Supabase Storage bucket & update meet record
    try {
      const { error: uploadError } = await supabaseAdmin.storage
        .from('owlcms-archives')
        .upload(storagePath, compressedBuffer, {
          contentType: 'application/gzip',
          upsert: true
        });

      if (uploadError) {
        console.warn(`[OWLCMS_UPLOAD] Storage upload warning: ${uploadError.message}`);
      } else {
        console.log(`[OWLCMS_UPLOAD] Archived compressed file: ${storagePath} (${rawStorageBytes} bytes)`);
      }

      await supabaseAdmin
        .from('owlcms_meets')
        .update({
          raw_storage_path: storagePath,
          raw_storage_bytes: rawStorageBytes,
          raw_storage_hash: rawStorageHash
        })
        .eq('meet_id', meetId);
    } catch (archiveErr: any) {
      console.warn(`[OWLCMS_UPLOAD] Archival error: ${archiveErr.message}`);
    }
    const storageDurationMs = Math.round(performance.now() - storageStartTime);

    const isQuarantined = Boolean(parentMeetId);
    let results: any[] = [];
    let liftersCreatedCount = 0;
    let liftersReusedCount = 0;

    // If the meet is quarantined for review, DO NOT insert into lifters or meet_results.
    // The raw data is safely preserved in raw_payload and storage archives for admin curation.
    if (!isQuarantined) {
      const imported = await importResults(supabaseAdmin, payload, meetId, resolvedFederationId, organizerFederationId);
      liftersCreatedCount = imported.liftersCreatedCount;
      liftersReusedCount = imported.liftersReusedCount;
      results = imported.results;
      triggerPipeline(meetId);

      // On-demand revalidation: Purge ISR cache so /archive immediately displays the new meet
      if (!isQuarantined && !dryRun) {
        try {
          revalidatePath('/archive');
        } catch (revalErr) {
          console.warn('[OWLCMS_UPLOAD] Cache revalidation error:', revalErr);
        }
      }
    }

    const dbDurationMs = Math.round(performance.now() - dbStartTime);
    const totalDurationMs = Math.round(performance.now() - overallStartTime);

    return jsonResponse({
      success: true,
      validation,
      meet_id: meetId,
      meet_name: meetName,
      start_date: startDate,
      end_date: endDate,
      city,
      venue,
      country,
      host_country_code: hostCountryCode,
      organizer_federation_id: organizerFederationId,
      competition_scope: competitionScope,
      uploader_selections: uploaderSelections,
      status: parentMeetId ? 'pending_review' : 'published',
      parent_meet_id: parentMeetId || null,
      revision_notes: revisionNotes || null,
      isRevision,
      quarantined: isQuarantined,
      format_version: String(version),
      submitter_name: submitterName,
      submission_source: submissionSource,
      lifters_created: liftersCreatedCount,
      lifters_reused: liftersReusedCount,
      total_results_imported: results.length,
      raw_storage_path: storagePath,
      raw_storage_bytes: rawStorageBytes,
      raw_storage_hash: rawStorageHash,
      raw_payload_hash: rawPayloadHash,
      timings: {
        compression_and_storage_ms: storageDurationMs,
        bulk_insert_ms: dbDurationMs,
        total_ms: totalDurationMs
      }
    });
  } catch (error: any) {
    console.error('Error in POST /api/owlcms/upload:', error);
    return jsonResponse({ success: false, error: error.message || 'Internal server error' }, { status: 500 });
  }
}
