import { NextRequest, NextResponse } from 'next/server';
import {
  requireAdminUser,
  enqueueAdminScriptRun,
  handleGetAdminScriptRuns,
  AdminScriptRunRow,
} from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

interface WsoSessionSummary {
  mode?: string;
  dryRun?: boolean;
  processed?: number;
  completed?: number;
  completedWithoutMetadata?: number;
  failed?: number;
  skipped?: number;
  durationMs?: number;
  dryRunActionsCount: number;
  groupsFound?: number;
  autoMerged?: number;
  stagedForReview?: number;
  resultsReassigned?: number;
  duplicateResultsDeleted?: number;
  liftersDeleted?: number;
  meetIds?: number[];
  resultsScraped?: number;
  inserted?: number;
  updated?: number;
  errors?: number;
}

function parseWsoSessionSummaryFallback(logs: string): WsoSessionSummary {
  const matchMetric = (pattern: RegExp): number | undefined => {
    const m = logs.match(pattern);
    return m ? Number(m[1]) : undefined;
  };

  const durationSecondsMatch = logs.match(/Duration:\s*([\d.]+)\s*s\b/i);
  const durationMsMatch = logs.match(/Duration:\s*(\d+)\s*ms\b/i);
  const durationMs = durationMsMatch
    ? Number(durationMsMatch[1])
    : durationSecondsMatch
      ? Math.round(Number(durationSecondsMatch[1]) * 1000)
      : undefined;

  const dryRunMatches = logs.match(/\[DRY RUN\]\s+Would\b/g);

  return {
    processed: matchMetric(/Processed:\s*(\d+)/i),
    completed: matchMetric(/Completed:\s*(\d+)/i),
    completedWithoutMetadata: matchMetric(/Completed\s*\(without metadata\)|completedWithoutMetadata:\s*(\d+)/i),
    failed: matchMetric(/Failed:\s*(\d+)/i),
    skipped: matchMetric(/Skipped:\s*(\d+)/i),
    durationMs,
    dryRunActionsCount: dryRunMatches ? dryRunMatches.length : 0,
  };
}

function enrichWsoRun(run: AdminScriptRunRow): AdminScriptRunRow {
  if (
    (run.status === 'SUCCESS' || run.status === 'FAILED' || run.status === 'CANCELLED') &&
    (!run.summary_json || Object.keys(run.summary_json).length === 0)
  ) {
    const fallback = parseWsoSessionSummaryFallback(run.console_logs || '');
    if (fallback.durationMs === undefined && run.duration_ms != null) {
      fallback.durationMs = run.duration_ms;
    }
    return {
      ...run,
      summary_json: fallback,
    };
  }
  return run;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    return await handleGetAdminScriptRuns(req, auth.supabaseAdmin, 'unified_scraper', enrichWsoRun);
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load USAW scraper runs.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await req.json();
    const {
      mode = 'wso',
      dryRun = true,
      analyzeOnly = false,
      missingMembership = false,
      missingInternalId = false,
      membershipDuplicates = false,
      internalIdDuplicates = false,
      missingWso = false,
      missingClub = false,
      missingAge = false,
      missingGender = false,
      missingRank = false,
      excludeZeroTotal = false,
      athleteName = '',
      meetIds = '',
      startDate = '',
      endDate = '',
      gender = '',
      maxResults = '25',
      batchSize = '',
      force = false,
      logLevel = 'info',
      delay = '2000',
      timeout = '30000',
    } = body || {};

    const normalizedMode = mode === 'reimport' ? 'reimport' : 'wso';

    const rawMeetIdTokens = String(meetIds)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const validMeetIdTokens = rawMeetIdTokens.filter((s) => /^\d+$/.test(s) && Number(s) > 0);
    const cleanMeetIds = validMeetIdTokens.join(',');
    const cleanAthleteName = String(athleteName).trim();

    let cliArgs: string[];

    if (normalizedMode === 'reimport') {
      if (rawMeetIdTokens.length === 0 || validMeetIdTokens.length !== rawMeetIdTokens.length) {
        return NextResponse.json(
          {
            success: false,
            error: 'Provide one or more valid positive integer database meet IDs (public.usaw_meets.meet_id), comma-separated.',
          },
          { status: 400 }
        );
      }

      cliArgs = ['--mode=reimport', `--meet-ids=${cleanMeetIds}`];
      if (dryRun) cliArgs.push('--dry-run');
      if (analyzeOnly) cliArgs.push('--analyze-only');
      if (force) cliArgs.push('--force');
      if (cleanAthleteName) cliArgs.push('--athlete-name', cleanAthleteName);

      const parsedBatchSize = Number(batchSize);
      if (String(batchSize).trim() !== '' && Number.isFinite(parsedBatchSize) && parsedBatchSize > 0) {
        cliArgs.push('--batch-size', String(Math.floor(parsedBatchSize)));
      }

      const parsedDelay = Number(delay);
      if (String(delay).trim() !== '' && Number.isFinite(parsedDelay) && parsedDelay >= 0) {
        cliArgs.push('--delay', String(Math.floor(parsedDelay)));
      }

      if (['info', 'debug', 'warn', 'error'].includes(String(logLevel))) {
        cliArgs.push('--log-level', String(logLevel));
      }
    } else {
      const hasTargetFilter = Boolean(
        missingMembership ||
          missingInternalId ||
          membershipDuplicates ||
          internalIdDuplicates ||
          missingWso ||
          missingClub ||
          missingAge ||
          missingGender ||
          missingRank
      );
      const hasScopeLimiter = Boolean(
        cleanAthleteName ||
          String(meetIds).trim() ||
          String(startDate).trim() ||
          String(endDate).trim()
      );

      if (!hasTargetFilter && !hasScopeLimiter) {
        return NextResponse.json(
          {
            success: false,
            error: 'Select at least one Target Filter or provide a Scope Limiter (athlete name, meet IDs, or date range).',
          },
          { status: 400 }
        );
      }

      cliArgs = ['--mode', 'wso'];

      if (dryRun) cliArgs.push('--dry-run');
      if (missingMembership) cliArgs.push('--missing-membership');
      if (missingInternalId) cliArgs.push('--missing-internal-id');
      if (membershipDuplicates) cliArgs.push('--membership-duplicates');
      if (internalIdDuplicates) cliArgs.push('--internal-id-duplicates');
      if (missingWso) cliArgs.push('--missing-wso');
      if (missingClub) cliArgs.push('--missing-club');
      if (missingAge) cliArgs.push('--missing-age');
      if (missingGender) cliArgs.push('--missing-gender');
      if (missingRank) cliArgs.push('--missing-rank');
      if (excludeZeroTotal) cliArgs.push('--exclude-zero-total');

      if (cleanAthleteName) cliArgs.push('--athlete-name', cleanAthleteName);
      if (cleanMeetIds) cliArgs.push('--meet-ids', cleanMeetIds);

      const cleanStartDate = String(startDate).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanStartDate)) cliArgs.push('--start-date', cleanStartDate);

      const cleanEndDate = String(endDate).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanEndDate)) cliArgs.push('--end-date', cleanEndDate);

      if (gender === 'M' || gender === 'F') cliArgs.push('--gender', gender);

      const parsedMaxResults = Number(maxResults);
      if (Number.isFinite(parsedMaxResults) && parsedMaxResults > 0) {
        cliArgs.push('--max-results', String(Math.floor(parsedMaxResults)));
      }

      if (force) cliArgs.push('--force');

      if (['info', 'debug', 'warn', 'error'].includes(String(logLevel))) {
        cliArgs.push('--log-level', String(logLevel));
      }

      const parsedDelay = Number(delay);
      if (Number.isFinite(parsedDelay) && parsedDelay >= 0) {
        cliArgs.push('--delay', String(Math.floor(parsedDelay)));
      }

      const parsedTimeout = Number(timeout);
      if (Number.isFinite(parsedTimeout) && parsedTimeout >= 1000) {
        cliArgs.push('--timeout', String(Math.floor(parsedTimeout)));
      }
    }

    const commandPreview = `node scripts/unified-scraper.js ${cliArgs.join(' ')}`.trim();

    const { row, error } = await enqueueAdminScriptRun(supabaseAdmin, {
      scriptKey: 'unified_scraper',
      args: cliArgs,
      commandPreview,
      triggeredBy: user.email ?? user.id,
    });

    if (error || !row) {
      return NextResponse.json(
        { success: false, error: error || 'Failed to enqueue USAW scraper run.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        runId: Number(row.id),
        status: 'QUEUED',
        command: row.command_preview || commandPreview,
        mode: normalizedMode,
        dryRun: Boolean(dryRun),
        analyzeOnly: Boolean(analyzeOnly),
        run: row,
      },
      { status: 202 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
