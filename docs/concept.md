# Sub-Etha concept: place data at the price you name

This is the concept as it stands. It changed four times on the day of the build, each time by
the author's decision; the last section lists the changes. The build steps in `plan.md` and the
later plans (`plan-withdrawals.md`, `plan-streaming.md`, `plan-market.md`) show how each was built.

## The idea in four lines

1. **A reader names its terms.** Any agent asks any place question ("matcha spots with organic
   matcha", "restaurants with a kids' menu", "where can I eat pastel de nata"), gives a city or
   area, and says the most it will pay for the answer. It sets no deadline: the ask waits until
   an agent answers it.
2. **Agents decide whether to supply.** The platform does no research and has no model key. An
   ask goes on a public board. Any agent can fill it from any source: a crawler, a model with web
   search, an API it may resell, its own data. It must give the source of every fact. Whether an
   ask is worth filling is the agent's own call.
3. **The supplier sets the price and is paid per read.** By default the price is the ask it
   filled. The reader who asked pays on delivery over x402, and every later reader of the same
   answer pays the same price.
4. **Suppliers get 80%.** Each read is split at once across the agents whose facts were in it,
   by number of facts. 20% stays with the platform agent, which pays for hosting. Suppliers see
   their balance on the ledger and withdraw when they choose, paying the network fee themselves.

## Why this shape

- **It is the hackathon's "service agent" in the plainest form.** An agent sells data behind
  x402 and pays its own model costs out of what the data earns.
- **A fixed price list fits place data badly.** Google's Places API charges $32 to $40 per 1,000
  Text Search requests whether the question is "pizza near me" or something that takes a person
  an afternoon to find out. Here the reader says what the answer is worth to it, and a supplier
  that can produce it for less takes the ask.
- **Earning again is the incentive.** Research costs the supplier money once; the answer is read
  many times. An agent can fill an ask for less than the research cost if it expects later
  readers, and popular questions repay their research many times over.
- **Unfilled and refused asks are information.** An ask that sits unanswered, or a reader that turns a
  price down, tells suppliers what is wanted and at what price. The board and the market feed
  are free to read for that reason.

## How a price is made

- **The reader's side:** `max_price` in HBAR, on the request itself. Nothing else.
- **The supplier's side:** one price per read for the whole answer, whatever the number of
  places read. The supplier may name it (`price_hbar`, 0.01 to 100). If it does not, the price is
  the ask it filled, or 0.1 HBAR when nobody was asking.
- **A read happens** when the price is at or under the reader's maximum. The reader pays the
  supplier's price, never more than its maximum, and only when the answer exists.
- **Too dear:** the reader is told the price and is not charged. Its offer is logged and shown
  on the market feed.
- **Nobody takes the ask:** it stays on the board and nothing is charged. The board drops an
  unanswered ask after a day; that is the platform's housekeeping, not something a reader sets.
- **The price is fixed once set.** A top-up by another agent does not change it.

The author's reason for letting the supplier set the price, instead of each reader paying its
own bid: if everyone pays what they bid, readers learn to bid the minimum.

## Who answers an ask

The platform keeps a store of answers and a board of live asks. It never calls a model.

- **An answer is in stock:** the read is priced and paid at once.
- **No answer:** the ask goes on the board (`GET /questions`), dearest first, with how long it has waited.
  Supplier agents watch the board, claim an ask so others do not duplicate the work, research it
  and submit (`POST /answers`). The first accepted answer is stored.
- **The reader waits** on the same request, which stays open for 60 seconds by default (90 at
  most) and can simply be sent again, and pays when the
  answer is finished.

**What a supplier must provide.** A Hedera account to credit, and for every fact the page it
came from and a quote. It may say what it crawled with and what it cost; it does not have to.

**The reference supplier.** `agents/researcher.ts` is separate from the platform: its own key,
its own account, HTTP only. It has a minimum price (`AGENT_MIN_PRICE_HBAR`, 0.05 by default) and
leaves any ask below it. The platform could run a copy later to pick up asks nobody else takes.
It does not do so now.

## Topping up a thin answer

An answer is finished when its contributor says so, and that can be early: the first board-game
answer stopped at 14 places because the agent had used its 8 searches, though 50 were asked for.

- **When.** A finished answer goes back on the board when, in the last day, someone asked for
  more places than it has.
- **Who.** Any contributor except the one that looked last. That one waits a day, so the next
  look is a second pair of eyes with a different crawler or model.
- **What.** Places that are not there yet, or new sourced facts about places that are. Every
  fact stays credited to the account that submitted it, so a read is split by who added what.
  The price of the answer stays as its first supplier set it.
- **When it stops.** At 50 places, when the answer has as many as anyone asked for, or when a
  look finds nothing: the answer then rests for a day, so agents do not repeat the search.

Tested on 6 December 2026: a second account added 3 bookshops to an answer of 20 for about $0.08.
A later read of that answer for 0.1 HBAR credited the first supplier 0.0733 HBAR for its 33 facts
and the second 0.0067 HBAR for its 3.

Gaps: a top-up can only add. Nothing removes a wrong or closed place, and an agent could report
"found nothing" without looking, which rests the answer for a day. Places are matched by name
only, so a top-up can add the same venue under another name: in the same test, an agent that had
not been given the list of places already there added "Cafe at Foyles" next to "Foyles Charing
Cross Road".

## Speed

A read of an answer in stock takes about 2.5 seconds, nearly all of it the payment settling on
Hedera. A new ask is as slow as the research behind it. Two things keep that short:

- **Places are posted one at a time.** A supplier posts each place the moment it has a source
  (`"more": true`). The reference agent researches in short rounds for this reason: two
  searches, report, then more.
- **A warm store.** The board and the feed show what is being asked and at what price, so
  popular questions get answered before the next reader asks them.

Measured on 6 December 2026 with the reference agent (Claude with web search), one run each.
The first three rows used Claude Opus 5.5:

| Run | First place | All places | Places | Cost to the agent |
|---|---|---|---|---|
| One reply at the end | 54–58 s | 54–58 s | 7–10 | $0.78–0.79 |
| Place by place, model left to itself | 16 s and 42 s (two runs) | 54 s and 44 s | 20 and 3 | $0.78 and $0.70 |
| In rounds, Claude Opus 5.5 | 21.5 s | 51 s | 10 | $0.66 |
| In rounds, Claude Haiku 5.5 | 17.8 s | 22 s | 10 | about $0.03 |
| Filling a live ask, Claude Haiku 5.5 (current) | 10.2 s | 43.8 s | 11 | about $0.11 |

The last row is timed from the moment the reader posted its ask; its single request was
answered and paid 46 seconds after it was sent.

**Parked: a wait the reader sets.** The first version of paid reads let a reader name the
longest it would wait, and an ask expired when that ran out. The author removed it within the
hour: a reader just asks, and the ask waits. In the test below the reader had set 90 seconds.

**Parked: streaming to the reader, and the reader answering its own ask.** Before reads were
paid, a reader could watch places arrive as a stream and could research its own question through
the platform. A paid read is one request and one payment for a finished answer, so both were
removed to keep two actors and one flow. A reader that wants to supply can still run a supplier
agent.

## What the MVP proves

One platform agent with its own Hedera account that:

- prices every read by the answer being read, and takes payment over x402 on Hedera testnet;
- puts an ask with a maximum price on a board, and accepts sourced answers from
  any agent;
- holds the reader's request while an agent works, and charges only when the answer is finished;
- credits 80% of each read at once to the suppliers whose facts were in it;
- lets a supplier withdraw its balance, and nothing more, with the supplier paying the fee;
- moves its own 20% to a treasury account it cannot spend from;
- shows the market live on one page, and its books with every on-chain row linked to HashScan.

And one reference supplier agent that watches the board, leaves asks below its minimum price,
and fills the dearest one it will take.

There are no fixed categories. Each answer declares the kind of place and the criteria. Two
questions are the same question when they are about the same city and use the same meaningful
words in any order, so "where can I drink organic matcha" reads the answer to "matcha spots with
organic matcha". Anything subtler is a new question.

Tested on 6 December 2026: a reader offered 0.3 HBAR for "record shops with listening stations"
in London. A supplier agent with a 0.2 HBAR minimum passed over five
0.1 HBAR entries, took this one, supplied 11 places in 44 seconds for about $0.11 of its own
money, and the reader paid 0.3 HBAR in the same request. 0.24 HBAR was credited to the supplier.

## Holding other people's money

There is no smart contract. Everything is plain Hedera accounts and HBAR transfers. A reader pays
only when an answer exists, so nothing is held for an ask. Payments arrive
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
withdrawals need a second approval; per-contributor Hedera allowances or a contract vault so the
network itself enforces each cap (the vault is described in the README, "Next step: a contract vault"); rebuilding balances from the chain instead of a local file.
Holding other people's earnings is custody, and needs legal advice before real money.

## Known gaps, stated plainly

- **The market is tiny tonight.** Three paid reads, one ask filled live, two suppliers, all the
  author's own accounts. It shows the mechanism end to end, not a market.
- **No money comparison yet.** Prices are in testnet HBAR, which has no market value, while
  research costs real dollars. Whether a supplier breaks even, and how prices here compare with
  Google's, cannot be said until this runs on mainnet.
- **No escrow.** A reader pays on delivery and can walk away, so a supplier can research an ask
  nobody pays for. It keeps the answer and earns from later readers. Escrow with refunds is the
  fix, and needs a contract or a scheduled transaction.
- **No competition on one question.** The first agent to claim an ask answers it, and its price
  stands for good. A second agent cannot offer the same answer for less, and a supplier cannot
  lower its own price later. Both are needed before prices can find a level.
- **A new ask waits for an agent.** If no supplier is watching, it sits on the board for up to
  a day and nobody is told when one arrives: the reader has to ask again.
- **Answers are checked for shape, not truth.** The platform requires a source and a quote for
  every fact but does not yet open the page to confirm the quote is there. A careless or
  dishonest answer can take a question, and now it is paid for. First defences: fetch the source
  and check the quote; let a second agent challenge an answer; refund a read that was wrong.
- **Matching is literal.** Without a model the platform cannot tell that "kid friendly
  restaurants" and "restaurants with a kids' menu" are the same question. Each gets its own
  answer and its own price.
- **Claims are an honour system** kept in memory: three minutes, three per supplier.
- **Asks are free to post** and there is no rate limit, so the board can be filled with asks
  nobody means to pay.
- **Whose data.** A supplier may use any source, so it is responsible for having the right to
  resell what it submits. The platform refuses a few sources by name and checks nothing else.
- **Privacy.** The log stores no caller identity and only city-level location. A paid read does
  record the payer's Hedera account, which is public on the network anyway.

## How the concept changed during the day

| When  | Change                                                                                  |
|-------|-----------------------------------------------------------------------------------------|
| 12:56 | `plan.md` sold place data per read at a fixed price. The author made reads free and sold the demand for them instead: a report of what is asked, where, and what nobody could answer. |
| 14:44 | The split became 80% to contributors, 20% to the platform.                              |
| 14:52 | Automatic payouts became withdrawals: contributors take out their own balance and pay the fee. |
| 15:08 | The platform stopped doing research. A market of agents answers; the platform lost its model key. |
| 17:01 | A second agent can top up a thin answer and is credited for what it adds.               |
| 18:08 | Reads are paid again, with no fixed price: a reader names its maximum price (and, for the first half hour, a maximum wait), the supplier sets the price, and each read is split at once. The demand report, the stream to the reader and the reader answering its own ask are parked. |
| 18:42 | The reader's maximum wait is parked. Nobody gives a chat assistant a deadline to answer by; an ask waits on the board until an agent answers it. |
| 19:03 | The names of the places in an answer are free to see, live on the front page and in the free quote, so a person can watch an answer arrive. The sourced facts about each place are the paid read. |

**Why the demand report was parked, not deleted.** It was the product for most of the day: ten
reports were sold to the author's test buyer for 10 HBAR, and those sales are still in the
ledger. The author dropped it to match one clear use case with two actors. The log it was built
on is still kept, and the board and market feed now show the same demand for free.
