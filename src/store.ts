// The two append-only files the agent keeps: the question log and the ledger.
//
// AI-written, reviewed by the author (see docs/ai-usage.md).

import { appendFile, mkdir, readFile } from 'node:fs/promises';

export const DATA_DIR = new URL('../data/', import.meta.url);
const QUESTIONS_LOG = new URL('questions.jsonl', DATA_DIR);
const LEDGER = new URL('ledger.jsonl', DATA_DIR);

/**
 * 'open': an ask for a question with no stored answer. 'paid': a reader paid for a stored answer.
 * 'too_expensive': the answer cost more than the reader's maximum. 'answered' is a free serve from
 * before reads were paid; 'researching' and 'unmet' are from before agents did the research.
 */
export type Outcome = 'answered' | 'open' | 'paid' | 'too_expensive' | 'researching' | 'unmet';

/** One row per ask or read. It holds nothing about who asked. */
export type QuestionRow = {
  at: string;
  question: string;
  city: string;
  limit: number;
  outcome: Outcome;
  answer_id: string | null;
  /** Hedera account -> number of its facts served to this caller. Payouts are split on this. */
  contributors: Record<string, number>;
  /** The most the reader said it would pay. Missing on rows from before reads were paid. */
  max_price_tinybars?: number;
  /** How long the reader said it would wait. The ask is live on the board for this long. */
  max_wait_seconds?: number;
  /** On 'paid' and 'too_expensive': the price of the answer. */
  price_tinybars?: number;
  /** On 'paid': the Hedera transaction. */
  transaction?: string;
};

/**
 * A payment settled. With `answer_id` it is one paid read of that answer, and `facts` says whose
 * facts were in it. Without, it is a demand report from before reads were paid.
 */
export type SaleRow = {
  at: string;
  type: 'sale';
  what: string;
  amount_tinybars: string;
  payer: string | null;
  transaction: string;
  network: string;
  answer_id?: string;
  facts?: Record<string, number>;
};

/** The contributors' part of a sale was added to their balances. Nothing moves on-chain. */
export type CreditRow = {
  at: string;
  type: 'credit';
  sale_transaction: string;
  /** What was credited: the contributors' part of this sale plus anything held from earlier sales. */
  pool_tinybars: number;
  released_held_tinybars: number;
  shares: Record<string, number>;
  facts: Record<string, number>;
};

/**
 * Legacy: before withdrawals existed, the contributors' part was sent straight after each sale.
 * These rows count as credited and withdrawn at once, so the books still match the chain.
 */
export type PayoutRow = Omit<CreditRow, 'type'> & { type: 'payout'; transaction: string };

/** No facts were served since the previous sale, so the contributors' part waits for the next credit. */
export type HoldRow = {
  at: string;
  type: 'hold';
  sale_transaction: string;
  amount_tinybars: number;
  reason: string;
};

/**
 * A withdrawal goes through three rows. `withdrawal_pending` is written before the transaction is
 * sent and already counts against the balance; `withdrawal` or `withdrawal_failed` closes it.
 */
export type WithdrawalRow = {
  at: string;
  type: 'withdrawal_pending' | 'withdrawal' | 'withdrawal_failed';
  account: string;
  amount_tinybars: number;
  transaction: string;
  reason?: string;
};

/** The platform's own share was moved to the treasury account, whose key is not on the server. */
export type SweepRow = {
  at: string;
  type: 'sweep';
  to: string;
  amount_tinybars: number;
  transaction: string;
};

export type LedgerRow = SaleRow | CreditRow | PayoutRow | HoldRow | WithdrawalRow | SweepRow;

async function appendLine(file: URL, row: unknown) {
  await mkdir(DATA_DIR, { recursive: true });
  await appendFile(file, JSON.stringify(row) + '\n');
}

async function readLines<T>(file: URL): Promise<T[]> {
  const text = await readFile(file, 'utf8').catch(() => '');
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

const now = () => new Date().toISOString();

export const logQuestion = (row: Omit<QuestionRow, 'at'>) => appendLine(QUESTIONS_LOG, { at: now(), ...row });
export const readQuestions = () => readLines<QuestionRow>(QUESTIONS_LOG);

// `Omit` on a union drops the fields that differ, so each row type is spelled out.
type New<T> = T extends unknown ? Omit<T, 'at'> : never;
export const logLedger = (row: New<LedgerRow>) => appendLine(LEDGER, { at: now(), ...row });
export const readLedger = () => readLines<LedgerRow>(LEDGER);
