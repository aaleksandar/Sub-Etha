// Decides whether a stored answer already covers a new question, so "kid friendly restaurants"
// can reuse what was gathered for "restaurants with a kids' menu" but not for "vegan restaurants".
//
// AI-written (see docs/ai-usage.md).

import { readdir, readFile } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { ANSWERS_DIR, answerId, type Answer } from './gather.ts';

const MODEL = process.env.MATCH_MODEL ?? 'claude-opus-5-5';

const Verdict = z.object({
  answer_id: z.string().nullable().describe('id of the stored answer that covers the question, or null'),
  reason: z.string().describe('one short sentence'),
});

export async function loadAnswers(): Promise<Answer[]> {
  const files = await readdir(ANSWERS_DIR).catch(() => [] as string[]);
  return Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .map(async (file) => JSON.parse(await readFile(new URL(file, ANSWERS_DIR), 'utf8')) as Answer),
  );
}

/** Returns the stored answer that covers this question, or null when research is needed. */
export async function findAnswer(question: string, city: string): Promise<Answer | null> {
  const answers = await loadAnswers();
  if (answers.length === 0) return null;

  // The same question asked again needs no model call.
  const exact = answers.find((answer) => answer.id === answerId(question, city));
  if (exact) return exact;

  const stored = answers.map(({ id, question, city, kind, criteria }) => ({ id, question, city, kind, criteria }));
  const response = await new Anthropic().messages.parse({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: 'low', format: zodOutputFormat(Verdict) },
    messages: [
      {
        role: 'user',
        content: `A caller asked a place question. Decide whether one of the stored answers already covers it.

New question: ${question}
Where: ${city}

Stored answers:
${JSON.stringify(stored, null, 2)}

A stored answer covers the question only if all three hold:
- it is about the same kind of place;
- it is for the same city, or the new question's area lies inside the stored city;
- every criterion the new question asks for is among the stored criteria, in meaning if not in words.

If none covers it, answer_id is null. When unsure, answer null: a wrong match gives the caller a
wrong answer, while null only costs a new search.`,
      },
    ],
  });

  const verdict = response.parsed_output;
  if (!verdict?.answer_id) return null;
  return answers.find((answer) => answer.id === verdict.answer_id) ?? null;
}
