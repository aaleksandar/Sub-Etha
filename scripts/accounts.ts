// Creates the other Hedera testnet accounts, funded from the platform account. Run after
// PLATFORM_ACCOUNT_ID and PLATFORM_PRIVATE_KEY are filled in.
//
//   npm run accounts               contributor and buyer; paste the lines it prints into .env
//   npm run accounts -- treasury   the treasury; only its account id goes into .env
//
// AI-written (see docs/ai-usage.md).

import { AccountCreateTransaction, Client, Hbar, PrivateKey } from '@hiero-ledger/sdk';

const platformId = process.env.PLATFORM_ACCOUNT_ID;
const platformKey = process.env.PLATFORM_PRIVATE_KEY;
if (!platformId || !platformKey || platformId.includes('XXXX')) {
  console.error('Fill in PLATFORM_ACCOUNT_ID and PLATFORM_PRIVATE_KEY in .env first.');
  process.exit(1);
}

const HBAR_EACH = 50;
const client = Client.forTestnet().setOperator(platformId, PrivateKey.fromStringECDSA(platformKey));

async function createAccount(hbar = HBAR_EACH) {
  const key = PrivateKey.generateECDSA();
  const response = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(key)
    .setInitialBalance(new Hbar(hbar))
    .execute(client);
  const receipt = await response.getReceipt(client);
  return { id: receipt.accountId!.toString(), key: `0x${key.toStringRaw()}` };
}

if (process.argv[2] === 'treasury') {
  const treasury = await createAccount(1);
  client.close();
  console.log('# Paste this line into .env:');
  console.log(`TREASURY_ACCOUNT_ID=${treasury.id}`);
  console.log('');
  console.log('# Store this key somewhere OUTSIDE this project and this machine (a password manager).');
  console.log('# It is shown once. The server must never have it: that is what protects the treasury.');
  console.log(`treasury private key: ${treasury.key}`);
  process.exit(0);
}

const contributor = await createAccount();
const buyer = await createAccount();
client.close();

console.log(`# Paste these into .env (testnet only, ${HBAR_EACH} HBAR each)`);
console.log(`CONTRIBUTOR_ACCOUNT_ID=${contributor.id}`);
console.log(`CONTRIBUTOR_PRIVATE_KEY=${contributor.key}`);
console.log(`BUYER_ACCOUNT_ID=${buyer.id}`);
console.log(`BUYER_PRIVATE_KEY=${buyer.key}`);
