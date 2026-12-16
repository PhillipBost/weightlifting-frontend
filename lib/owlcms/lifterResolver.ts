import type { SupabaseClient } from '@supabase/supabase-js';

// Canonical International Olympic Committee (IOC) 3-letter member codes
const IOC_MEMBER_CODES = new Set([
  'AFG', 'ALB', 'ALG', 'AND', 'ANG', 'ANT', 'ARG', 'ARM', 'ARU', 'ASA',
  'AUS', 'AUT', 'AZE', 'BAH', 'BAN', 'BAR', 'BDI', 'BEL', 'BEN', 'BER',
  'BHU', 'BIH', 'BIZ', 'BLR', 'BOL', 'BOT', 'BRA', 'BRN', 'BRU', 'BUL',
  'BUR', 'CAF', 'CAM', 'CAN', 'CAY', 'CGO', 'CHA', 'CHI', 'CHN', 'CIV',
  'CMR', 'COD', 'COK', 'COL', 'COM', 'CPV', 'CRC', 'CRO', 'CUB', 'CYP',
  'CZE', 'DEN', 'DJI', 'DMA', 'DOM', 'ECU', 'EGY', 'ERI', 'ESA', 'ESP',
  'EST', 'ETH', 'FIJ', 'FIN', 'FRA', 'FSM', 'GAB', 'GAM', 'GBR', 'GBS',
  'GEO', 'GEQ', 'GER', 'GHA', 'GRE', 'GRN', 'GUA', 'GUI', 'GUM', 'GUY',
  'HAI', 'HKG', 'HON', 'HUN', 'INA', 'IND', 'IRI', 'IRL', 'IRQ', 'ISL',
  'ISR', 'ISV', 'ITA', 'IVB', 'JAM', 'JOR', 'JPN', 'KAZ', 'KEN', 'KGZ',
  'KIR', 'KOR', 'KSA', 'KUW', 'LAO', 'LAT', 'LBA', 'LBN', 'LBR', 'LCA',
  'LES', 'LIE', 'LTU', 'LUX', 'MAD', 'MAR', 'MAS', 'MAW', 'MDA', 'MDV',
  'MEX', 'MGL', 'MHL', 'MKD', 'MLI', 'MLT', 'MNE', 'MON', 'MOZ', 'MRI',
  'MTN', 'MYA', 'NAM', 'NCA', 'NED', 'NEP', 'NGR', 'NIG', 'NOR', 'NRU',
  'NZL', 'OMA', 'PAK', 'PAN', 'PAR', 'PER', 'PHI', 'PLE', 'PLW', 'PNG',
  'POL', 'POR', 'PRK', 'PUR', 'QAT', 'ROU', 'RSA', 'RUS', 'RWA', 'SAM',
  'SEN', 'SEY', 'SGP', 'SKN', 'SLE', 'SLO', 'SMR', 'SOL', 'SOM', 'SRB',
  'SRI', 'SSD', 'STP', 'SUD', 'SUI', 'SUR', 'SVK', 'SWE', 'SWZ', 'SYR',
  'TAN', 'TGA', 'THA', 'TJK', 'TKM', 'TLS', 'TOG', 'TPE', 'TTO', 'TUN',
  'TUR', 'TUV', 'UAE', 'UGA', 'UKR', 'URU', 'USA', 'UZB', 'VAN', 'VEN',
  'VIE', 'VIN', 'YEM', 'ZAM', 'ZIM',
]);

const ISO2_TO_IOC_MAP: Record<string, string> = {
  AF: 'AFG', AL: 'ALB', DZ: 'ALG', AD: 'AND', AO: 'ANG', AN: 'ANT', AR: 'ARG',
  AM: 'ARM', AW: 'ARU', AS: 'ASA', AU: 'AUS', AT: 'AUT', AZ: 'AZE', BS: 'BAH',
  BD: 'BAN', BB: 'BAR', BI: 'BDI', BE: 'BEL', BJ: 'BEN', BM: 'BER', BT: 'BHU',
  BA: 'BIH', BZ: 'BIZ', BY: 'BLR', BO: 'BOL', BW: 'BOT', BR: 'BRA', BH: 'BRN',
  BN: 'BRU', BG: 'BUL', BF: 'BUR', CF: 'CAF', KH: 'CAM', CA: 'CAN', KY: 'CAY',
  CG: 'CGO', TD: 'CHA', CL: 'CHI', CN: 'CHN', CI: 'CIV', CM: 'CMR', CD: 'COD',
  CK: 'COK', CO: 'COL', KM: 'COM', CV: 'CPV', CR: 'CRC', HR: 'CRO', CU: 'CUB',
  CY: 'CYP', CZ: 'CZE', DK: 'DEN', DJ: 'DJI', DM: 'DMA', DO: 'DOM', EC: 'ECU',
  EG: 'EGY', ER: 'ERI', SV: 'ESA', ES: 'ESP', EE: 'EST', ET: 'ETH', FJ: 'FIJ',
  FI: 'FIN', FR: 'FRA', FM: 'FSM', GA: 'GAB', GM: 'GAM', GB: 'GBR', GW: 'GBS',
  GE: 'GEO', GQ: 'GEQ', DE: 'GER', GH: 'GHA', GR: 'GRE', GD: 'GRN', GT: 'GUA',
  GN: 'GUI', GU: 'GUM', GY: 'GUY', HT: 'HAI', HK: 'HKG', HN: 'HON', HU: 'HUN',
  ID: 'INA', IN: 'IND', IR: 'IRI', IE: 'IRL', IQ: 'IRQ', IS: 'ISL', IL: 'ISR',
  VI: 'ISV', IT: 'ITA', VG: 'IVB', JM: 'JAM', JO: 'JOR', JP: 'JPN', KZ: 'KAZ',
  KE: 'KEN', KG: 'KGZ', KI: 'KIR', KR: 'KOR', SA: 'KSA', KW: 'KUW', LA: 'LAO',
  LV: 'LAT', LY: 'LBA', LB: 'LBN', LR: 'LBR', LC: 'LCA', LS: 'LES', LI: 'LIE',
  LT: 'LTU', LU: 'LUX', MG: 'MAD', MA: 'MAR', MY: 'MAS', MW: 'MAW', MD: 'MDA',
  MV: 'MDV', MX: 'MEX', MN: 'MGL', MH: 'MHL', MK: 'MKD', ML: 'MLI', MT: 'MLT',
  ME: 'MNE', MC: 'MON', MZ: 'MOZ', MU: 'MRI', MR: 'MTN', MM: 'MYA', NA: 'NAM',
  NI: 'NCA', NL: 'NED', NP: 'NEP', NG: 'NGR', NE: 'NIG', NO: 'NOR', NR: 'NRU',
  NZ: 'NZL', OM: 'OMA', PK: 'PAK', PA: 'PAN', PY: 'PAR', PE: 'PER', PH: 'PHI',
  PS: 'PLE', PW: 'PLW', PG: 'PNG', PL: 'POL', PT: 'POR', KP: 'PRK', PR: 'PUR',
  QA: 'QAT', RO: 'ROU', ZA: 'RSA', RU: 'RUS', RW: 'RWA', WS: 'SAM', SN: 'SEN',
  SC: 'SEY', SG: 'SGP', KN: 'SKN', SL: 'SLE', SI: 'SLO', SM: 'SMR', SB: 'SOL',
  SO: 'SOM', RS: 'SRB', LK: 'SRI', SS: 'SSD', ST: 'STP', SD: 'SUD', CH: 'SUI',
  SR: 'SUR', SK: 'SVK', SE: 'SWE', SZ: 'SWZ', SY: 'SYR', TZ: 'TAN', TO: 'TGA',
  TH: 'THA', TJ: 'TJK', TM: 'TKM', TL: 'TLS', TG: 'TOG', TW: 'TPE', TT: 'TTO',
  TN: 'TUN', TR: 'TUR', TV: 'TUV', AE: 'UAE', UG: 'UGA', UA: 'UKR', UY: 'URU',
  US: 'USA', UZ: 'UZB', VU: 'VAN', VE: 'VEN', VN: 'VIE', VC: 'VIN', YE: 'YEM',
  ZM: 'ZAM', ZW: 'ZIM',
};

const COUNTRY_NAME_TO_IOC: Record<string, string> = {
  argentina: 'ARG', australia: 'AUS', austria: 'AUT', belgium: 'BEL',
  brazil: 'BRA', brasil: 'BRA', bulgaria: 'BUL', canada: 'CAN',
  chile: 'CHI', china: 'CHN', colombia: 'COL', 'costa rica': 'CRC',
  croatia: 'CRO', cuba: 'CUB', 'czech republic': 'CZE', czechia: 'CZE',
  denmark: 'DEN', 'dominican republic': 'DOM', ecuador: 'ECU', egypt: 'EGY',
  'el salvador': 'ESA', finland: 'FIN', france: 'FRA', georgia: 'GEO',
  germany: 'GER', 'great britain': 'GBR', greece: 'GRE', guatemala: 'GUA',
  hungary: 'HUN', iceland: 'ISL', india: 'IND', indonesia: 'INA',
  iran: 'IRI', ireland: 'IRL', israel: 'ISR', italy: 'ITA',
  japan: 'JPN', kazakhstan: 'KAZ', 'south korea': 'KOR', korea: 'KOR',
  latvia: 'LAT', lithuania: 'LTU', mexico: 'MEX', 'méxico': 'MEX',
  netherlands: 'NED', 'new zealand': 'NZL', norway: 'NOR', panama: 'PAN',
  peru: 'PER', 'perú': 'PER', philippines: 'PHI', poland: 'POL',
  portugal: 'POR', 'puerto rico': 'PUR', qatar: 'QAT', romania: 'ROU',
  'south africa': 'RSA', spain: 'ESP', sweden: 'SWE', switzerland: 'SUI',
  taiwan: 'TPE', 'chinese taipei': 'TPE', thailand: 'THA', turkey: 'TUR',
  'türkiye': 'TUR', ukraine: 'UKR', 'united kingdom': 'GBR',
  'united states': 'USA', 'united states of america': 'USA',
  uruguay: 'URU', uzbekistan: 'UZB', venezuela: 'VEN', vietnam: 'VIE',
};

export function normalizeToIocCountryCode(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (IOC_MEMBER_CODES.has(upper)) return upper;
  if (ISO2_TO_IOC_MAP[upper]) return ISO2_TO_IOC_MAP[upper];
  const lower = trimmed.toLowerCase();
  if (COUNTRY_NAME_TO_IOC[lower]) return COUNTRY_NAME_TO_IOC[lower];
  return null;
}

/**
 * Resolves a human-readable OWLCMS club name while guarding against raw numeric
 * OWLCMS Version 1 team.id hashes (e.g. "-773509932").
 */
export function resolveOwlcmsClubName(
  ath: Record<string, any>,
  teamMap: Map<string, string>
): string | null {
  const sanitize = (raw: unknown): string | null => {
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    if (!str) return null;
    if (/^-?\d+$/.test(str)) {
      const mapped = teamMap.get(str);
      if (mapped && !/^-?\d+$/.test(mapped.trim())) {
        return mapped.trim();
      }
      return null;
    }
    return str;
  };

  const fromClub = sanitize(ath?.club);
  if (fromClub) return fromClub;

  if (ath?.team !== undefined && ath?.team !== null) {
    const mapped = teamMap.get(String(ath.team));
    const fromTeam = sanitize(mapped ?? ath.team);
    if (fromTeam) return fromTeam;
  }

  return null;
}

/**
 * Strictly resolve a canonical 3-letter IOC country code from an OWLCMS athlete record.
 * Splits comma-separated federationCodes (e.g. "AUS,QLD" -> "AUS") and never falls
 * back to raw non-IOC strings such as "QC", "QCM", or "IWF,PanAm,CWF,WCH,FHQ".
 */
export function resolveOwlcmsCountryCode(
  ath: Record<string, any>,
  teamMap: Map<string, string>
): string | null {
  if (ath.federationCodes && typeof ath.federationCodes === 'string') {
    const tokens = ath.federationCodes.split(',').map((t: string) => t.trim()).filter(Boolean);
    for (const tok of tokens) {
      const ioc = normalizeToIocCountryCode(tok);
      if (ioc) return ioc;
    }
  }
  if (ath.country && typeof ath.country === 'string') {
    const ioc = normalizeToIocCountryCode(ath.country);
    if (ioc) return ioc;
  }
  if (ath.team !== undefined && teamMap.has(String(ath.team))) {
    const ioc = normalizeToIocCountryCode(teamMap.get(String(ath.team)));
    if (ioc) return ioc;
  }
  if (ath.club && typeof ath.club === 'string') {
    const ioc = normalizeToIocCountryCode(ath.club);
    if (ioc) return ioc;
  }
  return null;
}

export function normalizeAthleteNameForMatch(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isCompatibleAthleteName(nameA: string, nameB: string): boolean {
  const a = normalizeAthleteNameForMatch(nameA);
  const b = normalizeAthleteNameForMatch(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++;
  }
  return shared / Math.max(tokensA.size, tokensB.size) >= 0.5;
}

/**
 * Resolve the federation that issues athlete membership numbers for a meet.
 * A provincial/state governing body (level = 'regional_state_wso') on
 * organizer_federation_id takes precedence over national federation_id.
 */
export async function resolveIssuingFederationId(
  supabaseAdmin: SupabaseClient,
  federationId: string | null,
  organizerFederationId: string | null
): Promise<string | null> {
  const ids = [organizerFederationId, federationId].filter((id): id is string => Boolean(id));
  if (ids.length === 0) return null;

  const { data: feds } = await supabaseAdmin
    .from('federation_registry')
    .select('id, level')
    .in('id', ids);

  const byId = new Map((feds || []).map((f: any) => [f.id, f.level]));

  if (organizerFederationId && byId.get(organizerFederationId) === 'regional_state_wso') {
    return organizerFederationId;
  }
  if (federationId) {
    const level = byId.get(federationId);
    if (level === 'national' || level === 'regional_state_wso') {
      return federationId;
    }
  }
  return null;
}

interface ExistingLifterCandidate {
  lifter_id: number;
  athlete_name: string;
  gender: string | null;
  birth_year: number | null;
  exact_birth_date: string | null;
  country_code: string | null;
  membership_number: string | null;
}

export interface ResolveLiftersInput {
  athletes: any[];
  teamMap: Map<string, string>;
  membershipFederationId: string | null;
  normalizeDate: (raw: any) => string | null;
}

export interface ResolveLiftersResult {
  lifterIdsByIndex: Array<number | null>;
  countryCodesByIndex: Array<string | null>;
  liftersCreatedCount: number;
  liftersReusedCount: number;
  createdLifterIds: number[];
}

/**
 * Batch-resolve or insert OWLCMS lifters for an uploaded meet.
 * Reuses an existing lifter when (membership_federation_id, membership_number,
 * gender, birth_year) matches AND normalized athlete names are compatible.
 */
export async function resolveOrInsertOwlcmsLifters(
  supabaseAdmin: SupabaseClient,
  input: ResolveLiftersInput
): Promise<ResolveLiftersResult> {
  const { athletes, teamMap, membershipFederationId, normalizeDate } = input;
  const lifterIdsByIndex: Array<number | null> = new Array(athletes.length).fill(null);
  const countryCodesByIndex: Array<string | null> = new Array(athletes.length).fill(null);

  if (athletes.length === 0) {
    return {
      lifterIdsByIndex,
      countryCodesByIndex,
      liftersCreatedCount: 0,
      liftersReusedCount: 0,
      createdLifterIds: [],
    };
  }

  // Parse all incoming athletes once
  const parsed = athletes.map((ath: any, index: number) => {
    const firstName = ath.firstName?.trim() || '';
    const lastName = ath.lastName?.trim() || '';
    const athleteName = `${firstName} ${lastName}`.trim() || 'Unknown Athlete';
    const gender = ath.gender?.trim().toUpperCase() || null;
    const exactBirthDate = normalizeDate(ath.isoBirthDate || ath.fullBirthDate || ath.birthDate);
    const birthYear = exactBirthDate
      ? parseInt(exactBirthDate.split('-')[0], 10)
      : (ath.yearOfBirth || ath.birthYear ? parseInt(String(ath.yearOfBirth || ath.birthYear), 10) : null);

    const clubName = resolveOwlcmsClubName(ath, teamMap);

    const countryCode = resolveOwlcmsCountryCode(ath, teamMap);
    const membership = (ath.membership || ath.membershipNumber || '').toString().trim() || null;
    countryCodesByIndex[index] = countryCode;

    return {
      index,
      ath,
      firstName,
      lastName,
      athleteName,
      gender,
      exactBirthDate,
      birthYear: Number.isNaN(birthYear as number) ? null : birthYear,
      clubName,
      countryCode,
      membership,
    };
  });

  // Batch-prefetch existing lifters for this issuing federation + membership numbers
  let supportsMembershipFedColumn = true;
  const candidatesByMemKey = new Map<string, ExistingLifterCandidate[]>();

  if (membershipFederationId) {
    const uniqueMemberships = Array.from(
      new Set(parsed.map((p) => p.membership).filter((m): m is string => Boolean(m)))
    );

    if (uniqueMemberships.length > 0) {
      const CHUNK = 200;
      for (let i = 0; i < uniqueMemberships.length; i += CHUNK) {
        const chunk = uniqueMemberships.slice(i, i + CHUNK);
        const { data, error } = await supabaseAdmin
          .from('owlcms_lifters')
          .select('lifter_id, athlete_name, gender, birth_year, exact_birth_date, country_code, membership_number')
          .eq('membership_federation_id', membershipFederationId)
          .in('membership_number', chunk);

        if (error) {
          if (
            error.code === '42703' ||
            error.code === 'PGRST204' ||
            String(error.message || '').includes('membership_federation_id')
          ) {
            supportsMembershipFedColumn = false;
            break;
          }
          throw new Error(`Lifters prefetch error: ${error.message}`);
        }

        for (const row of (data || []) as ExistingLifterCandidate[]) {
          if (!row.membership_number || !row.gender || !row.birth_year) continue;
          const key = `${row.membership_number}|${row.gender}|${row.birth_year}`;
          const list = candidatesByMemKey.get(key) || [];
          list.push(row);
          candidatesByMemKey.set(key, list);
        }
      }
    }
  }

  // Partition into reused vs new lifters (also deduplicating within the same meet file)
  const toInsertIndices: number[] = [];
  const toInsertRows: Record<string, any>[] = [];
  const inBatchNewByKey = new Map<string, Array<{ athleteName: string; batchPos: number }>>();
  const inBatchDuplicateOf = new Map<number, number>(); // athlete index -> batchPos in toInsertRows
  const enrichQueue: Array<{ lifter_id: number; updates: Record<string, any> }> = [];
  let liftersReusedCount = 0;

  for (const p of parsed) {
    let matched: ExistingLifterCandidate | null = null;

    if (supportsMembershipFedColumn && membershipFederationId && p.membership && p.gender && p.birthYear) {
      const key = `${p.membership}|${p.gender}|${p.birthYear}`;
      const candidates = candidatesByMemKey.get(key) || [];
      if (candidates.length > 0) {
        const targetNorm = normalizeAthleteNameForMatch(p.athleteName);
        matched =
          candidates.find((c) => normalizeAthleteNameForMatch(c.athlete_name) === targetNorm) ||
          candidates.find((c) => isCompatibleAthleteName(c.athlete_name, p.athleteName)) ||
          null;
      }

      if (!matched) {
        const inBatch = inBatchNewByKey.get(key) || [];
        const dupInBatch = inBatch.find((b) => isCompatibleAthleteName(b.athleteName, p.athleteName));
        if (dupInBatch) {
          inBatchDuplicateOf.set(p.index, dupInBatch.batchPos);
          liftersReusedCount++;
          continue;
        }
      }
    }

    if (matched) {
      lifterIdsByIndex[p.index] = matched.lifter_id;
      liftersReusedCount++;

      const updates: Record<string, any> = {};
      if (
        p.exactBirthDate &&
        !p.exactBirthDate.endsWith('-01-01') &&
        (!matched.exact_birth_date || String(matched.exact_birth_date).endsWith('-01-01'))
      ) {
        updates.exact_birth_date = p.exactBirthDate;
        matched.exact_birth_date = p.exactBirthDate;
      }
      if (p.countryCode && !matched.country_code) {
        updates.country_code = p.countryCode;
        matched.country_code = p.countryCode;
      }
      if (Object.keys(updates).length > 0) {
        enrichQueue.push({ lifter_id: matched.lifter_id, updates });
      }
    } else {
      const batchPos = toInsertRows.length;
      const row: Record<string, any> = {
        athlete_name: p.athleteName,
        first_name: p.firstName || null,
        last_name: p.lastName || null,
        gender: p.gender,
        birth_year: p.birthYear,
        exact_birth_date: p.exactBirthDate,
        country_code: p.countryCode,
        club_name: p.clubName,
        membership_number: p.membership,
        raw_payload: p.ath,
      };
      if (supportsMembershipFedColumn && p.membership && membershipFederationId) {
        row.membership_federation_id = membershipFederationId;
      }

      toInsertIndices.push(p.index);
      toInsertRows.push(row);

      if (supportsMembershipFedColumn && membershipFederationId && p.membership && p.gender && p.birthYear) {
        const key = `${p.membership}|${p.gender}|${p.birthYear}`;
        const list = inBatchNewByKey.get(key) || [];
        list.push({ athleteName: p.athleteName, batchPos });
        inBatchNewByKey.set(key, list);
      }
    }
  }

  // Bulk insert genuinely new lifters
  let createdLifterIds: number[] = [];
  if (toInsertRows.length > 0) {
    let { data: lData, error: lError } = await supabaseAdmin
      .from('owlcms_lifters')
      .insert(toInsertRows)
      .select('lifter_id');

    if (
      lError &&
      (lError.code === '42703' ||
        lError.code === 'PGRST204' ||
        String(lError.message || '').includes('membership_federation_id'))
    ) {
      for (const r of toInsertRows) delete r.membership_federation_id;
      const retry = await supabaseAdmin
        .from('owlcms_lifters')
        .insert(toInsertRows)
        .select('lifter_id');
      lData = retry.data;
      lError = retry.error;
    }

    if (lError) {
      throw new Error(`Bulk lifters insert error: ${lError.message}`);
    }

    const inserted = (lData || []) as Array<{ lifter_id: number }>;
    createdLifterIds = inserted.map((r) => r.lifter_id);
    for (let k = 0; k < toInsertIndices.length; k++) {
      lifterIdsByIndex[toInsertIndices[k]] = inserted[k]?.lifter_id ?? null;
    }
    for (const [athIndex, batchPos] of inBatchDuplicateOf.entries()) {
      lifterIdsByIndex[athIndex] = inserted[batchPos]?.lifter_id ?? null;
    }
  }

  // Apply non-destructive enrichments on reused lifters
  for (const item of enrichQueue) {
    await supabaseAdmin
      .from('owlcms_lifters')
      .update(item.updates)
      .eq('lifter_id', item.lifter_id);
  }

  // Non-fatally enqueue newly created OWLCMS lifters for symmetrical evaluation
  // against USAW, IWF, and intra-OWLCMS peers
  if (createdLifterIds.length > 0) {
    try {
      const OWLCMS_FED_ID = 'd3eeeb41-1eb5-43e9-89cc-80eba58c2bf5';
      const TARGET_FED_IDS = [
        '558e6d2b-e5a9-4503-a9f0-2ea2336d70c9', // USAW
        '754a4b29-bdea-4754-8b00-01a7a46bc58d', // IWF
        OWLCMS_FED_ID,                          // OWLCMS (intra-OWLCMS)
      ];
      const evalRows: Array<{
        source_federation_id: string;
        source_athlete_id: number;
        target_federation_id: string;
        status: string;
        algorithm_version: string;
      }> = [];
      for (const lid of createdLifterIds) {
        for (const targetFedId of TARGET_FED_IDS) {
          evalRows.push({
            source_federation_id: OWLCMS_FED_ID,
            source_athlete_id: lid,
            target_federation_id: targetFedId,
            status: 'PENDING',
            algorithm_version: 'v3.0-strict-physics-symmetrical',
          });
        }
      }
      const EVAL_CHUNK = 500;
      for (let i = 0; i < evalRows.length; i += EVAL_CHUNK) {
        await supabaseAdmin
          .from('athlete_linking_evaluations')
          .upsert(evalRows.slice(i, i + EVAL_CHUNK), {
            onConflict: 'source_federation_id,source_athlete_id,target_federation_id',
            ignoreDuplicates: true,
          });
      }
    } catch (evalErr: any) {
      console.warn(`[OWLCMS_LIFTER_RESOLVER] Non-fatal evaluation enqueue warning: ${evalErr?.message || evalErr}`);
    }
  }

  return {
    lifterIdsByIndex,
    countryCodesByIndex,
    liftersCreatedCount: createdLifterIds.length,
    liftersReusedCount,
    createdLifterIds,
  };
}
