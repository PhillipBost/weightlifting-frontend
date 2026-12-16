import { NextRequest, NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  requireAdminUser,
  enqueueAdminScriptRun,
  handleGetAdminScriptRuns,
} from '@/lib/admin/scriptRuns';

export const dynamic = 'force-dynamic';

const VALID_FEDERATIONS = ['usaw', 'iwf', 'owlcms'] as const;
type FederationKey = (typeof VALID_FEDERATIONS)[number];

async function resolveAthleteInternalId(
  supabaseAdmin: SupabaseClient,
  source: string,
  rawEntityId: string
): Promise<{ federation: FederationKey; internalId: number; athleteName: string } | { error: string; status: number }> {
  const cleanSource = source.trim().toLowerCase();
  const cleanId = rawEntityId.trim();

  if (cleanSource !== 'usaw' && cleanSource !== 'iwf' && cleanSource !== 'owlcms') {
    return {
      error: 'Unsupported source. Expected "usaw", "iwf", or "owlcms".',
      status: 400,
    };
  }

  if (!cleanId) {
    return { error: 'Provide a valid athlete entityId.', status: 400 };
  }

  if (cleanSource === 'owlcms') {
    const numericId = Number(cleanId.replace(/^owlcms-/i, ''));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return { error: 'Provide a valid positive numeric OWLCMS lifter ID.', status: 400 };
    }
    const { data: lifter, error } = await supabaseAdmin
      .from('owlcms_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', numericId)
      .maybeSingle();

    if (error || !lifter) {
      return { error: error?.message || `OWLCMS lifter #${numericId} not found.`, status: 404 };
    }
    return {
      federation: 'owlcms',
      internalId: Number(lifter.lifter_id),
      athleteName: String(lifter.athlete_name || '').trim(),
    };
  }

  if (cleanSource === 'iwf') {
    const numericId = Number(cleanId.replace(/^iwf-/i, ''));
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return { error: 'Provide a valid positive numeric IWF lifter ID.', status: 400 };
    }
    let { data: lifter, error } = await supabaseAdmin
      .from('iwf_lifters')
      .select('db_lifter_id, iwf_lifter_id, athlete_name')
      .eq('iwf_lifter_id', numericId)
      .maybeSingle();

    if (!lifter && !error) {
      const fallback = await supabaseAdmin
        .from('iwf_lifters')
        .select('db_lifter_id, iwf_lifter_id, athlete_name')
        .eq('db_lifter_id', numericId)
        .maybeSingle();
      lifter = fallback.data;
      error = fallback.error;
    }

    if (error || !lifter) {
      return { error: error?.message || `IWF lifter #${numericId} not found.`, status: 404 };
    }
    return {
      federation: 'iwf',
      internalId: Number(lifter.db_lifter_id),
      athleteName: String(lifter.athlete_name || '').trim(),
    };
  }

  // USAW: supports "u-<lifter_id>", raw membership_number, or raw lifter_id fallback
  const isExplicitLifterId = /^u-\d+$/i.test(cleanId);
  if (isExplicitLifterId) {
    const lifterId = Number(cleanId.slice(2));
    const { data: lifter, error } = await supabaseAdmin
      .from('usaw_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', lifterId)
      .maybeSingle();

    if (error || !lifter) {
      return { error: error?.message || `USAW lifter #${lifterId} not found.`, status: 404 };
    }
    return {
      federation: 'usaw',
      internalId: Number(lifter.lifter_id),
      athleteName: String(lifter.athlete_name || '').trim(),
    };
  }

  let { data: lifter, error } = await supabaseAdmin
    .from('usaw_lifters')
    .select('lifter_id, athlete_name')
    .eq('membership_number', cleanId)
    .order('lifter_id', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!lifter && !error && /^\d+$/.test(cleanId)) {
    const fallback = await supabaseAdmin
      .from('usaw_lifters')
      .select('lifter_id, athlete_name')
      .eq('lifter_id', Number(cleanId))
      .maybeSingle();
    lifter = fallback.data;
    error = fallback.error;
  }

  if (error || !lifter) {
    return { error: error?.message || `USAW lifter "${cleanId}" not found.`, status: 404 };
  }
  return {
    federation: 'usaw',
    internalId: Number(lifter.lifter_id),
    athleteName: String(lifter.athlete_name || '').trim(),
  };
}

function parseFederations(raw: unknown): {
  mode: 'all' | 'subset';
  selected: FederationKey[];
  flagValue: string;
} | { error: string } {
  if (raw === undefined || raw === null || raw === 'all') {
    return { mode: 'all', selected: [...VALID_FEDERATIONS], flagValue: 'all' };
  }

  let tokens: string[] = [];
  if (Array.isArray(raw)) {
    tokens = raw.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
  } else if (typeof raw === 'string') {
    tokens = raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  } else {
    return { error: 'Invalid federations parameter. Expected "all" or an array of federations.' };
  }

  if (tokens.length === 0) {
    return { error: 'Select at least one federation (USAW, IWF, OWLCMS) or All Federations.' };
  }

  if (tokens.includes('all')) {
    return { mode: 'all', selected: [...VALID_FEDERATIONS], flagValue: 'all' };
  }

  const invalid = tokens.filter((t) => !(VALID_FEDERATIONS as readonly string[]).includes(t));
  if (invalid.length > 0) {
    return {
      error: `Invalid federation value(s): ${invalid.join(', ')}. Allowed values: all, usaw, iwf, owlcms.`,
    };
  }

  // Deduplicate preserving canonical order
  const unique = VALID_FEDERATIONS.filter((fed) => tokens.includes(fed));
  if (unique.length === VALID_FEDERATIONS.length) {
    return { mode: 'all', selected: [...VALID_FEDERATIONS], flagValue: 'all' };
  }

  return {
    mode: 'subset',
    selected: unique,
    flagValue: unique.join(','),
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    return await handleGetAdminScriptRuns(req, auth.supabaseAdmin, 'rebuild_athlete_shards');
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Athlete Shard Rebuild runs.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminUser();
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, supabaseAdmin } = auth;

    const body = await req.json().catch(() => ({}));
    const {
      source,
      entityId,
      federations = 'all',
      ids = '',
      clustersOnly = false,
      refreshBenchmarks = false,
      dryRun = false,
      limit = '',
    } = body || {};

    // Direct single-athlete rebuild from an individual athlete page
    if (source !== undefined && entityId !== undefined) {
      const resolved = await resolveAthleteInternalId(
        supabaseAdmin,
        String(source),
        String(entityId)
      );
      if ('error' in resolved) {
        return NextResponse.json(
          { success: false, error: resolved.error },
          { status: resolved.status }
        );
      }

      const cliArgs: string[] = [
        `--federation=${resolved.federation}`,
        `--ids=${resolved.internalId}`,
      ];
      if (refreshBenchmarks) cliArgs.push('--refresh-benchmarks');
      if (dryRun) cliArgs.push('--dry-run');

      const commandPreview =
        `node scripts/production/rebuild-athlete-shards.js ${cliArgs.join(' ')}`.trim();

      const { row, error } = await enqueueAdminScriptRun(supabaseAdmin, {
        scriptKey: 'rebuild_athlete_shards',
        args: cliArgs,
        commandPreview,
        triggeredBy: user.email ?? user.id,
      });

      if (error || !row) {
        return NextResponse.json(
          { success: false, error: error || 'Failed to enqueue Athlete Shard Rebuild.' },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          runId: Number(row.id),
          status: 'QUEUED',
          command: row.command_preview || commandPreview,
          resolvedFederation: resolved.federation,
          resolvedInternalId: resolved.internalId,
          athleteName: resolved.athleteName,
          run: row,
        },
        { status: 202 }
      );
    }

    const parsedFed = parseFederations(federations);
    if ('error' in parsedFed) {
      return NextResponse.json({ success: false, error: parsedFed.error }, { status: 400 });
    }

    const cliArgs: string[] = [`--federation=${parsedFed.flagValue}`];

    const rawIds = String(ids ?? '').trim();
    if (rawIds !== '') {
      if (parsedFed.mode !== 'subset' || parsedFed.selected.length !== 1) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Specific lifter IDs (--ids) require exactly one federation to be selected (USAW, IWF, or OWLCMS).',
          },
          { status: 400 }
        );
      }

      const idTokens = rawIds
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const validIds = idTokens.filter((s) => /^\d+$/.test(s) && Number(s) > 0);
      if (idTokens.length === 0 || validIds.length !== idTokens.length) {
        return NextResponse.json(
          {
            success: false,
            error: 'Provide one or more valid positive integer internal lifter IDs (comma-separated).',
          },
          { status: 400 }
        );
      }

      const uniqueIds = Array.from(new Set(validIds));
      cliArgs.push(`--ids=${uniqueIds.join(',')}`);
    }

    const rawLimit = String(limit ?? '').trim();
    if (rawLimit !== '') {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Per-federation target cap (--limit) must be a positive whole number.',
          },
          { status: 400 }
        );
      }
      cliArgs.push(`--limit=${parsedLimit}`);
    }

    if (clustersOnly) cliArgs.push('--clusters-only');
    if (refreshBenchmarks) cliArgs.push('--refresh-benchmarks');
    if (dryRun) cliArgs.push('--dry-run');

    const commandPreview = `node scripts/production/rebuild-athlete-shards.js ${cliArgs.join(' ')}`.trim();

    const { row, error } = await enqueueAdminScriptRun(supabaseAdmin, {
      scriptKey: 'rebuild_athlete_shards',
      args: cliArgs,
      commandPreview,
      triggeredBy: user.email ?? user.id,
    });

    if (error || !row) {
      return NextResponse.json(
        { success: false, error: error || 'Failed to enqueue Athlete Shard Rebuild.' },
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
