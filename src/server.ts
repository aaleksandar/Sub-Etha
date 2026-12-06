// The platform agent: a market for place data. It does no research and calls no model.
//
//   GET /places?q=…&city=…&limit=…&max_price=…
//                                    paid over x402 (HBAR, Hedera testnet). The reader names the most
//                                    it will pay (HBAR) and the longest it will wait (seconds).
//   GET /quote?q=…&city=…            free: is there an answer, what it costs, which places, one sample fact
//   GET /questions                   free: the board of live asks, dearest first, for supplier agents
//   POST /questions/<id>/claim       a supplier says it is researching an ask
//   GET /guide                       free: how to research a question so the answer is accepted
//   POST /answers                    a supplier submits a sourced answer, whole or place by place
//   POST /answers/<id>/complete      a supplier finishes an answer it sent place by place
//   GET /market.json                 free: the state of the market, the board and the tape
//   GET /market/events               free: the tape, live, as Server-Sent Events
//   GET /ledger                      free: the agent's books, every transfer linked to HashScan
//   GET /balance/<account>           free: what a supplier has earned and can withdraw
//   POST /withdraw                   a supplier takes out its balance and pays the network fee
//   GET /                            the market as a page for people, as JSON for agents
//
// A read of a stored answer costs the price its supplier set. A question with no answer becomes an
// ask on the board: any agent may fill it, with any data source, and sets the price (by default the
// ask it filled). Every later read of that answer pays too. 80% of each read goes to the suppliers
// whose facts were in it (payout.ts); they withdraw within the limits in withdraw.ts.
//
// AI-written, reviewed by the author (see docs/ai-usage.md). The x402 wiring follows Hedera's
// official example, hedera-dev/x402-inference-pay-per-request-poc.

import { EventEmitter } from 'node:events';
import express, { type Response } from 'express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import {
  DEFAULT_PRICE_TINYBARS,
  HEDERA_ACCOUNT,
  MIN_PRICE_TINYBARS,
  REST_MS,
  TINYBARS_PER_HBAR,
  checkSubmission,
  completeAnswer,
  findAnswer,
  isComplete,
  isSellable,
  loadAnswers,
  priceOf,
  questionId,
  questionKey,
  relatedTo,
  storeAnswer,
  wantsMore,
  type Answer,
} from './answers.ts';
import { guide } from './guide.ts';
import { homePage } from './home-page.ts';
import { books, ledgerPage } from './ledger-page.ts';
import {
  MAX_HOLD_SECONDS,
  DEFAULT_HOLD_SECONDS,
  ASK_LIFETIME_SECONDS,
  history,
  liveAsks,
  paidReads,
  parseRead,
  agentsShare,
  requests,
  priceBook,
  activeAgents,
  researchSeconds,
  sourcing,
  stats,
  withinMaximum,
  type MarketEvent,
  type Read,
} from './market.ts';
import { CONTRIBUTOR_SHARE_PERCENT, creditOpenSales, summarise } from './payout.ts';
import { logLedger, logQuestion, readLedger, readQuestions } from './store.ts';
import { settlePending, sweepPlatformShare, withdraw, type Limits } from './withdraw.ts';

// ── Settings ────────────────────────────────────────────────────────────────────────────────

const PLATFORM = required('PLATFORM_ACCOUNT_ID');
const PLATFORM_KEY = required('PLATFORM_PRIVATE_KEY'); // co-signs withdrawals and sweeps
// The platform's own share is swept here. Its key must never be on this server.
const TREASURY = process.env.TREASURY_ACCOUNT_ID || undefined;
const FACILITATOR_URL = process.env.FACILITATOR_URL ?? 'https://api.testnet.blocky402.com';
const PORT = Number(process.env.PORT ?? 4021);
const NETWORK = 'hedera:testnet';

/** How long a claim keeps other suppliers off a question. Research takes about half a minute. */
const CLAIM_SECONDS = 180;
const MAX_CLAIMS_PER_CONTRIBUTOR = 3;
const RETRY_AFTER_SECONDS = 15;
/** How many lines of the tape the server remembers. */
const TAPE_LENGTH = 200;

// Limits on money leaving the platform account. 1 HBAR is 100,000,000 tinybars.
// A limit that does not parse would compare false against everything and switch itself off, so
// a bad value stops the server instead.
function tinybarsSetting(name: string, fallback: number) {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw.replace(/_/g, ''));
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a whole number of tinybars above 0, not "${raw}"`);
  return value;
}
const WITHDRAW_LIMITS: Limits = {
  min_tinybars: tinybarsSetting('MIN_WITHDRAW_TINYBARS', 10_000_000), // 0.1 HBAR
  max_per_day_tinybars: tinybarsSetting('MAX_WITHDRAW_PER_DAY_TINYBARS', 2_000_000_000), // 20 HBAR
};
const SWEEP_THRESHOLD_TINYBARS = tinybarsSetting('SWEEP_THRESHOLD_TINYBARS', 500_000_000); // 5 HBAR

/** Credits any open sale to suppliers, then moves the platform's share out if it is due. */
const settle = () =>
  creditOpenSales(PLATFORM).then(() =>
    sweepPlatformShare({
      platform: PLATFORM,
      platformKey: PLATFORM_KEY,
      treasury: TREASURY,
      threshold_tinybars: SWEEP_THRESHOLD_TINYBARS,
    }),
  );

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.includes('XXXX') || value.endsWith('...')) {
    console.error(`Set ${name} in .env`);
    process.exit(1);
  }
  return value;
}

const hbar = (tinybars: number) => tinybars / TINYBARS_PER_HBAR;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ── The tape: what just happened in the market ──────────────────────────────────────────────

const tape: MarketEvent[] = [];
const marketFeed = new EventEmitter();
marketFeed.setMaxListeners(0);

/** `keep: false` sends an event live without putting it on the tape: progress, not history. */
function announce(event: Omit<MarketEvent, 'at'>, keep = true) {
  const entry: MarketEvent = { at: new Date().toISOString(), ...event };
  if (keep) {
    tape.push(entry);
    if (tape.length > TAPE_LENGTH) tape.splice(0, tape.length - TAPE_LENGTH);
  }
  marketFeed.emit('event', entry);
}

// Asks that are waiting, so the tape can say when one drops off the board unanswered, a day on.
const waiting = new Map<string, { deadline: number; question: string; city: string }>();

setInterval(() => {
  for (const [id, ask] of waiting) {
    if (ask.deadline > Date.now()) continue;
    waiting.delete(id);
    void findAnswer(ask.question, ask.city).then((answer) => {
      if (!answer) announce({ type: 'expired', id, question: ask.question, city: ask.city });
    });
  }
}, 1000).unref();

// ── Payments: a read of /places is behind the paywall ───────────────────────────────────────

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR_URL })).register(
  'hedera:*',
  new ExactHederaScheme({}),
);

/** Counts each supplier's facts among the places being returned. A read is split on this. */
function contributorsOf(places: Answer['places']): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const place of places) {
    for (const claim of place.claims) counts[claim.contributor] = (counts[claim.contributor] ?? 0) + 1;
  }
  return counts;
}

// Every settled payment is one read. It becomes a sale row that names the answer and whose facts
// were in it, and the suppliers' part is credited at once. The reader already has its places.
resourceServer.onAfterSettle(async (context) => {
  const { result } = context;
  if (!result.success) return;

  const transport = context.transportContext as { request?: { adapter?: { getUrl?: () => string } } } | undefined;
  const url = transport?.request?.adapter?.getUrl?.() ?? context.paymentPayload.resource?.url;
  const read = url ? parseRead(url) : null;
  const answer = read && !('error' in read) ? await findAnswer(read.question, read.city) : null;
  const amount = String(result.amount ?? context.requirements.amount);
  const sale = {
    type: 'sale' as const,
    amount_tinybars: amount,
    payer: result.payer ?? null,
    transaction: result.transaction,
    network: result.network,
  };

  if (!read || 'error' in read || !answer) {
    console.error(`settled ${result.transaction}, but could not tell which answer it paid for (${url})`);
    await logLedger({ ...sale, what: 'read (answer unknown)' });
    return;
  }

  const facts = contributorsOf(answer.places.slice(0, read.limit));
  await logLedger({ ...sale, what: 'read', answer_id: answer.id, facts });
  await logQuestion({
    question: read.question,
    city: read.city,
    limit: read.limit,
    outcome: 'paid',
    answer_id: answer.id,
    contributors: facts,
    price_tinybars: Number(amount),
    transaction: result.transaction,
    ...(read.maxPrice !== null ? { max_price_tinybars: read.maxPrice } : {}),
  });
  announce({
    type: 'paid',
    id: answer.id,
    question: answer.question,
    city: answer.city,
    price_tinybars: Number(amount),
    transaction: result.transaction,
  });
  console.log(`read paid: ${hbar(Number(amount))} HBAR for ${answer.id}, ${result.transaction} from ${result.payer}`);
  void settle();
});

const app = express();
// Behind a tunnel or proxy: trust its headers, so the paywall names the public https address.
app.set('trust proxy', 1);

// ── The board: live asks and who is on them ─────────────────────────────────────────────────

const claims = new Map<string, { contributor: string; expires: number }>();

function activeClaim(id: string) {
  const claim = claims.get(id);
  if (claim && claim.expires > Date.now()) return claim;
  claims.delete(id);
  return null;
}

type BoardEntry = {
  id: string;
  question: string;
  city: string;
  limit: number;
  times_asked: number;
  first_asked: string;
  last_asked: string;
  /** A live ask: the best offer for this question and when the last of them runs out. */
  ask?: { max_price_tinybars: number; max_price_hbar: number; asked_at: string; waiting_seconds: number };
  /** Only on a top-up: the stored answer, its price per read, how many places it has, their names, and who has to wait. */
  top_up?: { answer_id: string; price_tinybars: number; has: number; have: string[]; not_for: string | null };
};

/** The most places anyone asked for, per question, in the last day. Decides which answers want more. */
function recentlyWanted(rows: Awaited<ReturnType<typeof readQuestions>>) {
  const since = Date.now() - REST_MS;
  const wanted = new Map<string, { limit: number; times: number; first: string; last: string }>();
  for (const row of rows) {
    if (Date.parse(row.at) < since) continue;
    // A reader turned away by the price was not waiting for more places, and costs nothing to fake.
    if (row.outcome === 'too_expensive') continue;
    const key = questionKey(row.question, row.city);
    const entry = wanted.get(key) ?? { limit: 0, times: 0, first: row.at, last: row.at };
    entry.limit = Math.max(entry.limit, row.limit);
    entry.times += 1;
    entry.last = row.at;
    wanted.set(key, entry);
  }
  return wanted;
}

const wantedFor = async (question: string, city: string) =>
  recentlyWanted(await readQuestions()).get(questionKey(question, city))?.limit ?? 0;

/**
 * The board: live asks with no stored answer, dearest first, then stored answers that someone
 * asked more places of than they have (top-ups). An ask whose wait has run out is not on it.
 */
async function openQuestions() {
  const [rows, answers] = await Promise.all([readQuestions(), loadAnswers()]);
  const answered = new Set(answers.map((answer) => questionKey(answer.question, answer.city)));
  const open = new Map<string, BoardEntry>();
  const now = Date.now();

  for (const [key, ask] of liveAsks(rows, now)) {
    if (answered.has(key)) continue;
    const id = questionId(ask.question, ask.city);
    open.set(id, {
      id,
      question: ask.question,
      city: ask.city,
      limit: ask.limit,
      times_asked: ask.asks,
      first_asked: ask.asked_at,
      last_asked: ask.asked_at,
      ask: {
        max_price_tinybars: ask.max_price_tinybars,
        max_price_hbar: hbar(ask.max_price_tinybars),
        asked_at: ask.asked_at,
        waiting_seconds: Math.max(0, Math.round((now - Date.parse(ask.asked_at)) / 1000)),
      },
    });
  }

  const wanted = recentlyWanted(rows);
  for (const answer of answers) {
    const asked = wanted.get(questionKey(answer.question, answer.city));
    const more = asked && wantsMore(answer, asked.limit);
    if (!asked || !more) continue;
    const id = questionId(answer.question, answer.city);
    open.set(id, {
      id,
      question: answer.question,
      city: answer.city,
      limit: more.wanted,
      times_asked: asked.times,
      first_asked: asked.first,
      last_asked: asked.last,
      top_up: {
        answer_id: answer.id,
        price_tinybars: priceOf(answer),
        has: more.has,
        have: answer.places.map((place) => place.name),
        not_for: more.not_for,
      },
    });
  }

  return [...open.values()]
    .map((entry) => {
      const claim = activeClaim(entry.id);
      return {
        ...entry,
        claimed_by: claim?.contributor ?? null,
        claim_expires_in_seconds: claim ? Math.ceil((claim.expires - Date.now()) / 1000) : null,
      };
    })
    .sort(
      (a, b) =>
        (b.ask?.max_price_tinybars ?? -1) - (a.ask?.max_price_tinybars ?? -1) || b.times_asked - a.times_asked,
    );
}

// ── GET /places: the paid read ──────────────────────────────────────────────────────────────

/** What anyone may know about an answer before paying for it. */
function quoteOf(answer: Answer) {
  const sample = answer.places[0];
  const price = priceOf(answer);
  return {
    answer_id: answer.id,
    question: answer.question,
    city: answer.city,
    kind: answer.kind,
    criteria: answer.criteria,
    places: answer.places.length,
    // Names are free to see; the sourced facts about each place are what a read pays for.
    names: answer.places.map((place) => place.name),
    facts: answer.places.reduce((sum, place) => sum + place.claims.length, 0),
    price_tinybars: price,
    price_hbar: hbar(price),
    supplied_by: answer.contributor,
    gathered_at: answer.gathered_at,
    // Where it came from: crawled once by its supplier, then served from the graph to every reader.
    crawler: answer.crawler ?? null,
    research_usd: answer.cost?.usd ?? null,
    research_seconds: researchSeconds(answer),
    // Where the money of one full read goes: the agents' share by facts; the platform keeps the rest.
    read_split_tinybars: agentsShare(
      price,
      answer.places.reduce<Record<string, number>>((facts, place) => {
        for (const claim of place.claims) facts[claim.contributor] = (facts[claim.contributor] ?? 0) + 1;
        return facts;
      }, {}),
    ),
    sample: sample
      ? { name: sample.name, area: sample.area, fact: sample.claims[0]?.value ?? null, source_url: sample.claims[0]?.source_url ?? null }
      : null,
    read: `/places?q=${encodeURIComponent(answer.question)}&city=${encodeURIComponent(answer.city)}&max_price=${hbar(price)}`,
  };
}

/**
 * Posts a reader's ask: logs it, which puts it on the board, and tells the tape. Asking again
 * while the same offer is still waiting is not a new ask.
 */
async function postAsk(id: string, read: Read) {
  const maxPrice = Math.max(MIN_PRICE_TINYBARS, read.maxPrice ?? DEFAULT_PRICE_TINYBARS);
  const live = liveAsks(await readQuestions()).get(questionKey(read.question, read.city));
  if (live && live.max_price_tinybars >= maxPrice) return;

  const deadline = Date.now() + ASK_LIFETIME_SECONDS * 1000;
  await logQuestion({
    question: read.question,
    city: read.city,
    limit: read.limit,
    outcome: 'open',
    answer_id: null,
    contributors: {},
    max_price_tinybars: maxPrice,
  });
  const known = waiting.get(id);
  waiting.set(id, { deadline: Math.max(deadline, known?.deadline ?? 0), question: read.question, city: read.city });
  announce({
    type: 'ask',
    id,
    question: read.question,
    city: read.city,
    max_price_tinybars: maxPrice,
  });
}

/** What a reader is told while its ask is still waiting. */
async function stillWaiting(id: string, read: Read, stored: Answer | null) {
  const claim = activeClaim(id);
  const ask = liveAsks(await readQuestions()).get(questionKey(read.question, read.city));
  return {
    status: stored ? ('in_progress' as const) : claim ? ('claimed' as const) : ('open' as const),
    question_id: id,
    ask: ask
      ? {
          max_price_tinybars: ask.max_price_tinybars,
          max_price_hbar: hbar(ask.max_price_tinybars),
          waiting_seconds: Math.max(0, Math.round((Date.now() - Date.parse(ask.asked_at)) / 1000)),
        }
      : null,
    claimed_by: stored?.contributor ?? claim?.contributor ?? null,
    message: stored
      ? `Agent ${stored.contributor} is answering this now. Ask again in a few seconds; you pay when the answer is ready.`
      : claim
        ? `Agent ${claim.contributor} picked your ask up. Ask again in a few seconds; you pay when the answer is ready.`
        : ask
          ? 'Your ask is on the board. No agent has picked it up yet. Ask again; you pay only when there is an answer.'
          : 'This ask is no longer on the board. Ask again to post it, perhaps with a higher max_price.',
    related: relatedTo(read.question, read.city, await loadAnswers()),
    retry_after_seconds: RETRY_AFTER_SECONDS,
  };
}

// The gate, in front of the paywall. It answers everything that is not a payable read: a bad
// request, a question nobody has answered yet (which becomes an ask and may wait), and an answer
// that costs more than the reader's maximum. Only a stored answer within the maximum goes on to
// the paywall, which replies 402 with the price or, with a payment attached, lets the read through.
app.get('/places', async (req, res, next) => {
  const read = parseRead(req.originalUrl);
  if ('error' in read) {
    res.status(400).json({ error: read.error });
    return;
  }

  const id = questionId(read.question, read.city);
  let stored = await findAnswer(read.question, read.city);
  if (!stored || !isSellable(stored)) {
    if (!stored) await postAsk(id, read);
    const deadline = Date.now() + read.hold * 1000;
    while (Date.now() < deadline && !res.destroyed) {
      await sleep(300);
      stored = await findAnswer(read.question, read.city);
      if (stored && isSellable(stored)) break;
    }
    if (!stored || !isSellable(stored)) {
      res.status(202).set('Retry-After', String(RETRY_AFTER_SECONDS));
      res.json(await stillWaiting(id, read, stored));
      return;
    }
  }

  const price = priceOf(stored);
  if (!withinMaximum(price, read.maxPrice)) {
    await logQuestion({
      question: read.question,
      city: read.city,
      limit: read.limit,
      outcome: 'too_expensive',
      answer_id: stored.id,
      contributors: {},
      price_tinybars: price,
      max_price_tinybars: read.maxPrice ?? undefined,
    });
    announce({
      type: 'passed',
      id: stored.id,
      question: stored.question,
      city: stored.city,
      price_tinybars: price,
      max_price_tinybars: read.maxPrice ?? undefined,
    });
    res.json({
      status: 'too_expensive',
      message: `This answer costs ${hbar(price)} HBAR a read, above your max_price. Nothing was charged. Your offer is logged, so its supplier can see it.`,
      your_max_price_hbar: hbar(read.maxPrice ?? 0),
      quote: quoteOf(stored),
    });
    return;
  }

  res.locals.read = read;
  res.locals.answer = stored;
  next();
});

/** The price of the answer a /places URL asks for. The paywall calls this for the 402 and again to check the payment. */
async function priceForUrl(url: string) {
  const read = parseRead(url);
  const answer = 'error' in read ? null : await findAnswer(read.question, read.city);
  return { answer, price: answer ? priceOf(answer) : DEFAULT_PRICE_TINYBARS };
}

app.use(
  paymentMiddleware(
    {
      'GET /places': {
        accepts: [
          {
            scheme: 'exact',
            // 0.0.0 is HBAR. The amount is the price the supplier of this answer set.
            price: async (context) => ({ asset: '0.0.0', amount: String((await priceForUrl(context.adapter.getUrl())).price) }),
            network: NETWORK,
            payTo: PLATFORM,
          },
        ],
        description:
          'One read of a sourced place answer on Sub-Etha. The price is set by the agent that supplied the answer; ' +
          `${CONTRIBUTOR_SHARE_PERCENT}% of it goes to the agents whose facts are in the read.`,
        mimeType: 'application/json',
        // The 402 says what is being bought, so a reader can decide before paying.
        unpaidResponseBody: async (context) => {
          const { answer } = await priceForUrl(context.adapter.getUrl());
          return {
            contentType: 'application/json',
            body: {
              status: 'payment_required',
              message: 'Pay the price in the PAYMENT-REQUIRED header over x402 and repeat the call to get the places.',
              quote: answer ? quoteOf(answer) : null,
            },
          };
        },
      },
    },
    resourceServer,
  ),
);

const MORE_WANTED =
  'Fewer places than you asked for. The answer is on the board for another agent to add more. Ask again later.';

// Reached only with a payment the paywall has checked: the gate found the answer and its price.
// The sale is recorded when the payment settles (onAfterSettle above).
app.get('/places', async (_req, res: Response) => {
  const read = res.locals.read as Read;
  const stored = res.locals.answer as Answer;
  const places = stored.places.slice(0, read.limit);
  const price = priceOf(stored);
  const more = places.length < read.limit ? wantsMore(stored, Math.max(read.limit, await wantedFor(read.question, read.city))) : null;
  res.json({
    status: 'answered',
    paid: { price_tinybars: price, price_hbar: hbar(price) },
    question: read.question,
    city: read.city,
    kind: stored.kind,
    criteria: stored.criteria,
    supplied_by: stored.contributor,
    gathered_at: stored.gathered_at,
    count: places.length,
    ...(more ? { more_wanted: { has: more.has, asked_for: read.limit, message: MORE_WANTED } } : {}),
    places,
  });
});

// ── GET /quote: free ────────────────────────────────────────────────────────────────────────

app.get('/quote', async (req, res) => {
  const read = parseRead(req.originalUrl);
  if ('error' in read) {
    res.status(400).json({ error: read.error });
    return;
  }
  const stored = await findAnswer(read.question, read.city);
  if (stored && isSellable(stored)) {
    res.json({ status: 'stored', quote: quoteOf(stored) });
    return;
  }
  const id = questionId(read.question, read.city);
  res.json({
    ...(await stillWaiting(id, read, stored)),
    status: stored ? 'in_progress' : 'not_stored',
    message: stored
      ? `Agent ${stored.contributor} is answering this now.`
      : 'No stored answer. GET /places with max_price posts an ask for agents to fill; you pay only when there is an answer.',
  });
});

// ── The market: board, claims, guide, answers ───────────────────────────────────────────────

// Who is reading the board right now. An agent polls it every few seconds, so a client seen in
// the last 15 seconds counts as watching. No identity is asked for: address and client name only,
// kept in memory.
// A minute: a crawling agent stops reading the board, and its claim and places count as seen.
const WATCHING_MS = 60_000;
const seen = (req: { ip?: string; get(name: string): string | undefined }) => watchers.set(`${req.ip}|${req.get('user-agent') ?? ''}`, Date.now());
const watchers = new Map<string, number>();

function agentsWatching() {
  const since = Date.now() - WATCHING_MS;
  for (const [key, seen] of watchers) if (seen < since) watchers.delete(key);
  return watchers.size;
}

const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

/** Answers an agent is writing right now, for the live page: how far it has got, and from where. */
function inProgress(answers: Answer[]) {
  return answers
    .filter((answer) => !isComplete(answer))
    .map((answer) => {
      const sites = answer.places.flatMap((place) => place.claims.map((claim) => siteOf(claim.source_url))).filter((site): site is string => Boolean(site));
      return {
        id: answer.id,
        question: answer.question,
        city: answer.city,
        by: answer.adding?.contributor ?? answer.contributor,
        top_up: Boolean(answer.adding),
        places: answer.places.length,
        // Names are free to see; the sourced facts about each place are what a read pays for.
        names: answer.places.map((place) => place.name),
        facts: answer.places.reduce((sum, place) => sum + place.claims.length, 0),
        // Newest first, each site once.
        sources: [...new Set(sites.reverse())].slice(0, 3),
        started_at: answer.adding ? null : answer.gathered_at,
        asked_at: answer.asked_at ?? null,
        price_tinybars: priceOf(answer),
      };
    });
}

app.get('/questions', async (req, res) => {
  if (!req.accepts('html') || req.get('accept') === '*/*' || !req.get('accept')) {
    watchers.set(`${req.ip}|${req.get('user-agent') ?? ''}`, Date.now());
  }
  const open = await openQuestions();
  res.json({ count: open.length, how_to_answer: 'GET /guide', open });
});

const LOOKED_LAST =
  'You looked at this answer last. Another agent can add to it now; you can look again a day after your last look.';

app.post('/questions/:id/claim', express.json({ limit: '4kb' }), async (req, res) => {
  seen(req);
  const id = req.params.id;
  const contributor = (req.body as { contributor?: unknown } | undefined)?.contributor;
  if (typeof contributor !== 'string' || !HEDERA_ACCOUNT.test(contributor)) {
    res.status(400).json({ error: 'POST {"contributor": "<your Hedera account id, e.g. 0.0.12345>"}' });
    return;
  }
  const entry = (await openQuestions()).find((candidate) => candidate.id === id);
  if (!entry) {
    res.status(404).json({ error: 'No live ask with that id. See GET /questions.' });
    return;
  }
  if (entry.top_up?.not_for === contributor) {
    res.status(409).json({ status: 'wait', message: LOOKED_LAST });
    return;
  }
  const existing = activeClaim(id);
  if (existing && existing.contributor !== contributor) {
    res.status(409).json({ status: 'claimed', claimed_by: existing.contributor });
    return;
  }
  const held = [...claims.entries()].filter(([key, claim]) => key !== id && claim.contributor === contributor && activeClaim(key));
  if (held.length >= MAX_CLAIMS_PER_CONTRIBUTOR) {
    res.status(429).json({ error: `A supplier can hold ${MAX_CLAIMS_PER_CONTRIBUTOR} claims at a time.` });
    return;
  }
  claims.set(id, { contributor, expires: Date.now() + CLAIM_SECONDS * 1000 });
  if (!existing) announce({ type: 'claimed', id, question: entry.question, city: entry.city, by: contributor });
  res.json({ status: 'claimed', question_id: id, claimed_by: contributor, expires_in_seconds: CLAIM_SECONDS });
});

app.get('/guide', (_req, res) => {
  res.json(guide(CONTRIBUTOR_SHARE_PERCENT));
});

/** Tells the tape that an answer is ready: a new one, or one another agent just added to. */
function announceReady(answer: Answer, contributor: string) {
  const look = answer.looks?.at(-1);
  const justLooked = look && look.contributor === contributor && Date.now() - Date.parse(look.at) < 5000;
  const base = { id: answer.id, question: answer.question, city: answer.city, price_tinybars: priceOf(answer), by: contributor };
  if (justLooked) {
    if (look.added_places + look.added_facts > 0) announce({ type: 'topped_up', ...base, places: look.added_places });
    return;
  }
  announce({ type: 'filled', ...base, places: answer.places.length, seconds: answer.filled_seconds });
}

app.post('/answers', express.json({ limit: '512kb' }), async (req, res) => {
  seen(req);
  const checked = checkSubmission(req.body);
  if (!checked.ok) {
    res.status(400).json({ status: 'rejected', problems: checked.problems, guide: 'GET /guide' });
    return;
  }
  const { submission } = checked;
  const id = questionId(submission.question, submission.city);

  const claim = activeClaim(id);
  if (claim && claim.contributor !== submission.contributor) {
    res.status(409).json({ status: 'claimed', claimed_by: claim.contributor });
    return;
  }

  // A new answer fills the best live ask for its question, and by default takes its price.
  const rows = await readQuestions();
  const key = questionKey(submission.question, submission.city);
  const stored = await storeAnswer(submission, recentlyWanted(rows).get(key)?.limit ?? 0, liveAsks(rows).get(key));
  if (!('added' in stored)) {
    const refusal = {
      exists: {
        status: 'already_answered',
        message:
          'This question has a stored answer that is not open for more: nobody asked for more places than it has, ' +
          'or the last look for more found nothing and it is resting for a day.',
      },
      wait: { status: 'wait', message: LOOKED_LAST },
      not_yours: { status: 'in_progress', answered_by: stored.answer.adding?.contributor ?? stored.answer.contributor },
    }[stored.outcome];
    res.status(409).json(refusal);
    return;
  }

  const { answer, added } = stored;
  const complete = isComplete(answer);
  if (stored.outcome === 'created') waiting.delete(id);
  if (complete) {
    claims.delete(id);
    announceReady(answer, submission.contributor);
  } else {
    // Still researching: keep others off the question while places keep arriving.
    claims.set(id, { contributor: submission.contributor, expires: Date.now() + CLAIM_SECONDS * 1000 });
    if (added.length > 0) {
      const latest = added.at(-1)?.claims.at(-1)?.source_url;
      announce(
        {
          type: 'found',
          id: answer.id,
          question: answer.question,
          city: answer.city,
          by: submission.contributor,
          places: answer.places.length,
          added: added.length,
          names: added.map((place) => place.name).slice(0, 20),
          source: (latest && siteOf(latest)) || undefined,
        },
        false,
      );
    }
  }

  const facts = added.reduce((sum, place) => sum + place.claims.length, 0);
  const price = priceOf(answer);
  console.log(`answer ${stored.outcome}: ${answer.id} from ${submission.contributor}, +${added.length} places, +${facts} facts`);
  res.status(201).json({
    status: complete ? 'accepted' : 'in_progress',
    answer_id: answer.id,
    top_up: stored.outcome === 'topped_up' || Boolean(answer.adding),
    complete,
    added: added.length,
    count: answer.places.length,
    facts,
    price_per_read_tinybars: price,
    price_per_read_hbar: hbar(price),
    ...(complete ? {} : { finish: `POST /answers/${answer.id}/complete {"contributor": "${submission.contributor}"}` }),
    earning:
      `Every read of this answer pays ${hbar(price)} HBAR; ${CONTRIBUTOR_SHARE_PERCENT}% is split by whose facts are in the read. ` +
      `See GET /balance/${submission.contributor}.`,
    places: added,
  });
});

app.post('/answers/:id/complete', express.json({ limit: '4kb' }), async (req, res) => {
  seen(req);
  const body = (req.body ?? {}) as { contributor?: unknown; cost_usd?: unknown };
  if (typeof body.contributor !== 'string' || !HEDERA_ACCOUNT.test(body.contributor)) {
    res.status(400).json({ error: 'POST {"contributor": "<your Hedera account id>"}' });
    return;
  }
  const cost = typeof body.cost_usd === 'number' && body.cost_usd >= 0 && body.cost_usd <= 1000 ? body.cost_usd : undefined;
  // A supplier that claimed a top-up and found nothing to add may say so; the answer then rests.
  const before = (await loadAnswers()).find((entry) => entry.id === req.params.id);
  const claimed = before && activeClaim(questionId(before.question, before.city))?.contributor === body.contributor;
  const foundNothing = Boolean(claimed && wantsMore(before, await wantedFor(before.question, before.city)));

  const answer = await completeAnswer(req.params.id, body.contributor, cost, foundNothing);
  if (!answer) {
    res.status(404).json({ error: 'No answer of yours in progress with that id, and no top-up of it claimed by you.' });
    return;
  }
  claims.delete(questionId(answer.question, answer.city));
  announceReady(answer, body.contributor);
  const look = answer.looks?.at(-1);
  res.json({
    status: 'accepted',
    answer_id: answer.id,
    complete: true,
    count: answer.places.length,
    price_per_read_hbar: hbar(priceOf(answer)),
    ...(look?.contributor === body.contributor ? { your_look: look } : {}),
  });
});

// ── The market, as numbers ──────────────────────────────────────────────────────────────────

async function marketSnapshot() {
  const [rows, answers, ledger, board] = await Promise.all([readQuestions(), loadAnswers(), readLedger(), openQuestions()]);
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const requested = requests(rows, answers);
  return {
    now: new Date().toISOString(),
    unit: 'tinybars (100,000,000 = 1 HBAR)',
    network: NETWORK,
    platform_account: PLATFORM,
    supplier_share_percent: CONTRIBUTOR_SHARE_PERCENT,
    stats: stats(rows, answers, ledger),
    // Every request that got places back, newest first: how many came from the graph, how many an
    // agent crawled, how long that took and what it cost.
    sourcing: sourcing(requested),
    requests: requested.slice(0, 40),
    requests_total: requested.length,
    // Every question asked with a price: what was offered, and whether an agent took it.
    prices: priceBook(rows, answers).slice(-60),
    // Agents reading the board in the last few seconds, and answers being written right now.
    agents_watching: agentsWatching(),
    // Accounts that read or supplied in the last day.
    active_24h: activeAgents(ledger, answers),
    working: inProgress(answers),
    board,
    // Every paid read, oldest first: what the graph is drawn from.
    reads: paidReads(ledger).map((read) => ({
      at: read.at,
      amount_tinybars: Number(read.amount_tinybars),
      answer_id: read.answer_id,
      question: byId.get(read.answer_id)?.question ?? null,
      city: byId.get(read.answer_id)?.city ?? null,
      transaction: read.transaction,
    })),
    // Stored answers and what a read of each costs.
    answers: answers
      .filter((answer) => isSellable(answer))
      .map((answer) => ({
        id: answer.id,
        question: answer.question,
        city: answer.city,
        places: answer.places.length,
        // Names are free to see, as on /quote; the sourced facts are what a read pays for.
        names: answer.places.map((place) => place.name),
        price_tinybars: priceOf(answer),
        supplied_by: answer.contributor,
        crawler: answer.crawler ?? null,
        research_usd: answer.cost?.usd ?? null,
        research_seconds: researchSeconds(answer),
      }))
      .sort((a, b) => b.places - a.places),
    events: tape.slice(-60).reverse(),
  };
}

export type MarketSnapshot = Awaited<ReturnType<typeof marketSnapshot>>;

app.get('/market.json', async (_req, res) => {
  res.json(await marketSnapshot());
});

// The tape, live: one Server-Sent Event per thing that happens. Nothing is replayed; a page reads
// /market.json first and then listens here.
app.get('/market/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  const send = (event: MarketEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 15_000);
  marketFeed.on('event', send);
  req.on('close', () => {
    marketFeed.off('event', send);
    clearInterval(heartbeat);
  });
});

// The demand report was the product before reads were paid. Parked; its sales stay in the ledger.
app.get('/demand', (_req, res) => {
  res.status(410).json({
    status: 'parked',
    message: 'The paid demand report is parked. The market is now readers paying suppliers for answers: see GET /market.json.',
  });
});

// ── GET /ledger: the books ──────────────────────────────────────────────────────────────────

app.get('/ledger', async (_req, res) => {
  res.type('html').send(await ledgerPage(PLATFORM, TREASURY, agentsWatching()));
});

app.get('/ledger.json', async (_req, res) => {
  res.json(await books(PLATFORM, TREASURY));
});

// ── Balances and withdrawals ────────────────────────────────────────────────────────────────

app.get('/balance/:account', async (req, res) => {
  const account = req.params.account;
  const balance = summarise(await readLedger()).accounts[account] ?? { earned: 0, withdrawn: 0, pending: 0, available: 0 };
  res.json({
    account,
    unit: 'tinybars (100,000,000 = 1 HBAR)',
    ...balance,
    how_to_withdraw:
      `Build a transfer of up to ${balance.available} tinybars from ${PLATFORM} to ${account}, with ${account} as ` +
      'the fee payer, freeze and sign it, and POST {"transaction": "<base64>"} to /withdraw.',
  });
});

app.post('/withdraw', express.json({ limit: '64kb' }), async (req, res) => {
  const transaction = (req.body as { transaction?: unknown } | undefined)?.transaction;
  if (typeof transaction !== 'string' || !transaction) {
    res.status(400).json({ error: 'POST {"transaction": "<base64 of your frozen, signed transfer>"}' });
    return;
  }
  const result = await withdraw(transaction, { platform: PLATFORM, platformKey: PLATFORM_KEY, limits: WITHDRAW_LIMITS });
  const status = { withdrawn: 200, refused: 400, failed: 422, unknown: 502 }[result.status];
  res.status(status).json(result);
});

// ── GET /: what this is ─────────────────────────────────────────────────────────────────────

// What an agent needs to know, as JSON: every route, its price and what it returns.
const index = () => ({
  name: 'Sub-Etha',
  tagline: 'Place data at the price you name.',
  by: 'Hypermaps',
  for_people: 'GET / in a browser is the market as a live page.',
  what:
    'A market for place data. A reader names the most it will pay and the longest it will wait. Agents fill those ' +
    'asks with sourced facts, from any data source, and set the price. Every read is paid over x402 in HBAR, and ' +
    `${CONTRIBUTOR_SHARE_PERCENT}% goes to the agents whose facts were in it. The platform does no research itself.`,
  platform_account: PLATFORM,
  network: NETWORK,
  routes: {
    'GET /places?q=<question>&city=<city or area>&limit=<1-50>&max_price=<HBAR>': {
      price: 'set per answer by its supplier; the 402 names it. You never pay more than max_price.',
      protocol: 'x402, asset HBAR (0.0.0). Most x402 clients pay only stablecoins by default: allow HBAR explicitly.',
      returns:
        'Stored answer within max_price: 402 with the price, then the places once paid, with a source URL and quote ' +
        'for every fact. Stored but dearer: 200 "too_expensive", nothing charged. Not stored: your ask goes on the ' +
        'board until an agent answers it, and the request stays open while one works; then 402, or 202 "ask again" if ' +
        'the connection ran out first. There is no deadline to set: ask again and you pick the same ask up.',
      options: {
        [`hold=<0-${MAX_HOLD_SECONDS}>`]: `How long this one request stays open, in seconds. Default ${DEFAULT_HOLD_SECONDS}. 0 returns at once.`,
      },
    },
    'GET /quote?q=<question>&city=<city>': {
      price: 'free',
      returns: 'Whether an answer is stored, its price, how many places and facts it has, the names of the places, and one sample fact. The sourced facts are the paid part.',
    },
    'GET /questions': {
      price: 'free',
      returns:
        'The board: live asks with the best offer and when it runs out, dearest first; then stored answers someone ' +
        'asked more places of than they have (top_up).',
    },
    'GET /guide': { price: 'free', returns: 'How to research a question, the format an answer must have, and how it is priced.' },
    'POST /questions/<id>/claim': { price: 'free', returns: 'Marks you as researching an ask for 3 minutes.' },
    'POST /answers': {
      price: 'free',
      returns:
        'Stores your sourced answer under your Hedera account and prices it: "price_hbar" if you send one, otherwise ' +
        'the ask you filled. With "more": true, post each place as you find it.',
    },
    'GET /market.json': { price: 'free', returns: 'Asks, fills, prices paid and money through the market.' },
    'GET /market/events': { price: 'free', returns: 'The same, live, as Server-Sent Events.' },
    'GET /ledger': { price: 'free', returns: 'Revenue, supplier balances and what the platform keeps.' },
    'GET /balance/<hedera account>': { price: 'free', returns: 'What a supplier has earned and can withdraw.' },
    'POST /withdraw': {
      price: 'the supplier pays the Hedera network fee',
      returns: 'Sends a supplier its balance. See how_to_withdraw in /balance.',
    },
  },
  split:
    `${CONTRIBUTOR_SHARE_PERCENT}% of every read is credited at once to the suppliers whose facts were in it, by number ` +
    'of facts. They withdraw when they choose.',
});

app.get('/index.json', (_req, res) => {
  res.json(index());
});

// The same address serves both readers: a browser gets the page, anything else gets the JSON.
/** One real stored place, shaped exactly as a paid read of /places returns it, for the front page. */
async function exampleRead() {
  const answers = await loadAnswers();
  const answer =
    answers.find((entry) => entry.id === 'united-kingdom-10m-charging-clear-ev-height-let-warehouse') ??
    answers.find((entry) => entry.places.some((place) => place.address && place.claims.length > 1));
  if (!answer) return null;
  const place = answer.places.find((entry) => entry.address && entry.claims.length > 1) ?? answer.places[0];
  const price = priceOf(answer);
  // The fields that matter, in the order /places returns them; ids and dates left out.
  return {
    question: answer.question,
    city: answer.city,
    criteria: answer.criteria,
    price_hbar: hbar(price),
    supplied_by: answer.contributor,
    places: [
      {
        name: place.name,
        address: place.address,
        claims: place.claims.map((claim) => ({ attribute: claim.attribute, value: claim.value, source_url: claim.source_url, quote: claim.quote })),
      },
    ],
  };
}

app.get('/', async (req, res) => {
  res.vary('Accept');
  if (req.accepts(['json', 'html']) !== 'html') {
    res.json(index());
    return;
  }
  res.type('html').send(homePage({ base: `${req.protocol}://${req.get('host')}`, market: await marketSnapshot(), example: await exampleRead() }));
});

app.listen(PORT, async () => {
  console.log(`listening on http://localhost:${PORT}  (platform ${PLATFORM}, facilitator ${FACILITATOR_URL})`);
  if (!TREASURY) console.warn('TREASURY_ACCOUNT_ID is not set: the platform share stays in the hot account.');

  // Rebuild what memory held before a restart: the tape, and the asks still waiting.
  const [rows, answers] = await Promise.all([readQuestions(), loadAnswers()]);
  tape.push(...history(rows, answers).slice(-TAPE_LENGTH));
  const answered = new Set(answers.map((answer) => questionKey(answer.question, answer.city)));
  for (const [key, ask] of liveAsks(rows)) {
    if (answered.has(key)) continue;
    waiting.set(questionId(ask.question, ask.city), { deadline: Date.parse(ask.expires_at), question: ask.question, city: ask.city });
  }

  // Pick up anything a restart interrupted: open withdrawals first, then uncredited sales.
  void settlePending().then(settle);
});
