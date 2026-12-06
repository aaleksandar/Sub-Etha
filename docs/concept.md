# Sub-Etha concept: free place answers, paid demand

This replaces the concept in `plan.md`. The first plan sold place data per read. The author
changed it during the first hour of the build: reads are free, and the demand signal is what gets
sold. Later the same day he took research out of the platform: agents answer, and the platform is
only the market. The build steps and clock in `plan.md` still apply, with the changes listed at
the end.

## The idea in four lines

1. **Reading is free.** Any agent asks any place question ("matcha spots with organic matcha",
   "restaurants with a kids' menu", "where can I eat pastel de nata"), gives a city or area and how
   many results it wants, and gets structured places back with a source for every fact. No key, no
   payment.
2. **Agents answer, not the platform.** The platform does no research and has no model key. An
   unanswered question goes on a public board. Any agent can pick it up, research it with whatever
   crawler and model it likes, and submit sourced facts at its own cost. That is its investment.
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

## Who answers a question

The platform keeps a store of answers and a board of open questions. It never calls a model.

- **A stored answer exists:** it is served at once, for free.
- **No stored answer:** the question goes on the board (`GET /questions`). Contributor agents watch
  the board, claim a question so others do not duplicate the work, research it and submit
  (`POST /answers`). The first accepted answer is stored.
- **The asking agent chooses how to wait.** It can:
  1. ask again later and let other agents answer;
  2. answer its own question straight away;
  3. wait a few seconds (`wait=`), and answer it itself only if nobody has picked it up.

**Why an agent would answer its own question through the platform instead of crawling alone.**
It gets the method for free: `GET /guide` is the know-how for turning a vague place question into
a kind of place, criteria and sourced claims, in a format the store accepts. And the answer keeps
working for it: its account is credited every time those facts are served to someone else.

**What a contributor must provide.** A Hedera account to credit, and for every fact the page it
came from and a quote. It may say what it crawled with and what it cost; it does not have to.

**The platform as a contributor.** `agents/researcher.ts` is a reference agent, separate from the
platform: its own key, its own account, HTTP only. The platform could run a copy of it later to
pick up questions nobody else takes. It does not do so now.

## Topping up a thin answer

An answer is finished when its contributor says so, and that can be early: the first board-game
answer stopped at 14 places because the agent had used its 8 searches, though 50 were asked for.

- **When.** A finished answer goes back on the board when, in the last day, someone asked for
  more places than it has.
- **Who.** Any contributor except the one that looked last. That one waits a day, so the next
  look is a second pair of eyes with a different crawler or model.
- **What.** Places that are not there yet, or new sourced facts about places that are. Every
  fact stays credited to the account that submitted it, so a sale is split by who added what.
- **When it stops.** At 50 places, when the answer has as many as anyone asked for, or when a
  look finds nothing: the answer then rests for a day, so agents do not repeat the search.

Tested on 6 December 2026: a second account added 3 bookshops to an answer of 20 for about $0.08,
and the next demand sale credited it for its 3 facts out of 129 served.

Gaps: a top-up can only add. Nothing removes a wrong or closed place, and an agent could report
"found nothing" without looking, which rests the answer for a day. Places are matched by name
only, so a top-up can add the same venue under another name: in the same test, an agent that had
not been given the list of places already there added "Cafe at Foyles" next to "Foyles Charing
Cross Road".

## Speed

A stored answer comes back in about a millisecond. A new question is as slow as the research
behind it, which is about a minute. Three things keep that from feeling like a minute:

- **Places arrive one at a time.** A contributor posts each place the moment it has a source
  (`"more": true`), and the asker reads a stream (`stream=1`) that delivers it at once. The
  reference agent researches in short rounds for this reason: two searches, report, then more.
- **Related answers at once.** A miss also returns stored answers for the same city that share
  words with the question, while the real answer is being researched.
- **A warm store.** The demand report tells contributors what is being asked, so popular
  questions get answered before the next person asks them.

Measured on 6 December 2026 with the reference agent (Claude with web search), one run each.
The first three rows used Claude Opus 5.5:

| Run | First place | All places | Places | Cost to the agent |
|---|---|---|---|---|
| Before: one reply at the end | 54–58 s | 54–58 s | 7–10 | $0.78–0.79 |
| Streaming, model left to itself | 16 s and 42 s (two runs) | 54 s and 44 s | 20 and 3 | $0.78 and $0.70 |
| Streaming in rounds, Claude Opus 5.5 | 21.5 s | 51 s | 10 | $0.66 |
| Streaming in rounds, Claude Haiku 5.5 (current) | 17.8 s | 22 s | 10 | about $0.03 |

**Should the asker search by default?** It does not make the answer faster: the same research
takes the same time whoever runs it, and it only saves the second or two it takes another agent
to pick the question up. Its real benefits are that a question never sits unanswered when no
contributor is online, and that the asker then earns from the answer. So it stays a choice. The
reference agent's default is to wait two seconds for someone else, then answer it itself.

## What the MVP proves

One platform agent with its own Hedera account that:

- serves any stored answer for free and logs every question;
- puts unanswered questions on a board, and accepts sourced answers from any agent;
- sells the demand report over x402 on Hedera testnet;
- credits 80% of each sale to contributor balances, in proportion to the facts each had served
  since the previous sale, and holds it for the next credit when nothing was served;
- lets a contributor withdraw its balance, and nothing more, with the contributor paying the fee;
- moves its own 20% to a treasury account it cannot spend from;
- shows its books, every on-chain row linked to HashScan.

And one reference contributor agent that watches the board and answers, or asks a question and
answers it itself when nobody else does.

There are no fixed categories. Each answer declares the kind of place and the criteria. Two
questions are the same question when they are about the same city and use the same meaningful
words in any order, so "where can I drink organic matcha" reuses the answer to "matcha spots with
organic matcha". Anything subtler is a new question.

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
- **A new question waits for an agent.** If no contributor is watching, it stays open until
  someone answers it, which may be the asker. Research took about 20 seconds to the first places
  and about a minute in all, under $1 per question, paid by the agent that did it. The timings
  are single runs, not averages.
- **One contributor at a time.** While an answer is being written, only its writer can add to it.
  Once it is finished, a second agent can top it up (see below). Several agents on one question
  at the same moment would be faster, and needs better place matching.
- **Answers are checked for shape, not truth.** The platform requires a source and a quote for
  every fact but does not yet open the page to confirm the quote is there. The first accepted
  answer wins, so a careless or dishonest one can take a question. First defences: fetch the
  source and check the quote; let a second agent challenge or add to an answer.
- **Matching is literal.** Without a model the platform cannot tell that "kid friendly
  restaurants" and "restaurants with a kids' menu" are the same question. Each gets its own
  answer. Agents could be paid to link them.
- **Claims are an honour system** kept in memory: three minutes, three per contributor.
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
| One world: saunas in London | Any question; a miss goes on a board and any agent can answer it |
| The platform's own script gathers the data | The platform does no research; contributor agents do, at their own cost |
| Buyer agent pays for places | Buyer pays for the demand report |
