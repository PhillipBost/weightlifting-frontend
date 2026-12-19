interface Score {
  lifter_id: number
  result_id: number
  total: number | null
  body_weight_kg: number | null
  competition_age?: number | null
  birth_year: number | null
}

function compareTotals(a: Score, b: Score) {
  return (b.total ?? 0) - (a.total ?? 0)
    || (a.body_weight_kg ?? Infinity) - (b.body_weight_kg ?? Infinity)
    || a.result_id - b.result_id
}

export function uniqueScores<T extends Score>(scores: T[]) {
  const best = new Map<string, T>()
  for (const score of scores) {
    const key = score.lifter_id == null ? 'result-' + score.result_id : String(score.lifter_id)
    const previous = best.get(key)
    if (!previous || compareTotals(score, previous) < 0) best.set(key, score)
  }
  return [...best.values()]
}

interface Entry {
  result: Score
  gender: string
  weightClass: string
  divisionLabel: string
  totalRank: number | null
  snatchRank: number | null
  cleanJerkRank: number | null
}

export function analyticsEntries<T extends Entry>(entries: T[], year: number): T[] {
  const groups = new Map<string, Map<string, T>>()
  for (const entry of entries) {
    const r = entry.result
    const age = r.competition_age ?? (r.birth_year ? year - r.birth_year : 0)
    const labels = new Set(['All Ages'])
    if (age > 0 && Number.isInteger(age)) {
      if (age >= 15) labels.add('Senior')
      if (age >= 15 && age <= 20) labels.add('Junior')
      if (age <= 17) {
        labels.add('Youth')
        labels.add(age <= 13 ? '13 Under Age Group' : age <= 15 ? '14-15 Age Group' : '16-17 Age Group')
      }
      if (age >= 35) {
        const start = Math.floor(age / 5) * 5
        labels.add(age >= 80 ? 'Masters (80+)' : 'Masters (' + start + '-' + (start + 4) + ')')
      }
    }
    labels.add(entry.divisionLabel)
    for (const divisionLabel of labels) {
      const key = JSON.stringify([entry.gender, entry.weightClass, divisionLabel])
      let group = groups.get(key)
      if (!group) {
        group = new Map<string, T>()
        groups.set(key, group)
      }
      const id = r.lifter_id == null ? 'result-' + r.result_id : String(r.lifter_id)
      const previous = group.get(id)
      if (!previous || compareTotals(r, previous.result) < 0) {
        group.set(id, { ...entry, divisionLabel, totalRank: null, snatchRank: null, cleanJerkRank: null })
      }
    }
  }
  return [...groups.values()].flatMap(group => {
    const rows = [...group.values()].sort((a, b) => compareTotals(a.result, b.result))
    let place = 0
    for (const row of rows) {
      if ((row.result.total ?? 0) > 0) row.totalRank = ++place
    }
    return rows
  })
}
