// The reader: asks the market a place question and pays for the answer over x402, from a Hedera
// testnet account. It names the most it will pay and the longest it will wait.
//
//   npm run ask -- "cafes with board games" "London" 5 --max-price=0.2
//   npm run pay -- "http://localhost:4021/places?q=organic+matcha&city=London"   (any x402 URL)
//
// AI-written (see docs/ai-usage.md). Adapted from the client in Hedera's official example,
// hedera-dev/x402-inference-pay-per-request-poc.

import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';

const args = process.argv.slice(2);
const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const [first, city, limit] = args.filter((arg) => !arg.startsWith('--'));

const accountId = process.env.BUYER_ACCOUNT_ID;
const privateKey = process.env.BUYER_PRIVATE_KEY;
const platform = process.env.PLATFORM_URL ?? `http://localhost:${process.env.PORT ?? 4021}`;

if (!first || (!first.startsWith('http') && !city)) {
  console.error('Usage: npm run ask -- "<question>" "<city>" [limit] [--max-price=<HBAR>]');
  console.error('   or: npm run pay -- <url>');
  process.exit(1);
}
if (!accountId || !privateKey) {
  console.error('Set BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY in .env');
  process.exit(1);
}

// The most this reader will pay for one read, in HBAR. The platform is told, and the payment
// client below refuses anything above it as well, so the limit does not depend on the platform.
const maxPriceHbar = Number(flag('max-price') ?? 0.5);
// A question the reader typed is asked until it is answered. A URL is called once, as given.
const asking = !first.startsWith('http');

let url = first;
if (!first.startsWith('http')) {
  const query = new URLSearchParams({ q: first, city, limit: limit ?? '5', max_price: String(maxPriceHbar) });
  url = `${platform}/places?${query}`;
}

const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(privateKey), {
  network: 'hedera:testnet',
});

// The client refuses anything but stablecoins unless told otherwise, so HBAR (asset 0.0.0) is
// allowed here explicitly, capped at this reader's maximum price.
const client = x402Client.fromConfig({
  schemes: [{ network: 'hedera:testnet', client: new ExactHederaScheme(signer) }],
  spendControls: {
    allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: String(Math.round(maxPriceHbar * 100_000_000)) }],
  },
});

// Log each hop so the 402 and the paid retry are both visible.
const started = Date.now();
const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
const loggingFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const paying = request.headers.has('PAYMENT-SIGNATURE');
  const response = await fetch(request);
  let note = '';
  if (response.status === 402) {
    const terms = response.headers.get('PAYMENT-REQUIRED');
    const amount = terms ? JSON.parse(Buffer.from(terms, 'base64').toString('utf8')).accepts?.[0]?.amount : null;
    if (amount) note = `  price: ${Number(amount) / 100_000_000} HBAR`;
  }
  console.error(`[${seconds()}] ${paying ? 'paid retry' : 'first call'} -> HTTP ${response.status}${note}`);
  return response;
};

console.error(`reader ${accountId}: max price ${maxPriceHbar} HBAR`);
console.error(url);
const payingFetch = wrapFetchWithPayment(loggingFetch, client);

// There is no deadline: with no answer yet, the ask is on the board and each request stays open
// while an agent works. A 202 means the connection ran out first, so ask again. Ctrl-C gives up.
let response = await payingFetch(url);
let said = '';
while (asking && response.status === 202) {
  const waiting = (await response.json()) as { message?: string; retry_after_seconds?: number };
  if (waiting.message && waiting.message !== said) console.error(`[${seconds()}] ${waiting.message}`);
  said = waiting.message ?? said;
  await new Promise((resolve) => setTimeout(resolve, Math.min(waiting.retry_after_seconds ?? 2, 5) * 1000));
  response = await payingFetch(url);
}

// The settlement receipt comes back base64-encoded in a response header.
const receipt = response.headers.get('PAYMENT-RESPONSE');
if (receipt) {
  const settled = JSON.parse(Buffer.from(receipt, 'base64').toString('utf8'));
  if (settled.transaction) console.error(`[${seconds()}] paid: https://hashscan.io/testnet/transaction/${settled.transaction}`);
}

const body = await response.text();
try {
  const answer = JSON.parse(body);
  if (answer.status === 'answered') {
    console.error(`[${seconds()}] ${answer.count} places for ${answer.paid.price_hbar} HBAR, supplied by ${answer.supplied_by}`);
    for (const place of answer.places) {
      console.log(`${place.name}${place.address ? `, ${place.address}` : ''}`);
      for (const claim of place.claims) console.log(`    ${claim.value}  [${claim.source_url}]`);
    }
  } else {
    console.log(JSON.stringify(answer, null, 2));
  }
} catch {
  console.log(body);
}
