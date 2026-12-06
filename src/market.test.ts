// Run with: npm test
// AI-written (see docs/ai-usage.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PRICE_TINYBARS, MIN_PRICE_TINYBARS, firstPrice, priceOf, type Answer } from './answers.ts';
import { history, liveAsks, parseRead, stats, withinMaximum } from './market.ts';
import { splitRead } from './payout.ts';
import type { LedgerRow, QuestionRow } from './store.ts';

const HBAR = 100_000_000;
const T0 = Date.parse('2026-12-06T12:00:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

const DAY = 24 * 60 * 60;

const ask = (question: string, seconds: number, maxPriceHbar: number, limit = 5): QuestionRow => ({
  at: at(seconds),
  question,
  city: 'London',
  limit,
  outcome: 'open',
  answer_id: null,
  contributors: {},
  max_price_tinybars: maxPriceHbar * HBAR,
});

const answer = (question: string, seconds: number, extra: Partial<Answer> = {}): Answer => ({
  id: question.replace(/ /g, '-'),
  question,
  city: 'London',
  kind: 'cafe',
  criteria: ['x'],
  contributor: '0.0.111',
  gathered_at: at(seconds),
  places: [],
  ...extra,
});

test('a new answer is priced at what its supplier asks, else the ask it filled, else the default', () => {
  const filled = { max_price_tinybars: 0.3 * HBAR, asked_at: at(0) };
  assert.equal(firstPrice(0.5, filled), 0.5 * HBAR);
  assert.equal(firstPrice(undefined, filled), 0.3 * HBAR);
  assert.equal(firstPrice(undefined, undefined), DEFAULT_PRICE_TINYBARS);
});

test('a price never goes below the floor, and an answer stored without one has the default', () => {
  assert.equal(firstPrice(undefined, { max_price_tinybars: 1, asked_at: at(0) }), MIN_PRICE_TINYBARS);
  assert.equal(priceOf({}), DEFAULT_PRICE_TINYBARS);
  assert.equal(priceOf({ price_tinybars: 7 * HBAR }), 7 * HBAR);
});

test('a reader pays the price only when it is at or under its maximum', () => {
  assert.equal(withinMaximum(0.3 * HBAR, 0.3 * HBAR), true);
  assert.equal(withinMaximum(0.3 * HBAR, 0.5 * HBAR), true);
  assert.equal(withinMaximum(0.3 * HBAR, 0.29 * HBAR), false);
  assert.equal(withinMaximum(0.3 * HBAR, null), true); // named no maximum: its payment client is the limit
});

test('the maximum price is HBAR in the URL and tinybars inside; the request is held 90 seconds at most', () => {
  const read = parseRead('/places?q=organic+matcha&city=London&limit=3&max_price=0.25&max_wait=600');
  // A reader no longer sets a wait: max_wait is ignored, whatever it says.
  assert.deepEqual(read, { question: 'organic matcha', city: 'London', limit: 3, maxPrice: 25_000_000, hold: 60 });
  assert.ok(!('error' in parseRead('/places?q=x&city=London&max_wait=99999')));
  assert.ok('error' in parseRead('/places?q=x&city=London&max_price=0'));
  assert.ok('error' in parseRead('/places?q=x&city=London&hold=600'));
  assert.ok('error' in parseRead('/places?city=London'));
});

test('a read is split 80/20, and the 80% by whose facts were in it', () => {
  const shares = splitRead(0.1 * HBAR, { '0.0.111': 33, '0.0.222': 3 }, '0.0.999');
  assert.deepEqual(shares, { '0.0.111': 7_333_334, '0.0.222': 666_666 });
  assert.equal(Object.values(shares).reduce((sum, share) => sum + share, 0), 0.08 * HBAR);
});

test('the platform earns no supplier share for facts under its own account', () => {
  assert.deepEqual(splitRead(HBAR, { '0.0.999': 10, '0.0.111': 1 }, '0.0.999'), { '0.0.111': 0.8 * HBAR });
});

test('the board holds an ask for a day, at the best price offered', () => {
  const rows = [ask('board game cafes', 0, 0.1), ask('board game cafes', 10, 0.4, 20), ask('vegan ramen', 0, 0.2)];
  const live = liveAsks(rows, T0 + 20_000);
  assert.equal(live.size, 2);
  const entry = [...live.values()][0];
  assert.equal(entry.max_price_tinybars, 0.4 * HBAR);
  assert.equal(entry.limit, 20);
  assert.equal(entry.asked_at, at(0));
  assert.equal(entry.expires_at, at(DAY + 10));
  assert.equal(liveAsks(rows, T0 + (DAY + 5) * 1000).size, 1); // only the later ask is left
  assert.equal(liveAsks(rows, T0 + (DAY + 11) * 1000).size, 0);
});

test('rows from before reads were paid are not asks', () => {
  const old: QuestionRow = { at: at(0), question: 'saunas', city: 'London', limit: 5, outcome: 'open', answer_id: null, contributors: {} };
  assert.equal(liveAsks([old], T0 + 1000).size, 0);
});

test('the tape says an ask expired only when nobody started on it within a day', () => {
  const rows = [ask('vegan ramen', 0, 0.2), ask('board game cafes', 0, 0.3)];
  const answers = [answer('board game cafes', 12, { asked_at: at(0), filled_seconds: 40, price_tinybars: 0.3 * HBAR })];
  const events = history(rows, answers, T0 + (DAY + 1) * 1000);
  const of = (type: string) => events.filter((event) => event.type === type).map((event) => event.question);
  assert.deepEqual(of('expired'), ['vegan ramen']);
  assert.deepEqual(of('filled'), ['board game cafes']);
  assert.equal(events.find((event) => event.type === 'filled')?.at, at(40));
  // While the ask is on the board, nothing has expired.
  assert.deepEqual(history(rows, [], T0 + 3600_000).filter((event) => event.type === 'expired'), []);
});

test('asking again while an ask is waiting is one episode, which expires once', () => {
  const rows = [ask('vegan ramen', 0, 0.2), ask('vegan ramen', 20, 0.2)];
  const expired = history(rows, [], T0 + (DAY + 60) * 1000).filter((event) => event.type === 'expired');
  assert.equal(expired.length, 1);
  assert.equal(expired[0].at, at(DAY + 20));
});

test('the market numbers count paid reads only, and an ask still waiting is not answered yet', () => {
  const rows = [ask('vegan ramen', 0, 0.2), ask('board game cafes', 0, 0.3), ask('quiet pubs', 100, 0.1)];
  const answers = [answer('board game cafes', 12, { asked_at: at(0), filled_seconds: 40, price_tinybars: 0.3 * HBAR })];
  const sale = (seconds: number, hbar: number, answerId?: string): LedgerRow => ({
    at: at(seconds),
    type: 'sale',
    what: answerId ? 'read' : 'demand report',
    amount_tinybars: String(hbar * HBAR),
    payer: '0.0.555',
    transaction: `tx-${seconds}`,
    network: 'hedera:testnet',
    ...(answerId ? { answer_id: answerId, facts: { '0.0.111': 4 } } : {}),
  });
  const numbers = stats(rows, answers, [sale(1, 1), sale(50, 0.3, 'board-game-cafes'), sale(60, 0.1, 'board-game-cafes')], T0 + 120_000);
  assert.equal(numbers.asks_24h, 3);
  assert.equal(numbers.filled_24h, 1);
  assert.equal(numbers.fill_rate_percent, 33); // one answered, two still waiting
  assert.equal(numbers.reads, 2); // the demand report from before is not a read
  assert.equal(numbers.volume_tinybars, 0.4 * HBAR);
  assert.equal(numbers.to_suppliers_tinybars, 0.32 * HBAR);
  assert.equal(numbers.average_price_paid_tinybars, 0.2 * HBAR);
  assert.equal(numbers.median_fill_seconds, 40);
  assert.equal(numbers.open_asks, 2);
});
