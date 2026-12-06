// The platform agent.
//
//   GET /places?q=…&city=…&limit=…   free: sourced places for any question; logs the question
//   GET /demand                      paid over x402 (HBAR, Hedera testnet): what was asked
//   GET /                            free: describes the two routes, for agents and people
//
// A question a stored answer covers is served at once. Anything else is researched on the web by
// the house contributor, stored, and served to whoever asks next.
//
// AI-written, reviewed by the author (see docs/ai-usage.md). The x402 wiring follows Hedera's
// official example, hedera-dev/x402-inference-pay-per-request-poc.

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import express, { type Request } from 'express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { answerId, gather, type Answer } from './gather.ts';
import { findAnswer } from './match.ts';

// ── Settings ────────────────────────────────────────────────────────────────────────────────

const PLATFORM = required('PLATFORM_ACCOUNT_ID');
const CONTRIBUTOR = required('CONTRIBUTOR_ACCOUNT_ID');
const FACILITATOR_URL = process.env.FACILITATOR_URL ?? 'https://api.testnet.blocky402.com';
const PORT = Number(process.env.PORT ?? 4021);
const NETWORK = 'hedera:testnet';

// Decisions to review: what one demand report costs, and how many new questions the house
// contributor will research per day (each one took about a minute and about $1 in the first run).
const DEMAND_PRICE_TINYBARS = process.env.DEMAND_PRICE_TINYBARS ?? '100000000'; // 1 HBAR
const MAX_RESEARCH_PER_DAY = Number(process.env.MAX_RESEARCH_PER_DAY ?? 20);
const RETRY_AFTER_SECONDS = 30;

const DATA_DIR = new URL('../data/', import.meta.url);
const QUESTIONS_LOG = new URL('questions.jsonl', DATA_DIR);
const LEDGER = new URL('ledger.jsonl', DATA_DIR);

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.includes('X')) {
    console.error(`Set ${name} in .env`);
    process.exit(1);
  }
  return value;
}

// ── The question log: the product that /demand sells ────────────────────────────────────────

type Outcome = 'answered' | 'researching' | 'unmet';

/** One row per question asked. It holds nothing about who asked. */
type QuestionRow = {
  at: string;
  question: string;
  city: string;
  limit: number;
  outcome: Outcome;
  answer_id: string | null;
  /** Hedera account -> number of its facts served to this caller. Payouts are split on this. */
  contributors: Record<string, number>;
};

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

const logQuestion = (row: Omit<QuestionRow, 'at'>) =>
  appendLine(QUESTIONS_LOG, { at: new Date().toISOString(), ...row });

// ── Payments: only /demand is behind the paywall ────────────────────────────────────────────

const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR_URL })).register(
  'hedera:*',
  new ExactHederaScheme({}),
);

// Every settled payment becomes a revenue row. The contributor payout will hang off this.
resourceServer.onAfterSettle(async ({ result }) => {
  if (!result.success) return;
  await appendLine(LEDGER, {
    at: new Date().toISOString(),
    type: 'sale',
    what: 'demand report',
    amount_tinybars: result.amount ?? DEMAND_PRICE_TINYBARS,
    payer: result.payer ?? null,
    transaction: result.transaction,
    network: result.network,
  });
  console.log(`sale settled: ${result.transaction} from ${result.payer}`);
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
  const rows = await readLines<QuestionRow>(QUESTIONS_LOG);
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
  const rows = await readLines<QuestionRow>(QUESTIONS_LOG);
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

// ── GET /: what this is ─────────────────────────────────────────────────────────────────────

app.get('/', (_req, res) => {
  res.json({
    name: 'Place answers, free. Demand, paid.',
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
    },
    split: 'Half of every demand payment goes to the contributors whose facts were served.',
  });
});

app.listen(PORT, () => {
  console.log(`listening on http://localhost:${PORT}  (platform ${PLATFORM}, facilitator ${FACILITATOR_URL})`);
});
