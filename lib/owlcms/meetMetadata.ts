export interface Organization {
  canonical_name: string
  short_code?: string | null
  level: string
  parent?: Organization | null
  affiliations?: { relationship_type: string, is_active: boolean, parent: Organization | null }[]
}

const scopes: Record<string, string> = {
  local: 'Local', national: 'National', regional: 'Regional',
  continental: 'Continental', international: 'International', state_provincial: 'State/Provincial'
}

function displayName(org?: Organization) {
  const name = org?.canonical_name?.trim()
  const code = org?.short_code?.trim()
  return name && code && !name.endsWith('(' + code + ')') ? name + ' (' + code + ')' : name
}

function subdivisionLabel(name?: string | null, code?: string | null) {
  const label = name?.trim()
  const iso = code?.trim()
  if (!label) return iso || undefined
  const suffix = iso?.match(/^[A-Z]{2}-([A-Z0-9]{1,3})$/)?.[1]
  return suffix ? label + ' (' + suffix + ')' : label
}

export function resolveMetadata(meet: {
  registered?: Organization | null
  organizing?: Organization | null
  organizer?: string | null
  competition_scope?: string | null
  host_country_code?: string | null
  host_subdivision_code?: string | null
  host_subdivision_name?: string | null
}) {
  const linked = [meet.registered, meet.organizing].filter((org): org is Organization => !!org)
  const regional = linked.find(org => org.level === 'regional_state_wso')
  const national = linked.find(org => org.level === 'national')
    ?? (regional?.parent?.level === 'national' ? regional.parent : undefined)
    ?? regional?.affiliations?.find(a => a.is_active && a.relationship_type === 'regional_subdivision' && a.parent?.level === 'national')?.parent
    ?? undefined
  const international = linked.find(org => ['international', 'global_international', 'intercontinental_regional'].includes(org.level))
  const continental = linked.find(org => org.level === 'continental')
  const organizer = meet.organizer?.trim()
  const duplicate = [...linked, national].some(org => org && org.level !== 'club' &&
    [org.canonical_name, org.short_code, displayName(org)].some(n => n?.trim().toLowerCase() === organizer?.toLowerCase()))
  const scope = meet.competition_scope
  return {
    state: subdivisionLabel(meet.host_subdivision_name, meet.host_subdivision_code),
    national: displayName(national),
    international: displayName(international),
    continental: displayName(continental),
    wso: displayName(regional),
    organizer: organizer && !duplicate ? organizer : undefined,
    level: scope === 'state_provincial' && meet.host_country_code === 'CAN' ? 'Provincial' : scopes[scope || '']
  }
}

export const categoryPattern = /^(.+?)[_\s]+([MF])\s*([+>]?\d+(?:\.\d+)?)$/i

export function getDivisionLabel(code: string): string {
  const p = code.trim().toUpperCase()
  if (p === 'JR' || p === 'JNR') return 'Junior'
  if (p === 'SR') return 'Senior'
  if (p === 'OPEN') return 'Open'
  if (p === 'YTH') return 'Youth'
  if (p === 'PSR') return 'Pan American Senior'
  if (p === 'P17') return 'Pan American U17'
  if (p === 'P15') return 'Pan American U15'
  if (p === 'SSR') return 'South American Senior'
  if (p === 'S20') return 'South American U20'
  if (p === 'S17') return 'South American U17'
  if (p === 'S15') return 'South American U15'
  if (p.startsWith('M') && !isNaN(Number(p.slice(1)))) return `Masters (${p.slice(1)})`
  if (p.startsWith('U') && !isNaN(Number(p.slice(1)))) return `Under ${p.slice(1)}`
  return code.trim()
}

export function formatOwlcmsWeightClass(
  rawWc: string,
  divCode: string,
  gender: 'M' | 'F',
  prefixMaxWc: Record<string, number>
): string {
  if (rawWc === '999') {
    const maxVal = prefixMaxWc[`${divCode.toUpperCase()}_${gender}`]
    return maxVal ? `+${maxVal}kg` : '+kg'
  }
  return rawWc.toLowerCase().includes('kg') ? rawWc : `${rawWc}kg`
}

export function parseOwlcmsCategoryCode(
  categoryCode: string | null | undefined,
  fallbackGender: 'M' | 'F'
): { divisionCode: string; divisionLabel: string; gender: 'M' | 'F'; rawWc: string } {
  const trimmed = (categoryCode || '').trim()
  const match = trimmed.match(categoryPattern)
  if (match) {
    const divisionCode = match[1].toUpperCase()
    const gender = match[2].toUpperCase() === 'F' ? 'F' : 'M'
    return {
      divisionCode,
      divisionLabel: getDivisionLabel(divisionCode),
      gender,
      rawWc: match[3]
    }
  }
  const parts = trimmed.split('_')
  if (parts.length >= 2) {
    const divisionCode = parts[0].toUpperCase()
    const gender = parts[1].startsWith('F') ? 'F' : parts[1].startsWith('M') ? 'M' : fallbackGender
    return {
      divisionCode,
      divisionLabel: getDivisionLabel(divisionCode),
      gender,
      rawWc: parts[1].replace(/^[MF]/i, '')
    }
  }
  return {
    divisionCode: 'OPEN',
    divisionLabel: 'Open',
    gender: fallbackGender,
    rawWc: trimmed || 'Open'
  }
}

export function divisionOf(code?: string) {
  return code?.trim().match(categoryPattern)?.[1].toUpperCase() || code?.split('_')[0]?.trim().toUpperCase()
}

export interface OwlcmsRankedResultFields {
  _officialCategoryCode?: string;
  _officialDivisionCode?: string;
  _officialDivisionLabel?: string;
  _officialTotalRank?: number | null;
  _officialSnatchRank?: number | null;
  _officialCleanJerkRank?: number | null;
  _officialOwlcmsMeetId?: number;
}

export function geographicMeasurement(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const measurement = Number(value)
  return Number.isFinite(measurement) ? measurement : null
}

export function getLinkedMeetCoordinates(
  meet: { latitude?: number | null; longitude?: number | null },
  linkedOwlcmsMeets: {
    relationship_type: string;
    latitude?: number | null;
    longitude?: number | null;
  }[]
): { latitude: number | null; longitude: number | null } {
  if (
    meet.latitude !== null &&
    meet.latitude !== undefined &&
    meet.longitude !== null &&
    meet.longitude !== undefined
  ) {
    return { latitude: meet.latitude, longitude: meet.longitude };
  }

  const fallback = linkedOwlcmsMeets.find(
    (link) =>
      (link.relationship_type === 'full_1_to_1' || link.relationship_type === 'subset_overlap') &&
      typeof link.latitude === 'number' &&
      Number.isFinite(link.latitude) &&
      typeof link.longitude === 'number' &&
      Number.isFinite(link.longitude)
  );

  if (fallback) {
    return { latitude: fallback.latitude ?? null, longitude: fallback.longitude ?? null };
  }

  return { latitude: null, longitude: null };
}

export function hasOwlcmsParticipations<
  T extends { owlcms_enrichment?: { participations?: unknown[] | null } | null }
>(results: T[]): boolean {
  return results.some(
    (r) => Array.isArray(r.owlcms_enrichment?.participations) && r.owlcms_enrichment!.participations!.length > 0
  );
}

export function buildOwlcmsParticipationGroups<
  T extends {
    result_id: number;
    gender?: string | null;
    age_category?: string | null;
    total?: string | number | null;
    body_weight_kg?: string | number | null;
    isDuplicateForAge?: boolean;
    owlcms_enrichment?: {
      owlcms_meet_id: number;
      category?: string | null;
      participations?: {
        categoryCode: string;
        championshipType?: string | null;
        totalRank: number | null;
        snatchRank: number | null;
        cleanJerkRank: number | null;
      }[];
    } | null;
  }
>(results: T[]): Record<string, Record<string, (T & OwlcmsRankedResultFields)[]>> {
  const prefixMaxWc: Record<string, number> = {};
  for (const r of results) {
    const codes: string[] = [];
    if (r.owlcms_enrichment?.category) codes.push(r.owlcms_enrichment.category);
    for (const p of r.owlcms_enrichment?.participations || []) {
      if (p.categoryCode) codes.push(p.categoryCode);
    }
    for (const code of codes) {
      const m = code.trim().match(categoryPattern);
      if (m) {
        const prefix = `${m[1].toUpperCase()}_${m[2].toUpperCase()}`;
        const num = /^[+>]/.test(m[3]) ? NaN : Number(m[3]);
        if (!isNaN(num) && num < 900 && (!prefixMaxWc[prefix] || num > prefixMaxWc[prefix])) {
          prefixMaxWc[prefix] = num;
        }
      }
    }
  }

  const sections: Record<string, Record<string, (T & OwlcmsRankedResultFields)[]>> = {
    "Men's Results by Division": {},
    "Women's Results by Division": {},
  };

  for (const r of results) {
    const parts = r.owlcms_enrichment?.participations;
    if (!Array.isArray(parts) || parts.length === 0) continue;

    const fallbackGender: 'M' | 'F' =
      r.gender?.toUpperCase() === 'F' ||
      r.age_category?.toLowerCase().includes("women's")
        ? 'F'
        : 'M';

    parts.forEach((p, idx) => {
      if (!p.categoryCode) return;
      const parsed = parseOwlcmsCategoryCode(p.categoryCode, fallbackGender);
      const wcLabel = formatOwlcmsWeightClass(
        parsed.rawWc,
        parsed.divisionCode,
        parsed.gender,
        prefixMaxWc
      );
      const sectionKey =
        parsed.gender === 'F' ? "Women's Results by Division" : "Men's Results by Division";
      const genderPrefix = parsed.gender === 'F' ? "Women's" : "Men's";
      const divKey = `${parsed.divisionLabel} ${genderPrefix} ${wcLabel}`;

      if (!sections[sectionKey][divKey]) {
        sections[sectionKey][divKey] = [];
      }
      sections[sectionKey][divKey].push({
        ...r,
        isDuplicateForAge: idx > 0,
        _officialCategoryCode: p.categoryCode,
        _officialDivisionCode: parsed.divisionCode,
        _officialDivisionLabel: parsed.divisionLabel,
        _officialTotalRank: p.totalRank ?? null,
        _officialSnatchRank: p.snatchRank ?? null,
        _officialCleanJerkRank: p.cleanJerkRank ?? null,
        _officialOwlcmsMeetId: r.owlcms_enrichment!.owlcms_meet_id,
      });
    });
  }

  for (const divisions of Object.values(sections)) {
    for (const rows of Object.values(divisions)) {
      rows.sort((a, b) => {
        const aRank =
          typeof a._officialTotalRank === 'number' && a._officialTotalRank > 0
            ? a._officialTotalRank
            : Number.POSITIVE_INFINITY;
        const bRank =
          typeof b._officialTotalRank === 'number' && b._officialTotalRank > 0
            ? b._officialTotalRank
            : Number.POSITIVE_INFINITY;
        if (aRank !== bRank) return aRank - bRank;

        const aTotal = parseFloat(String(a.total || '0'));
        const bTotal = parseFloat(String(b.total || '0'));
        if (aTotal !== bTotal) return bTotal - aTotal;

        const aBw = parseFloat(String(a.body_weight_kg || '999'));
        const bBw = parseFloat(String(b.body_weight_kg || '999'));
        return aBw - bBw;
      });
    }
  }

  return sections;
}

export function athleteCount(rows: { lifter_id?: number | null }[]) {
  return new Set(rows.map(r => r.lifter_id).filter(id => id != null)).size
}

export function competitionStats(rows: {
  lifter_id?: number | null
  category?: string | null
  participations?: { categoryCode?: string | null }[] | null
}[]) {
  let participationEntries = 0
  const categories = new Set<string>()
  for (const row of rows) {
    participationEntries += row.participations?.length ?? 0
    const codes = row.participations?.map(p => p.categoryCode?.trim()).filter(Boolean) || []
    if (!codes.length) codes.push(row.category?.trim())
    for (const code of codes) if (code) categories.add(code)
  }
  return {
    participationEntries,
    athletes: athleteCount(rows),
    divisions: new Set(Array.from(categories, divisionOf).filter(Boolean)).size,
    categories: Array.from(categories).sort()
  }
}
