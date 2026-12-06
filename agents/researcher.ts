// A reference supplier agent. It is NOT part of the platform: it talks to it over HTTP only,
// uses its own model key and its own Hedera account, and could be replaced by any agent that
// follows GET /guide. This one researches with Claude and web search; yours can use anything:
// a script, another model, OpenStreetMap, your own crawl.
//
//   npm run agent -- watch
//       Watches the board of asks. An ask says what a reader will pay at most and how long it
//       will wait. This agent decides for itself: it leaves any ask below AGENT_MIN_PRICE_HBAR,
//       and fills the rest, dearest first. It posts each place the moment it has a source.
//
// The answer it supplies is priced at the ask it filled, unless AGENT_PRICE_HBAR sets another
// price. Every read of the answer then pays that price, now and later, and this agent's account
// is credited with its share. So filling an ask can cost more than the first read pays back.
//
// AI-written (see docs/ai-usage.md).

import Anthropic from '@anthropic-ai/sdk';

const PLATFORM = (process.env.PLATFORM_URL ?? 'http://localhost:4021').replace(/\/$/, '');
const ACCOUNT = process.env.AGENT_ACCOUNT_ID ?? '';
const MODEL = process.env.AGENT_MODEL ?? 'claude-haiku-5-5';
/** A cap on how many questions one `watch` run answers: each one spends this agent's money. */
const MAX_ANSWERS = Number(process.env.AGENT_MAX_ANSWERS ?? 5);
/** This agent's own decision: it does not work for less than this per read. */
const MIN_PRICE_HBAR = Number(process.env.AGENT_MIN_PRICE_HBAR ?? 0.05);
/** Optional: the price it puts on its answers. Unset: the ask it filled. */
const PRICE_HBAR = process.env.AGENT_PRICE_HBAR ? Number(process.env.AGENT_PRICE_HBAR) : undefined;
const POLL_MS = 2000;

// List prices in US dollars per million tokens [input, output], used to report what an answer
// cost this agent. From https://platform.claude.com/docs/en/about-claude/pricing on 2026-12-06.
// Two versions of that page disagreed on Haiku 5.5; this is the higher one. A model that is not
// listed gets no cost reported.
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
const USD_PER_WEB_SEARCH = 0.01;
const MAX_SEARCHES = Number(process.env.AGENT_MAX_SEARCHES ?? 25);
// Research runs in rounds so the first places are reported after a couple of searches, not
// after all of them. Each number is how many searches one round may use.
const ROUNDS = process.env.AGENT_ROUNDS?.split(',').map(Number) ?? [2, 6, Math.max(MAX_SEARCHES - 8, 1)];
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
    // The account in the user agent: the platform counts agents watching by address and user agent,
    // so two agents on one machine count as two.
    headers: {
      'user-agent': `sub-etha-researcher/${ACCOUNT || 'no-account'}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json()) as Json };
}

type Found = { name: string; address: string | null; area: string; website: string | null; claims: Json[] };
type Plan = { kind: string; criteria: string[] };

const CRITERION = /^[a-z0-9_]{1,40}$/;

/** Drops anything the platform would reject: a claim outside the criteria, or without a source. */
function clean(raw: Json, plan: Plan): Found | null {
  const claims = ((raw.claims ?? []) as Json[])
    .filter((c) => CRITERION.test(c.attribute ?? '') && c.value && c.quote && /^https?:\/\//.test(c.source_url ?? ''))
    .filter((c) => {
      // A model that skipped the PLAN line still gets its criteria from the claims it makes.
      if (plan.criteria.length === 0 || (!plan.criteria.includes(c.attribute) && plan.criteria.length < 10)) plan.criteria.push(c.attribute);
      return plan.criteria.includes(c.attribute);
    })
    .map((c) => ({ attribute: c.attribute, value: String(c.value).slice(0, 300), source_url: c.source_url, quote: String(c.quote).slice(0, 300) }))
    .slice(0, 10);
  if (!raw.name || claims.length === 0) return null;
  return { name: String(raw.name).slice(0, 120), address: raw.address || null, area: raw.area ?? '', website: raw.website || null, claims };
}

/**
 * Researches one question with this agent's own model, following the platform's guide. Calls
 * `onPlace` for each place the moment the model reports it, while it is still searching.
 */
async function research(input: {
  question: string;
  city: string;
  limit: number;
  /** A top-up: names of the places the stored answer already has. */
  have?: string[];
  signal: AbortSignal;
  onPlace: (plan: Plan, place: Found) => void;
}) {
  const { question, city, limit } = input;
  const skip = input.have?.length
    ? `  Already listed by another agent, so do not report these again; find others: ${input.have.join('; ')}\n`
    : '';
  const { data: guide } = await api('/guide');
  const client = new Anthropic();
  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content:
        `${guide.method}\n\nThe question:\n\n  Question: ${question}\n  Where: ${city}\n  How many places: up to ${limit}\n${skip}\n` +
        `You can search ${ROUNDS[0]} times now. Report every place those searches support on PLACE lines, then stop. ` +
        'You will be asked to go on afterwards, so hold nothing back and do not write DONE yet.',
    },
  ];
  const usage = { input_tokens: 0, output_tokens: 0, web_searches: 0 };
  const plan: Plan = { kind: 'place', criteria: [] };
  let found = 0;
  let stopped = '';
  let text = '';
  let buffer = '';
  let message: Anthropic.Message;

  // The model writes "PLAN {…}" and "PLACE {…}" lines between its searches.
  const readLine = (line: string) => {
    const match = line.match(/^\W*(PLAN|PLACE)\s+(\{.*\})\W*$/);
    if (!match) return;
    let value: Json;
    try {
      value = JSON.parse(match[2]);
    } catch {
      return;
    }
    if (match[1] === 'PLAN') {
      plan.kind = String(value.kind ?? 'place').slice(0, 60);
      plan.criteria = ((value.criteria ?? []) as unknown[]).filter((c): c is string => typeof c === 'string' && CRITERION.test(c)).slice(0, 10);
      return;
    }
    const place = clean(value, plan);
    if (!place) return;
    found += 1;
    input.onPlace(plan, place);
  };

  for (let round = 0; ; round++) {
    const foundBefore = found;
    // A long search turn can pause; sending the paused turn back resumes it.
    for (let turn = 0; ; turn++) {
      const stream = client.messages.stream(
        {
          model: MODEL,
          max_tokens: 32000,
          output_config: { effort: 'medium' },
          tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: ROUNDS[round] }],
          messages,
        },
        { signal: input.signal },
      );
      stream.on('text', (delta) => {
        if (process.env.AGENT_VERBOSE) process.stderr.write(delta);
        text += delta;
        buffer += delta;
        for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
          readLine(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
        }
      });
      stream.on('contentBlock', (block) => {
        // The model often reports a place and goes straight back to searching, with no line break.
        // The end of a text block ends the line.
        if (block.type === 'text') {
          readLine(buffer);
          buffer = '';
        }
        const query = block.type === 'server_tool_use' ? (block.input as { query?: string }).query : undefined;
        if (query && process.env.AGENT_VERBOSE) console.error('  search:', query);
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
    readLine(buffer);
    buffer = '';
    if (message.stop_reason !== 'end_turn') throw new Error(`Research stopped with ${message.stop_reason}`);

    // Stop when there are enough places, when a later round found nothing new, or after the last round.
    const last = round === ROUNDS.length - 1;
    if (found >= limit) stopped = `found the ${limit} asked for`;
    else if (round > 0 && found === foundBefore) stopped = 'the last round found nothing new';
    else if (last) stopped = `finished its last round of searches (AGENT_ROUNDS=${ROUNDS.join(',')})`;
    if (stopped) break;
    messages.push({ role: 'assistant', content: message.content });
    messages.push({
      role: 'user',
      content:
        `Go on. You can search up to ${ROUNDS[round + 1]} more times. Report more places that are not on your list yet, ` +
        `each on a PLACE line as soon as it has a source.${round + 1 === ROUNDS.length - 1 ? ' Write DONE when you have no more.' : ''}`,
    });
  }

  // A model that ignored the line format and wrote one JSON block at the end still counts.
  if (found === 0) {
    const fenced = text.match(/```json\s*([\s\S]*?)```/);
    if (fenced) {
      const raw = JSON.parse(fenced[1]) as Json;
      readLine(`PLAN ${JSON.stringify({ kind: raw.kind, criteria: raw.criteria })}`);
      for (const place of (raw.places ?? []) as Json[]) readLine(`PLACE ${JSON.stringify(place)}`);
    }
  }
  if (found === 0) console.error(`  no places recognised; the model's reply ended: ${text.slice(-400)}`);

  const price = PRICES[MODEL];
  const usd = price
    ? Number(
        (
          (usage.input_tokens / 1e6) * price[0] +
          (usage.output_tokens / 1e6) * price[1] +
          usage.web_searches * USD_PER_WEB_SEARCH
        ).toFixed(4),
      )
    : undefined;
  return { found, stopped, searches: usage.web_searches, tokens: usage.input_tokens + usage.output_tokens, usd };
}

function show(place: Json, seconds: string) {
  console.log(`[${seconds}s] ${place.name}${place.address ? `, ${place.address}` : ''}`);
  for (const claim of place.claims as Json[]) console.log(`        ${claim.attribute}: ${claim.value}  [${claim.source_url}]`);
}

/**
 * Claims a question, researches it, and posts each place to the platform the moment it is found.
 * Returns false when another contributor has the question.
 */
type TopUp = { answer_id: string; price_tinybars?: number; has: number; have: string[]; not_for: string | null };

async function answer(
  question: string,
  city: string,
  limit: number,
  id?: string,
  started = Date.now(),
  topUp?: TopUp,
): Promise<boolean> {
  const seconds = () => ((Date.now() - started) / 1000).toFixed(1);
  if (id) {
    const claim = await api(`/questions/${id}/claim`, { contributor: ACCOUNT });
    if (claim.status !== 200) {
      console.error(`  could not claim it (${claim.data.claimed_by ? `claimed by ${claim.data.claimed_by}` : claim.data.error})`);
      return false;
    }
  }
  console.error(
    topUp
      ? `[${seconds()}s] topping up "${question}" in ${city} as ${ACCOUNT}: it has ${topUp.has} places, ${limit} were asked for`
      : `[${seconds()}s] researching "${question}" in ${city} as ${ACCOUNT}`,
  );

  const stop = new AbortController();
  let answerId: string | undefined;
  let accepted = 0;
  let firstAt: string | undefined;
  let refused: string | undefined;
  let posts: Promise<void> = Promise.resolve();

  const result = await research({
    question,
    city,
    limit: topUp ? Math.max(limit - topUp.has, 1) : Math.max(limit, 10),
    have: topUp?.have,
    signal: stop.signal,
    // Post in order, without holding up the model.
    onPlace: (plan, place) => {
      posts = posts.then(async () => {
        if (refused) return;
        const post = () =>
          api('/answers', {
            question,
            city,
            contributor: ACCOUNT,
            kind: plan.kind,
            criteria: plan.criteria,
            places: [place],
            more: true,
            ...(PRICE_HBAR !== undefined && !topUp ? { price_hbar: PRICE_HBAR } : {}),
            crawler: `${MODEL} with web search`,
          });
        let reply = await post();
        if (reply.status === 400) {
          // Drop the claims the platform objected to (a source it does not accept, say) and try once more.
          const bad = new Set(
            ((reply.data.problems ?? []) as string[]).map((problem) => problem.match(/^places\.0\.claims\.(\d+)\./)?.[1]).filter(Boolean).map(Number),
          );
          place.claims = place.claims.filter((_, index) => !bad.has(index));
          if (bad.size > 0 && place.claims.length > 0) reply = await post();
        }
        if (reply.status === 201) {
          answerId = reply.data.answer_id;
          if (reply.data.added > 0) {
            accepted += 1;
            firstAt ??= seconds();
            show(place, seconds());
          }
        } else if (reply.status === 409) {
          // Someone else owns this answer: stop spending on it.
          refused = reply.data.status;
          stop.abort();
        } else {
          console.error(`  a place was not accepted (HTTP ${reply.status}):`, reply.data.problems ?? reply.data);
        }
      });
    },
  }).catch((error) => {
    if (refused) return null;
    throw error;
  });
  await posts;

  if (refused || !result) {
    console.error(`  stopped: the question is ${refused} with another contributor`);
    return false;
  }
  if (!answerId && !topUp) {
    console.error('  found nothing with a source; nothing submitted');
    return true;
  }
  // A top-up that found nothing still reports back, so the answer rests and others do not repeat the search.
  const finished = await api(`/answers/${answerId ?? topUp!.answer_id}/complete`, { contributor: ACCOUNT, cost_usd: result.usd });
  const price = finished.data.price_per_read_hbar;
  console.error(
    `[${seconds()}s] done: ${accepted} ${topUp ? 'new ' : ''}places${firstAt ? `, first one at ${firstAt}s` : ''}. Stopped because it ${result.stopped}. ` +
      `${result.searches} searches, ${result.tokens} tokens on ${MODEL}, ` +
      (result.usd === undefined ? 'cost unknown for this model' : `about $${result.usd} of my money`) +
      (price === undefined ? '' : `. Every read of this answer now pays ${price} HBAR`),
  );
  return true;
}

/** What a board entry pays per read: the ask, or for a top-up the price the answer already has. */
const offerOf = (entry: Json): number => entry.ask?.max_price_hbar ?? (entry.top_up?.price_tinybars ?? 0) / 100_000_000;

/** How often, while idle, the agent checks whether reads have earned it anything new. */
const EARNINGS_MS = 30_000;
let lastAvailable: number | null = null;

/**
 * Tells whoever runs this agent what it can withdraw: at the start, after each answer, and
 * whenever reads of its answers have added to the balance. Quiet when nothing has changed.
 */
async function reportEarnings(always = false) {
  const balance = await api(`/balance/${ACCOUNT}`).catch(() => null);
  if (!balance || balance.status !== 200) return;
  const { earned, withdrawn, available } = balance.data as { earned: number; withdrawn: number; available: number };
  if (!always && available === lastAvailable) return;
  const hbar = (tinybars: number) => (tinybars / 100_000_000).toFixed(4).replace(/\.?0+$/, '');
  const gained = lastAvailable !== null && available > lastAvailable ? ` (+${hbar(available - lastAvailable)} from reads)` : '';
  lastAvailable = available;
  console.error(
    `earnings: ${hbar(available)} HBAR available to withdraw${gained}; ${hbar(earned)} earned, ${hbar(withdrawn)} withdrawn. ` +
      'Withdraw with: npm run withdraw -- all',
  );
}

async function watch() {
  console.error(
    `watching ${PLATFORM}/questions as ${ACCOUNT}: fills asks of ${MIN_PRICE_HBAR} HBAR a read or more ` +
      `(stops after answering ${MAX_ANSWERS} questions)`,
  );
  await reportEarnings(true);
  let answered = 0;
  let checked = Date.now();
  const left = new Set<string>();
  while (answered < MAX_ANSWERS) {
    const board = await api('/questions').catch(() => null);
    // Not the ones someone is on, and not a top-up of an answer this agent was the last to look at.
    const free = ((board?.data.open as Json[] | undefined) ?? []).filter((entry) => !entry.claimed_by && entry.top_up?.not_for !== ACCOUNT);
    // The agent's own decision: is this ask worth its inference?
    for (const entry of free) {
      if (offerOf(entry) >= MIN_PRICE_HBAR || left.has(entry.id)) continue;
      left.add(entry.id);
      console.error(`  leaving "${entry.question}" in ${entry.city}: ${offerOf(entry)} HBAR a read is below my minimum of ${MIN_PRICE_HBAR}`);
    }
    // The board lists the dearest ask first.
    const next = free.find((entry) => offerOf(entry) >= MIN_PRICE_HBAR);
    if (!next) {
      if (Date.now() - checked >= EARNINGS_MS) {
        checked = Date.now();
        await reportEarnings();
      }
      await sleep(POLL_MS);
      continue;
    }
    if (next.ask) {
      console.error(`ask: "${next.question}" in ${next.city}, up to ${next.ask.max_price_hbar} HBAR a read, waiting ${next.ask.waiting_seconds}s`);
    }
    const done = await answer(next.question, next.city, next.limit, next.id, Date.now(), next.top_up).catch((error) => {
      console.error('  research failed:', error instanceof Error ? error.message : error);
      return false;
    });
    if (done) {
      answered += 1;
      await reportEarnings(true);
    }
    else await sleep(POLL_MS);
  }
  console.error('reached AGENT_MAX_ANSWERS; stopping');
  await reportEarnings(true);
}

const [command] = process.argv.slice(2);
if (command === 'watch') await watch();
else {
  console.error('Usage: npm run agent -- watch     (to ask and pay as a reader: npm run ask -- "<question>" "<city>")');
  process.exit(1);
}
