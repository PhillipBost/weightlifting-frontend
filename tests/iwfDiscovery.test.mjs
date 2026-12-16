// Run with node --experimental-strip-types --test tests/iwfDiscovery.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canImport, discoveryArgs, easternYear, importArgs, readDiscovery, revisions,
} from '../lib/admin/iwfDiscovery.ts';

const parameters = {
  event_id: '0007', year: 2015, date: '2015-05-03',
  url: 'https://iwf.sport/results/results-by-events/?event_id=0007', force: true,
};
const finding = {
  status: 'revised_results', revision_status: 'confirmed', competition_name: 'Fixture',
  competition_date: parameters.date, iwf_event_id: parameters.event_id,
  discovered_at: '2026-01-01T00:30:00-05:00', source_url: parameters.url,
  db_meet_id: 42, publications: [], import_supported: true, import_parameters: parameters,
};
const scan = {
  schema_version: 1, from_year: 2015, to_year: 2015, discovered_at: finding.discovered_at,
  coverage_complete: false, findings: [finding],
  summary: { new_results: 0, revised_results: 1, previously_imported: 0, start_list_only: 0, unresolved: 0 },
  source_errors: [{ source_url: 'https://iwf.sport/downloads/', message: 'Timeout' }],
};

test('full archive and inclusive year ranges', () => {
  assert.deepEqual(discoveryArgs(), []);
  assert.deepEqual(discoveryArgs(1998, 1998), ['--from-year', '1998', '--to-year', '1998']);
  for (const years of [[1997, 2000], [2000, 1999], [2000], [2000, easternYear() + 1], [2000.5, 2001]]) {
    assert.throws(() => discoveryArgs(...years));
  }
});

test('partial coverage preserves both findings and errors', () => {
  assert.deepEqual(readDiscovery(scan), scan);
  assert.equal(revisions.unknown, 'Revision unknown');
  assert.notEqual(revisions.unknown, revisions.unchanged);
});

test('missing, incompatible and inconsistent summaries cannot become empty scans', () => {
  for (const input of [null, {}, { ...scan, schema_version: 2 }, { ...scan, findings: [] },
    { ...scan, findings: [{ ...finding, iwf_event_id: 7 }] }, { ...scan, summary: null }]) {
    assert.throws(() => readDiscovery(input));
  }
});

test('import flags preserve source identifiers, dates, force and simulation', () => {
  const base = ['--event-id', '0007', '--year', '2015', '--date', '2015-05-03', '--url', parameters.url];
  assert.deepEqual(importArgs(finding, false), [...base, '--force']);
  assert.deepEqual(importArgs(finding, true), [...base, '--force', '--dry-run']);
  assert.deepEqual(importArgs({ ...finding, status: 'new_results', import_parameters: { ...parameters, force: false } }, false), base);
});

test('only actionable findings with explicit support and parameters qualify', () => {
  for (const change of [{ import_supported: false }, { import_parameters: null }, { status: 'unresolved' },
    { status: 'start_list_only' }, { status: 'previously_imported' }]) {
    assert.equal(canImport({ ...finding, ...change }), false);
    assert.throws(() => importArgs({ ...finding, ...change }, true));
  }
});
