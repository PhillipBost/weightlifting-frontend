import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNewlyStaged } from '../lib/admin/iwfLinkerCounts.ts';

const breakdown = `Cross-federation ambiguous candidates: 78
  Previously rejected: 75
  Previously approved: 3
  Already pending: 0
  Newly staged: 0`;
const legacy = 'Staging 78 ambiguous cross-federation candidates';
const marker = '__IWF_LINKER_SUMMARY_JSON__:';

test('structured review count wins even when zero', () => {
  for (const count of [0, 4]) {
    assert.equal(parseNewlyStaged([legacy, 'Newly staged: 9',
      marker + JSON.stringify({ ambiguousStagedToReview: count })].join('\n')), count);
  }
});

test('only newly staged pairs count, even alongside historical log lines', () => {
  assert.equal(parseNewlyStaged(legacy + '\n' + breakdown), 0);
  assert.equal(parseNewlyStaged(breakdown.replace('Newly staged: 0', 'Newly staged: 12') + '\n' + marker + '{'), 12);
  assert.equal(parseNewlyStaged('Already pending: 78'), undefined);
});

test('both historical log formats remain readable', () => {
  assert.equal(parseNewlyStaged(legacy), 78);
  assert.equal(parseNewlyStaged('Would stage 8 new ambiguous pairs'), 8);
});
