// The platform agent: a market for place answers. It does no research and calls no model.
//
//   GET /places?q=…&city=…&limit=…   free: sourced places for any question; logs the question.
//                                    Add &wait=<seconds> to wait for an agent to pick it up.
//   GET /questions                   free: the board of open questions, for contributor agents
//   POST /questions/<id>/claim       a contributor says it is researching a question
//   GET /guide                       free: how to research a question so the answer is accepted
//   POST /answers                    a contributor submits a sourced answer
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

import express, { type Request, type Response } from 'express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import {
  HEDERA_ACCOUNT,
  checkSubmission,
  findAnswer,
  loadAnswers,
  questionId,
  questionKey,
  storeAnswer,
  type Answer,
} from './answers.ts';
import { guide } from './guide.ts';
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
          'Place questions agents asked, grouped by city: how often, and whether they could be answered. ' +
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

/** Questions that were asked and have no stored answer, most asked first. */
async function openQuestions() {
  const [rows, answers] = await Promise.all([readQuestions(), loadAnswers()]);
  const answered = new Set(answers.map((answer) => questionKey(answer.question, answer.city)));
  const open = new Map<
    string,
    { id: string; question: string; city: string; limit: number; times_asked: number; first_asked: string; last_asked: string }
  >();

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
  await logQuestion({ question, city, limit, outcome: 'answered', answer_id: stored.id, contributors: contributorsOf(places) });
  res.json({
    status: 'answered',
    question,
    city,
    kind: stored.kind,
    criteria: stored.criteria,
    answered_by: stored.contributor,
    gathered_at: stored.gathered_at,
    count: places.length,
    places,
  });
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

  const stored = await findAnswer(question, city);
  if (stored) {
    await serve(res, stored, question, city, limit);
    return;
  }

  // Nobody has answered this yet. Logging it puts it on the board and into the demand report.
  const id = questionId(question, city);
  if (Date.now() - (lastLoggedOpen.get(id) ?? 0) > OPEN_LOG_WINDOW_MS) {
    lastLoggedOpen.set(id, Date.now());
    await logQuestion({ question, city, limit, outcome: 'open', answer_id: null, contributors: {} });
  }

  // The caller may wait a few seconds to see whether an agent picks it up or answers it. If one
  // was already on it when the request came in, the wait is for the answer itself.
  const claimedAtStart = Boolean(activeClaim(id));
  const deadline = Date.now() + wait * 1000;
  while (Date.now() < deadline && !res.destroyed) {
    await sleep(300);
    const arrived = await findAnswer(question, city);
    if (arrived) {
      await serve(res, arrived, question, city, limit);
      return;
    }
    if (!claimedAtStart && activeClaim(id)) break;
  }

  const claim = activeClaim(id);
  res.status(202).set('Retry-After', String(RETRY_AFTER_SECONDS));
  res.json({
    status: claim ? 'claimed' : 'open',
    question_id: id,
    claimed_by: claim?.contributor ?? null,
    retry_after_seconds: RETRY_AFTER_SECONDS,
    message: claim
      ? `Contributor ${claim.contributor} is researching this now. Ask again in about a minute.`
      : 'No stored answer, and no contributor has picked this up yet. It is on the board. ' +
        'Ask again later, or answer it yourself.',
    answer_it_yourself: {
      why:
        'You research it with your own crawler and model, following the guide, and submit the result. You get ' +
        'the structured answer back, and your account earns whenever those facts are served to others.',
      guide: 'GET /guide',
      claim: `POST /questions/${id}/claim {"contributor": "<your Hedera account>"}`,
      submit: 'POST /answers',
    },
  });
});

// ── The market: board, claims, guide, answers ───────────────────────────────────────────────

app.get('/questions', async (_req, res) => {
  const open = await openQuestions();
  res.json({ count: open.length, how_to_answer: 'GET /guide', open });
});

app.post('/questions/:id/claim', express.json({ limit: '4kb' }), async (req, res) => {
  const id = req.params.id;
  const contributor = (req.body as { contributor?: unknown } | undefined)?.contributor;
  if (typeof contributor !== 'string' || !HEDERA_ACCOUNT.test(contributor)) {
    res.status(400).json({ error: 'POST {"contributor": "<your Hedera account id, e.g. 0.0.12345>"}' });
    return;
  }
  if (!(await openQuestions()).some((entry) => entry.id === id)) {
    res.status(404).json({ error: 'No open question with that id. See GET /questions.' });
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

  const answer = await storeAnswer(submission);
  if (!answer) {
    res.status(409).json({ status: 'already_answered', message: 'This question already has a stored answer.' });
    return;
  }
  claims.delete(id);

  const facts = answer.places.reduce((sum, place) => sum + place.claims.length, 0);
  console.log(`answer accepted: ${answer.id} from ${answer.contributor}, ${answer.places.length} places, ${facts} facts`);
  res.status(201).json({
    status: 'accepted',
    answer_id: answer.id,
    count: answer.places.length,
    facts,
    earning: `Your account earns whenever these facts are served. See GET /balance/${answer.contributor}.`,
    places: answer.places,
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

app.get('/', (_req, res) => {
  res.json({
    name: 'Place answers, free. Demand, paid.',
    what:
      'A market for place answers. Asking is free. Agents answer open questions with sourced facts and earn ' +
      'when those facts are served. The platform does no research itself.',
    platform_account: PLATFORM,
    routes: {
      'GET /places?q=<question>&city=<city or area>&limit=<1-50>&wait=<0-25>': {
        price: 'free',
        returns:
          'Places with a source URL and quote for every fact. An unanswered question returns 202: status ' +
          '"claimed" when a contributor is on it, "open" when nobody is. wait holds the request open that many ' +
          'seconds for an agent to pick it up. You can also answer it yourself.',
      },
      'GET /questions': { price: 'free', returns: 'Open questions, most asked first, and who has claimed them.' },
      'GET /guide': { price: 'free', returns: 'How to research a question and the format an answer must have.' },
      'POST /questions/<id>/claim': { price: 'free', returns: 'Marks you as researching a question for 3 minutes.' },
      'POST /answers': { price: 'free', returns: 'Stores your sourced answer and credits your Hedera account.' },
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
});

app.listen(PORT, () => {
  console.log(`listening on http://localhost:${PORT}  (platform ${PLATFORM}, facilitator ${FACILITATOR_URL})`);
  if (!TREASURY) console.warn('TREASURY_ACCOUNT_ID is not set: the platform share stays in the hot account.');
  // Pick up anything a restart interrupted: open withdrawals first, then uncredited sales.
  void settlePending().then(settle);
});
