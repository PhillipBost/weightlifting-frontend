import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMunicipality } from '../lib/owlcms/municipality.ts'

// Keep in sync with the backend host-geography-ingestion fixtures.
const fixtures = [
  ['La Prairie, QC J5R 1W8', 'La Prairie'],
  ['St-Hyacinthe, QC, J2T 2A8', 'Saint-Hyacinthe'],
  ['Saint-Hyacinthe J4B 6K5', 'Saint-Hyacinthe'],
  ['Sherbrooke, QC,  J1H 5S6', 'Sherbrooke'],
  [' 290 Rue Brassard, Saint-Michel-des-Saints, QC J0K 3B0', 'Saint-Michel-des-Saints'],
  ['1100 boul. Taschereau, Laprairie QC J5R 1W8', 'La Prairie'],
  ['1100 Bd Taschereau, La Prairie, QC J5R 1W8', 'La Prairie'],
  ['3055 Bd Rome, Brossard, QC J4Y 1S9', 'Brossard'],
  ['3055 boul. Rome, Brossard J4Y 1S9', 'Brossard'],
  ['LAPRAIRIE', 'La Prairie'],
  ['SAINT-MICHEL-DES-SAINTS', 'Saint-Michel-des-Saints'],
  ['Montréal', 'Montréal'],
  ['624 Anderson St, Charlotte, NC 28205', 'Charlotte', 'US'],
  ['Sydney NSW', 'Sydney', 'Australia'],
  ['Zürich, Switzerland', 'Zürich', 'SUI'],
  ['Québec', 'Québec'],
  ['Washington', 'Washington', 'USA']
]

for (const [competitionCity, city, country = 'Canada'] of fixtures) {
  test(competitionCity, () => {
    const payload = { competition: { competitionCity, country }, city: 'Ignored' }
    const original = JSON.stringify(payload)
    assert.deepEqual(parseMunicipality(payload), { city, warning: null })
    assert.equal(JSON.stringify(payload), original)
    assert.equal(parseMunicipality({ city, country }).city, city)
  })
}

test('only explicit host evidence resolves the address and clear flags take precedence', () => {
  const payload = { city: '3055 Bd Rome, Brossard, QC J4Y 1S9' }
  const selected = { host_country_code: 'CAN' }
  assert.equal(parseMunicipality(payload, { country_id: 'CAN', competition_scope: 'state_provincial' }).city, null)
  assert.equal(parseMunicipality(payload, selected).city, 'Brossard')
  assert.equal(parseMunicipality(payload, { ...selected, cleared: ['host_subdivision_code'] }).city, 'Brossard')
  assert.equal(parseMunicipality(payload, { ...selected, cleared: ['host_country_code'] }).city, null)
  assert.deepEqual(parseMunicipality(payload, { ...selected, cleared: ['city'] }), { city: null, warning: null })
  assert.deepEqual(parseMunicipality({}), { city: null, warning: null })
})

test('unresolved values serialize as null and explain the problem', () => {
  for (const [payload, selections, message] of [
    [{ city: 'Québec, QC', country: 'Canada' }, { host_country_code: 'USA' }, /country conflicts/],
    [{ city: 'Québec, QC', venue: '10 Main, Ottawa, ON', country: 'CA' }, null, /conflicting states/],
    [{ city: 'PANAMÁ- PANAMÁ', country: 'Panamá' }, null, /address/],
    [{ city: 'Ecuador' }, { host_country_code: 'ECU' }, /address/],
    ...['290 Rue Brassard, Unknown', 'TBD', '12 Main St', 123, {}, ['Austin']].map(city => [{ city }, null, /address/])
  ]) {
    const { city, warning } = parseMunicipality(payload, selections)
    assert.equal(JSON.stringify({ city }), '{"city":null}')
    assert.match(warning, message)
  }
})
