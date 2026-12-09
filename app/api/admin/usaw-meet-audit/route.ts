import { NextRequest, NextResponse } from 'next/server';
import {
  requireAdminUser,
  enqueueAdminScriptRun,
  handleGetAdminScriptRuns,
} from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    return await handleGetAdminScriptRuns(req, auth.supabaseAdmin, 'audit_meet_differentials');
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Meet Differential Audit runs.' },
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
      scopeType = 'year',
      meetIds = '',
      year = '',
      startDate = '',
      endDate = '',
      limit = '',
      offset = '',
      delay = '500',
      countsOnly = false,
      onlyMismatches = true,
      stageReview = false,
    } = body || {};

    const cliArgs: string[] = [];

    if (scopeType === 'meetIds') {
      const tokens = String(meetIds)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const valid = tokens.filter((s) => /^\d+$/.test(s) && Number(s) > 0);
      if (tokens.length === 0 || valid.length !== tokens.length) {
        return NextResponse.json(
          { success: false, error: 'Provide one or more valid positive integer database meet IDs (comma-separated).' },
          { status: 400 }
        );
      }
      cliArgs.push(`--meet-ids=${valid.join(',')}`);
    } else if (scopeType === 'year') {
      const cleanYear = String(year).trim();
      if (!/^\d{4}$/.test(cleanYear)) {
        return NextResponse.json(
          { success: false, error: 'Provide a valid 4-digit year (e.g. 2026).' },
          { status: 400 }
        );
      }
      cliArgs.push(`--year=${cleanYear}`);
    } else if (scopeType === 'dateRange') {
      const cleanStart = String(startDate).trim();
      const cleanEnd = String(endDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStart) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanEnd)) {
        return NextResponse.json(
          { success: false, error: 'Provide valid Start Date and End Date in YYYY-MM-DD format.' },
          { status: 400 }
        );
      }
      cliArgs.push(`--start-date=${cleanStart}`, `--end-date=${cleanEnd}`);
    } else if (scopeType === 'all') {
      const parsedLimit = Number(limit);
      const parsedOffset = Number(offset || '0');
      if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
        return NextResponse.json(
          { success: false, error: 'Provide a positive batch size (--limit) for chunked All Meets scanning.' },
          { status: 400 }
        );
      }
      cliArgs.push('--all', `--limit=${Math.floor(parsedLimit)}`);
      if (Number.isFinite(parsedOffset) && parsedOffset >= 0) {
        cliArgs.push(`--offset=${Math.floor(parsedOffset)}`);
      }
    } else {
      return NextResponse.json(
        { success: false, error: 'Invalid scopeType. Expected meetIds, year, dateRange, or all.' },
        { status: 400 }
      );
    }

    if (scopeType === 'dateRange' || scopeType === 'year') {
      const parsedLimit = Number(limit);
      if (String(limit).trim() !== '' && Number.isFinite(parsedLimit) && parsedLimit > 0) {
        cliArgs.push(`--limit=${Math.floor(parsedLimit)}`);
      }
      const parsedOffset = Number(offset);
      if (String(offset).trim() !== '' && Number.isFinite(parsedOffset) && parsedOffset >= 0) {
        cliArgs.push(`--offset=${Math.floor(parsedOffset)}`);
      }
    }

    if (countsOnly) cliArgs.push('--counts-only');
    if (onlyMismatches) cliArgs.push('--only-mismatches');
    if (stageReview) cliArgs.push('--stage-review');

    const parsedDelay = Number(delay);
    if (String(delay).trim() !== '' && Number.isFinite(parsedDelay) && parsedDelay >= 0) {
      cliArgs.push(`--delay=${Math.floor(parsedDelay)}`);
    }

    const commandPreview = `node scripts/production/audit-meet-differentials.js ${cliArgs.join(' ')}`.trim();

    const { row, error } = await enqueueAdminScriptRun(supabaseAdmin, {
      scriptKey: 'audit_meet_differentials',
      args: cliArgs,
      commandPreview,
      triggeredBy: user.email ?? user.id,
    });

    if (error || !row) {
      return NextResponse.json(
        { success: false, error: error || 'Failed to enqueue Meet Differential Audit.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        runId: Number(row.id),
        status: 'QUEUED',
        command: row.command_preview || commandPreview,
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
