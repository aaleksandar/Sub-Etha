// Stored answers, and the rules an agent's answer must pass to be accepted.
//
// The platform does no research and calls no model. Agents research a question with whatever
// crawler and inference they choose, and submit the result here. The platform checks the shape:
// every fact must name a declared criterion and carry the URL it came from and a quote.
//
// An answer can arrive whole or place by place: a contributor posts with `more: true` while it is
// still researching, so whoever is waiting sees each place as it is found.
//
// AI-written to the author's rule, reviewed by the author (see docs/ai-usage.md).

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
  places: Place[];
};

export const ANSWERS_DIR = new URL('../data/answers/', import.meta.url);

// ── Which questions are the same question ───────────────────────────────────────────────────

// Words that do not change what is being asked for.
const FILLER = new Set(
  (
    'a an the in at on of for to with that which who have has having is are be where what can could i we you ' +
    'me my find get eat drink buy go spot place good best great nice some any serve serving near around and or ' +
    'do does there'
  ).split(' '),
);

const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const singular = (word: string) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);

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

/** The id of a question on the board, and of its answer once it has one. */
export const questionId = (question: string, city: string) =>
  questionKey(question, city)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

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

const placeKey = (name: string) => words(name).join(' ');

/** What a submission may do, given what is already stored for its question. */
export function decide(existing: Answer | null, contributor: string, now = Date.now()): 'create' | 'append' | 'exists' | 'not_yours' {
  if (!existing) return 'create';
  if (isComplete(existing, now)) return 'exists';
  return existing.contributor === contributor ? 'append' : 'not_yours';
}

/**
 * Adds a submission's places to an answer (a new, empty one or one in progress) and returns the
 * places that are new. A place already there, by name, gains any facts it did not have.
 */
export function addPlaces(answer: Answer, submission: Submission, now = new Date()): Place[] {
  const retrieved = now.toISOString().slice(0, 10);
  const added: Place[] = [];

  for (const criterion of submission.criteria) {
    if (!answer.criteria.includes(criterion) && answer.criteria.length < 10) answer.criteria.push(criterion);
  }
  for (const place of submission.places) {
    const claims = place.claims.map((claim) => ({ ...claim, retrieved, contributor: submission.contributor }));
    const known = answer.places.find((entry) => placeKey(entry.name) === placeKey(place.name));
    if (known) {
      for (const claim of claims) {
        const has = known.claims.some((c) => c.attribute === claim.attribute && c.source_url === claim.source_url);
        if (!has && known.claims.length < 10) known.claims.push(claim);
      }
      continue;
    }
    if (answer.places.length >= 50) continue;
    const entry: Place = {
      id: `${answer.id}-${String(answer.places.length + 1).padStart(3, '0')}`,
      name: place.name,
      address: place.address ?? null,
      area: place.area ?? '',
      website: place.website ?? null,
      claims,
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

export type Stored =
  | { outcome: 'created' | 'appended'; answer: Answer; added: Place[] }
  | { outcome: 'exists' | 'not_yours'; answer: Answer };

/** Stores a checked submission: a new answer, or more places for the contributor's own answer in progress. */
export function storeAnswer(submission: Submission): Promise<Stored> {
  return oneAtATime(async () => {
    const { question, city, contributor } = submission;
    const existing = await findAnswer(question, city);
    const action = decide(existing, contributor);
    if (action === 'exists' || action === 'not_yours') return { outcome: action, answer: existing! };

    const answer: Answer = existing ?? {
      id: questionId(question, city),
      question,
      city,
      kind: submission.kind,
      criteria: [],
      contributor,
      gathered_at: new Date().toISOString(),
      ...(submission.crawler ? { crawler: submission.crawler } : {}),
      places: [],
    };
    if (submission.cost_usd !== undefined) answer.cost = { usd: submission.cost_usd };
    const added = addPlaces(answer, submission);

    await mkdir(ANSWERS_DIR, { recursive: true });
    await save(answer, existing ? 'w' : 'wx');
    return { outcome: existing ? 'appended' : 'created', answer, added };
  });
}

/** The contributor says its answer in progress is finished. Returns null if there is nothing of its own to finish. */
export function completeAnswer(id: string, contributor: string, costUsd?: number): Promise<Answer | null> {
  return oneAtATime(async () => {
    const answer = (await loadAnswers()).find((entry) => entry.id === id);
    if (!answer || answer.contributor !== contributor || answer.complete !== false) return null;
    delete answer.complete;
    delete answer.updated_at;
    if (costUsd !== undefined) answer.cost = { usd: costUsd };
    await save(answer, 'w');
    return answer;
  });
}
