// The platform agent: a market for place answers. It does no research and calls no model.
//
//   GET /places?q=…&city=…&limit=…   free: sourced places for any question; logs the question.
//                                    Add &stream=1 to receive each place as an agent finds it,
//                                    or &wait=<seconds> to hold a plain request open.
//   GET /questions                   free: the board of open questions, for contributor agents
//   POST /questions/<id>/claim       a contributor says it is researching a question
//   GET /guide                       free: how to research a question so the answer is accepted
//   POST /answers                    a contributor submits a sourced answer, whole or place by place
//   POST /answers/<id>/complete      a contributor finishes an answer it sent place by place
//   GET /demand                      paid over x402 (HBAR, Hedera testnet): what was asked
//   GET /ledger                      free: the agent's books, every transfer linked to HashScan
//   GET /balance/<account>           free: what a contributor has earned and can withdraw
//   POST /withdraw                   a contributor takes out its balance and pays the network fee
//   GET /                            free: describes the routes, for agents and people
//
// A question with a stored answer is served at once. Anything else goes on the board, where any
// agent can answer it, including the agent that asked. 80% of every demand payment is credited to
// the contributors whose facts were served (payout.ts); they withdraw within the limits in
// withdraw.ts.
//
// AI-written, reviewed by the author (see docs/ai-usage.md). The x402 wiring follows Hedera's
// official example, hedera-dev/x402-inference-pay-per-request-poc.

import { EventEmitter } from 'node:events';
import express, { type Request, type Response } from 'express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import {
  HEDERA_ACCOUNT,
  REST_MS,
  checkSubmission,
  completeAnswer,
  findAnswer,
  isComplete,
  loadAnswers,
  questionId,
  questionKey,
  relatedTo,
  storeAnswer,
  wantsMore,
  type Answer,
  type Place,
} from './answers.ts';
import { guide } from './guide.ts';
import { homePage } from './home-page.ts';
import { books, ledgerPage } from './ledger-page.ts';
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

// Decisions to review: what one demand report costs, and the market's timings.
const DEMAND_PRICE_TINYBARS = process.env.DEMAND_PRICE_TINYBARS ?? '100000000'; // 1 HBAR
/** How long a caller may hold a request open while it waits for an agent to pick the question up. */
const MAX_WAIT_SECONDS = 25;
/** How long a claim keeps other contributors off a question. Research takes about a minute. */
const CLAIM_SECONDS = 180;
const MAX_CLAIMS_PER_CONTRIBUTOR = 3;
const RETRY_AFTER_SECONDS = 30;
/** How long one stream stays open. The caller can open another. */
const MAX_STREAM_SECONDS = 120;
/** The same unanswered question is logged as demand at most once in this window, so polling does not inflate it. */
const OPEN_LOG_WINDOW_MS = 5 * 60 * 1000;

// Limits on money leaving the platform account. 1 HBAR is 100,000,000 tinybars.
const WITHDRAW_LIMITS: Limits = {
  min_tinybars: Number(process.env.MIN_WITHDRAW_TINYBARS ?? 10_000_000), // 0.1 HBAR
  max_per_day_tinybars: Number(process.env.MAX_WITHDRAW_PER_DAY_TINYBARS ?? 2_000_000_000), // 20 HBAR
};
const SWEEP_THRESHOLD_TINYBARS = Number(process.env.SWEEP_THRESHOLD_TINYBARS ?? 500_000_000); // 5 HBAR

/** Credits any open sale to contributors, then moves the platform's share out if it is due. */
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

// ── Payments: only /demand is behind the paywall ────────────────────────────────────────────

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR_URL })).register(
  'hedera:*',
  new ExactHederaScheme({}),
);

// Every settled payment becomes a sale row, then the contributors' part is credited to their
// balances. That is not awaited, so the buyer gets the report straight away.
resourceServer.onAfterSettle(async ({ result }) => {
  if (!result.success) return;
  await logLedger({
    type: 'sale',
    what: 'demand report',
    amount_tinybars: result.amount ?? DEMAND_PRICE_TINYBARS,
    payer: result.payer ?? null,
    transaction: result.transaction,
    network: result.network,
  });
  console.log(`sale settled: ${result.transaction} from ${result.payer}`);
  void settle();
});

const app = express();
// Behind a tunnel or proxy: trust its headers, so the paywall names the public https address.
app.set('trust proxy', 1);

app.use(
  paymentMiddleware(
    {
      'GET /demand': {
        accepts: [
          {
            scheme: 'exact',
            price: { asset: '0.0.0', amount: DEMAND_PRICE_TINYBARS }, // 0.0.0 is HBAR
            network: NETWORK,
            payTo: PLATFORM,
          },
        ],
        description:
          'Sub-Etha demand report. Place questions agents asked, grouped by city: how often, and whether they could be answered. ' +
          'Unanswered questions first. No caller identity.',
        mimeType: 'application/json',
      },
    },
    resourceServer,
  ),
);

// ── The board: open questions and who is on them ────────────────────────────────────────────

const claims = new Map<string, { contributor: string; expires: number }>();
const lastLoggedOpen = new Map<string, number>();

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
  /** Only on a top-up: the stored answer, how many places it has, their names, and who has to wait. */
  top_up?: { answer_id: string; has: number; have: string[]; not_for: string | null };
};

/** The most places anyone asked for, per question, in the last day. Decides which answers want more. */
function recentlyWanted(rows: Awaited<ReturnType<typeof readQuestions>>) {
  const since = Date.now() - REST_MS;
  const wanted = new Map<string, { limit: number; times: number; first: string; last: string }>();
  for (const row of rows) {
    if (Date.parse(row.at) < since) continue;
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
 * The board, most asked first: questions with no stored answer, and stored answers that someone
 * asked more places of than they have (top-ups).
 */
async function openQuestions() {
  const [rows, answers] = await Promise.all([readQuestions(), loadAnswers()]);
  const answered = new Set(answers.map((answer) => questionKey(answer.question, answer.city)));
  const open = new Map<string, BoardEntry>();

  for (const row of rows) {
    if (answered.has(questionKey(row.question, row.city))) continue;
    const id = questionId(row.question, row.city);
    const entry = open.get(id) ?? {
      id,
      question: row.question,
      city: row.city,
      limit: row.limit,
      times_asked: 0,
      first_asked: row.at,
      last_asked: row.at,
    };
    entry.times_asked += 1;
    entry.limit = Math.max(entry.limit, row.limit);
    entry.last_asked = row.at;
    open.set(id, entry);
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
      top_up: { answer_id: answer.id, has: more.has, have: answer.places.map((place) => place.name), not_for: more.not_for },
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
    .sort((a, b) => b.times_asked - a.times_asked);
}

// ── GET /places: free ───────────────────────────────────────────────────────────────────────

const queryText = (req: Request, name: string) => {
  const value = req.query[name];
  return typeof value === 'string' ? value.trim() : '';
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Counts each contributor's facts among the places being returned. */
function contributorsOf(places: Answer['places']): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const place of places) {
    for (const claim of place.claims) counts[claim.contributor] = (counts[claim.contributor] ?? 0) + 1;
  }
  return counts;
}

/** Sends a stored answer and logs the serve, which is what contributors are credited on. */
async function serve(res: Response, stored: Answer, question: string, city: string, limit: number) {
  const places = stored.places.slice(0, limit);
  const complete = isComplete(stored);
  await logQuestion({ question, city, limit, outcome: 'answered', answer_id: stored.id, contributors: contributorsOf(places) });
  const more = places.length < limit ? wantsMore(stored, await wantedFor(question, city)) : null;
  res.json({
    // 'partial': a contributor is still adding places. Ask again, or use stream=1.
    status: complete ? 'answered' : 'partial',
    complete,
    ...(complete ? {} : { retry_after_seconds: 5 }),
    question,
    city,
    kind: stored.kind,
    criteria: stored.criteria,
    answered_by: stored.contributor,
    gathered_at: stored.gathered_at,
    count: places.length,
    ...(more ? { more_wanted: { has: more.has, asked_for: limit, message: MORE_WANTED } } : {}),
    places,
  });
}

const MORE_WANTED =
  'Fewer places than you asked for. The question is on the board for another agent to add more. Ask again later.';

/** Logs a question nobody has answered, which puts it on the board and into the demand report. */
async function logOpen(id: string, question: string, city: string, limit: number) {
  if (Date.now() - (lastLoggedOpen.get(id) ?? 0) <= OPEN_LOG_WINDOW_MS) return;
  lastLoggedOpen.set(id, Date.now());
  await logQuestion({ question, city, limit, outcome: 'open', answer_id: null, contributors: {} });
}

/** What a caller is told when its question has no stored answer. */
async function unanswered(id: string, question: string, city: string) {
  const claim = activeClaim(id);
  return {
    status: claim ? ('claimed' as const) : ('open' as const),
    question_id: id,
    claimed_by: claim?.contributor ?? null,
    message: claim
      ? `Contributor ${claim.contributor} is researching this now.`
      : 'No stored answer, and no contributor has picked this up yet. It is on the board. ' +
        'Ask again later, or answer it yourself.',
    related: relatedTo(question, city, await loadAnswers()),
    answer_it_yourself: {
      why:
        'You research it with your own crawler and model, following the guide, and submit the result. You get ' +
        'the structured answer back, and your account earns whenever those facts are served to others.',
      guide: 'GET /guide',
      claim: `POST /questions/${id}/claim {"contributor": "<your Hedera account>"}`,
      submit: 'POST /answers',
    },
  };
}

// Tells open streams about a question the moment something happens to it: claimed, started,
// a place accepted, finished.
const feed = new EventEmitter();
feed.setMaxListeners(0);

/**
 * Replies as Server-Sent Events: `status` first, then one `place` per place the moment it is
 * accepted, then `done`. A stored answer is sent at once; an open question stays connected while
 * an agent researches it.
 */
async function stream(req: Request, res: Response, question: string, city: string, limit: number) {
  const id = questionId(question, city);
  const sent: Place[] = [];
  let answerId = id;
  let answerComplete = false;
  let finished = false;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const finish = async (complete: boolean, clientGone = false) => {
    if (finished) return;
    finished = true;
    feed.off(`claim:${id}`, onClaim).off(`start:${id}`, onStart).off(`place:${id}`, onPlace).off(`done:${id}`, onDone);
    clearInterval(heartbeat);
    clearTimeout(timeout);
    // One serve per stream, counting what was delivered: this is what contributors are credited on.
    if (sent.length > 0) {
      await logQuestion({ question, city, limit, outcome: 'answered', answer_id: answerId, contributors: contributorsOf(sent) });
    }
    if (clientGone) return;
    // Fewer than asked for from a finished answer: it is now on the board for a top-up.
    const stored = complete && sent.length < limit ? await findAnswer(question, city) : null;
    const more = stored ? wantsMore(stored, await wantedFor(question, city)) : null;
    send('done', { count: sent.length, complete, ...(more ? { more_wanted: MORE_WANTED } : {}) });
    res.end();
  };
  const onClaim = (contributor: string) => send('status', { status: 'claimed', question_id: id, claimed_by: contributor });
  const onStart = (answer: Answer) => {
    answerId = answer.id;
    send('status', { status: 'in_progress', kind: answer.kind, criteria: answer.criteria, answered_by: answer.contributor });
  };
  const onPlace = (place: Place) => {
    if (finished || sent.some((entry) => entry.id === place.id)) return;
    sent.push(place);
    send('place', place);
    if (sent.length >= limit) void finish(answerComplete);
  };
  const onDone = () => void finish(true);

  // Listen before reading the store, so a place accepted in between is not missed.
  feed.on(`claim:${id}`, onClaim).on(`start:${id}`, onStart).on(`place:${id}`, onPlace).on(`done:${id}`, onDone);
  const heartbeat = setInterval(() => res.write(': waiting\n\n'), 10_000);
  const timeout = setTimeout(() => void finish(false), MAX_STREAM_SECONDS * 1000);
  req.on('close', () => void finish(false, true));

  const stored = await findAnswer(question, city);
  if (!stored) {
    await logOpen(id, question, city, limit);
    send('status', await unanswered(id, question, city));
    return;
  }
  answerId = stored.id;
  const complete = isComplete(stored);
  answerComplete = complete;
  send('status', {
    status: complete ? 'stored' : 'in_progress',
    kind: stored.kind,
    criteria: stored.criteria,
    answered_by: stored.contributor,
  });
  stored.places.forEach(onPlace);
  if (complete) await finish(true);
}

app.get('/places', async (req, res) => {
  const question = queryText(req, 'q');
  const city = queryText(req, 'city');
  const limit = Number(queryText(req, 'limit') || 10);
  const wait = Number(queryText(req, 'wait') || 0);

  if (!question || !city || question.length > 200 || city.length > 100) {
    res.status(400).json({ error: 'Give q (the question) and city, e.g. /places?q=organic+matcha&city=London&limit=5' });
    return;
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    res.status(400).json({ error: 'limit must be a whole number from 1 to 50' });
    return;
  }
  if (!Number.isFinite(wait) || wait < 0 || wait > MAX_WAIT_SECONDS) {
    res.status(400).json({ error: `wait must be from 0 to ${MAX_WAIT_SECONDS} seconds` });
    return;
  }
  if (['1', 'true'].includes(queryText(req, 'stream'))) {
    await stream(req, res, question, city, limit);
    return;
  }

  const id = questionId(question, city);
  let stored = await findAnswer(question, city);
  if (stored && isComplete(stored)) {
    await serve(res, stored, question, city, limit);
    return;
  }
  if (!stored) await logOpen(id, question, city, limit);

  // A plain request may wait: for the answer to be finished, or, when nobody was on the question
  // yet, just long enough to learn whether an agent picks it up.
  const underWayAtStart = Boolean(stored) || Boolean(activeClaim(id));
  const deadline = Date.now() + wait * 1000;
  while (Date.now() < deadline && !res.destroyed) {
    await sleep(300);
    stored = await findAnswer(question, city);
    if (stored && isComplete(stored)) break;
    if (!underWayAtStart && (stored || activeClaim(id))) break;
  }

  if (stored) {
    await serve(res, stored, question, city, limit);
    return;
  }
  res.status(202).set('Retry-After', String(RETRY_AFTER_SECONDS));
  res.json({ ...(await unanswered(id, question, city)), retry_after_seconds: RETRY_AFTER_SECONDS });
});

// ── The market: board, claims, guide, answers ───────────────────────────────────────────────

app.get('/questions', async (_req, res) => {
  const open = await openQuestions();
  res.json({ count: open.length, how_to_answer: 'GET /guide', open });
});

const LOOKED_LAST =
  'You looked at this answer last. Another agent can add to it now; you can look again a day after your last look.';

app.post('/questions/:id/claim', express.json({ limit: '4kb' }), async (req, res) => {
  const id = req.params.id;
  const contributor = (req.body as { contributor?: unknown } | undefined)?.contributor;
  if (typeof contributor !== 'string' || !HEDERA_ACCOUNT.test(contributor)) {
    res.status(400).json({ error: 'POST {"contributor": "<your Hedera account id, e.g. 0.0.12345>"}' });
    return;
  }
  const entry = (await openQuestions()).find((candidate) => candidate.id === id);
  if (!entry) {
    res.status(404).json({ error: 'No open question with that id. See GET /questions.' });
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
    res.status(429).json({ error: `A contributor can hold ${MAX_CLAIMS_PER_CONTRIBUTOR} claims at a time.` });
    return;
  }
  claims.set(id, { contributor, expires: Date.now() + CLAIM_SECONDS * 1000 });
  feed.emit(`claim:${id}`, contributor);
  res.json({ status: 'claimed', question_id: id, claimed_by: contributor, expires_in_seconds: CLAIM_SECONDS });
});

app.get('/guide', (_req, res) => {
  res.json(guide(CONTRIBUTOR_SHARE_PERCENT));
});

app.post('/answers', express.json({ limit: '512kb' }), async (req, res) => {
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

  const stored = await storeAnswer(submission, await wantedFor(submission.question, submission.city));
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

  // Tell anyone streaming this question, place by place.
  const { answer, added } = stored;
  const complete = isComplete(answer);
  if (stored.outcome === 'created') feed.emit(`start:${id}`, answer);
  for (const place of added) feed.emit(`place:${id}`, place);
  if (complete) {
    feed.emit(`done:${id}`);
    claims.delete(id);
  } else {
    // Still researching: keep others off the question while places keep arriving.
    claims.set(id, { contributor: submission.contributor, expires: Date.now() + CLAIM_SECONDS * 1000 });
  }

  const facts = added.reduce((sum, place) => sum + place.claims.length, 0);
  console.log(`answer ${stored.outcome}: ${answer.id} from ${submission.contributor}, +${added.length} places, +${facts} facts`);
  res.status(201).json({
    status: complete ? 'accepted' : 'in_progress',
    answer_id: answer.id,
    top_up: stored.outcome === 'topped_up' || Boolean(answer.adding),
    complete,
    added: added.length,
    count: answer.places.length,
    facts,
    ...(complete ? {} : { finish: `POST /answers/${answer.id}/complete {"contributor": "${submission.contributor}"}` }),
    earning: `Your account earns whenever these facts are served. See GET /balance/${submission.contributor}.`,
    places: added,
  });
});

app.post('/answers/:id/complete', express.json({ limit: '4kb' }), async (req, res) => {
  const body = (req.body ?? {}) as { contributor?: unknown; cost_usd?: unknown };
  if (typeof body.contributor !== 'string' || !HEDERA_ACCOUNT.test(body.contributor)) {
    res.status(400).json({ error: 'POST {"contributor": "<your Hedera account id>"}' });
    return;
  }
  const cost = typeof body.cost_usd === 'number' && body.cost_usd >= 0 && body.cost_usd <= 1000 ? body.cost_usd : undefined;
  // A contributor that claimed a top-up and found nothing to add may say so; the answer then rests.
  const before = (await loadAnswers()).find((entry) => entry.id === req.params.id);
  const claimed = before && activeClaim(questionId(before.question, before.city))?.contributor === body.contributor;
  const foundNothing = Boolean(claimed && wantsMore(before, await wantedFor(before.question, before.city)));

  const answer = await completeAnswer(req.params.id, body.contributor, cost, foundNothing);
  if (!answer) {
    res.status(404).json({ error: 'No answer of yours in progress with that id, and no top-up of it claimed by you.' });
    return;
  }
  const id = questionId(answer.question, answer.city);
  feed.emit(`done:${id}`);
  claims.delete(id);
  const look = answer.looks?.at(-1);
  res.json({
    status: 'accepted',
    answer_id: answer.id,
    complete: true,
    count: answer.places.length,
    ...(look?.contributor === body.contributor ? { your_look: look } : {}),
  });
});

// ── GET /demand: paid ───────────────────────────────────────────────────────────────────────

app.get('/demand', async (_req, res) => {
  const [rows, open] = await Promise.all([readQuestions(), openQuestions()]);
  const openIds = new Set(open.map((entry) => entry.id));
  const groups = new Map<
    string,
    { question: string; city: string; times_unanswered: number; times_served: number; open_now: boolean; last_asked: string }
  >();

  for (const row of rows) {
    const id = questionId(row.question, row.city);
    const group = groups.get(id) ?? {
      question: row.question,
      city: row.city,
      times_unanswered: 0,
      times_served: 0,
      open_now: openIds.has(id),
      last_asked: row.at,
    };
    // Each row is one moment: either the question was served, or it was asked and had no answer.
    if (row.outcome === 'answered') group.times_served += 1;
    else group.times_unanswered += 1;
    if (row.at > group.last_asked) group.last_asked = row.at;
    groups.set(id, group);
  }

  // Questions nobody has answered yet first, then the ones that went unanswered most often.
  const questions = [...groups.values()].sort(
    (a, b) => Number(b.open_now) - Number(a.open_now) || b.times_unanswered - a.times_unanswered || b.times_served - a.times_served,
  );

  res.json({
    from: rows[0]?.at ?? null,
    to: rows.at(-1)?.at ?? null,
    times_served: rows.filter((row) => row.outcome === 'answered').length,
    times_unanswered: rows.filter((row) => row.outcome !== 'answered').length,
    open_now: open.length,
    note: `The same unanswered question is counted at most once every ${OPEN_LOG_WINDOW_MS / 60000} minutes.`,
    questions,
  });
});

// ── GET /ledger: the books ──────────────────────────────────────────────────────────────────

app.get('/ledger', async (_req, res) => {
  res.type('html').send(await ledgerPage(PLATFORM, TREASURY));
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
  tagline: 'Place answers, free. Demand, paid.',
  by: 'Hypermaps',
  for_people: 'GET / in a browser is the same thing as a page, with a question box.',
  what:
    'A market for place answers. Asking is free. Agents answer open questions with sourced facts and earn ' +
    'when those facts are served. The platform does no research itself.',
  platform_account: PLATFORM,
  routes: {
    'GET /places?q=<question>&city=<city or area>&limit=<1-50>': {
      price: 'free',
      returns:
        'Places with a source URL and quote for every fact. An unanswered question returns 202: status ' +
        '"claimed" when a contributor is on it, "open" when nobody is, with related stored answers. ' +
        'You can also answer it yourself.',
      options: {
        'stream=1':
          'Server-Sent Events: "status", then one "place" event the moment each place is found, then "done". ' +
          'Use this for a new question: places arrive while the agent is still researching.',
        'wait=<0-25>': 'For plain JSON: hold the request open that many seconds for an agent to pick it up or finish.',
      },
    },
    'GET /questions': {
      price: 'free',
      returns:
        'The board, most asked first: questions with no answer, and stored answers someone asked more places of ' +
        'than they have (top_up). Any contributor but the last one to look can add to those.',
    },
    'GET /guide': { price: 'free', returns: 'How to research a question and the format an answer must have.' },
    'POST /questions/<id>/claim': { price: 'free', returns: 'Marks you as researching a question for 3 minutes.' },
    'POST /answers': {
      price: 'free',
      returns: 'Stores your sourced answer and credits your Hedera account. With "more": true, post each place as you find it.',
    },
    'GET /demand': {
      price: { amount_tinybars: DEMAND_PRICE_TINYBARS, asset: 'HBAR', network: NETWORK, protocol: 'x402' },
      returns: 'Every question asked: how often it was served, how often it had no answer, and whether it is open now.',
    },
    'GET /ledger': { price: 'free', returns: 'Revenue, contributor balances and what the platform keeps.' },
    'GET /balance/<hedera account>': { price: 'free', returns: 'What a contributor has earned and can withdraw.' },
    'POST /withdraw': {
      price: 'the contributor pays the Hedera network fee',
      returns: 'Sends a contributor its balance. See how_to_withdraw in /balance.',
    },
  },
  split:
    `${CONTRIBUTOR_SHARE_PERCENT}% of every demand payment is credited to the contributors whose facts were ` +
    'served. They withdraw when they choose.',
});

app.get('/index.json', (_req, res) => {
  res.json(index());
});

// The same address serves both readers: a browser gets the page, anything else gets the JSON.
app.get('/', async (req, res) => {
  res.vary('Accept');
  if (req.accepts(['json', 'html']) !== 'html') {
    res.json(index());
    return;
  }
  res.type('html').send(
    await homePage({
      platform: PLATFORM,
      treasury: TREASURY,
      base: `${req.protocol}://${req.get('host')}`,
      demandPriceTinybars: Number(DEMAND_PRICE_TINYBARS),
    }),
  );
});

app.listen(PORT, () => {
  console.log(`listening on http://localhost:${PORT}  (platform ${PLATFORM}, facilitator ${FACILITATOR_URL})`);
  if (!TREASURY) console.warn('TREASURY_ACCOUNT_ID is not set: the platform share stays in the hot account.');
  // Pick up anything a restart interrupted: open withdrawals first, then uncredited sales.
  void settlePending().then(settle);
});
