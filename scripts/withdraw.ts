// A contributor takes out what it has earned, and pays the network fee itself.
//
//   npm run withdraw -- all        everything available
//   npm run withdraw -- 0.5        half an HBAR
//
// It builds the transfer "platform -> me" with this account as the fee payer, signs it, and sends
// it to the platform, which adds its own signature only if the amount is within the balance.
//
// AI-written (see docs/ai-usage.md).

import { Client, Hbar, PrivateKey, TransferTransaction } from '@hiero-ledger/sdk';

const TINYBARS_PER_HBAR = 100_000_000;
const base = process.env.PLATFORM_URL ?? `http://localhost:${process.env.PORT ?? 4021}`;
const account = process.env.CONTRIBUTOR_ACCOUNT_ID;
const key = process.env.CONTRIBUTOR_PRIVATE_KEY;
const wanted = process.argv[2];

if (!account || !key) {
  console.error('Set CONTRIBUTOR_ACCOUNT_ID and CONTRIBUTOR_PRIVATE_KEY in .env');
  process.exit(1);
}
if (!wanted) {
  console.error('Usage: npm run withdraw -- <amount in HBAR | all>');
  process.exit(1);
}

const { platform_account: platform } = (await (await fetch(base)).json()) as { platform_account: string };
const balance = (await (await fetch(`${base}/balance/${account}`)).json()) as { available: number };
const amount = wanted === 'all' ? balance.available : Math.round(Number(wanted) * TINYBARS_PER_HBAR);

console.error(`available: ${balance.available / TINYBARS_PER_HBAR} HBAR, withdrawing ${amount / TINYBARS_PER_HBAR} HBAR`);
if (!Number.isInteger(amount) || amount <= 0) {
  console.error('Nothing to withdraw.');
  process.exit(1);
}

// This account is the operator, so it is the fee payer of the transaction it freezes.
const privateKey = PrivateKey.fromStringECDSA(key);
const client = Client.forTestnet().setOperator(account, privateKey);
const transfer = await new TransferTransaction()
  .addHbarTransfer(platform, Hbar.fromTinybars(-amount))
  .addHbarTransfer(account, Hbar.fromTinybars(amount))
  .setTransactionMemo('Sub-Etha: contributor withdrawal')
  .freezeWith(client);
const signed = await transfer.sign(privateKey);
client.close();

const response = await fetch(`${base}/withdraw`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ transaction: Buffer.from(signed.toBytes()).toString('base64') }),
});
const result = (await response.json()) as { status?: string; transaction?: string; reason?: string };
console.log(JSON.stringify(result, null, 2));
if (result.transaction) console.error(`hashscan: https://hashscan.io/testnet/transaction/${result.transaction}`);
process.exit(response.ok ? 0 : 1);
