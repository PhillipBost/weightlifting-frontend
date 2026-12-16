import { NextResponse } from 'next/server';
import { requireAdminUser, enqueueAdminScriptRun, getAdminScriptRun } from '@/lib/admin/scriptRuns';
import { discoveryArgs, importArgs, readDiscovery } from '@/lib/admin/iwfDiscovery';

export const dynamic = 'force-dynamic';
const discovery = 'iwf_results_discovery';
const scraper = 'iwf_scraper';

function failure(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function GET(request: Request) {
  const auth = await requireAdminUser();
  if ('errorResponse' in auth) return auth.errorResponse;
  const params = new URL(request.url).searchParams;
  if (!params.has('runId')) {
    const { data, error } = await auth.supabaseAdmin.rpc('get_latest_imported_iwf_competition');
    if (error || data === undefined) return failure('Could not load IWF archive coverage.', 502);
    return NextResponse.json({ success: true, competition: data });
  }
  const id = Number(params.get('runId'));
  if (!Number.isSafeInteger(id) || id <= 0) return failure('Invalid run identifier.');
  const { data: run, error } = await getAdminScriptRun(auth.supabaseAdmin, id);
  if (error || !run || ![discovery, scraper].includes(run.script_key)) {
    return failure('IWF run unavailable.', 404);
  }
  // Discovery logs duplicate the entire summary. Send only one copy.
  return NextResponse.json({ success: true, run: {
    ...run, console_logs: run.script_key === scraper ? run.console_logs?.slice(-12000) : undefined,
  } });
}

export async function POST(request: Request) {
  const auth = await requireAdminUser();
  if ('errorResponse' in auth) return auth.errorResponse;
  const body = await request.json().catch(() => null);
  const scriptKey = body?.script_key;
  let args: string[];
  if (scriptKey === discovery) {
    try {
      args = discoveryArgs(body.from, body.to);
    } catch (error) {
      return failure((error as Error).message);
    }
  } else if (scriptKey === scraper) {
    if (!Number.isSafeInteger(body.runId) || body.runId <= 0 || !Number.isInteger(body.index) ||
        typeof body.simulate !== 'boolean') return failure('Select a discovery finding.');
    const { data: run, error } = await getAdminScriptRun(auth.supabaseAdmin, body.runId);
    if (error || run?.script_key !== discovery || run.status !== 'SUCCESS') {
      return failure('A successful discovery run is required.');
    }
    try {
      const finding = readDiscovery(run.summary_json).findings[body.index];
      args = importArgs(finding, body.simulate);
      if (!body.simulate && (body.confirmEvent !== finding.import_parameters?.event_id ||
          body.confirmForce !== finding.import_parameters?.force)) {
        return failure('Confirm this event and its import settings before proceeding.');
      }
    } catch (error) {
      return failure((error as Error).message);
    }
  } else {
    return failure('Unsupported IWF operation.');
  }

  const { row, error } = await enqueueAdminScriptRun(auth.supabaseAdmin, {
    scriptKey, args, commandPreview: [scriptKey, ...args].join(' '),
    triggeredBy: auth.user.email ?? auth.user.id,
  });
  if (error || !row) return failure(error || 'Could not queue IWF job.', 502);
  return NextResponse.json({ success: true, run: row }, { status: 202 });
}
