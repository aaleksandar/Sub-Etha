// Research one question from the command line and store the answer.
//
//   npm run gather -- "matcha spots with organic matcha" "London" 15
//
// AI-written (see docs/ai-usage.md).

import { gather } from '../src/gather.ts';

const [question, city, limitArg] = process.argv.slice(2);
const limit = Number(limitArg ?? 15);
const contributor = process.env.CONTRIBUTOR_ACCOUNT_ID;

if (!question || !city || !Number.isInteger(limit) || limit < 1) {
  console.error('Usage: npm run gather -- "<question>" "<city or area>" [how many places]');
  process.exit(1);
}
if (!contributor) {
  console.error('Set CONTRIBUTOR_ACCOUNT_ID in .env: the Hedera account credited for these facts.');
  process.exit(1);
}

const answer = await gather({
  question,
  city,
  limit,
  contributor,
  // The search tool also runs code to filter results; only print the searches themselves.
  onSearch: (input) => {
    const query = (input as { query?: string }).query;
    if (query) console.error('search:', query);
  },
});

const claims = answer.places.reduce((sum, place) => sum + place.claims.length, 0);
console.error(
  `data/answers/${answer.id}.json: ${answer.places.length} places, ${claims} claims, ` +
    `$${answer.cost.usd} in ${answer.cost.seconds}s`,
);
