// The platform agent.
//
//   GET /places?q=…&city=…&limit=…   free: sourced places for any question; logs the question
//   GET /demand                      paid over x402 (HBAR, Hedera testnet): what was asked
//   GET /ledger                      free: the agent's books, every transfer linked to HashScan
//   GET /balance/<account>           free: what a contributor has earned and can withdraw
//   POST /withdraw                   a contributor takes out its balance and pays the network fee
//   GET /                            free: describes the routes, for agents and people
//
// 80% of every demand payment is credited to the contributors whose facts were served
// (payout.ts). They withdraw when they choose, within the limits in withdraw.ts.
//
// A question a stored answer covers is served at once. Anything else is researched on the web by
// the house contributor, stored, and served to whoever asks next.
//
// AI-written, reviewed by the author (see docs/ai-usage.md). The x402 wiring follows Hedera's
// official example, hedera-dev/x402-inference-pay-per-request-poc.

import express, { type Request } from 'express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { answerId, gather, type Answer } from './gather.ts';
import { books, ledgerPage } from './ledger-page.ts';
import { findAnswer } from './match.ts';
import { CONTRIBUTOR_SHARE_PERCENT, creditOpenSales, summarise } from './payout.ts';
import { logLedger, logQuestion, readLedger, readQuestions } from './store.ts';
import { settlePending, sweepPlatformShare, withdraw, type Limits } from './withdraw.ts';

// ── Settings ────────────────────────────────────────────────────────────────────────────────

const PLATFORM = required('PLATFORM_ACCOUNT_ID');
const PLATFORM_KEY = required('PLATFORM_PRIVATE_KEY'); // co-signs withdrawals and sweeps
// The platform's own share is swept here. Its key must never be on this server.
const TREASURY = process.env.TREASURY_ACCOUNT_ID || undefined;
const CONTRIBUTOR = required('CONTRIBUTOR_ACCOUNT_ID');
const FACILITATOR_URL = process.env.FACILITATOR_URL ?? 'https://api.testnet.blocky402.com';
const PORT = Number(process.env.PORT ?? 4021);
const NETWORK = 'hedera:testnet';

// Decisions to review: what one demand report costs, and how many new questions the house
// contributor will research per day (each one took about a minute and about $1 in the first run).
const DEMAND_PRICE_TINYBARS = process.env.DEMAND_PRICE_TINYBARS ?? '100000000'; // 1 HBAR
const MAX_RESEARCH_PER_DAY = Number(process.env.MAX_RESEARCH_PER_DAY ?? 20);
const RETRY_AFTER_SECONDS = 30;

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

// ── GET /places: free ───────────────────────────────────────────────────────────────────────

const researching = new Map<string, Promise<void>>();

const queryText = (req: Request, name: string) => {
  const value = req.query[name];
  return typeof value === 'string' ? value.trim() : '';
};

/** Counts each contributor's facts among the places being returned. */
function contributorsOf(places: Answer['places']): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const place of places) {
    for (const claim of place.claims) counts[claim.contributor] = (counts[claim.contributor] ?? 0) + 1;
  }
  return counts;
}

async function researchStartedToday(): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await readQuestions();
  return rows.filter((row) => row.outcome === 'researching' && row.at.startsWith(today)).length;
}

app.get('/places', async (req, res) => {
  const question = queryText(req, 'q');
  const city = queryText(req, 'city');
  const limit = Number(queryText(req, 'limit') || 10);

  if (!question || !city || question.length > 200 || city.length > 100) {
    res.status(400).json({ error: 'Give q (the question) and city, e.g. /places?q=organic+matcha&city=London&limit=5' });
    return;
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    res.status(400).json({ error: 'limit must be a whole number from 1 to 50' });
    return;
  }

  const key = answerId(question, city);

  // Already being researched: tell the caller to come back, without logging the question twice.
  if (researching.has(key)) {
    res.status(202).set('Retry-After', String(RETRY_AFTER_SECONDS));
    res.json({ status: 'researching', retry_after_seconds: RETRY_AFTER_SECONDS });
    return;
  }

  let stored: Answer | null;
  try {
    stored = await findAnswer(question, city);
  } catch (error) {
    console.error('matching failed:', error);
    res.status(503).json({ error: 'Could not check stored answers; try again shortly.' });
    return;
  }

  if (stored) {
    const places = stored.places.slice(0, limit);
    await logQuestion({
      question,
      city,
      limit,
      outcome: places.length > 0 ? 'answered' : 'unmet',
      answer_id: stored.id,
      contributors: contributorsOf(places),
    });
    res.json({
      status: places.length > 0 ? 'answered' : 'no_places_found',
      question,
      city,
      kind: stored.kind,
      criteria: stored.criteria,
      gathered_at: stored.gathered_at,
      count: places.length,
      places,
    });
    return;
  }

  // A miss past the daily cap is still logged: unmet demand is what contributors want to see.
  if ((await researchStartedToday()) >= MAX_RESEARCH_PER_DAY) {
    await logQuestion({ question, city, limit, outcome: 'unmet', answer_id: null, contributors: {} });
    res.status(503).json({
      status: 'unmet',
      message: 'No stored answer, and the research budget for today is used up. The question was logged.',
    });
    return;
  }

  await logQuestion({ question, city, limit, outcome: 'researching', answer_id: key, contributors: {} });
  researching.set(
    key,
    gather({ question, city, limit: Math.max(limit, 10), contributor: CONTRIBUTOR })
      .then((answer) => console.log(`researched ${key}: ${answer.places.length} places, $${answer.cost.usd}`))
      .catch((error) => console.error(`research failed for ${key}:`, error))
      .finally(() => researching.delete(key)),
  );

  res.status(202).set('Retry-After', String(RETRY_AFTER_SECONDS));
  res.json({
    status: 'researching',
    retry_after_seconds: RETRY_AFTER_SECONDS,
    message: 'Nobody has asked this before. It is being researched now; ask again in about a minute.',
  });
});

// ── GET /demand: paid ───────────────────────────────────────────────────────────────────────

app.get('/demand', async (_req, res) => {
  const rows = await readQuestions();
  const groups = new Map<
    string,
    { question: string; city: string; asked: number; answered: number; unmet: number; researched: number; last_asked: string }
  >();

  for (const row of rows) {
    const key = `${row.city.toLowerCase()}|${row.question.toLowerCase()}`;
    const group = groups.get(key) ?? {
      question: row.question,
      city: row.city,
      asked: 0,
      answered: 0,
      unmet: 0,
      researched: 0,
      last_asked: row.at,
    };
    group.asked += 1;
    if (row.outcome === 'answered') group.answered += 1;
    if (row.outcome === 'unmet') group.unmet += 1;
    if (row.outcome === 'researching') group.researched += 1;
    if (row.at > group.last_asked) group.last_asked = row.at;
    groups.set(key, group);
  }

  // Unanswered questions first, then the most asked.
  const questions = [...groups.values()].sort((a, b) => b.unmet - a.unmet || b.asked - a.asked);

  res.json({
    from: rows[0]?.at ?? null,
    to: rows.at(-1)?.at ?? null,
    total_asked: rows.length,
    total_answered: rows.filter((row) => row.outcome === 'answered').length,
    total_unmet: rows.filter((row) => row.outcome === 'unmet').length,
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
    platform_account: PLATFORM,
    routes: {
      'GET /places?q=<question>&city=<city or area>&limit=<1-50>': {
        price: 'free',
        returns:
          'Places with a source URL and quote for every fact. A new question returns 202 with ' +
          'status "researching"; ask again after retry_after_seconds.',
      },
      'GET /demand': {
        price: { amount_tinybars: DEMAND_PRICE_TINYBARS, asset: 'HBAR', network: NETWORK, protocol: 'x402' },
        returns: 'Questions asked, grouped by city, with counts and whether they were answered.',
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
