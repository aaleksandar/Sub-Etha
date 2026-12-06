// Run with: npm test
// AI-written (see docs/ai-usage.md).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarise } from './payout.ts';
import type { LedgerRow } from './store.ts';
import { checkWithdrawal, outToday, type ProposedTransfer } from './withdraw.ts';

const PLATFORM = '0.0.100';
const ALICE = '0.0.201';
const BOB = '0.0.202';
const HBAR = 100_000_000;
const limits = { min_tinybars: HBAR / 10, max_per_day_tinybars: 20 * HBAR };
const at = '2026-12-06T10:00:00.000Z';

const sale = (id: string): LedgerRow => ({
  at, type: 'sale', what: 'demand report', amount_tinybars: String(HBAR), payer: '0.0.300', transaction: id, network: 'hedera:testnet',
});
const credit = (id: string, shares: Record<string, number>): LedgerRow => ({
  at, type: 'credit', sale_transaction: id, pool_tinybars: 0.8 * HBAR, released_held_tinybars: 0, shares, facts: {},
});

// Two sales of 1 HBAR: Alice earned 1.2, Bob 0.4.
const ledger: LedgerRow[] = [
  sale('s1'), credit('s1', { [ALICE]: 0.8 * HBAR }),
  sale('s2'), credit('s2', { [ALICE]: 0.4 * HBAR, [BOB]: 0.4 * HBAR }),
];

const pull = (payer: string, amount: number, overrides: Partial<ProposedTransfer> = {}): ProposedTransfer => ({
  is_transfer: true,
  payer,
  hbar: [
    { account: PLATFORM, tinybars: -amount, approved: false },
    { account: payer, tinybars: amount, approved: false },
  ],
  token_transfers: 0,
  nft_transfers: 0,
  ...overrides,
});

const check = (transfer: ProposedTransfer, rows = ledger, out_today = outToday(rows, at.slice(0, 10))) =>
  checkWithdrawal({ transfer, platform: PLATFORM, books: summarise(rows), out_today, limits });

test('a contributor can withdraw exactly what it earned', () => {
  assert.deepEqual(check(pull(ALICE, 1.2 * HBAR)), { ok: true, account: ALICE, amount: 1.2 * HBAR });
});

test('a contributor cannot withdraw more than it earned', () => {
  assert.equal(check(pull(ALICE, 1.2 * HBAR + 1)).ok, false);
  assert.equal(check(pull(BOB, 0.5 * HBAR)).ok, false);
});

test('an account that earned nothing gets nothing', () => {
  assert.equal(check(pull('0.0.999', HBAR)).ok, false);
});

test('money can only go to the account that pays the fee', () => {
  const toSomeoneElse = pull(BOB, 0.4 * HBAR, {
    hbar: [
      { account: PLATFORM, tinybars: -0.4 * HBAR, approved: false },
      { account: ALICE, tinybars: 0.4 * HBAR, approved: false },
    ],
  });
  assert.equal(check(toSomeoneElse).ok, false);
});

test('extra transfers, tokens, NFTs, allowances and other transaction types are refused', () => {
  const extra = pull(ALICE, 0.4 * HBAR);
  extra.hbar.push({ account: PLATFORM, tinybars: -5 * HBAR, approved: false }, { account: '0.0.999', tinybars: 5 * HBAR, approved: false });
  assert.equal(check(extra).ok, false);
  assert.equal(check(pull(ALICE, 0.4 * HBAR, { token_transfers: 1 })).ok, false);
  assert.equal(check(pull(ALICE, 0.4 * HBAR, { nft_transfers: 1 })).ok, false);
  assert.equal(check(pull(ALICE, 0.4 * HBAR, { is_transfer: false })).ok, false);
  const approved = pull(ALICE, 0.4 * HBAR);
  approved.hbar[0].approved = true;
  assert.equal(check(approved).ok, false);
});

test('the platform account cannot be drained by naming it as payer', () => {
  assert.equal(check(pull(PLATFORM, HBAR)).ok, false);
});

test('amounts must balance and meet the minimum', () => {
  const lopsided = pull(ALICE, 0.4 * HBAR);
  lopsided.hbar[0].tinybars = -1.2 * HBAR;
  assert.equal(check(lopsided).ok, false);
  assert.equal(check(pull(ALICE, limits.min_tinybars - 1)).ok, false);
  assert.equal(check(pull(ALICE, -HBAR)).ok, false);
});

test('a pending withdrawal counts as withdrawn until it is closed', () => {
  const pending: LedgerRow = { at, type: 'withdrawal_pending', account: ALICE, amount_tinybars: 1.2 * HBAR, transaction: 'w1' };
  assert.equal(check(pull(ALICE, 0.2 * HBAR), [...ledger, pending]).ok, false);

  const failed: LedgerRow = { at, type: 'withdrawal_failed', account: ALICE, amount_tinybars: 1.2 * HBAR, transaction: 'w1' };
  assert.equal(check(pull(ALICE, 0.2 * HBAR), [...ledger, pending, failed]).ok, true);

  const done: LedgerRow = { at, type: 'withdrawal', account: ALICE, amount_tinybars: 1.2 * HBAR, transaction: 'w1' };
  assert.equal(check(pull(ALICE, 0.2 * HBAR), [...ledger, pending, done]).ok, false);
  assert.equal(summarise([...ledger, pending, done]).accounts[ALICE].available, 0);
});

test('the daily limit stops withdrawals even when the balance allows them', () => {
  assert.equal(check(pull(ALICE, HBAR), ledger, 19.5 * HBAR).ok, false);
  assert.equal(check(pull(ALICE, 0.4 * HBAR), ledger, 19.5 * HBAR).ok, true);
});

test('total withdrawals can never exceed 80% of sales, even if balances are wrong', () => {
  // A corrupted ledger credits Alice far more than was ever sold.
  const corrupted = [...ledger, credit('s2', { [ALICE]: 50 * HBAR })];
  assert.equal(check(pull(ALICE, 1.6 * HBAR), corrupted).ok, true);
  assert.equal(check(pull(ALICE, 1.6 * HBAR + 1), corrupted).ok, false);
});

test('the books add up: 80% to contributors, 20% platform share', () => {
  const totals = summarise(ledger);
  assert.equal(totals.revenue, 2 * HBAR);
  assert.equal(totals.available, 1.6 * HBAR);
  assert.equal(totals.platform_share, 0.4 * HBAR);
  assert.equal(totals.unswept, 0.4 * HBAR);
});
