import test from 'node:test'
import assert from 'node:assert/strict'
import { analyticsEntries, uniqueScores } from '../lib/owlcms/analytics.ts'

function entry(id, age, total, divisionLabel = 'Senior') {
  return {
    gender: 'F', weightClass: '48kg', divisionLabel, totalRank: 9,
    result: { lifter_id: id, result_id: id, competition_age: age, total }
  }
}

test('meet 37 Senior registrations expand into overlapping analytical divisions', () => {
  const source = [entry(2452, 16, 156), entry(2335, 19, null)]
  const rows = analyticsEntries(source, 2026)
  for (const name of ['All Ages', 'Senior', 'Junior']) {
    assert.deepEqual(rows.filter(e => e.divisionLabel === name).map(e => e.totalRank), [1, null])
  }
  for (const name of ['Youth', '16-17 Age Group']) {
    assert.deepEqual(rows.filter(e => e.divisionLabel === name).map(e => e.result.lifter_id), [2452])
  }
  assert.equal(source[0].totalRank, 9)
})

test('duplicate registrations and other classes do not inflate ranks', () => {
  const source = [entry(1, 20, 150), entry(1, 20, 150, 'Junior'), entry(2, 21, 180),
    { ...entry(3, 19, 190), weightClass: '53kg' }, { ...entry(4, 19, 180), gender: 'M' }]
  const rows = analyticsEntries(source, 2026).filter(e => e.result.lifter_id === 1)
  assert.deepEqual(rows.map(e => [e.divisionLabel, e.totalRank]), [['All Ages', 2], ['Senior', 2], ['Junior', 1]])
  assert.equal(uniqueScores(source.map(e => e.result)).length, 4)
})

test('competition year determines Masters bands when only birth year is available', () => {
  const athlete = entry(1, null, 0, 'Open')
  const labels = () => analyticsEntries([athlete], 2026).map(e => e.divisionLabel)
  assert.deepEqual(labels(), ['All Ages', 'Open'])
  athlete.result.birth_year = 1991
  assert.ok(labels().includes('Masters (35-39)'))
  athlete.result.birth_year = 1946
  assert.ok(labels().includes('Masters (80+)'))
})
