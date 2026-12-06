// Contributor's research step: answers one place question with web research and stores the
// result so the next caller gets it instantly. Every fact carries a source URL and a quote.
// Used by the server on a miss and by `npm run gather`.
//
// AI-written (see docs/ai-usage.md). The prompt below is the gather prompt.

import { mkdir, writeFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';

export type Claim = {
  attribute: string;
  value: string;
  source_url: string;
  quote: string;
  retrieved: string;
  contributor: string;
};
export type Place = {
  id: string;
  name: string;
  address: string | null;
  area: string;
  website: string | null;
  claims: Claim[];
};
export type Answer = {
  id: string;
  question: string;
  city: string;
  kind: string;
  criteria: string[];
  contributor: string;
  gathered_at: string;
  cost: { model: string; input_tokens: number; output_tokens: number; web_searches: number; seconds: number; usd: number };
  places: Place[];
};

export const ANSWERS_DIR = new URL('../data/answers/', import.meta.url);

const MODEL = process.env.GATHER_MODEL ?? 'claude-opus-5-5';
// List prices for claude-opus-5-5, used to turn usage into dollars. Change them if you change
// GATHER_MODEL, and check https://platform.claude.com/docs/en/pricing before quoting the number.
const USD_PER_MTOK_INPUT = 4;
const USD_PER_MTOK_OUTPUT = 20;
const USD_PER_WEB_SEARCH = 0.01;

const MAX_SEARCHES = 25;
const MAX_RESUMES = 8;

const prompt = (question: string, city: string, limit: number) => `Someone asked a place question:

  Question: ${question}
  Where: ${city}
  How many places: up to ${limit}

Research it on the web and answer with real places that exist today. Fewer well-sourced places
beat more thin ones.

First split the question into the kind of place (for example "cafe", "coworking space",
"restaurant") and the criteria it asks for (for example "organic_matcha", "external_monitors",
"kids_menu"). A question with no criteria, such as where to eat one dish, has the dish as its
criterion. Then, for every place, record what a source says about each criterion.

Rules:
- Every claim needs the URL of the page it came from and a short verbatim quote from that page
  (under 25 words) that supports it. No source, no claim: never guess.
- A claim's attribute must be one of the criteria you listed. Its value says what the source
  states, for example "yes: ceremonial-grade organic matcha from Uji" or "no".
- Only include a place if at least one criterion has a sourced claim.
- Prefer the venue's own website. Independent guides and news articles are fine. Do not use
  Google Maps, Yelp, TripAdvisor or Foursquare as a source.
- If two sources disagree, keep both claims.
- Skip places that have closed.

When you are done, reply with one JSON object in a \`\`\`json fenced block and nothing after it:

{
  "kind": "singular noun phrase, lower case",
  "criteria": ["snake_case", "..."],
  "places": [
    {
      "name": "string",
      "address": "street address with postcode, or null",
      "area": "neighbourhood",
      "website": "url or null",
      "claims": [
        { "attribute": "one of criteria", "value": "string", "source_url": "url", "quote": "string" }
      ]
    }
  ]
}`;

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

/** The id a question is stored under: the same question in the same city always maps to it. */
export const answerId = (question: string, city: string) => slugify(`${question} ${city}`);

type RawClaim = { attribute: string; value: string; source_url: string; quote: string };
type RawPlace = { name: string; address: string | null; area: string; website: string | null; claims: RawClaim[] };
type RawAnswer = { kind: string; criteria: string[]; places: RawPlace[] };

/**
 * Researches one question and writes data/answers/<id>.json.
 * Takes a few minutes and spends real API money; `contributor` is the Hedera account that is
 * credited for these facts.
 */
export async function gather(input: {
  question: string;
  city: string;
  limit: number;
  contributor: string;
  onSearch?: (query: unknown) => void;
}): Promise<Answer> {
  const { question, city, limit, contributor } = input;
  const client = new Anthropic();
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: prompt(question, city, limit) }];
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
      if (block.type === 'server_tool_use') input.onSearch?.(block.input);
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

  if (message.stop_reason !== 'end_turn') {
    throw new Error(`Research stopped with ${message.stop_reason}`);
  }

  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  const fenced = text.match(/```json\s*([\s\S]*?)```/);
  if (!fenced) throw new Error(`No JSON block in the reply: ${text.slice(-500)}`);

  const raw = JSON.parse(fenced[1]) as RawAnswer;
  const criteria = new Set(raw.criteria ?? []);
  const retrieved = new Date().toISOString().slice(0, 10);
  const id = answerId(question, city);

  // Keep only claims that name a declared criterion and carry both a source and a quote.
  const places: Place[] = (raw.places ?? [])
    .map((place, index) => ({
      id: `${id}-${String(index + 1).padStart(3, '0')}`,
      name: place.name,
      address: place.address ?? null,
      area: place.area,
      website: place.website ?? null,
      claims: (place.claims ?? [])
        .filter((c) => criteria.has(c.attribute) && c.value && c.quote && /^https?:\/\//.test(c.source_url ?? ''))
        .map((c) => ({ ...c, retrieved, contributor })),
    }))
    .filter((place) => place.name && place.claims.length > 0);

  const usd =
    (usage.input_tokens / 1e6) * USD_PER_MTOK_INPUT +
    (usage.output_tokens / 1e6) * USD_PER_MTOK_OUTPUT +
    usage.web_searches * USD_PER_WEB_SEARCH;

  const answer: Answer = {
    id,
    question,
    city,
    kind: raw.kind,
    criteria: [...criteria],
    contributor,
    gathered_at: new Date().toISOString(),
    cost: { model: MODEL, ...usage, seconds: Math.round((Date.now() - started) / 1000), usd: Number(usd.toFixed(4)) },
    places,
  };

  await mkdir(ANSWERS_DIR, { recursive: true });
  await writeFile(new URL(`${id}.json`, ANSWERS_DIR), JSON.stringify(answer, null, 2) + '\n');
  return answer;
}
