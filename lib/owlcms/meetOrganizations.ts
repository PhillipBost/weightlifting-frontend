import type { SupabaseClient } from '@supabase/supabase-js'
import type { Organization } from './meetMetadata'

interface Links {
  federation_id: string | null
  organizer_federation_id: string | null
}

const fields = 'id, canonical_name, short_code, level'

// Resolve all archive rows in batches, keeping missing relationships independent of meet results.
export async function loadOrganizations(client: SupabaseClient, meets: Links[]) {
  const ids = new Set(meets.flatMap(m => [m.federation_id, m.organizer_federation_id]).filter((id): id is string => !!id))
  const registry = new Map<string, Organization>()
  if (ids.size) {
    const { data, error } = await client.from('federation_registry')
      .select(`${fields}, parent_federation_id,
        affiliations:federation_affiliations!federation_affiliations_child_id_fkey(
          relationship_type, is_active,
          parent:federation_registry!federation_affiliations_parent_id_fkey(${fields})
        )`)
      .in('id', Array.from(ids))
    if (error) console.warn('Meet organization lookup failed', error.message)
    const rows = (data || []) as unknown as (Organization & { id: string, parent_federation_id: string | null })[]
    for (const row of rows) registry.set(row.id, row)
    const missing = new Set(rows.map(row => row.parent_federation_id).filter((id): id is string => !!id && !registry.has(id)))
    if (missing.size) {
      const parents = await client.from('federation_registry').select(fields).in('id', Array.from(missing))
      if (parents.error) console.warn('Parent federation lookup failed', parents.error.message)
      for (const parent of parents.data || []) registry.set(parent.id, parent)
    }
    for (const row of rows) {
      if (row.parent_federation_id) row.parent = registry.get(row.parent_federation_id)
    }
  }
  return (meet: Links) => ({
    registered: registry.get(meet.federation_id || ''),
    organizing: registry.get(meet.organizer_federation_id || '')
  })
}
