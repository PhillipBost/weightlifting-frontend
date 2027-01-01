import test from 'node:test'
import assert from 'node:assert/strict'
import { geographicMeasurement, getLinkedMeetCoordinates, competitionStats, resolveMetadata, categoryPattern } from '../lib/owlcms/meetMetadata.ts'

const national = { canonical_name: 'Weightlifting Canada Haltérophilie', short_code: 'WCH', level: 'national' }
const regional = { canonical_name: "Fédération d'haltérophilie du Québec", short_code: null, level: 'regional_state_wso' }

test('meet 37 organization roles and provincial scope remain independent', () => {
  const metadata = resolveMetadata({
    registered: national, organizing: regional, organizer: 'Club Gros-Bill',
    competition_scope: 'state_provincial', host_country_code: 'CAN'
  })
  assert.equal(metadata.national, 'Weightlifting Canada Haltérophilie (WCH)')
  assert.equal(metadata.wso, regional.canonical_name)
  assert.equal(metadata.organizer, 'Club Gros-Bill')
  assert.equal(metadata.level, 'Provincial')
  assert.equal(metadata.state, undefined)
})

test('national links do not imply a region or competition scope', () => {
  const metadata = resolveMetadata({ registered: national, organizer: national.canonical_name, competition_scope: 'unknown' })
  assert.equal(metadata.wso, undefined)
  assert.equal(metadata.level, undefined)
  assert.equal(metadata.organizer, undefined)
})

test('regional links resolve a national parent directly or by active subdivision affiliation', () => {
  const link = { parent: national, relationship_type: 'regional_subdivision', is_active: true }
  for (const relation of [{ parent: national }, { affiliations: [link] }]) {
    assert.equal(resolveMetadata({ registered: { ...regional, ...relation } }).national, national.canonical_name + ' (WCH)')
  }
  assert.equal(resolveMetadata({ organizing: { ...regional, affiliations: [{ ...link, is_active: false }] } }).national, undefined)
})

test('meet 37 audited category list with 58 synthetic competitors', () => {
  const codes = [
    ...[49, 53, 57, 61, 69, 77, 86].map(w => 'SR F ' + w),
    ...[65, 70, 75, 85, 95, 110, '>110'].map(w => 'SR M ' + w)
  ]
  for (const code of codes) assert.match(code, categoryPattern)
  const results = Array.from({ length: 58 }, (_, i) => ({
    lifter_id: i + 1, participations: [{ categoryCode: codes[i % codes.length] }]
  }))
  assert.deepEqual(competitionStats(results), { athletes: 58, participationEntries: 58, divisions: 1, categories: codes.sort() })
})

test('multiple Divisions, repeated athletes, missing codes and result-only categories', () => {
  const stats = competitionStats([
    { lifter_id: 1, participations: [{ categoryCode: 'JR_F49' }, { categoryCode: 'SR_F49' }] },
    { lifter_id: 1, category: 'SR_F49' },
    { lifter_id: 2, category: 'SR_M+110', participations: [] },
    { lifter_id: null, category: null }
  ])
  assert.deepEqual(stats, { athletes: 2, participationEntries: 2, divisions: 2, categories: ['JR_F49', 'SR_F49', 'SR_M+110'] })
})

test('host subdivision and regional organization are independent', () => {
  const host = { host_subdivision_name: 'Québec', host_subdivision_code: 'CA-QC' }
  assert.equal(resolveMetadata(host).state, 'Québec (QC)')
  assert.equal(resolveMetadata(host).wso, undefined)
  assert.equal(resolveMetadata({ ...host, host_subdivision_code: null }).state, 'Québec')
  assert.equal(resolveMetadata({ ...host, host_subdivision_name: null }).state, 'CA-QC')
  const info = resolveMetadata({ organizing: { ...regional, short_code: 'FHQ' } })
  assert.equal(info.wso, regional.canonical_name + ' (FHQ)')
  assert.equal(info.state, undefined)
})

test('participation entries include repeats and exclude result-only categories', () => {
  const stats = competitionStats([
    { lifter_id: 1, participations: [{ categoryCode: 'SR F 49' }, { categoryCode: 'SR F 49' }, { categoryCode: null }] },
    { lifter_id: 2, category: 'SR F 53' }
  ])
  assert.equal(stats.participationEntries, 3)
  assert.equal(stats.categories.length, 2)
})

test('missing measurements stay absent while numeric strings and sea level are preserved', () => {
  for (const value of [null, undefined, '', '  ', 'invalid', NaN, Infinity, false]) {
    assert.equal(geographicMeasurement(value), null)
  }
  assert.equal(geographicMeasurement('0'), 0)
  assert.equal(geographicMeasurement(0), 0)
  assert.equal(geographicMeasurement(' -123.3168331 '), -123.3168331)
  assert.equal(geographicMeasurement(696), 696)
})

test('meet map requires a complete pair of coordinates independently of elevation', () => {
  const missing = { latitude: null, longitude: null }
  assert.deepEqual(getLinkedMeetCoordinates(missing, []), missing)
  assert.deepEqual(getLinkedMeetCoordinates({ latitude: 44.9220878, longitude: null }, []), missing)
  const coordinates = { latitude: 44.9220878, longitude: -123.3168331 }
  assert.deepEqual(getLinkedMeetCoordinates(coordinates, []), coordinates)
})
