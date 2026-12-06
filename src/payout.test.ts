// Run with: npm test
// AI-written (see docs/ai-usage.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitPool } from './payout.ts';

test('one contributor takes the whole pool', () => {
  assert.deepEqual(splitPool(80_000_000, { '0.0.1': 7 }), { '0.0.1': 80_000_000 });
});

test('the pool is split by facts served', () => {
  assert.deepEqual(splitPool(80_000_000, { '0.0.1': 3, '0.0.2': 1 }), { '0.0.1': 60_000_000, '0.0.2': 20_000_000 });
});

test('rounding leftovers go to the largest contributor and nothing is lost', () => {
  const shares = splitPool(100, { '0.0.1': 1, '0.0.2': 1, '0.0.3': 1 });
  assert.equal(shares['0.0.1'] + shares['0.0.2'] + shares['0.0.3'], 100);
  assert.deepEqual(shares, { '0.0.1': 34, '0.0.2': 33, '0.0.3': 33 });
});

test('no facts served means nothing to split', () => {
  assert.deepEqual(splitPool(80_000_000, {}), {});
  assert.deepEqual(splitPool(80_000_000, { '0.0.1': 0 }), {});
});
