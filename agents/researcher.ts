// A reference contributor agent. It is NOT part of the platform: it talks to it over HTTP only,
// uses its own model key and its own Hedera account, and could be replaced by any agent that
// follows GET /guide. This one researches with Claude and web search; yours can use anything.
//
//   npm run agent -- watch
//       Watches the board, claims open questions, researches them and submits the answers.
//
//   npm run agent -- ask "<question>" "<city>" [how many] [--wait=8] [--self=fallback|always|never]
//       Asks a question. If it has no answer:
//         --self=fallback  wait a few seconds for another agent to pick it up, else answer it myself
//         --self=always    answer it myself straight away
//         --self=never     only wait for other agents
//
// Answering your own question costs your own inference, gives you the structured answer, and
// credits your account whenever those facts are later served to others.
//
// AI-written (see docs/ai-usage.md).

import Anthropic from '@anthropic-ai/sdk';

const PLATFORM = (process.env.PLATFORM_URL ?? 'http://localhost:4021').replace(/\/$/, '');
const ACCOUNT = process.env.AGENT_ACCOUNT_ID ?? '';
const MODEL = process.env.AGENT_MODEL ?? 'claude-opus-5-5';
/** A cap on how many questions one `watch` run answers: each one spends this agent's money. */
const MAX_ANSWERS = Number(process.env.AGENT_MAX_ANSWERS ?? 5);
const POLL_MS = 2000;

// List prices for claude-opus-5-5, used to report what an answer cost this agent. Change them if
// you change AGENT_MODEL, and check https://platform.claude.com/docs/en/pricing.
const USD_PER_MTOK_INPUT = 4;
const USD_PER_MTOK_OUTPUT = 20;
const USD_PER_WEB_SEARCH = 0.01;
const MAX_SEARCHES = 25;
const MAX_RESUMES = 8;

if (!/^0\.0\.\d+$/.test(ACCOUNT)) {
  console.error('Set AGENT_ACCOUNT_ID in agents/.env: the Hedera account credited for your answers.');
  process.exit(1);
}

type Json = Record<string, any>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path: string, body?: unknown): Promise<{ status: number; data: Json }> {
  const response = await fetch(`${PLATFORM}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json()) as Json };
}

/** Researches one question with this agent's own model, following the platform's guide. */
async function research(question: string, city: string, limit: number) {
  const { data: guide } = await api('/guide');
  const client = new Anthropic();
  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `${guide.method}\n\nThe question:\n\n  Question: ${question}\n  Where: ${city}\n  How many places: up to ${limit}`,
    },
  ];
  const usage = { input_tokens: 0, output_tokens: 0, web_searches: 0 };
  const started = Date.now();
  let message: Anthropic.Message;

  // A long search turn can pause; sending the paused turn back resumes it.
  for (let turn = 0; ; turn++) {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      output_config: { effort: 'medium' },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: MAX_SEARCHES }],
      messages,
    });
    stream.on('contentBlock', (block) => {
      const query = block.type === 'server_tool_use' ? (block.input as { query?: string }).query : undefined;
      if (query) console.error('  search:', query);
    });
    message = await stream.finalMessage();

    usage.input_tokens +=
      message.usage.input_tokens +
      (message.usage.cache_creation_input_tokens ?? 0) +
      (message.usage.cache_read_input_tokens ?? 0);
    usage.output_tokens += message.usage.output_tokens;
    usage.web_searches += message.usage.server_tool_use?.web_search_requests ?? 0;

    if (message.stop_reason !== 'pause_turn' || turn >= MAX_RESUMES) break;
    messages.push({ role: 'assistant', content: message.content });
  }
  if (message.stop_reason !== 'end_turn') throw new Error(`Research stopped with ${message.stop_reason}`);

  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  const fenced = text.match(/```json\s*([\s\S]*?)```/);
  if (!fenced) throw new Error(`No JSON block in the reply: ${text.slice(-300)}`);
  const raw = JSON.parse(fenced[1]) as Json;

  // Drop anything the platform would reject: a claim outside the criteria, or without a source.
  const criteria: string[] = (raw.criteria ?? []).filter((c: unknown) => typeof c === 'string' && /^[a-z0-9_]{1,40}$/.test(c));
  const places = (raw.places ?? [])
    .map((place: Json) => ({
      name: place.name,
      address: place.address ?? null,
      area: place.area ?? '',
      website: place.website ?? null,
      claims: (place.claims ?? [])
        .filter((c: Json) => criteria.includes(c.attribute) && c.value && c.quote && /^https?:\/\//.test(c.source_url ?? ''))
        .slice(0, 10),
    }))
    .filter((place: Json) => place.name && place.claims.length > 0)
    .slice(0, 50);

  const usd =
    (usage.input_tokens / 1e6) * USD_PER_MTOK_INPUT +
    (usage.output_tokens / 1e6) * USD_PER_MTOK_OUTPUT +
    usage.web_searches * USD_PER_WEB_SEARCH;

  return {
    seconds: Math.round((Date.now() - started) / 1000),
    submission: {
      question,
      city,
      contributor: ACCOUNT,
      kind: raw.kind,
      criteria,
      places,
      crawler: `${MODEL} with web search`,
      cost_usd: Number(usd.toFixed(4)),
    },
  };
}

/** Claims a question, researches it and submits the answer. Returns the platform's reply, or null. */
async function answer(question: string, city: string, limit: number, id?: string): Promise<Json | null> {
  if (id) {
    const claim = await api(`/questions/${id}/claim`, { contributor: ACCOUNT });
    if (claim.status !== 200) {
      console.error(`  could not claim it (${claim.data.claimed_by ? `claimed by ${claim.data.claimed_by}` : claim.data.error})`);
      return null;
    }
  }
  console.error(`researching "${question}" in ${city} as ${ACCOUNT}`);
  const { submission, seconds } = await research(question, city, Math.max(limit, 10));
  if (submission.places.length === 0) {
    console.error('  found nothing with a source; not submitting');
    return null;
  }
  const result = await api('/answers', submission);
  if (result.status !== 201) {
    console.error(`  not accepted (HTTP ${result.status}):`, result.data.problems ?? result.data.status ?? result.data);
    return null;
  }
  console.error(`  accepted: ${result.data.count} places, ${result.data.facts} facts, $${submission.cost_usd} of my money, ${seconds}s`);
  return result.data;
}

function show(data: Json) {
  for (const place of data.places as Json[]) {
    console.log(`- ${place.name}${place.address ? `, ${place.address}` : ''}`);
    for (const claim of place.claims as Json[]) console.log(`    ${claim.attribute}: ${claim.value}  [${claim.source_url}]`);
  }
}

async function watch() {
  console.error(`watching ${PLATFORM}/questions as ${ACCOUNT} (stops after ${MAX_ANSWERS} answers)`);
  let answered = 0;
  while (answered < MAX_ANSWERS) {
    const board = await api('/questions').catch(() => null);
    const next = (board?.data.open as Json[] | undefined)?.find((entry) => !entry.claimed_by);
    if (!next) {
      await sleep(POLL_MS);
      continue;
    }
    const result = await answer(next.question, next.city, next.limit, next.id).catch((error) => {
      console.error('  research failed:', error instanceof Error ? error.message : error);
      return null;
    });
    if (result) answered += 1;
    else await sleep(POLL_MS);
  }
  console.error('reached AGENT_MAX_ANSWERS; stopping');
}

async function ask(args: string[]) {
  const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
  const [question, city, limitArg] = args.filter((a) => !a.startsWith('--'));
  const limit = Number(limitArg ?? 5);
  const wait = Number(flags.wait ?? 8);
  const self = (flags.self ?? 'fallback') as 'fallback' | 'always' | 'never';
  if (!question || !city) {
    console.error('Usage: npm run agent -- ask "<question>" "<city>" [how many] [--wait=8] [--self=fallback|always|never]');
    process.exit(1);
  }

  const query = `/places?q=${encodeURIComponent(question)}&city=${encodeURIComponent(city)}&limit=${limit}`;
  let reply = await api(`${query}&wait=${self === 'always' ? 0 : wait}`);
  if (reply.status === 200) {
    console.error(`answered from the store (contributed by ${reply.data.answered_by})`);
    return show(reply.data);
  }
  console.error(`no stored answer; after ${self === 'always' ? 0 : wait}s the question is "${reply.data.status}"`);

  // Nobody picked it up (or I chose not to wait): answer my own question.
  if (self === 'always' || (self === 'fallback' && reply.data.status === 'open')) {
    const mine = await answer(question, city, limit, reply.data.question_id);
    if (mine) return show({ places: (mine.places as Json[]).slice(0, limit) });
  }

  // Someone else is on it, or I do not answer myself: wait for them.
  for (let attempt = 0; attempt < 12; attempt++) {
    reply = await api(`${query}&wait=20`);
    if (reply.status === 200) {
      console.error(`answered by ${reply.data.answered_by}`);
      return show(reply.data);
    }
    console.error(`  still ${reply.data.status}…`);
  }
  console.error('nobody answered it in time');
  process.exit(1);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'watch') await watch();
else if (command === 'ask') await ask(rest);
else {
  console.error('Usage: npm run agent -- watch | ask "<question>" "<city>" [how many] [--wait=8] [--self=fallback|always|never]');
  process.exit(1);
}
