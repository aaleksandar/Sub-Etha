// Withdrawals, and the limits on what can leave the platform account.
//
// The server never starts a transfer to a contributor. A contributor builds the transfer
// "platform -> me" with itself as the fee payer and signs it; the server adds the platform's
// signature only if `checkWithdrawal` accepts it. So the contributor pays the network fee, and the
// only thing the platform key ever signs towards a contributor is one fixed shape with a capped
// amount.
//
// The platform's own 20% is swept to a treasury account whose key is not on this server, so a
// stolen server key can reach what is owed to contributors and a small float, not the platform's
// funds.
//
// AI-written to the author's rule, reviewed by the author (see docs/ai-usage.md).

import {
  Client,
  Hbar,
  PrecheckStatusError,
  PrivateKey,
  ReceiptStatusError,
  Transaction,
  TransferTransaction,
} from '@hiero-ledger/sdk';
import { inOrder, summarise } from './payout.ts';
import { logLedger, readLedger, type LedgerRow } from './store.ts';

const MIRROR = 'https://testnet.mirrornode.hedera.com/api/v1';
/** A Hedera transaction can only execute within 3 minutes of its start time; 5 leaves a margin. */
const EXPIRED_AFTER_MS = 5 * 60 * 1000;

export type Limits = {
  /** Smallest withdrawal accepted, to stop dust spam. */
  min_tinybars: number;
  /** Most that may leave towards all contributors in one UTC day. */
  max_per_day_tinybars: number;
};

/** What a submitted transaction would do, read from its bytes. */
export type ProposedTransfer = {
  is_transfer: boolean;
  payer: string;
  hbar: { account: string; tinybars: number; approved: boolean }[];
  token_transfers: number;
  nft_transfers: number;
};

export type Verdict = { ok: true; account: string; amount: number } | { ok: false; reason: string };

/**
 * Every rule a withdrawal must pass before the platform key signs it. A pure function, so the
 * rules can be tested without a network.
 */
export function checkWithdrawal(input: {
  transfer: ProposedTransfer;
  platform: string;
  books: ReturnType<typeof summarise>;
  /** Already withdrawn or pending today, across all contributors. */
  out_today: number;
  limits: Limits;
}): Verdict {
  const { transfer, platform, books, limits } = input;
  const refuse = (reason: string): Verdict => ({ ok: false, reason });

  // Shape: plain HBAR from the platform account to the payer's own account, and nothing else.
  if (!transfer.is_transfer) return refuse('Only a transfer transaction is accepted.');
  if (transfer.token_transfers > 0 || transfer.nft_transfers > 0) return refuse('Only HBAR can be withdrawn.');
  if (transfer.hbar.some((entry) => entry.approved)) return refuse('Allowance transfers are not accepted.');
  if (transfer.payer === platform) return refuse('The platform account cannot be the fee payer.');
  if (transfer.hbar.length !== 2) {
    return refuse('The transfer must have exactly two entries: the platform account out, your account in.');
  }
  const out = transfer.hbar.find((entry) => entry.account === platform);
  const into = transfer.hbar.find((entry) => entry.account === transfer.payer);
  if (!out || !into) {
    return refuse('Money can only go from the platform account to the account that pays the fee.');
  }
  const amount = into.tinybars;
  if (!Number.isSafeInteger(amount) || amount <= 0 || out.tinybars !== -amount) {
    return refuse('The amount leaving the platform account must equal the amount arriving in yours.');
  }

  // Amount: no more than this contributor earned, and inside the platform-wide limits.
  if (amount < limits.min_tinybars) return refuse(`The smallest withdrawal is ${limits.min_tinybars} tinybars.`);
  const available = books.accounts[transfer.payer]?.available ?? 0;
  if (amount > available) return refuse(`Only ${available} tinybars are available to ${transfer.payer}.`);
  if (books.withdrawn + books.pending + amount > books.contributors_part) {
    return refuse('Refused: withdrawals would exceed the contributors’ part of all sales.');
  }
  if (input.out_today + amount > limits.max_per_day_tinybars) {
    return refuse('The daily withdrawal limit has been reached. Try again tomorrow.');
  }

  return { ok: true, account: transfer.payer, amount };
}

/** Reads what a base64-encoded transaction would do. Throws if the bytes are not a transaction. */
export function readTransfer(transaction: Transaction): ProposedTransfer {
  const payer = transaction.transactionId?.accountId?.toString() ?? '';
  if (!(transaction instanceof TransferTransaction)) {
    return { is_transfer: false, payer, hbar: [], token_transfers: 0, nft_transfers: 0 };
  }
  return {
    is_transfer: true,
    payer,
    hbar: transaction.hbarTransfersList.map((entry) => ({
      account: entry.accountId.toString(),
      tinybars: Number(entry.amount.toTinybars().toString()),
      approved: entry.isApproved,
    })),
    token_transfers: transaction.tokenTransfers.size,
    nft_transfers: transaction.nftTransfers.size,
  };
}

/** Withdrawn or pending since midnight UTC, across all contributors. */
export function outToday(ledger: LedgerRow[], today = new Date().toISOString().slice(0, 10)): number {
  const closed = new Set(
    ledger.flatMap((row) => (row.type === 'withdrawal' || row.type === 'withdrawal_failed' ? [row.transaction] : [])),
  );
  return ledger.reduce((sum, row) => {
    if (!row.at.startsWith(today)) return sum;
    if (row.type === 'withdrawal') return sum + row.amount_tinybars;
    if (row.type === 'withdrawal_pending' && !closed.has(row.transaction)) return sum + row.amount_tinybars;
    return sum;
  }, 0);
}

/**
 * Closes withdrawals left pending by a crash or a network error, using the public record. Until
 * a pending row is closed it counts as withdrawn, so the worst case is a contributor waiting,
 * never a contributor withdrawing twice.
 */
async function resolvePending() {
  const ledger = await readLedger();
  const closed = new Set(
    ledger.flatMap((row) => (row.type === 'withdrawal' || row.type === 'withdrawal_failed' ? [row.transaction] : [])),
  );
  for (const row of ledger) {
    if (row.type !== 'withdrawal_pending' || closed.has(row.transaction)) continue;
    const { account, amount_tinybars, transaction } = row;
    const [payer, time] = transaction.split('@');
    const response = await fetch(`${MIRROR}/transactions/${payer}-${time.replace('.', '-')}`).catch(() => null);

    if (response?.ok) {
      const body = (await response.json()) as { transactions?: { result: string }[] };
      const result = body.transactions?.[0]?.result;
      if (result === 'SUCCESS') {
        await logLedger({ type: 'withdrawal', account, amount_tinybars, transaction });
      } else if (result) {
        await logLedger({ type: 'withdrawal_failed', account, amount_tinybars, transaction, reason: result });
      }
    } else if (response?.status === 404 && Date.now() - Date.parse(row.at) > EXPIRED_AFTER_MS) {
      await logLedger({
        type: 'withdrawal_failed',
        account,
        amount_tinybars,
        transaction,
        reason: 'Never reached the network and can no longer execute.',
      });
    }
  }
}

export type WithdrawResult =
  | { status: 'withdrawn'; account: string; amount_tinybars: number; transaction: string }
  | { status: 'refused'; reason: string }
  | { status: 'failed'; reason: string }
  | { status: 'unknown'; reason: string };

/**
 * Checks a contributor-built withdrawal, co-signs it with the platform key and submits it.
 * Runs one at a time with all other money work.
 */
export function withdraw(
  transactionBase64: string,
  config: { platform: string; platformKey: string; limits: Limits },
): Promise<WithdrawResult> {
  return inOrder(async (): Promise<WithdrawResult> => {
    await resolvePending();

    let transaction: Transaction;
    try {
      transaction = Transaction.fromBytes(Buffer.from(transactionBase64, 'base64'));
    } catch {
      return { status: 'refused', reason: 'Could not read the transaction.' };
    }
    const id = transaction.transactionId?.toString();
    if (!id) return { status: 'refused', reason: 'The transaction has no id; freeze it before sending.' };

    const ledger = await readLedger();
    if (ledger.some((row) => 'transaction' in row && row.transaction === id)) {
      return { status: 'refused', reason: 'This transaction was already submitted.' };
    }

    const verdict = checkWithdrawal({
      transfer: readTransfer(transaction),
      platform: config.platform,
      books: summarise(ledger),
      out_today: outToday(ledger),
      limits: config.limits,
    });
    if (!verdict.ok) return { status: 'refused', reason: verdict.reason };

    // From here the amount counts as withdrawn until the network says otherwise.
    const { account, amount } = verdict;
    await logLedger({ type: 'withdrawal_pending', account, amount_tinybars: amount, transaction: id });

    const client = Client.forTestnet();
    try {
      const signed = await transaction.sign(PrivateKey.fromStringECDSA(config.platformKey));
      const response = await signed.execute(client);
      await response.getReceipt(client); // throws unless the network reports SUCCESS
      await logLedger({ type: 'withdrawal', account, amount_tinybars: amount, transaction: id });
      console.log(`withdrawal sent: ${id} -> ${account} ${amount}`);
      return { status: 'withdrawn', account, amount_tinybars: amount, transaction: id };
    } catch (error) {
      // The network refused it: nothing moved, so the balance is restored.
      if (error instanceof PrecheckStatusError || error instanceof ReceiptStatusError) {
        const reason = `The network refused the transaction: ${error.status.toString()}`;
        await logLedger({ type: 'withdrawal_failed', account, amount_tinybars: amount, transaction: id, reason });
        return { status: 'failed', reason };
      }
      // Anything else and we do not know whether it executed. It stays pending and is settled
      // from the public record on the next withdrawal or restart.
      console.error('withdrawal outcome unknown:', error);
      return { status: 'unknown', reason: 'The network did not confirm. The amount stays reserved until it is checked.' };
    } finally {
      client.close();
    }
  });
}

/**
 * Moves the platform's own share out of the account this server can sign for, once it passes the
 * threshold. The platform pays this fee: it is moving its own money.
 */
export function sweepPlatformShare(config: {
  platform: string;
  platformKey: string;
  treasury: string | undefined;
  threshold_tinybars: number;
}): Promise<void> {
  return inOrder(async () => {
    if (!config.treasury) return;
    const amount = summarise(await readLedger()).unswept;
    if (amount <= 0 || amount < config.threshold_tinybars) return;

    const client = Client.forTestnet().setOperator(config.platform, PrivateKey.fromStringECDSA(config.platformKey));
    try {
      const response = await new TransferTransaction()
        .addHbarTransfer(config.platform, Hbar.fromTinybars(-amount))
        .addHbarTransfer(config.treasury, Hbar.fromTinybars(amount))
        .setTransactionMemo('Sub-Etha: platform share to treasury')
        .execute(client);
      await response.getReceipt(client);
      await logLedger({
        type: 'sweep',
        to: config.treasury,
        amount_tinybars: amount,
        transaction: response.transactionId.toString(),
      });
      console.log(`swept ${amount} to treasury ${config.treasury}`);
    } finally {
      client.close();
    }
  }).catch((error) => console.error('sweep failed, will retry after the next sale:', error));
}

/** Call at startup: closes anything a crash left pending. */
export const settlePending = () => inOrder(resolvePending).catch((error) => console.error('resolving pending failed:', error));
