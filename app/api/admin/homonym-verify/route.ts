import { NextResponse } from 'next/server';
import {
  requireAdminUser,
  enqueueAdminScriptRun,
  handleGetAdminScriptRuns,
} from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    return await handleGetAdminScriptRuns(request, auth.supabaseAdmin, 'verify_homonym_splits');
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load homonym verification runs' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await request.json().catch(() => ({}));
    const action = body.action === 'execute_approved' ? 'execute_approved' : 'verify';
    const dryRun = Boolean(body.dryRun);

    let scriptKey: string;
    let scriptFile: string;
    const args: string[] = [];

    if (action === 'execute_approved') {
      scriptKey = 'execute_homonym_splits';
      scriptFile = 'scripts/production/execute-approved-homonym-splits.js';
      if (dryRun) args.push('--dry-run');
    } else {
      scriptKey = 'verify_homonym_splits';
      scriptFile = 'scripts/production/verify-homonym-splits-sport80.js';
      const limit = Math.min(50, Math.max(1, parseInt(String(body.limit || '15'), 10)));
      const delay = Math.max(0, parseInt(String(body.delay ?? '1000'), 10));
      const queueId = body.queueId ? String(body.queueId).trim() : '';
      const athleteName = body.athleteName ? String(body.athleteName).trim() : '';
      const reVerify = Boolean(body.reVerify);

      if (queueId) {
        args.push(`--queue-id=${queueId}`);
      } else {
        args.push(`--limit=${limit}`);
      }
      if (athleteName) args.push(`--athlete-name=${athleteName}`);
      if (dryRun) args.push('--dry-run');
      if (reVerify) args.push('--re-verify');
      if (!isNaN(delay)) args.push(`--delay=${delay}`);
    }

    const commandPreview = `node ${scriptFile} ${args.join(' ')}`.trim();

    const { row, error } = await enqueueAdminScriptRun(supabaseAdmin, {
      scriptKey,
      args,
      commandPreview,
      triggeredBy: user.email ?? user.id,
    });

    if (error || !row) {
      return NextResponse.json(
        { success: false, error: error || 'Failed to enqueue homonym verification script' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        runId: Number(row.id),
        status: 'QUEUED',
        action,
        command: row.command_preview || commandPreview,
        run: row,
      },
      { status: 202 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to enqueue homonym verification script' },
      { status: 500 }
    );
  }
}
