// Stored answers, and the rules an agent's answer must pass to be accepted.
//
// The platform does no research and calls no model. Agents research a question with whatever
// crawler and inference they choose, and submit the result here. The platform checks the shape:
// every fact must name a declared criterion and carry the URL it came from and a quote.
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
  const all = words(question);
  const kept = all.filter((word) => !FILLER.has(word) && !FILLER.has(singular(word))).map(singular);
  const terms = [...new Set(kept.length > 0 ? kept : all)].sort();
  const place = words(city).join('-') || city.trim().toLowerCase();
  return `${place}|${terms.join(' ') || question.trim().toLowerCase()}`;
}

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

/** Turns an accepted submission into a stored answer. Returns null if the question already has one. */
export async function storeAnswer(submission: Submission): Promise<Answer | null> {
  const { question, city, contributor } = submission;
  if (await findAnswer(question, city)) return null;

  const id = questionId(question, city);
  const retrieved = new Date().toISOString().slice(0, 10);
  const answer: Answer = {
    id,
    question,
    city,
    kind: submission.kind,
    criteria: submission.criteria,
    contributor,
    gathered_at: new Date().toISOString(),
    ...(submission.crawler ? { crawler: submission.crawler } : {}),
    ...(submission.cost_usd !== undefined ? { cost: { usd: submission.cost_usd } } : {}),
    places: submission.places.map((place, index) => ({
      id: `${id}-${String(index + 1).padStart(3, '0')}`,
      name: place.name,
      address: place.address ?? null,
      area: place.area ?? '',
      website: place.website ?? null,
      claims: place.claims.map((claim) => ({ ...claim, retrieved, contributor })),
    })),
  };

  await mkdir(ANSWERS_DIR, { recursive: true });
  try {
    // 'wx' fails if the file exists, so two agents submitting at once cannot both win.
    await writeFile(new URL(`${id}.json`, ANSWERS_DIR), JSON.stringify(answer, null, 2) + '\n', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null;
    throw error;
  }
  return answer;
}
