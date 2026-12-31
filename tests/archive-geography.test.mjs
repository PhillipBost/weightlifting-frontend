import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcileGeography, subdivisionOptions } from '../app/archive/geography.ts'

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
