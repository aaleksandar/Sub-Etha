// Stored answers, and the rules an agent's answer must pass to be accepted.
//
// The platform does no research and calls no model. Agents research a question with whatever
// crawler and inference they choose, and submit the result here. The platform checks the shape:
// every fact must name a declared criterion and carry the URL it came from and a quote.
//
// An answer can arrive whole or place by place: a contributor posts with `more: true` while it is
// still researching, so whoever is waiting sees each place as it is found.
//
// Every answer has a price per read, set by the contributor that created it. By default that is
// the ask it filled: the most a waiting reader said it would pay.
//
// A finished answer can be topped up: when someone asks for more places than it has, another
// contributor may add places and facts to it, and is credited for the facts it added.
//
// AI-written to the author's rule, reviewed by the author (see docs/ai-usage.md).

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

export type Claim = {
  attribute: string;
  value: string;
  source_url: string;
  quote: string;
  retrieved: string;
  /** Hedera account credited when this fact is served. */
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
  /** False while the contributor is still adding places. Missing means complete. */
  complete?: false;
  /** When the last place was added to an answer in progress. */
  updated_at?: string;
  /** Optional, in the contributor's own words: what it crawled with. */
  crawler?: string;
  /** Optional and self-reported: what the research cost the contributor. */
  cost?: { usd: number };
  /** What one read of this answer costs. Missing means DEFAULT_PRICE_TINYBARS. */
  price_tinybars?: number;
  /** When the ask this answer filled was posted, and how long the reader then waited for the finished answer. */
  asked_at?: string;
  filled_seconds?: number;
  /** Set while a contributor is topping up this answer: who, and what the answer held before. */
  adding?: { contributor: string; places_before: number; facts_before: number };
  /** Finished top-ups, oldest first: who looked for more, and what that added. */
  looks?: Look[];
  places: Place[];
};
export type Look = { contributor: string; at: string; added_places: number; added_facts: number; cost_usd?: number };

export const ANSWERS_DIR = new URL('../data/answers/', import.meta.url);

// ── What a read costs ───────────────────────────────────────────────────────────────────────

export const TINYBARS_PER_HBAR = 100_000_000;
/** For answers stored before answers had prices, and for an answer nobody was asking for. */
export const DEFAULT_PRICE_TINYBARS = 10_000_000; // 0.1 HBAR
export const MIN_PRICE_TINYBARS = 1_000_000; // 0.01 HBAR
export const MAX_PRICE_TINYBARS = 100 * TINYBARS_PER_HBAR;

/** A price in HBAR as whole tinybars, kept inside the allowed range. */
export const toPrice = (hbar: number) =>
  Math.min(MAX_PRICE_TINYBARS, Math.max(MIN_PRICE_TINYBARS, Math.round(hbar * TINYBARS_PER_HBAR)));

export const priceOf = (answer: Pick<Answer, 'price_tinybars'>) => answer.price_tinybars ?? DEFAULT_PRICE_TINYBARS;

/** The ask a new answer fills: the best live offer for its question, and when it was posted. */
export type FilledAsk = { max_price_tinybars: number; asked_at: string };

/**
 * The price of a new answer: what the contributor asked for, or else the ask it filled, or else
 * the default.
 */
export function firstPrice(priceHbar: number | undefined, ask: FilledAsk | undefined): number {
  if (priceHbar !== undefined) return toPrice(priceHbar);
  if (ask) return Math.min(MAX_PRICE_TINYBARS, Math.max(MIN_PRICE_TINYBARS, ask.max_price_tinybars));
  return DEFAULT_PRICE_TINYBARS;
}

// ── Which questions are the same question ───────────────────────────────────────────────────

// Words that do not change what is being asked for.
const FILLER = new Set(
  (
    'a an the in at on of for to with that which who have has having is are be where what can could i we you ' +
    'me my find get eat drink buy go spot place good best great nice some any serve serving near around and or ' +
    'do does there'
  ).split(' '),
);

// Letters that have no accent to strip, so NFD leaves them whole: fold them by hand.
const FOLD: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', þ: 'th', ı: 'i' };

/** The words of a text in any script: Latin accents and ligatures folded, everything else kept. */
const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øæœßłđþı]/g, (ch) => FOLD[ch])
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * One form for singular and plural. "bakeries" and "bakery" both become "bakery"; "movies" and
 * "movie" both become "movy", so the pair still matches even where the spelling is odd.
 */
const singular = (word: string) => {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('ie')) return `${word.slice(0, -2)}y`;
  if (word.length > 4 && (word.endsWith('sses') || word.endsWith('xes'))) return word.slice(0, -2);
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
};

/**
 * Two questions with the same key are the same question: same city, same meaningful words, in any
 * order. "matcha spots with organic matcha" and "where can I drink organic matcha" share a key;
 * "vegan organic matcha" does not. No model is involved, so anything subtler counts as a new
 * question and goes to the board.
 */
export function questionKey(question: string, city: string): string {
  return `${cityKey(city)}|${questionTerms(question).join(' ') || question.trim().toLowerCase()}`;
}

/** The meaningful words of a question, singular and sorted. */
export function questionTerms(question: string): string[] {
  const all = words(question);
  const kept = all.filter((word) => !FILLER.has(word) && !FILLER.has(singular(word))).map(singular);
  return [...new Set(kept.length > 0 ? kept : all)].sort();
}

const cityKey = (city: string) => words(city).join('-') || city.trim().toLowerCase();

/**
 * The id of a question on the board, and of its answer once it has one. Also its file name, so
 * only a-z, 0-9 and dashes. A short key in plain Latin letters keeps its readable id; anything
 * else (another script, or long enough to be cut) gets a hash of the full key, so two different
 * questions never share an id.
 */
export const questionId = (question: string, city: string) => {
  const key = questionKey(question, city);
  const slug = key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (/^[a-z0-9 |-]*$/.test(key) && slug && slug.length <= 80) return slug;
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 10);
  return `${slug.slice(0, 60).replace(/-$/, '') || 'q'}-${hash}`;
};

export async function loadAnswers(): Promise<Answer[]> {
  const files = await readdir(ANSWERS_DIR).catch(() => [] as string[]);
  return Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .map(async (file) => JSON.parse(await readFile(new URL(file, ANSWERS_DIR), 'utf8')) as Answer),
  );
}

/** The stored answer to this question, or null when nobody has answered it yet. */
export async function findAnswer(question: string, city: string): Promise<Answer | null> {
  const key = questionKey(question, city);
  return (await loadAnswers()).find((answer) => questionKey(answer.question, answer.city) === key) ?? null;
}

/** An answer in progress that has gone quiet this long is treated as finished. */
export const QUIET_MS = 3 * 60 * 1000;

export const isComplete = (answer: Answer, now = Date.now()) =>
  answer.complete !== false || now - Date.parse(answer.updated_at ?? answer.gathered_at) > QUIET_MS;

/**
 * Whether readers can buy it. A finished answer stays on sale while another contributor tops it
 * up: it was finished before the top-up began.
 */
export const isSellable = (answer: Answer, now = Date.now()) => isComplete(answer, now) || Boolean(answer.adding);

// ── Topping up a finished answer ────────────────────────────────────────────────────────────

/**
 * One day. Three things use it: only asks from the last day count as wanting more; after a look
 * that added nothing, the answer rests this long; and the contributor that looked last waits this
 * long before it may look again, so the next look comes from a different agent.
 */
export const REST_MS = 24 * 60 * 60 * 1000;
export const MAX_PLACES = 50;

const factCount = (answer: Answer) => answer.places.reduce((sum, place) => sum + place.claims.length, 0);

/** Who last researched this answer, when, and how much that added. The first answer counts as a look. */
export function lastLook(answer: Answer) {
  const look = answer.looks?.at(-1);
  return look
    ? { contributor: look.contributor, at: look.at, added: look.added_places + look.added_facts }
    : { contributor: answer.contributor, at: answer.gathered_at, added: answer.places.length };
}

/**
 * Whether a finished answer is open for more. `wanted` is the most places anyone asked for in the
 * last day. `not_for` is the contributor that looked last and has to wait, if any.
 */
export function wantsMore(answer: Answer, wanted: number, now = Date.now()): { has: number; wanted: number; not_for: string | null } | null {
  if (!isComplete(answer, now)) return null;
  const has = answer.places.length;
  if (wanted <= has || has >= MAX_PLACES) return null;
  const last = lastLook(answer);
  const recent = now - Date.parse(last.at) < REST_MS;
  if (recent && last.added === 0) return null;
  return { has, wanted: Math.min(wanted, MAX_PLACES), not_for: recent ? last.contributor : null };
}

/**
 * Stored answers for the same city that share words with a question it does not answer. Shown
 * at once on a miss, while the real answer is being researched.
 */
export function relatedTo(question: string, city: string, answers: Answer[]) {
  const key = questionKey(question, city);
  const terms = new Set(questionTerms(question));
  return answers
    .filter((answer) => cityKey(answer.city) === cityKey(city) && questionKey(answer.question, answer.city) !== key)
    .map((answer) => ({
      question: answer.question,
      city: answer.city,
      shared_words: questionTerms(answer.question).filter((term) => terms.has(term)),
      places: answer.places.length,
      ask: `/places?q=${encodeURIComponent(answer.question)}&city=${encodeURIComponent(answer.city)}`,
    }))
    .filter((entry) => entry.shared_words.length > 0)
    .sort((a, b) => b.shared_words.length - a.shared_words.length)
    .slice(0, 3);
}

// ── What an agent submits ───────────────────────────────────────────────────────────────────

export const HEDERA_ACCOUNT = /^0\.0\.\d{1,12}$/;

// Sources whose terms do not allow their data to be passed on.
const BLOCKED_SOURCES = ['yelp.', 'tripadvisor.', 'foursquare.com', 'goo.gl'];

/** Why a source URL is not acceptable, or null when it is. */
export function sourceProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be a full URL';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'must start with http:// or https://';
  const host = url.hostname.toLowerCase();
  const isGoogleMaps = /(^|\.)google\.[a-z.]+$/.test(host) && (host.startsWith('maps.') || url.pathname.startsWith('/maps'));
  if (isGoogleMaps || BLOCKED_SOURCES.some((blocked) => host.includes(blocked))) {
    return 'Google Maps, Yelp, TripAdvisor and Foursquare are not accepted as sources';
  }
  return null;
}

const text = (max: number) => z.string().trim().min(1).max(max);

export const Submission = z
  .object({
    question: text(200).describe('The question being answered, as it was asked.'),
    city: text(100).describe('The city or area it was asked about.'),
    contributor: z
      .string()
      .regex(HEDERA_ACCOUNT, 'must be a Hedera account id such as 0.0.12345')
      .describe('Your Hedera account. It is credited whenever these facts are served.'),
    kind: text(60).describe('The kind of place: a singular noun phrase in lower case, such as "cafe".'),
    criteria: z
      .array(z.string().regex(/^[a-z0-9_]{1,40}$/, 'must be snake_case'))
      .min(1)
      .max(10)
      .describe('What the question asks for, in snake_case, such as "organic_matcha".'),
    places: z
      .array(
        z.object({
          name: text(120),
          address: text(200).nullable().optional().describe('Street address with postcode, or null.'),
          area: z.string().trim().max(100).optional().describe('Neighbourhood.'),
          website: z.string().trim().max(300).nullable().optional(),
          claims: z
            .array(
              z.object({
                attribute: text(40).describe('One of the criteria.'),
                value: text(300).describe('What the source states, such as "yes: ceremonial-grade organic matcha".'),
                source_url: z.string().max(500).describe('The page this fact came from.'),
                quote: text(300).describe('A short verbatim quote from that page that supports the fact.'),
              }),
            )
            .min(1)
            .max(10),
        }),
      )
      .min(1)
      .max(50),
    more: z
      .boolean()
      .optional()
      .describe('true: more places are coming for this question. Post each place as you find it, then POST /answers/<id>/complete.'),
    price_hbar: z
      .number()
      .min(0.01)
      .max(100)
      .optional()
      .describe('Optional, on a new answer: what one read costs, in HBAR. Default: the ask you filled. A top-up cannot change it.'),
    crawler: z.string().trim().max(200).optional().describe('Optional: what you crawled with.'),
    cost_usd: z.number().min(0).max(1000).optional().describe('Optional: what the research cost you.'),
  })
  .superRefine((submission, context) => {
    const criteria = new Set(submission.criteria);
    submission.places.forEach((place, p) =>
      place.claims.forEach((claim, c) => {
        if (!criteria.has(claim.attribute)) {
          context.addIssue({ code: 'custom', path: ['places', p, 'claims', c, 'attribute'], message: 'must be one of the criteria' });
        }
        const problem = sourceProblem(claim.source_url);
        if (problem) context.addIssue({ code: 'custom', path: ['places', p, 'claims', c, 'source_url'], message: problem });
      }),
    );
  });

export type Submission = z.infer<typeof Submission>;

export function checkSubmission(body: unknown): { ok: true; submission: Submission } | { ok: false; problems: string[] } {
  const parsed = Submission.safeParse(body);
  if (parsed.success) return { ok: true, submission: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.slice(0, 20).map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
  };
}

// ── Storing: whole answers, and answers built up place by place ─────────────────────────────

const placeKey = (name: string) => words(name).join(' ') || name.trim().toLowerCase();

/** What a submission may do, given what is already stored for its question. */
export function decide(
  existing: Answer | null,
  contributor: string,
  now = Date.now(),
  wanted = 0,
): 'create' | 'append' | 'top_up' | 'exists' | 'not_yours' | 'wait' {
  if (!existing) return 'create';
  if (!isComplete(existing, now)) {
    return (existing.adding?.contributor ?? existing.contributor) === contributor ? 'append' : 'not_yours';
  }
  const more = wantsMore(existing, wanted, now);
  if (!more) return 'exists';
  // 'wait': this contributor looked last. The next look has to come from someone else.
  return more.not_for === contributor ? 'wait' : 'top_up';
}

/**
 * Adds a submission's places to an answer (a new, empty one or one in progress) and returns the
 * places that are new. A place already there, by name, gains any facts it did not have.
 */
export function addPlaces(answer: Answer, submission: Submission, now = new Date()): Place[] {
  const retrieved = now.toISOString().slice(0, 10);
  const added: Place[] = [];

  // A top-up answers the same question: it cannot add criteria of its own.
  const topUp = answer.adding && answer.adding.contributor === submission.contributor ? answer.adding : null;
  for (const criterion of submission.criteria) {
    if (!topUp && !answer.criteria.includes(criterion) && answer.criteria.length < 10) answer.criteria.push(criterion);
  }
  for (const place of submission.places) {
    const claims = place.claims.map((claim) => ({ ...claim, retrieved, contributor: submission.contributor }));
    const known = answer.places.find((entry) => placeKey(entry.name) === placeKey(place.name));
    if (known) {
      // On a place found before the top-up, the top-up may only fill a criterion it has no fact
      // for. Otherwise piling extra sources onto others' places would move their share of each read.
      const before = topUp !== null && answer.places.indexOf(known) < topUp.places_before;
      for (const claim of claims) {
        const has = before
          ? known.claims.some((c) => c.attribute === claim.attribute)
          : known.claims.some((c) => c.attribute === claim.attribute && c.source_url === claim.source_url);
        if (!has && known.claims.length < 10 && answer.criteria.includes(claim.attribute)) known.claims.push(claim);
      }
      continue;
    }
    if (answer.places.length >= MAX_PLACES) continue;
    // A top-up's new place counts only with facts about the question's own criteria.
    const kept = topUp ? claims.filter((claim) => answer.criteria.includes(claim.attribute)) : claims;
    if (kept.length === 0) continue;
    const entry: Place = {
      id: `${answer.id}-${String(answer.places.length + 1).padStart(3, '0')}`,
      name: place.name,
      address: place.address ?? null,
      area: place.area ?? '',
      website: place.website ?? null,
      claims: kept,
    };
    answer.places.push(entry);
    added.push(entry);
  }

  if (submission.more) {
    answer.complete = false;
    answer.updated_at = now.toISOString();
  } else {
    delete answer.complete;
    delete answer.updated_at;
  }
  return added;
}

const fileOf = (id: string) => new URL(`${id}.json`, ANSWERS_DIR);
const save = (answer: Answer, flag: 'w' | 'wx') => writeFile(fileOf(answer.id), JSON.stringify(answer, null, 2) + '\n', { flag });

// Writes happen one at a time, so two posts for the same answer cannot overwrite each other.
let writes: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const result = writes.then(job);
  writes = result.catch(() => undefined);
  return result;
}

/** Records how long the reader waited, once, when an answer that filled an ask is finished. */
function markFilled(answer: Answer, now: Date) {
  if (!answer.asked_at || answer.filled_seconds !== undefined) return;
  answer.filled_seconds = Math.max(0, Math.round((now.getTime() - Date.parse(answer.asked_at)) / 100) / 10);
}

/** Closes a top-up: records who looked and what it added. */
function finishLook(answer: Answer, now: Date, costUsd?: number) {
  const adding = answer.adding;
  if (!adding) return;
  (answer.looks ??= []).push({
    contributor: adding.contributor,
    at: now.toISOString(),
    added_places: answer.places.length - adding.places_before,
    added_facts: factCount(answer) - adding.facts_before,
    ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
  });
  delete answer.adding;
}

export type Stored =
  | { outcome: 'created' | 'appended' | 'topped_up'; answer: Answer; added: Place[] }
  | { outcome: 'exists' | 'not_yours' | 'wait'; answer: Answer };

/**
 * Stores a checked submission: a new answer, more places for the contributor's own answer in
 * progress, or a top-up of a finished answer that someone wanted more of (`wanted`, see wantsMore).
 */
export function storeAnswer(submission: Submission, wanted = 0, ask?: FilledAsk): Promise<Stored> {
  return oneAtATime(async () => {
    const { question, city, contributor } = submission;
    const existing = await findAnswer(question, city);
    const action = decide(existing, contributor, Date.now(), wanted);
    if (action === 'exists' || action === 'not_yours' || action === 'wait') return { outcome: action, answer: existing! };

    const answer: Answer = existing ?? {
      id: questionId(question, city),
      question,
      city,
      kind: submission.kind,
      criteria: [],
      contributor,
      gathered_at: new Date().toISOString(),
      ...(submission.crawler ? { crawler: submission.crawler } : {}),
      price_tinybars: firstPrice(submission.price_hbar, ask),
      ...(ask ? { asked_at: ask.asked_at } : {}),
      places: [],
    };
    if (action === 'top_up') {
      answer.adding = { contributor, places_before: answer.places.length, facts_before: factCount(answer) };
    }
    // `cost` is the first contributor's research cost; a top-up's cost goes on its look.
    if (submission.cost_usd !== undefined && !answer.adding) answer.cost = { usd: submission.cost_usd };
    const added = addPlaces(answer, submission);
    if (!submission.more) {
      finishLook(answer, new Date(), submission.cost_usd);
      markFilled(answer, new Date());
    }

    await mkdir(ANSWERS_DIR, { recursive: true });
    await save(answer, existing ? 'w' : 'wx');
    return { outcome: action === 'create' ? 'created' : action === 'top_up' ? 'topped_up' : 'appended', answer, added };
  });
}

/**
 * The contributor says it is finished: with its own answer in progress, or with a top-up. With
 * `foundNothing`, a contributor that looked for more and has nothing to add says so, and the
 * answer rests. Returns null if there is nothing of this contributor's to finish.
 */
export function completeAnswer(id: string, contributor: string, costUsd?: number, foundNothing = false): Promise<Answer | null> {
  return oneAtATime(async () => {
    const answer = (await loadAnswers()).find((entry) => entry.id === id);
    if (!answer) return null;
    const now = new Date();
    const inProgress = answer.complete === false && (answer.adding?.contributor ?? answer.contributor) === contributor;
    if (inProgress) {
      if (answer.adding) finishLook(answer, now, costUsd);
      else if (costUsd !== undefined) answer.cost = { usd: costUsd };
    } else if (foundNothing && isComplete(answer, now.getTime())) {
      delete answer.adding; // someone's abandoned top-up, if any
      (answer.looks ??= []).push({
        contributor,
        at: now.toISOString(),
        added_places: 0,
        added_facts: 0,
        ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
      });
    } else {
      return null;
    }
    delete answer.complete;
    delete answer.updated_at;
    markFilled(answer, now);
    await save(answer, 'w');
    return answer;
  });
}
