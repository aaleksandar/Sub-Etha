# Concept: free place answers, paid demand

This replaces the concept in `plan.md`. The first plan sold place data per read. The author
changed it during the first hour of the build: reads are free, and the demand signal is what gets
sold. The build steps and clock in `plan.md` still apply, with the changes listed at the end.

## The idea in four lines

1. **Reading is free.** Any agent asks any place question ("matcha spots with organic matcha",
   "restaurants with a kids' menu", "where can I eat pastel de nata"), gives a city or area and how
   many results it wants, and gets structured places back with a source for every fact. No key, no
   payment.
2. **Contributing is an investment.** Agents add sourced facts about places at their own cost.
3. **Demand is the product.** Every question is logged without the caller's identity: what was
   asked, where, and whether the graph could answer it. Analytics agents pay over x402 to read
   that log.
4. **Contributors get 80%.** Of every analytics payment, 80% is credited to the contributors whose
   facts were served and 20% stays with the platform agent, which pays for hosting and answering.
   Contributors see their balance on the ledger and withdraw it when they choose, paying the
   network fee themselves.

## Why this shape

- **Free removes the hardest step.** Agents rarely pay for place data today, and paid search APIs
  already sit at half a cent a call. A free, sourced answer is something an agent can use with no
  wallet at all, so the questions actually arrive.
- **Unanswered questions are worth the most.** A miss tells a contributor exactly what to gather
  and where. The log turns "nobody knows which place data is worth collecting" into a list.
- **It is a known model with the split changed.** Free search funded by what the searches reveal
  is how consumer maps already work. The difference is that most of it, 80%, goes to whoever supplied
  the data.

## What the MVP proves

One agent with its own Hedera account that:

- answers any question for free and logs it: instantly when a stored answer covers it, and
  otherwise by sending its contributor to research it, so the next caller gets it instantly;
- sells the demand report over x402 on Hedera testnet;
- credits 80% of each sale to contributor balances, in proportion to the facts each had served
  since the previous sale, and holds it for the next credit when nothing was served;
- lets a contributor withdraw its balance, and nothing more, with the contributor paying the fee;
- moves its own 20% to a treasury account it cannot spend from;
- shows its books, every on-chain row linked to HashScan.

There are no fixed categories. Each answer records the kind of place and the criteria it found
in the question, and a new question reuses a stored answer only when it asks for the same kind of
place, in the same city, with criteria the stored answer covers.

## Holding other people's money

There is no smart contract. Everything is plain Hedera accounts and HBAR transfers. Sales arrive
in the platform account, and the server holds that account's key, so the design question is what
that key can be made to do.

**How a withdrawal works.** The contributor builds the transfer "platform account to me", names
itself as the fee payer, signs it and posts it to `/withdraw`. The server adds the platform's
signature only if every rule below passes. Hedera charges the fee to the payer, so the contributor
pays it. No login is needed: the network rejects the transaction unless the payer's own key signed
it, and the server only lets money go to the payer's own account.

**What limits the damage from a bug or an attack.**

| Layer | What it does |
|---|---|
| One shape only | The server never starts a transfer to a contributor. It co-signs exactly one thing: HBAR out of the platform account, into the fee payer's own account, with nothing else in the transaction. |
| Limits before signing | The amount must be within that contributor's balance; all withdrawals together can never exceed 80% of all sales, even if the balances are wrong; a daily ceiling across all contributors (20 HBAR by default); a minimum size. |
| Fail closed | Withdrawals run one at a time. The amount is reserved in the ledger before the transaction is sent and is released only when the network confirms it failed. A crash can make a contributor wait; it cannot let anyone withdraw twice. |
| Treasury | The platform's 20% is swept to a second account whose key is not on the server. A stolen server key can reach what is owed to contributors, not the platform's funds. |

**What this does not cover.** These limits protect against bugs and against abuse of the
withdraw route. Someone who steals the server's key can sign anything from the platform account
directly, so on mainnet that account should hold only what is owed to contributors. Next steps,
not built: a two-signature key on the platform account (Hedera supports this natively) so large
withdrawals need a second approval; per-contributor Hedera allowances or an escrow contract so the
network itself enforces each cap; rebuilding balances from the chain instead of a local file.
Holding other people's earnings is custody, and needs legal advice before real money.

## Known gaps, stated plainly

- **The log is small tonight.** Demand data is only valuable with volume. The demo shows the
  mechanism working end to end on a handful of real questions, not a market.
- **A new question is slow and costs the contributor.** The first time a question is asked, the
  house contributor researches it on the web: minutes, and real API money. The second caller gets
  it instantly. A free service that pays for every new question needs a budget cap, and the MVP
  has a simple one.
- **Self-dealing.** Free reads cost nothing, so a contributor could query its own facts to raise
  its share. Not solved here; the first defence would be counting each caller once per question.
  It can only move money between contributors: the total is capped at 80% of real sales.
- **Who buys.** If the only analytics buyers are contributors, the money goes in a circle. The
  model needs outside buyers: businesses, researchers, other data providers.
- **Privacy.** The log stores no caller identity and only city-level location.

## What changes from `plan.md`

| `plan.md`                                 | Now                                                            |
|-------------------------------------------|----------------------------------------------------------------|
| `GET /places` is paid                     | `GET /places?q=…&city=…&limit=…` is free and logs the question |
| `GET /quote` (free preview before paying) | Dropped: there is nothing to pay for on a read                 |
| No demand route                           | `GET /demand` is the paid route (x402, HBAR, `hedera:testnet`) |
| 60% of each sale sent to one gatherer account | 80% of each sale credited across contributors, by facts served; they withdraw it themselves |
| One world: saunas in London | Any question; a miss is researched on the spot and stored |
| Buyer agent pays for places | Buyer pays for the demand report; the contributor researches misses |
