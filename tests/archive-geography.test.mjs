import test from 'node:test'
import assert from 'node:assert/strict'
import { cityKey, cityLabel, cityOptions, reconcileGeography, subdivisionOptions } from '../app/archive/geography.ts'

const meets = [
    { federation: 'USAW', country: 'USA', state: 'Texas' },
    { federation: 'OWLCMS', country: 'United States of America', state: 'Virginia' },
    { federation: 'OWLCMS', country: 'Canada', state: 'Ontario (ON)' },
    { federation: 'OWLCMS', country: 'CAN', state: 'Ontario (ON)' },
    { federation: 'OWLCMS', country: 'Canada', wso: 'Quebec' },
    { federation: 'IWF', country: 'Canada' },
    { federation: 'OWLCMS', country: 'France', state: ' ' }
]

test('only recorded host subdivisions appear for the selected countries', () => {
    assert.deepEqual(subdivisionOptions(meets, ['Canada'], []), ['Ontario (ON)'])
    assert.deepEqual(subdivisionOptions(meets, ['USA'], []), ['Texas', 'Virginia'])
    assert.deepEqual(subdivisionOptions(meets, ['France'], []), [])
    assert.deepEqual(subdivisionOptions(meets, [], []), ['Ontario (ON)', 'Texas', 'Virginia'])
})

test('multiple countries respect source selection', () => {
    assert.deepEqual(subdivisionOptions(meets, ['USA', 'Canada'], ['OWLCMS']), ['Ontario (ON)', 'Virginia'])
    assert.deepEqual(subdivisionOptions(meets, ['Canada'], ['USAW']), [])
})

test('restoring filters or changing country retains only compatible selections', () => {
    const filters = { selectedCountries: ['Canada'], selectedStates: ['Texas', 'Ontario (ON)'], selectedSources: [] }
    assert.deepEqual(reconcileGeography(meets, filters).selectedStates, ['Ontario (ON)'])
    assert.deepEqual(reconcileGeography(meets, { ...filters, selectedSources: ['IWF'] }).selectedStates, [])
    assert.deepEqual(reconcileGeography(meets, { ...filters, selectedCountries: ['USA', 'United States of America'] }),
        { ...filters, selectedCountries: ['USA'], selectedStates: ['Texas'] })
})

const north = { federation: 'USAW', country: 'USA', state: 'North Carolina', city: 'Greenville' }
const south = { ...north, state: 'South Carolina' }
const charlotte = { ...north, city: 'Charlotte' }
const canada = { federation: 'OWLCMS', country: 'Canada', city: 'Greenville' }
const hosts = [north, south, charlotte, canada, { ...north, country: 'United States of America' }]
const all = { selectedCountries: [], selectedStates: [], selectedSources: [] }

test('city choices use the full host location and cascade from geography and source', () => {
    assert.equal(cityOptions(hosts, all).size, 4)
    assert.equal(cityLabel(cityKey(south)), 'Greenville, South Carolina, USA')
    assert.equal(cityLabel(cityKey(canada)), 'Greenville, Canada')
    assert.deepEqual([...cityOptions(hosts, { ...all, selectedStates: ['North Carolina'] }).keys()],
        [cityKey(north), cityKey(charlotte)])
    assert.deepEqual([...cityOptions(hosts, { ...all, selectedSources: ['OWLCMS'] }).keys()], [cityKey(canada)])
    assert.equal(cityOptions(hosts, { ...all, selectedCountries: ['Canada'], selectedSources: ['USAW'] }).size, 0)
})

test('legacy city links resolve within the requested region, including ambiguous names', () => {
    const restore = (name, selectedCountries = []) => reconcileGeography(hosts,
        { ...all, selectedCountries, metadata: { city: [name] } }, true).metadata.city
    assert.deepEqual(restore('Charlotte'), [cityKey(charlotte)])
    assert.deepEqual(restore('Greenville', ['USA']), [cityKey(north), cityKey(south)])
    assert.deepEqual(restore('Missing City'), ['Missing City'])
})

test('multi-city links preserve pairs and changing the parent removes incompatible selections', () => {
    const keys = [cityKey(south), cityKey(charlotte)]
    const params = new URLSearchParams(keys.map(key => ['city', key]))
    const metadata = { national: ['Example'], city: new URLSearchParams(params.toString()).getAll('city') }
    const restored = reconcileGeography(hosts, { ...all, metadata }, true)
    assert.deepEqual(hosts.filter(host => restored.metadata.city.includes(cityKey(host))), [south, charlotte])
    assert.deepEqual(reconcileGeography(hosts, { ...restored, selectedStates: ['North Carolina'] }).metadata,
        { ...metadata, city: [cityKey(charlotte)] })
    assert.deepEqual(reconcileGeography(hosts, { ...restored, selectedCountries: ['Canada'] }).metadata.city, [])
})
