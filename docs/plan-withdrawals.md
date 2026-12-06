<!-- Planning artifact: the second plan of the build, written by Claude Code in plan mode and approved by the author before any code for it was written. Unedited. -->

# Withdraw on request, and limiting what a hack or bug can take

## Context

The agent in `~/dev/hypermaps/agentic-markets` currently sends contributors their 80% automatically
after every demand sale, and the platform pays the network fee each time. Abu wants this changed:

- Earnings stay with the platform and show on the dashboard as a balance.
- A contributor withdraws when they choose, pays the transaction fee themselves, and can never take
  more than they earned.
- If the server is hacked, or the accounting has a bug, it must not be possible to empty the wallet.

**No smart contracts are in use.** Everything is plain Hedera accounts and transfers. The server
holds one private key (`PLATFORM_PRIVATE_KEY` in `.env`), and today that key can move everything in
the platform account. That is the exposure to shrink.

Deadline is unchanged: submit by 23:00 (UTC+7). This change is budgeted at one hour, done by 16:00.

## Design

### 1. Earnings become balances (no automatic transfer)

On each sale the 80/20 rule stays exactly as it is (`splitPool` in `src/payout.ts`, split by facts
served since the previous sale, held when none). The difference is the result: a **credit** row per
contributor in the ledger instead of a Hedera transfer.

- Balance = credits − withdrawals. Shown per contributor as Earned, Withdrawn, Available.
- The three payouts already sent on testnet stay in the ledger and count as "credited and
  withdrawn", so the books still match the chain.

### 2. Withdrawal that the contributor pays for

Hedera charges the fee to whoever is named as the transaction's payer. So the contributor builds
the transaction and the platform only co-signs it:

1. The contributor's script builds a transfer "platform → me, amount X" with **itself as payer**,
   signs it, and posts it to `POST /withdraw`.
2. The server inspects it and signs only if every check passes (below), then submits it.
3. The network takes the fee from the contributor. The ledger gets a withdrawal row with the
   HashScan link.

No login is needed: the network rejects the transaction unless the payer's own key signed it, and
the server only ever lets money go to the payer's own account.

### 3. What stops a hack or a bug from taking everything

Four layers, each independent of the others:

| Layer                                                    | What it does                                                                                                                                                                                                                                                                                                          |
|----------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **The server never starts a transfer to a contributor.** | It only co-signs one exact shape: platform account out, the payer's own account in, HBAR only, nothing else in the transaction. Anything else is refused.                                                                                                                                                             |
| **Hard limits checked right before signing.**            | Amount ≤ that contributor's available balance; total withdrawn can never exceed 80% of total sales; a daily ceiling across all contributors (`MAX_WITHDRAW_PER_DAY`, default 20 ℏ); a minimum size to stop dust spam. These are separate from the accounting code, so a bug in one does not disable the other.        |
| **Fail closed.**                                         | Withdrawals run one at a time. A "pending" row is written before the transaction is sent and counts as withdrawn; it is reversed only on a confirmed failure. A crash mid-withdrawal can therefore never let someone withdraw twice.                                                                                  |
| **Keep little in the wallet the server can sign for.**   | A second, cold **treasury** account whose key is never on the server. Whenever the platform's own 20% in the hot account passes a threshold (default 5 ℏ), the server sweeps it to the treasury. A stolen server key can then reach only what is owed to contributors plus a small float, never the platform's funds. |

Written into the README as next steps, not built tonight:

- A two-signature key on the hot account (Hedera supports this natively), so a second service or a
  person must approve large withdrawals.
- An escrow contract or per-contributor Hedera allowances, so the network itself enforces each
  contributor's cap.
- Recomputing balances from the chain rather than the local ledger file, with alerts.
- Holding other people's earnings is custody; before mainnet that needs legal advice.

## Changes

| File                                                  | Change                                                                                                                                                                                                                                                                                                              |
|-------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/store.ts`                                        | New ledger rows: `credit`, `withdrawal_pending`, `withdrawal`, `withdrawal_failed`, `sweep`. Keep `payout` as a legacy row.                                                                                                                                                                                         |
| `src/payout.ts`                                       | `settleSale` writes credit rows instead of calling `sendHbar`. Add `balances()`; `checkWithdrawal()` as a pure function holding all the limits; `withdraw()` which inspects with `inspectHederaTransaction` from `@x402/hedera`, signs and submits; `sweepPlatformShare()`. Reuse the existing one-at-a-time queue. |
| `src/payout.test.ts`                                  | Tests for `checkWithdrawal`: over balance, wrong recipient, extra transfers, token transfers, over the daily ceiling, below minimum, pending counts as withdrawn.                                                                                                                                                   |
| `src/server.ts`                                       | `POST /withdraw`, `GET /balance/:account`; drop the fee wording; list both in `GET /`.                                                                                                                                                                                                                              |
| `src/ledger-page.ts`                                  | Tiles: Revenue, Owed to contributors, Withdrawn, Platform keeps, Swept to treasury. Contributors table gains Withdrawn and Available. Transactions show credits, withdrawals and sweeps. Remove the network-fee sentence.                                                                                           |
| `scripts/withdraw.ts` (new)                           | `npm run withdraw -- <amount or "all">`: reads the balance, builds and signs the transaction with `CONTRIBUTOR_PRIVATE_KEY`, posts it.                                                                                                                                                                              |
| `scripts/accounts.ts`                                 | Also create the treasury account; print its key once with a note to store it outside the project. Only `TREASURY_ACCOUNT_ID` goes in `.env`.                                                                                                                                                                        |
| `.env.example`, `docs/concept.md`, `docs/ai-usage.md` | Match the above.                                                                                                                                                                                                                                                                                                    |

**Cut line:** if the treasury sweep is not working by 16:00, it moves to the README's next steps
and the other three layers ship without it.

## Verification

All on Hedera testnet, with the existing buyer and contributor accounts:

- `npm test` passes, including the new limit tests.
- Buy a demand report: the ledger shows a sale and a credit, and **no** transfer leaves the
  platform account (checked on the mirror node).
- `npm run withdraw -- all`: succeeds; the mirror node shows the fee charged to the contributor
  account and the exact amount moved; Available drops to 0.
- A second `withdraw` straight after is refused (nothing available).
- A hand-built withdrawal for more than the balance, and one paying a different account, are both
  refused without a signature being produced.
- With a low sweep threshold set, a sale triggers a sweep to the treasury account, visible on the
  mirror node and on `/ledger`.
- `/ledger` in a browser shows balances, withdrawals and sweeps with working HashScan links.

## After this (unchanged from the earlier plan)

1. **16:00–17:00** Public URL, and one free call plus one paid call from outside this machine.
2. **17:00–21:00** Outside buyer via Discord or a colleague; fixes only, no new features.
3. **21:00–22:30** README (economic model, security notes above, what is mocked, AI usage) and the
   2–4 minute video.
4. **22:30–23:00** Submit.
