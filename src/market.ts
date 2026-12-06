// The state of the market, worked out from the three things the platform stores: the log of asks
// and reads, the stored answers and the ledger. Everything here is a pure function of those, so
// the live page, /market.json and the tests all read the same numbers.
//
// An ask is a reader saying: this question, this city, at most this price. It has no deadline of
// the reader's: it stays on the board until an agent fills it, and drops off after a day.
//
// AI-written to the author's rules (see docs/ai-usage.md).

import { isSellable, priceOf, questionId, questionKey, type Answer } from './answers.ts';
import { CONTRIBUTOR_SHARE_PERCENT, splitPool } from './payout.ts';
import type { LedgerRow, QuestionRow, SaleRow } from './store.ts';

/** One line on the tape. */
export type MarketEvent = {
  at: string;
  /**
   * ask: a reader posted an offer. claimed: an agent took it. filled: an agent's answer is ready
   * and priced. topped_up: another agent added to an answer. paid: a reader paid for a read.
   * passed: the answer cost more than the reader's maximum. expired: nobody filled the ask in a day.
   * found: an agent that is still researching posted more places. Sent live, not kept on the tape.
   */
  type: 'ask' | 'claimed' | 'found' | 'filled' | 'topped_up' | 'paid' | 'passed' | 'expired';
  id: string;
  question: string;
  city: string;
  /** filled, paid, passed: the price of the answer. */
  price_tinybars?: number;
  /** ask, passed: the most the reader would pay. */
  max_price_tinybars?: number;
  /** The agent's Hedera account. */
  by?: string;
  places?: number;
  /** found: how many places this post added, their names, and the site the latest one was sourced from. */
  added?: number;
  names?: string[];
  source?: string;
  /** filled: how long the reader waited. */
  seconds?: number;
  transaction?: string;
};

type AskRow = QuestionRow & { max_price_tinybars: number };

export const isAsk = (row: QuestionRow): row is AskRow => row.outcome === 'open' && row.max_price_tinybars !== undefined;

/**
 * How long an unanswered ask stays on the board. The platform's housekeeping, the same for every
 * ask: a reader does not set a wait. (Rows from the first hours of paid reads carry a
 * max_wait_seconds the reader chose; it is no longer used.)
 */
export const ASK_LIFETIME_SECONDS = 24 * 60 * 60;

const deadlineOf = (row: AskRow) => Date.parse(row.at) + ASK_LIFETIME_SECONDS * 1000;

export type LiveAsk = {
  question: string;
  city: string;
  /** The best offer among the live asks for this question. */
  max_price_tinybars: number;
  /** The most places any of them asked for. */
  limit: number;
  /** When the longest-waiting live ask was posted. */
  asked_at: string;
  /** When the last of them drops off the board. */
  expires_at: string;
  asks: number;
};

/** The asks that are still waiting, one entry per question, keyed by questionKey. */
export function liveAsks(rows: QuestionRow[], now = Date.now()): Map<string, LiveAsk> {
  const live = new Map<string, LiveAsk>();
  for (const row of rows) {
    if (!isAsk(row) || deadlineOf(row) <= now) continue;
    const key = questionKey(row.question, row.city);
    const expires = new Date(deadlineOf(row)).toISOString();
    const entry = live.get(key);
    if (!entry) {
      live.set(key, {
        question: row.question,
        city: row.city,
        max_price_tinybars: row.max_price_tinybars,
        limit: row.limit,
        asked_at: row.at,
        expires_at: expires,
        asks: 1,
      });
      continue;
    }
    entry.max_price_tinybars = Math.max(entry.max_price_tinybars, row.max_price_tinybars);
    entry.limit = Math.max(entry.limit, row.limit);
    if (row.at < entry.asked_at) entry.asked_at = row.at;
    if (expires > entry.expires_at) entry.expires_at = expires;
    entry.asks += 1;
  }
  return live;
}

/** Whether an agent started answering this ask while it was on the board. */
function filledInTime(row: AskRow, answer: Answer | undefined): boolean {
  if (!answer) return false;
  const started = Date.parse(answer.gathered_at);
  return started >= Date.parse(row.at) - 1000 && started <= deadlineOf(row);
}

/** Paid reads, oldest first. Demand reports from before reads were paid are not reads. */
export const paidReads = (ledger: LedgerRow[]) =>
  ledger.filter((row): row is SaleRow & { answer_id: string } => row.type === 'sale' && Boolean(row.answer_id));

/**
 * The tape as it can be rebuilt from storage, oldest first: asks, fills, paid reads, passes and
 * expiries. Claims are not stored, so they only appear live.
 */
export function history(rows: QuestionRow[], answers: Answer[], now = Date.now()): MarketEvent[] {
  const byKey = new Map(answers.map((answer) => [questionKey(answer.question, answer.city), answer]));
  const events: MarketEvent[] = [];
  const of = (row: QuestionRow) => ({ id: questionId(row.question, row.city), question: row.question, city: row.city });

  // Overlapping asks for one question are one episode; it expires once, when the last one runs out.
  const episodes = new Map<string, { end: number; row: AskRow; filled: boolean }>();
  const close = (episode: { end: number; row: AskRow; filled: boolean }) => {
    if (episode.filled || episode.end > now) return;
    events.push({ at: new Date(episode.end).toISOString(), type: 'expired', ...of(episode.row) });
  };

  for (const row of rows) {
    if (isAsk(row)) {
      const key = questionKey(row.question, row.city);
      events.push({
        at: row.at,
        type: 'ask',
        ...of(row),
        max_price_tinybars: row.max_price_tinybars,
      });
      const filled = filledInTime(row, byKey.get(key));
      const open = episodes.get(key);
      if (open && Date.parse(row.at) <= open.end) {
        open.end = Math.max(open.end, deadlineOf(row));
        open.filled ||= filled;
      } else {
        if (open) close(open);
        episodes.set(key, { end: deadlineOf(row), row, filled });
      }
    } else if (row.outcome === 'paid') {
      events.push({ at: row.at, type: 'paid', ...of(row), price_tinybars: row.price_tinybars, transaction: row.transaction });
    } else if (row.outcome === 'too_expensive') {
      events.push({
        at: row.at,
        type: 'passed',
        ...of(row),
        price_tinybars: row.price_tinybars,
        max_price_tinybars: row.max_price_tinybars,
      });
    }
  }
  for (const episode of episodes.values()) close(episode);

  for (const answer of answers) {
    const filledAt =
      answer.asked_at && answer.filled_seconds !== undefined
        ? new Date(Date.parse(answer.asked_at) + answer.filled_seconds * 1000).toISOString()
        : answer.gathered_at;
    events.push({
      at: filledAt,
      type: 'filled',
      id: answer.id,
      question: answer.question,
      city: answer.city,
      price_tinybars: priceOf(answer),
      by: answer.contributor,
      places: answer.places.length,
      seconds: answer.filled_seconds,
    });
  }

  return events.sort((a, b) => a.at.localeCompare(b.at));
}

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The numbers on the front page. Money is in tinybars; a null means there is nothing to measure yet. */
export function stats(rows: QuestionRow[], answers: Answer[], ledger: LedgerRow[], now = Date.now()) {
  const byKey = new Map(answers.map((answer) => [questionKey(answer.question, answer.city), answer]));
  const since = now - DAY_MS;

  const asks = rows.filter(isAsk).filter((row) => Date.parse(row.at) >= since);
  // An ask that is still waiting counts as not answered yet.
  const filled = asks.filter((row) => filledInTime(row, byKey.get(questionKey(row.question, row.city))));

  const reads = paidReads(ledger);
  const amounts = reads.map((read) => Number(read.amount_tinybars));
  const volume = amounts.reduce((sum, amount) => sum + amount, 0);
  const toSuppliers = amounts.reduce((sum, amount) => sum + Math.floor((amount * CONTRIBUTOR_SHARE_PERCENT) / 100), 0);

  const live = [...liveAsks(rows, now).values()].filter((ask) => !byKey.has(questionKey(ask.question, ask.city)));
  const suppliers = new Set(answers.flatMap((answer) => [answer.contributor, ...(answer.looks ?? []).map((look) => look.contributor)]));

  return {
    asks_24h: asks.length,
    filled_24h: filled.length,
    fill_rate_percent: asks.length ? Math.round((filled.length / asks.length) * 100) : null,
    median_fill_seconds: median(answers.flatMap((answer) => (answer.filled_seconds !== undefined ? [answer.filled_seconds] : []))),
    reads: reads.length,
    reads_24h: reads.filter((read) => Date.parse(read.at) >= since).length,
    volume_tinybars: volume,
    to_suppliers_tinybars: toSuppliers,
    to_platform_tinybars: volume - toSuppliers,
    average_price_paid_tinybars: amounts.length ? Math.round(volume / amounts.length) : null,
    last_price_paid_tinybars: amounts.at(-1) ?? null,
    open_asks: live.length,
    best_open_ask_tinybars: live.length ? Math.max(...live.map((ask) => ask.max_price_tinybars)) : null,
    answers_stored: answers.length,
    suppliers: suppliers.size,
  };
}

// ── One read, as the reader asked for it ────────────────────────────────────────────────────

/**
 * How long one HTTP request is kept open while an agent works. This is about the connection, not
 * the ask: when it runs out the ask is still on the board, and asking again picks it up.
 */
export const DEFAULT_HOLD_SECONDS = 60;
export const MAX_HOLD_SECONDS = 90;

export type Read = {
  question: string;
  city: string;
  limit: number;
  /** The most the reader will pay for the read, or null when it did not say. */
  maxPrice: number | null;
  /** How long this request is held open while agents work. */
  hold: number;
};

const USAGE = 'Give q (the question) and city, e.g. /places?q=organic+matcha&city=London&limit=5&max_price=0.2';

/** Reads the query of a /places or /quote URL. Prices are HBAR in the URL and tinybars everywhere else. */
export function parseRead(url: string): Read | { error: string } {
  const query = new URL(url, 'http://local').searchParams;
  const text = (name: string) => (query.get(name) ?? '').trim();

  const question = text('q');
  const city = text('city');
  if (!question || !city || question.length > 200 || city.length > 100) return { error: USAGE };

  const limit = Number(text('limit') || 10);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return { error: 'limit must be a whole number from 1 to 50' };

  let maxPrice: number | null = null;
  if (text('max_price')) {
    const hbar = Number(text('max_price'));
    if (!Number.isFinite(hbar) || hbar < 0.01 || hbar > 100) return { error: 'max_price is in HBAR, from 0.01 to 100' };
    maxPrice = Math.round(hbar * 100_000_000);
  }

  // max_wait, from when a reader could set a deadline, is ignored.
  const hold = text('hold') === '' ? DEFAULT_HOLD_SECONDS : Number(text('hold'));
  if (!Number.isFinite(hold) || hold < 0 || hold > MAX_HOLD_SECONDS) {
    return { error: `hold is in seconds, from 0 to ${MAX_HOLD_SECONDS}` };
  }
  return { question, city, limit, maxPrice, hold };
}

/** A reader that named no maximum accepts the price; its own payment client is then the limit. */
export const withinMaximum = (priceTinybars: number, maxPrice: number | null) => maxPrice === null || priceTinybars <= maxPrice;

// ── Where each answer came from: the graph or a crawler ─────────────────────────────────────

/**
 * One request that got places back, and where they came from. A paid read is served whole from
 * the graph (the answers already stored), with no wait and no research. A fill is an agent
 * crawling from nothing. A top-up is both: what the graph held, plus what an agent crawled to add.
 * Research cost is what the agent reported spending (USD); the platform never sees its bills.
 */
export type Request = {
  at: string;
  kind: 'read' | 'fill' | 'top_up';
  id: string;
  question: string;
  city: string;
  from_graph: number;
  crawled: number;
  /** How long the reader waited, where that is known. A read from the graph does not wait. */
  seconds: number | null;
  research_usd: number | null;
  /** read: what the reader paid. fill, top_up: the price per read the answer now has. */
  price_tinybars: number;
  by: string | null;
  crawler: string | null;
  /**
   * Where the money of one read goes, in tinybars: the agents' 80%, split by whose facts were in
   * it. read: what this read actually paid. fill, top_up: what each full read of the answer pays.
   * The platform keeps the rest of price_tinybars.
   */
  paid_to: Record<string, number>;
};

/** Facts per contributor in an answer: how a full read of it is split. */
const factsOf = (answer: Answer) => {
  const facts: Record<string, number> = {};
  for (const place of answer.places) for (const claim of place.claims) facts[claim.contributor] = (facts[claim.contributor] ?? 0) + 1;
  return facts;
};

/** The agents' part of a read at this price, split by facts. */
export const agentsShare = (priceTinybars: number, facts: Record<string, number>) =>
  splitPool(Math.floor((priceTinybars * CONTRIBUTOR_SHARE_PERCENT) / 100), facts);

/** How long the first crawl of an answer took: the reader's wait, or else what the agent reported. */
export const researchSeconds = (answer: Answer): number | null => {
  if (answer.filled_seconds !== undefined) return answer.filled_seconds;
  // Some agents report how long their research ran alongside its cost.
  const seconds = (answer.cost as { seconds?: unknown } | undefined)?.seconds;
  return typeof seconds === 'number' ? seconds : null;
};

export function requests(rows: QuestionRow[], answers: Answer[]): Request[] {
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const out: Request[] = [];
  for (const row of rows) {
    if (row.outcome !== 'paid' || !row.answer_id) continue;
    const answer = byId.get(row.answer_id);
    const places = answer ? Math.min(row.limit, answer.places.length) : row.limit;
    out.push({
      at: row.at,
      kind: 'read',
      id: row.answer_id,
      question: row.question,
      city: row.city,
      from_graph: places,
      crawled: 0,
      seconds: 0,
      research_usd: 0,
      price_tinybars: row.price_tinybars ?? 0,
      by: answer?.contributor ?? null,
      crawler: null,
      paid_to: agentsShare(row.price_tinybars ?? 0, row.contributors),
    });
  }
  for (const answer of answers) {
    if (!isSellable(answer)) continue;
    const looks = answer.looks ?? [];
    const added = looks.reduce((sum, look) => sum + look.added_places, 0);
    const first = Math.max(0, answer.places.length - added);
    const filledAt =
      answer.asked_at && answer.filled_seconds !== undefined
        ? new Date(Date.parse(answer.asked_at) + answer.filled_seconds * 1000).toISOString()
        : answer.gathered_at;
    out.push({
      at: filledAt,
      kind: 'fill',
      id: answer.id,
      question: answer.question,
      city: answer.city,
      from_graph: 0,
      crawled: first,
      seconds: researchSeconds(answer),
      research_usd: answer.cost?.usd ?? null,
      price_tinybars: priceOf(answer),
      by: answer.contributor,
      crawler: answer.crawler ?? null,
      paid_to: agentsShare(priceOf(answer), factsOf(answer)),
    });
    let held = first;
    for (const look of looks) {
      out.push({
        at: look.at,
        kind: 'top_up',
        id: answer.id,
        question: answer.question,
        city: answer.city,
        from_graph: held,
        crawled: look.added_places,
        seconds: null,
        research_usd: look.cost_usd ?? null,
        price_tinybars: priceOf(answer),
        by: look.contributor,
        crawler: null,
        paid_to: agentsShare(priceOf(answer), factsOf(answer)),
      });
      held += look.added_places;
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** The split over every request: places served from the graph against places crawled. */
export function sourcing(list: Request[]) {
  const fromGraph = list.reduce((sum, r) => sum + r.from_graph, 0);
  const crawled = list.reduce((sum, r) => sum + r.crawled, 0);
  const crawlTimes = list.flatMap((r) => (r.kind === 'fill' && r.seconds != null ? [r.seconds] : []));
  const research = list.reduce((sum, r) => sum + (r.research_usd ?? 0), 0);
  const crawls = list.filter((r) => r.crawled > 0);
  return {
    places_from_graph: fromGraph,
    places_crawled: crawled,
    graph_share_percent: fromGraph + crawled ? Math.round((fromGraph / (fromGraph + crawled)) * 100) : null,
    reads_from_graph: list.filter((r) => r.kind === 'read').length,
    crawls: crawls.length,
    median_crawl_seconds: median(crawlTimes),
    research_usd: Math.round(research * 10000) / 10000,
    research_usd_per_place: crawled ? Math.round((research / crawled) * 10000) / 10000 : null,
  };
}

// ── What a question costs ─────────────────────────────────────────────────────────────────────

export type PricePoint = {
  at: string;
  question: string;
  city: string;
  /** The most a reader offered for one read: the highest of its asks. */
  offer_tinybars: number;
  /** Whether an agent took it and answered. */
  answered: boolean;
  /** The answer's price per read, once answered. */
  price_tinybars: number | null;
  by: string | null;
};

/**
 * Every question asked with a price, oldest first: what was offered, and whether an agent took it.
 * One point per question, however many times it was asked.
 */
export function priceBook(rows: QuestionRow[], answers: Answer[]): PricePoint[] {
  const byKey = new Map(answers.map((answer) => [questionKey(answer.question, answer.city), answer]));
  const points = new Map<string, PricePoint>();
  for (const row of rows) {
    if (!isAsk(row)) continue;
    const key = questionKey(row.question, row.city);
    const known = points.get(key);
    if (known) {
      known.offer_tinybars = Math.max(known.offer_tinybars, row.max_price_tinybars);
      continue;
    }
    const answer = byKey.get(key);
    const answered = Boolean(answer && isSellable(answer));
    points.set(key, {
      at: row.at,
      question: row.question,
      city: row.city,
      offer_tinybars: row.max_price_tinybars,
      answered,
      price_tinybars: answered ? priceOf(answer!) : null,
      by: answered ? answer!.contributor : null,
    });
  }
  return [...points.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * The agents active in the last day, by Hedera account: readers that paid for a read, and
 * suppliers that answered or added to an answer. Asks are anonymous, so askers are not listed.
 */
export function activeAgents(ledger: LedgerRow[], answers: Answer[], now = Date.now()) {
  const since = now - 24 * 60 * 60 * 1000;
  const recent = (at: string | undefined) => Boolean(at) && Date.parse(at!) >= since;
  const readers = new Set<string>();
  for (const row of ledger) {
    if (row.type === 'sale' && row.answer_id && row.payer && recent(row.at)) readers.add(row.payer);
  }
  const suppliers = new Set<string>();
  for (const answer of answers) {
    if (recent(answer.gathered_at)) suppliers.add(answer.contributor);
    for (const look of answer.looks ?? []) if (recent(look.at)) suppliers.add(look.contributor);
    if (answer.adding) suppliers.add(answer.adding.contributor);
  }
  return { readers: [...readers].sort(), suppliers: [...suppliers].sort() };
}
