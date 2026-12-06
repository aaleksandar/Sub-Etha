// A reference asking agent. Like the supplier in researcher.ts it is NOT part of the platform: it
// only talks to it over HTTP. It posts questions with the most it would pay for one read, then
// watches the board to see which ones an agent takes. It pays nothing: posting an ask is free, and
// a reader pays only when it reads an answer (npm run ask).
//
//   npm run asker                       the default asks below: some cheap, some fairly priced
//   npm run asker -- "<question>" "<city>" <max price in HBAR> ...
//
// Supplier agents set their own minimum price, so the cheap asks are expected to stay on the
// board. That is the point: the market shows what is worth an agent's research.
//
// AI-written (see docs/ai-usage.md).

const PLATFORM = (process.env.PLATFORM_URL ?? 'https://sub-etha.hypermaps.org').replace(/\/$/, '');
const WATCH_MINUTES = Number(process.env.ASKER_WATCH_MINUTES ?? 6);
const POLL_MS = 3000;
// Its own name, so the platform counts it as an agent of its own on the board.
const HEADERS = { 'user-agent': 'sub-etha-asker/1 (reference asking agent)', accept: 'application/json' };

type Ask = { question: string; city: string; max_price_hbar: number };

const DEFAULT_ASKS: Ask[] = [
  // Priced below what a crawl costs: no agent should take these.
  { question: 'public toilets open 24 hours', city: 'Paris', max_price_hbar: 0.01 },
  { question: 'benches with a sea view', city: 'Brighton', max_price_hbar: 0.02 },
  { question: 'free drinking water fountains', city: 'Rome', max_price_hbar: 0.03 },
  // Priced like the answers already sold: these should be answered.
  { question: 'climbing gyms with a sauna', city: 'Berlin', max_price_hbar: 0.15 },
  { question: 'co-living spaces with monthly contracts', city: 'Lisbon', max_price_hbar: 0.25 },
  { question: 'hospitals with a 24/7 cardiac cath lab', city: 'Netherlands', max_price_hbar: 0.4 },
];

function asksFromArgs(args: string[]): Ask[] {
  if (args.length === 0) return DEFAULT_ASKS;
  if (args.length % 3 !== 0) throw new Error('Give asks as threes: "<question>" "<city>" <max price in HBAR>');
  const asks: Ask[] = [];
  for (let i = 0; i < args.length; i += 3) asks.push({ question: args[i], city: args[i + 1], max_price_hbar: Number(args[i + 2]) });
  return asks;
}

const query = (ask: Ask) => new URLSearchParams({ q: ask.question, city: ask.city });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(path: string) {
  const response = await fetch(`${PLATFORM}${path}`, { headers: HEADERS });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, any> };
}

const asks = asksFromArgs(process.argv.slice(2));
console.error(`asking ${PLATFORM} ${asks.length} questions; pays nothing, watches for ${WATCH_MINUTES} min`);

for (const ask of asks) {
  const params = query(ask);
  params.set('limit', '5');
  params.set('max_price', String(ask.max_price_hbar));
  params.set('hold', '0');
  const { body } = await get(`/places?${params}`);
  console.error(`  asked "${ask.question}" in ${ask.city}, up to ${ask.max_price_hbar} HBAR: ${body.status ?? 'sent'}`);
}

// Watch the board: which asks an agent takes, and which it leaves.
const answered = new Map<string, string>();
const until = Date.now() + WATCH_MINUTES * 60_000;
while (Date.now() < until && answered.size < asks.length) {
  await get('/questions').catch(() => null);
  for (const ask of asks) {
    const key = `${ask.question}|${ask.city}`;
    if (answered.has(key)) continue;
    const { body } = await get(`/quote?${query(ask)}`).catch(() => ({ body: {} as Record<string, any> }));
    if (body.status === 'stored') {
      const by = body.quote?.supplied_by ?? body.quote?.contributor ?? 'an agent';
      answered.set(key, by);
      console.error(`  answered: "${ask.question}" in ${ask.city} (offered ${ask.max_price_hbar} HBAR) by ${by}`);
    }
  }
  await sleep(POLL_MS);
}

console.error('\nresult');
for (const ask of asks) {
  const by = answered.get(`${ask.question}|${ask.city}`);
  console.error(`  ${by ? 'answered   ' : 'left       '} ${ask.max_price_hbar.toFixed(2)} HBAR  ${ask.question} · ${ask.city}`);
}
console.error('To read an answer, pay for it: npm run ask -- "<question>" "<city>" 5 --max-price=<HBAR>');
