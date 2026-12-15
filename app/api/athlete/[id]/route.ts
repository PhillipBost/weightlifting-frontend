import { NextRequest, NextResponse } from 'next/server';
import { getAthleteData } from '@/lib/athletes/getAthleteData';

/**
 * Athlete Data Proxy
 * ------------------
 * Thin HTTP wrapper over the shared server-side `getAthleteData` loader.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const result = await getAthleteData(id);

  if (result.status === 'redirect') {
    return NextResponse.redirect(
      new URL(result.location, request.url),
      result.httpStatus
    );
  }

  if (result.status === 'bad_request') {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  if (result.status === 'not_found') {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  if (result.rawBuffer) {
    return new NextResponse(Buffer.from(result.rawBuffer), {
      status: 200,
      headers: result.headers
    });
  }

  return NextResponse.json(result.data, {
    status: 200,
    headers: result.headers
  });
}
