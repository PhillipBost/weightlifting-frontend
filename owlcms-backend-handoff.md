# owlcms collision and enrichment handoff
Please extend the existing review flow in PhillipBost/weightlifting-frontend at 235e614. The exact excerpts below are from that commit.

POST /api/owlcms/upload validates lifting results before collision detection. Exact payload hash matches skip in batch mode or return 409 otherwise. A different hash with matching name and start date triggers simulated review in dry runs or storage-only quarantine in live uploads. The queue reads GET /api/owlcms/pending?status=<status> (see QuarantineReviewQueue.tsx for status values).

The admin queue posts { fileName, action: "accept_enrich", parentMeetId } to POST /api/owlcms/pending/action. Today this only fills missing metadata. It takes the first name match, ignores unmatched athletes, and never corrects lifts. accept_upload creates a separate meet. revert_to_pending uses prior values from the history manifest.

Please specify a backend diff preview and atomic, idempotent approval contract for this queue. Distinguish metadata backfills, added athletes, corrected attempts and totals, ambiguous matches, and omissions. Do not treat omissions as deletions. Define how to bind approval to the reviewed file and parent version, handle stale previews, preserve audit and rollback, and recover from storage failures. Include request/response examples and indicate what the frontend should change. Preserve dry runs without writes and keep exact duplicates distinct from changed exports.

Two current pitfalls: request flags can bypass preflight, and a quarantine upload error is logged but still reported as pending. Do not rely on those behaviors as authorization or proof of storage.

## app/api/owlcms/upload/route.ts (196–396)
~~~ts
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

    const teamMap = new Map<string, string>();
    for (const t of teams) {
      if (t && t.id !== undefined && t.name) {
        teamMap.set(String(t.id), t.name);
      }
    }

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

    let parentMeetId = explicitParentMeetId;
    let revisionNotes = explicitRevisionNotes;
    let isRevision = Boolean(parentMeetId);

    // Pre-flight collision prevention
    if (!forceUpload && !parentMeetId) {
      // Check 1: Exact bitwise hash duplicate
      const { data: exactMatch } = await supabaseAdmin
        .from('owlcms_meets')
        .select('meet_id, meet_name, start_date, created_at')
        .eq('raw_payload_hash', rawPayloadHash)
        .order('meet_id', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (exactMatch) {
        if (batchMode) {
          // In batch mode, auto-skip exact duplicates cleanly
          return jsonResponse({
            success: true,
            validation,
            isExactDuplicate: true,
            skipped: true,
            meet_id: exactMatch.meet_id,
            meet_name: exactMatch.meet_name,
            message: `Exact duplicate of Meet #${exactMatch.meet_id} ("${exactMatch.meet_name}"). Skipped.`
          });
        }
        return jsonResponse({
          success: false,
          collisionType: 'exact_duplicate',
          error: `This competition was already imported as Meet #${exactMatch.meet_id} ("${exactMatch.meet_name}"). Duplicate upload was prevented.`,
          existingMeet: exactMatch
        }, { status: 409 });
      }

      // Check 1.5: Blocklisted hash check
      try {
        const { data: rejectedFiles } = await supabaseAdmin.storage
          .from('owlcms-archives')
          .list('rejected', { search: rawPayloadHash });
        if (rejectedFiles && rejectedFiles.length > 0) {
          return jsonResponse({
            success: false,
            collisionType: 'rejected_hash',
            error: `This competition export was previously rejected and blocklisted. Upload prevented.`
          }, { status: 409 });
        }
      } catch {
        // Continue if rejected folder is empty or not yet initialized
      }

      // Check 2: Semantic duplicate (same meet name and start date)
      if (meetName && startDate) {
        const { data: semanticMatch } = await supabaseAdmin
          .from('owlcms_meets')
          .select('meet_id, meet_name, start_date, created_at')
          .ilike('meet_name', meetName)
          .eq('start_date', startDate)
          .order('meet_id', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (semanticMatch) {
          parentMeetId = semanticMatch.meet_id;
          revisionNotes = revisionNotes || `Candidate revision for Meet #${semanticMatch.meet_id}`;
          isRevision = true;

          const storageDurationMs = Math.round(performance.now() - storageStartTime);
          const totalDurationMs = Math.round(performance.now() - overallStartTime);

          // If Dry Run: return simulated quarantine status WITHOUT storage or database writes
          if (dryRun) {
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
              status: 'pending_review',
              parent_meet_id: parentMeetId,
              revision_notes: revisionNotes,
              isRevision: true,
              quarantined: true,
              athletes_found: athletes.length,
              teams_found: teams.length,
              format_version: String(version),
              uploaded_by: user.id,
              uploader_email: user.email || null,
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

          // Pure Storage Quarantine: Upload to storage bucket ONLY
          const quarantineFileName = `${parentMeetId}_${rawPayloadHash}_${sanitizedFileName}`;
          const quarantinePath = `quarantine/${quarantineFileName}`;

          const { error: qUploadErr } = await supabaseAdmin.storage
            .from('owlcms-archives')
            .upload(quarantinePath, compressedBuffer, {
              contentType: 'application/gzip',
              upsert: true
            });

          if (qUploadErr) {
            console.warn(`[OWLCMS_UPLOAD] Quarantine storage upload error: ${qUploadErr.message}`);
          }

          // Return immediately — ZERO RECORDS WRITTEN TO DATABASE
          return jsonResponse({
            success: true,
            validation,
            quarantined: true,
            status: 'pending_review',
            parent_meet_id: parentMeetId,
            meet_name: meetName,
            start_date: startDate,
            end_date: endDate,
            city,
            country,
            isRevision: true,
            format_version: String(version),
            lifters_created: 0,
            lifters_reused: 0,
            total_results_imported: 0,
            raw_storage_path: quarantinePath,
            raw_storage_bytes: rawStorageBytes,
            raw_storage_hash: rawStorageHash,
            raw_payload_hash: rawPayloadHash,
            message: `Collision detected with Meet #${parentMeetId}. Quarantined in storage for admin review; zero records written to database.`,
            timings: {
              compression_and_storage_ms: storageDurationMs,
              bulk_insert_ms: 0,
              total_ms: totalDurationMs
            }
          });
        }
      }
    }
~~~
## app/api/owlcms/pending/action/route.ts (220–480)
~~~ts
    const quarantineFilePath = `quarantine/${fileName}`;

    // Download file from quarantine
    const { data: blob, error: downloadError } = await supabaseAdmin.storage
      .from('owlcms-archives')
      .download(quarantineFilePath);

    if (downloadError || !blob) {
      return NextResponse.json({ success: false, error: 'Quarantined file not found in storage' }, { status: 404 });
    }

    const arrayBuffer = await blob.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const decompressedString = fileName.endsWith('.gz') ? zlib.gunzipSync(buffer).toString('utf-8') : buffer.toString('utf-8');
    const json = JSON.parse(decompressedString);

    // Extract hash from filename: ${parentMeetId}_${hash}_${originalName}
    const parts = fileName.split('_');
    const fileHash = parts.length >= 3 ? parts[1] : null;

    // OPTION 1: Reject & Delete
    if (action === 'reject_delete') {
      await supabaseAdmin.storage.from('owlcms-archives').remove([quarantineFilePath]);
      return NextResponse.json({
        success: true,
        action: 'reject_delete',
        message: `Quarantined file ${fileName} permanently deleted from storage.`
      });
    }

    const comp = json.competition || {};
    const meetName = (comp.competitionName || comp.name || json.competitionName || fileName).trim();
    const startDate = normalizeDate(comp.competitionDate || comp.localizedCompetitionDate || json.startDate);
    const endDate = normalizeDate(comp.competitionEndDate || comp.competitionDate || json.endDate);
    const city = comp.competitionCity || json.city || null;
    const venue = comp.competitionSite || json.venue || null;
    const country = comp.country || json.country || null;
    const organizer = comp.competitionOrganizer || comp.federation || json.organizer || null;
    const formatVersion = (json.formatVersion || json.version || '1.0').toString();
    const athletes = Array.isArray(json.athletes) ? json.athletes : (Array.isArray(json.competitors) ? json.competitors : []);
    const categoryMap = buildOwlcmsCategoryMap(json);

    const saveHistoryManifest = async (payload: Record<string, any>) => {
      const manifestName = `${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;
      await supabaseAdmin.storage
        .from('owlcms-archives')
        .upload(
          `history/${manifestName}`,
          Buffer.from(
            JSON.stringify({
              original_file_name: fileName,
              file_hash: fileHash,
              storage_bytes: buffer.byteLength,
              meet_name: meetName,
              start_date: startDate,
              end_date: endDate,
              city,
              country,
              format_version: formatVersion,
              athlete_count: athletes.length,
              parent_meet_id: parentMeetId ? Number(parentMeetId) : null,
              resolved_at: new Date().toISOString(),
              resolved_by: user.email || user.id,
              athletes_preview: athletes.slice(0, 50).map((a: any) => ({
                name: `${a.firstName || ''} ${a.lastName || ''}`.trim() || 'Unknown Athlete',
                gender: a.gender || null,
                category: resolveOwlcmsAthleteCategory(a, categoryMap, '') || null,
                birthYear: a.isoBirthDate ? a.isoBirthDate.split('-')[0] : (a.yearOfBirth || a.birthYear || null),
              })),
              ...payload,
            }),
            'utf-8'
          ),
          { contentType: 'application/json', upsert: true }
        );
    };

    // OPTION 2: Reject & Keep (Blocklist Hash)
    if (action === 'reject_keep') {
      const rejectedPath = `rejected/${fileHash || fileName}.json.gz`;
      await supabaseAdmin.storage
        .from('owlcms-archives')
        .upload(rejectedPath, buffer, { contentType: 'application/gzip', upsert: true });

      await saveHistoryManifest({
        status: 'REJECTED',
        action: 'reject_keep',
        archive_path: rejectedPath,
      });

      await supabaseAdmin.storage.from('owlcms-archives').remove([quarantineFilePath]);

      return NextResponse.json({
        success: true,
        action: 'reject_keep',
        message: `Quarantined file archived under rejected/ and hash blocklisted from future imports.`
      });
    }
    const teams = Array.isArray(json.teams) ? json.teams : [];
    const teamMap = new Map<string, string>();
    for (const t of teams) {
      if (t && t.id !== undefined && t.name) teamMap.set(String(t.id), t.name);
    }

    // OPTION 4: Accept & Enrich (Merge into existing meet without creating duplicate meet row)
    if (action === 'accept_enrich') {
      const targetMeetId = parentMeetId || (parts.length >= 3 && !isNaN(Number(parts[0])) ? Number(parts[0]) : null);
      if (!targetMeetId) {
        return NextResponse.json({ success: false, error: 'Cannot enrich: parent meet ID not found' }, { status: 400 });
      }

      // Fetch existing meet details
      const { data: parentMeet } = await supabaseAdmin
        .from('owlcms_meets')
        .select('meet_id, meet_name, format_version')
        .eq('meet_id', targetMeetId)
        .single();

      // Fetch existing results for parent meet
      const { data: existingResults } = await supabaseAdmin
        .from('owlcms_meet_results')
        .select('result_id, lifter_id, category, raw_payload')
        .eq('meet_id', targetMeetId);

      const lifterIds = Array.from(new Set(existingResults?.map((r) => r.lifter_id).filter(Boolean) || []));

      // Fetch current lifter records to inspect missing fields
      const { data: existingLifters } = await supabaseAdmin
        .from('owlcms_lifters')
        .select('lifter_id, athlete_name, exact_birth_date, birth_year, membership_number, club_name')
        .in('lifter_id', lifterIds);

      const lifterMap = new Map(existingLifters?.map((l) => [l.lifter_id, l]) || []);

      const audit = {
        meet_id: targetMeetId,
        meet_name: parentMeet?.meet_name || meetName,
        parent_format_version: parentMeet?.format_version || '1.0',
        uploaded_format_version: formatVersion,
        lifters_updated: 0,
        results_updated: 0,
        stats: {
          birth_dates_added: 0,
          birth_years_added: 0,
          memberships_added: 0,
          clubs_added: 0,
          categories_updated: 0
        },
        athletes: [] as Array<{
          lifter_id: number;
          athlete_name: string;
          changes: Array<{ field: string; label: string; value: any }>;
        }>
      };

      const enrichRollback: {
        lifters: Array<{ lifter_id: number; prior: Record<string, any> }>;
        results: Array<{ result_id: number; prior: Record<string, any> }>;
      } = { lifters: [], results: [] };

      // Match and enrich only genuinely missing fields
      for (const ath of athletes) {
        const firstName = (ath.firstName || '').trim().toLowerCase();
        const lastName = (ath.lastName || '').trim().toLowerCase();
        const exactBirthDate = normalizeDate(ath.isoBirthDate || ath.fullBirthDate || ath.birthDate);
        const birthYear = exactBirthDate ? parseInt(exactBirthDate.split('-')[0], 10) : (ath.yearOfBirth || ath.birthYear || null);
        const membership = (ath.membership || ath.membershipNumber || '').toString().trim() || null;
        const clubName = resolveOwlcmsClubName(ath, teamMap);

        // Match against existing results
        const matched = existingResults?.find((r) => {
          const raw = r.raw_payload || {};
          const rFirst = (raw.firstName || '').trim().toLowerCase();
          const rLast = (raw.lastName || '').trim().toLowerCase();
          return rFirst === firstName && rLast === lastName;
        });

        if (matched?.lifter_id) {
          const currentLifter = lifterMap.get(matched.lifter_id);
          const updateLifter: Record<string, any> = {};
          const priorLifter: Record<string, any> = {};
          const athleteChanges: Array<{ field: string; label: string; value: any }> = [];

          // Only backfill if database record was actually missing the value
          if (!currentLifter?.exact_birth_date && exactBirthDate) {
            priorLifter.exact_birth_date = currentLifter?.exact_birth_date ?? null;
            updateLifter.exact_birth_date = exactBirthDate;
            athleteChanges.push({ field: 'exact_birth_date', label: 'Exact Birth Date', value: exactBirthDate });
            audit.stats.birth_dates_added++;
          }
          if (!currentLifter?.birth_year && birthYear) {
            priorLifter.birth_year = currentLifter?.birth_year ?? null;
            updateLifter.birth_year = birthYear;
            athleteChanges.push({ field: 'birth_year', label: 'Birth Year', value: birthYear });
            audit.stats.birth_years_added++;
          }
          if (!currentLifter?.membership_number && membership) {
            priorLifter.membership_number = currentLifter?.membership_number ?? null;
            updateLifter.membership_number = membership;
            athleteChanges.push({ field: 'membership_number', label: 'Membership #', value: membership });
            audit.stats.memberships_added++;
          }
          if (!currentLifter?.club_name && clubName) {
            priorLifter.club_name = currentLifter?.club_name ?? null;
            updateLifter.club_name = clubName;
            athleteChanges.push({ field: 'club_name', label: 'Club', value: clubName });
            audit.stats.clubs_added++;
          }

          if (Object.keys(updateLifter).length > 0) {
            enrichRollback.lifters.push({ lifter_id: matched.lifter_id, prior: priorLifter });
            await supabaseAdmin.from('owlcms_lifters').update(updateLifter).eq('lifter_id', matched.lifter_id);
            audit.lifters_updated++;
            audit.athletes.push({
              lifter_id: matched.lifter_id,
              athlete_name: currentLifter?.athlete_name || `${ath.firstName || ''} ${ath.lastName || ''}`.trim(),
              changes: athleteChanges
            });
          }

          // Enrich results if category was missing
          const category = resolveOwlcmsAthleteCategory(ath, categoryMap, '');
          if (category && !matched.category) {
            enrichRollback.results.push({ result_id: matched.result_id, prior: { category: matched.category ?? null } });
            await supabaseAdmin.from('owlcms_meet_results').update({ category }).eq('result_id', matched.result_id);
            audit.results_updated++;
            audit.stats.categories_updated++;
          }
        }
      }

      // Move archive to parent meet folder
      const enrichedArchivePath = `meets/${targetMeetId}/enriched_${Date.now()}_${fileName}`;
      await supabaseAdmin.storage
        .from('owlcms-archives')
        .upload(enrichedArchivePath, buffer, { contentType: 'application/gzip', upsert: true });

      await saveHistoryManifest({
        status: 'APPROVED',
        action: 'accept_enrich',
        meet_id: targetMeetId,
        archive_path: enrichedArchivePath,
        enrich_rollback: enrichRollback,
      });

      // Clean up from quarantine
      await supabaseAdmin.storage.from('owlcms-archives').remove([quarantineFilePath]);

      const message =
        audit.lifters_updated > 0 || audit.results_updated > 0
          ? `Meet #${targetMeetId} successfully enriched! Backfilled missing details for ${audit.lifters_updated} athletes and ${audit.results_updated} results.`
          : `Meet #${targetMeetId} was already up to date with more complete data (v${audit.parent_format_version}). No missing fields were found in this upload. The file was archived safely.`;

      return NextResponse.json({
        success: true,
        action: 'accept_enrich',
        audit,
        message
      });
    }

~~~
