// The earning rule and the books.
//
// When a reader pays for an answer, 80% of the payment belongs to the contributors whose facts
// were in that read and 20% to the platform. The 80% is split by the number of facts each
// contributor had in the places returned, and added to their balances at once. Nothing is sent
// on-chain here: contributors withdraw their balance when they choose (withdraw.ts).
//
// Before reads were paid, the platform sold a demand report instead, and each sale was split by
// the facts served since the previous sale. Those rows are still in the ledger and still add up.
//
// AI-written to the author's rule, reviewed by the author (see docs/ai-usage.md).

import { logLedger, readLedger, readQuestions, type LedgerRow, type SaleRow } from './store.ts';

export const CONTRIBUTOR_SHARE_PERCENT = 80;

const contributorPart = (sale: SaleRow) => Math.floor((Number(sale.amount_tinybars) * CONTRIBUTOR_SHARE_PERCENT) / 100);

/**
 * Splits a pool of tinybars by facts served. Shares are whole tinybars; what rounding leaves over
 * goes to the contributor with the most facts, so the shares always add up to the pool.
 */
export function splitPool(pool: number, facts: Record<string, number>): Record<string, number> {
  const entries = Object.entries(facts).filter(([, count]) => count > 0);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (pool <= 0 || total === 0) return {};

  const shares: Record<string, number> = {};
  for (const [account, count] of entries) shares[account] = Math.floor((pool * count) / total);

  const paid = Object.values(shares).reduce((sum, share) => sum + share, 0);
  const [largest] = entries.reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  shares[largest] += pool - paid;
  return shares;
}

export type Balance = { earned: number; withdrawn: number; pending: number; available: number };

/** Everything the ledger says about who is owed what, in tinybars. A pure function of the rows. */
export function summarise(ledger: LedgerRow[]) {
  const accounts: Record<string, Balance> = {};
  const balance = (account: string) => (accounts[account] ??= { earned: 0, withdrawn: 0, pending: 0, available: 0 });

  // A pending withdrawal is closed by a later row with the same transaction id.
  const closed = new Set(
    ledger.flatMap((row) => (row.type === 'withdrawal' || row.type === 'withdrawal_failed' ? [row.transaction] : [])),
  );

  let revenue = 0;
  let contributorsPart = 0;
  let heldIn = 0;
  let heldOut = 0;
  let swept = 0;

  for (const row of ledger) {
    switch (row.type) {
      case 'sale':
        revenue += Number(row.amount_tinybars);
        contributorsPart += contributorPart(row);
        break;
      case 'hold':
        heldIn += row.amount_tinybars;
        break;
      case 'credit':
      case 'payout':
        heldOut += row.released_held_tinybars;
        for (const [account, share] of Object.entries(row.shares)) {
          balance(account).earned += share;
          if (row.type === 'payout') balance(account).withdrawn += share; // sent at once, before withdrawals existed
        }
        break;
      case 'withdrawal':
        balance(row.account).withdrawn += row.amount_tinybars;
        break;
      case 'withdrawal_pending':
        if (!closed.has(row.transaction)) balance(row.account).pending += row.amount_tinybars;
        break;
      case 'sweep':
        swept += row.amount_tinybars;
        break;
    }
  }

  for (const entry of Object.values(accounts)) entry.available = entry.earned - entry.withdrawn - entry.pending;
  const sum = (pick: (entry: Balance) => number) => Object.values(accounts).reduce((total, entry) => total + pick(entry), 0);
  const platformShare = revenue - contributorsPart;

  return {
    accounts,
    revenue,
    /** 80% of all sales: the most that can ever leave towards contributors. */
    contributors_part: contributorsPart,
    held: heldIn - heldOut,
    available: sum((entry) => entry.available),
    pending: sum((entry) => entry.pending),
    withdrawn: sum((entry) => entry.withdrawn),
    platform_share: platformShare,
    swept,
    unswept: platformShare - swept,
  };
}

/** Facts served per contributor in answered questions after `from` and up to `to`. */
async function factsServed(from: string, to: string): Promise<Record<string, number>> {
  const facts: Record<string, number> = {};
  for (const row of await readQuestions()) {
    if (row.outcome !== 'answered' || row.at <= from || row.at > to) continue;
    for (const [account, count] of Object.entries(row.contributors)) {
      facts[account] = (facts[account] ?? 0) + count;
    }
  }
  return facts;
}

/** The contributors' part of one paid read, split by whose facts were in it. */
export function splitRead(amountTinybars: number, facts: Record<string, number>, platform: string): Record<string, number> {
  const others = { ...facts };
  delete others[platform]; // the platform does not credit itself
  return splitPool(Math.floor((amountTinybars * CONTRIBUTOR_SHARE_PERCENT) / 100), others);
}

async function creditSale(sale: SaleRow, previousSaleAt: string, platform: string) {
  const fromThisSale = contributorPart(sale);
  // A paid read carries its own facts. A demand report (older rows) is split by what was served
  // since the previous sale, and releases anything held.
  const isRead = Boolean(sale.facts);
  const held = isRead ? 0 : summarise(await readLedger()).held;

  const facts = sale.facts ? { ...sale.facts } : await factsServed(previousSaleAt, sale.at);
  delete facts[platform]; // the platform does not credit itself
  const pool = fromThisSale + held;
  const shares = splitPool(pool, facts);

  if (Object.keys(shares).length === 0) {
    await logLedger({
      type: 'hold',
      sale_transaction: sale.transaction,
      amount_tinybars: fromThisSale,
      reason: isRead ? 'The read had no facts from a contributor.' : 'No facts were served since the previous sale.',
    });
    return;
  }

  await logLedger({
    type: 'credit',
    sale_transaction: sale.transaction,
    pool_tinybars: pool,
    released_held_tinybars: held,
    shares,
    facts,
  });
  console.log('credited:', shares);
}

let queue: Promise<unknown> = Promise.resolve();

/** Runs money-related work one job at a time, so two requests can never read the same balance. */
export function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job);
  queue = result.catch(() => undefined);
  return result;
}

/**
 * Credits every sale that has no credit, payout or hold row yet, oldest first. Safe to call at
 * startup: it picks up sales that were recorded before a restart.
 */
export function creditOpenSales(platform: string): Promise<void> {
  return inOrder(async () => {
    const ledger = await readLedger();
    const sales = ledger.filter((row): row is SaleRow => row.type === 'sale');
    const done = new Set(
      ledger.flatMap((row) =>
        row.type === 'credit' || row.type === 'payout' || row.type === 'hold' ? [row.sale_transaction] : [],
      ),
    );
    for (const [index, sale] of sales.entries()) {
      if (done.has(sale.transaction)) continue;
      await creditSale(sale, sales[index - 1]?.at ?? '', platform);
    }
  }).catch((error) => console.error('crediting sales failed:', error));
}
