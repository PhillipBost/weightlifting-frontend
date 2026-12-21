import { promisify } from 'util';
import zlib from 'zlib';

const gunzip = promisify(zlib.gunzip);

export type MeetShardFederation = 'usaw' | 'iwf' | 'owlcms';

export interface LinkedOwlcmsMeet {
  owlcms_meet_id: number;
  meet_name: string;
  start_date: string;
  end_date: string | null;
  relationship_type: 'full_1_to_1' | 'subset_overlap' | 'single_athlete_overlap';
  date_delta_days: number | null;
  exact_snatch_cj_matches: number;
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
  country?: string | null;
  venue?: string | null;
  host_country_code?: string | null;
}

export interface LinkedFederationMeet {
  federation: 'owlcms' | 'usaw' | 'iwf';
  meet_id: number | string;
  meet_name: string | null;
  start_date: string | null;
  relationship_type: 'full_1_to_1' | 'subset_overlap' | 'single_athlete_overlap';
  date_delta_days: number | null;
  exact_snatch_cj_matches: number;
  hop_distance?: number;
}

export interface OwlcmsSessionMetadata {
  session_number: number | null;
  platform_name: string | null;
  weigh_in_time: string | null;
  competition_time: string | null;
  first_snatch_time: string | null;
  last_cj_decision_time: string | null;
}

export type OwlcmsSessionsMap = Record<string, Record<string, OwlcmsSessionMetadata>>;

export interface OwlcmsParticipation {
  categoryCode: string;
  championshipType?: string | null;
  totalRank: number | null;
  snatchRank: number | null;
  cleanJerkRank: number | null;
  teamMember?: boolean;
}

export interface OwlcmsResultEnrichment {
  owlcms_meet_id: number;
  owlcms_result_id: number;
  category?: string | null;
  participations?: OwlcmsParticipation[];
  snatch_1_time: string | null;
  snatch_2_time: string | null;
  snatch_3_time: string | null;
  cj_1_time: string | null;
  cj_2_time: string | null;
  cj_3_time: string | null;
  session_name: string | null;
  lot_number: number | null;
  start_number: number | null;
  body_weight_kg?: number | null;
  scale_weight_kg: number | null;
  exact_birth_date: string | null;
  entry_total?: number | null;
  attempt_progression?: Record<string, string | number | null> | null;
}

export interface MeetShardResult<T> {
  data: T;
  shardId: string;
}

const DEFAULT_SHARD_BASE_URL = 'http://46.62.223.85:8888';
const SHARD_FETCH_TIMEOUT_MS = 3000;

const NUMERIC_MEET_FIELDS = [
  'latitude',
  'longitude',
  'elevation_meters',
  'results',
  'meet_id',
  'db_meet_id'
] as const;

const NUMERIC_LOCATION_FIELDS = [
  'latitude',
  'longitude',
  'elevation_meters'
] as const;

const NUMERIC_RESULT_FIELDS = [
  'best_snatch',
  'best_cj',
  'total',
  'snatch_lift_1',
  'snatch_lift_2',
  'snatch_lift_3',
  'cj_lift_1',
  'cj_lift_2',
  'cj_lift_3',
  'snatch_1',
  'snatch_2',
  'snatch_3',
  'cj_1',
  'cj_2',
  'cj_3',
  'body_weight_kg',
  'competition_age',
  'birth_year',
  'rank',
  'qpoints',
  'q_youth',
  'q_masters',
  'gamx_total',
  'gamx_s',
  'gamx_j',
  'gamx_u',
  'gamx_a',
  'gamx_masters',
  'gamx_sm',
  'gamx_jm',
  'best_snatch_ytd',
  'best_cj_ytd',
  'best_total_ytd',
  'snatch_successful_attempts',
  'cj_successful_attempts',
  'total_successful_attempts'
] as const;

const NUMERIC_LINKED_OWLCMS_MEET_FIELDS = [
  'owlcms_meet_id',
  'date_delta_days',
  'exact_snatch_cj_matches',
  'latitude',
  'longitude'
] as const;

const NUMERIC_OWLCMS_PARTICIPATION_FIELDS = [
  'totalRank',
  'snatchRank',
  'cleanJerkRank'
] as const;

const NUMERIC_LINKED_FEDERATION_MEET_FIELDS = [
  'date_delta_days',
  'exact_snatch_cj_matches',
  'hop_distance'
] as const;

const NUMERIC_OWLCMS_ENRICHMENT_FIELDS = [
  'owlcms_meet_id',
  'owlcms_result_id',
  'lot_number',
  'start_number',
  'body_weight_kg',
  'scale_weight_kg',
  'entry_total'
] as const;

const NUMERIC_OWLCMS_SESSION_FIELDS = [
  'session_number'
] as const;

function coerceNumericFields(record: Record<string, any>, fields: readonly string[]): void {
  for (const field of fields) {
    const val = record[field];
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) {
        record[field] = parsed;
      }
    }
  }
}

/**
 * Node-postgres (`pg`) serializes PostgreSQL `numeric`/`decimal`/`bigint` columns as strings
 * in static shards, whereas PostgREST returns JS numbers. Normalize numeric meet/result fields
 * in-place so UI components can safely call `.toFixed()` and numeric comparisons.
 */
function normalizeMeetShardPayload<T>(payload: T): T {
  if (!payload || typeof payload !== 'object') return payload;
  const obj = payload as Record<string, any>;

  if (obj.meet && typeof obj.meet === 'object') {
    coerceNumericFields(obj.meet, NUMERIC_MEET_FIELDS);
  }
  if (Array.isArray(obj.locations)) {
    for (const loc of obj.locations) {
      if (loc && typeof loc === 'object') {
        coerceNumericFields(loc, NUMERIC_LOCATION_FIELDS);
      }
    }
  }
  if (Array.isArray(obj.linked_owlcms_meets)) {
    for (const link of obj.linked_owlcms_meets) {
      if (link && typeof link === 'object') {
        coerceNumericFields(link, NUMERIC_LINKED_OWLCMS_MEET_FIELDS);
      }
    }
  }
  if (Array.isArray(obj.linked_federation_meets)) {
    for (const link of obj.linked_federation_meets) {
      if (link && typeof link === 'object') {
        coerceNumericFields(link, NUMERIC_LINKED_FEDERATION_MEET_FIELDS);
      }
    }
  }
  if (obj.owlcms_sessions && typeof obj.owlcms_sessions === 'object') {
    for (const meetSessions of Object.values(obj.owlcms_sessions)) {
      if (meetSessions && typeof meetSessions === 'object') {
        for (const sessionMeta of Object.values(meetSessions as Record<string, any>)) {
          if (sessionMeta && typeof sessionMeta === 'object') {
            coerceNumericFields(sessionMeta, NUMERIC_OWLCMS_SESSION_FIELDS);
          }
        }
      }
    }
  }
  if (Array.isArray(obj.results)) {
    for (const row of obj.results) {
      if (row && typeof row === 'object') {
        coerceNumericFields(row, NUMERIC_RESULT_FIELDS);
        if (row.owlcms_enrichment && typeof row.owlcms_enrichment === 'object') {
          coerceNumericFields(row.owlcms_enrichment, NUMERIC_OWLCMS_ENRICHMENT_FIELDS);
          if (Array.isArray(row.owlcms_enrichment.participations)) {
            for (const part of row.owlcms_enrichment.participations) {
              if (part && typeof part === 'object') {
                coerceNumericFields(part, NUMERIC_OWLCMS_PARTICIPATION_FIELDS);
              }
            }
          }
        }
      }
    }
  }

  return payload;
}

/**
 * Fetch and decompress a static meet shard (.json.gz) from the shard server.
 * Returns null on 404, timeout, network error, or parse failure so the caller
 * can fall back to Supabase.
 */
export async function fetchMeetShard<T = any>(
  federation: MeetShardFederation,
  meetId: string | number
): Promise<MeetShardResult<T> | null> {
  const cleanId = String(meetId).trim();
  if (!cleanId) return null;

  const isNumeric = /^\d+$/.test(cleanId);
  const shardId = isNumeric ? cleanId.padStart(2, '0').slice(-2) : '00';
  const baseUrl = (process.env.SHARD_BASE_URL || DEFAULT_SHARD_BASE_URL).replace(/\/+$/, '');
  const shardUrl = `${baseUrl}/meets/${federation}/${shardId}/${encodeURIComponent(cleanId)}.json.gz`;

  try {
    const res = await fetch(shardUrl, {
      next: { revalidate: 0 },
      signal: AbortSignal.timeout(SHARD_FETCH_TIMEOUT_MS),
      headers: {
        'Accept-Encoding': 'gzip',
        'Cache-Control': 'no-store'
      }
    });

    if (!res.ok) {
      return null;
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0) {
      return null;
    }

    let decompressed: Buffer;
    if (buffer[0] === 0x7b) {
      decompressed = buffer;
    } else {
      try {
        decompressed = await gunzip(buffer);
      } catch (gzErr) {
        if (buffer.toString('utf8').trim().startsWith('{')) {
          decompressed = buffer;
        } else {
          console.warn(`[MEET SHARD GUNZIP FAILED for ${shardUrl}]:`, gzErr);
          return null;
        }
      }
    }

    const data = normalizeMeetShardPayload(JSON.parse(decompressed.toString('utf8')) as T);
    return { data, shardId };
  } catch (err) {
    console.warn(`[MEET SHARD FETCH FAILED for ${federation}/${cleanId}]:`, err);
    return null;
  }
}
