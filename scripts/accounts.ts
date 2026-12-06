// Creates the contributor and buyer accounts on Hedera testnet, funded from the platform account,
// and prints the lines to paste into .env. Run it once, after PLATFORM_ACCOUNT_ID and
// PLATFORM_PRIVATE_KEY are filled in.
//
//   npm run accounts
//
// AI-written (see docs/ai-usage.md).

import { AccountCreateTransaction, Client, Hbar, PrivateKey } from '@hiero-ledger/sdk';

const platformId = process.env.PLATFORM_ACCOUNT_ID;
const platformKey = process.env.PLATFORM_PRIVATE_KEY;
if (!platformId || !platformKey || platformId.includes('X')) {
  console.error('Fill in PLATFORM_ACCOUNT_ID and PLATFORM_PRIVATE_KEY in .env first.');
  process.exit(1);
}

const HBAR_EACH = 50;
const client = Client.forTestnet().setOperator(platformId, PrivateKey.fromStringECDSA(platformKey));

async function createAccount() {
  const key = PrivateKey.generateECDSA();
  const response = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(key)
    .setInitialBalance(new Hbar(HBAR_EACH))
    .execute(client);
  const receipt = await response.getReceipt(client);
  return { id: receipt.accountId!.toString(), key: `0x${key.toStringRaw()}` };
}

const contributor = await createAccount();
const buyer = await createAccount();
client.close();

console.log(`# Paste these into .env (testnet only, ${HBAR_EACH} HBAR each)`);
console.log(`CONTRIBUTOR_ACCOUNT_ID=${contributor.id}`);
console.log(`CONTRIBUTOR_PRIVATE_KEY=${contributor.key}`);
console.log(`BUYER_ACCOUNT_ID=${buyer.id}`);
console.log(`BUYER_PRIVATE_KEY=${buyer.key}`);
