import { NextRequest, NextResponse } from 'next/server';
import { requireAdminUser, cancelAdminScriptRun } from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;

    const body = await req.json().catch(() => ({}));
    const runId = Number(body?.runId ?? body?.id);

    if (!Number.isInteger(runId) || runId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Provide a valid positive integer runId.' },
        { status: 400 }
      );
    }

    const { row, statusCode, error } = await cancelAdminScriptRun(auth.supabaseAdmin, runId);
    if (error || !row) {
      return NextResponse.json(
        { success: false, error: error || 'Failed to cancel admin script run.', run: row },
        { status: statusCode }
      );
    }

    return NextResponse.json(
      {
        success: true,
        runId: Number(row.id),
        status: row.status,
        run: row,
      },
      { status: 200 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to cancel admin script run.' },
      { status: 500 }
    );
  }
}
