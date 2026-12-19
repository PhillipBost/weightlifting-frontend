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

export function divisionOf(code?: string) {
  return code?.trim().match(categoryPattern)?.[1].toUpperCase() || code?.split('_')[0]?.trim().toUpperCase()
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
