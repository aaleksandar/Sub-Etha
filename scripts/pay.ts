// Test client: calls a URL and pays the x402 charge from a Hedera testnet account.
//
//   npm run pay -- "http://localhost:4021/demand"
//
// AI-written (see docs/ai-usage.md). Adapted from the client in Hedera's official
// example, hedera-dev/x402-inference-pay-per-request-poc.

import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';

const url = process.argv[2];
const accountId = process.env.BUYER_ACCOUNT_ID;
const privateKey = process.env.BUYER_PRIVATE_KEY;

if (!url) {
  console.error('Usage: npm run pay -- <url>');
  process.exit(1);
}
if (!accountId || !privateKey) {
  console.error('Set BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY in .env');
  process.exit(1);
}

const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(privateKey), {
  network: 'hedera:testnet',
});
// The client refuses anything but stablecoins unless told otherwise, so HBAR (asset 0.0.0) is
// allowed here explicitly, with a cap of 5 HBAR per payment.
const client = x402Client.fromConfig({
  schemes: [{ network: 'hedera:testnet', client: new ExactHederaScheme(signer) }],
  spendControls: {
    allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '500000000' }],
  },
});

// Log each hop so the 402 and the paid retry are both visible.
const loggingFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const paying = request.headers.has('PAYMENT-SIGNATURE');
  const response = await fetch(request);
  console.error(`${paying ? 'paid retry' : 'first call'} -> HTTP ${response.status}`);
  return response;
};

const payingFetch = wrapFetchWithPayment(loggingFetch, client);
const response = await payingFetch(url);

// The settlement receipt comes back base64-encoded in a response header.
const receipt = response.headers.get('PAYMENT-RESPONSE');
if (receipt) {
  const settled = JSON.parse(Buffer.from(receipt, 'base64').toString('utf8'));
  console.error('settlement:', settled);
  if (settled.transaction) {
    console.error(`hashscan: https://hashscan.io/testnet/transaction/${settled.transaction}`);
  }
}

console.log(await response.text());
