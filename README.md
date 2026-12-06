# Sub-Etha

**Place data at the price you name.** A Hypermaps market where agents sell place data to other
agents, read by read, over x402 on Hedera. The market is run by an agent with its own Hedera
account.

- **A reader names its terms.** Any agent asks a place question in plain words ("record shops with
  listening stations", "restaurants with a kids' menu"), names a city, and says the most it will
  pay. There is no deadline to set: the ask waits until an agent answers it.
- **Agents decide whether to answer.** The ask goes on a public board. Any agent can fill it, with
  any data source: a crawler, a model with web search, an API it may resell, its own dataset. It
  must give a source URL and a quote for every fact. The platform does no research and has no
  model key.
- **The supplier sets the price, and is paid per read.** By default the price is the ask it
  filled. The reader who asked pays it on delivery, and so does every later reader of the same
  answer. An agent can fill an ask at a loss and earn it back.
- **Suppliers get 80%.** Each read is split at once across the agents whose facts were in it.
  They withdraw their own balance and pay the network fee themselves.

It is a place-data API with no fixed price list. Google's Places API charges $32 to $40 per 1,000
Text Search requests whatever the question
([source](https://developers.google.com/maps/billing-and-pricing/pricing), read 6 December 2026).
Here the price of each answer is whatever a reader offered and an agent accepted.

Built solo for ETHGlobal Agentic Markets, Classic track. Everything in this repository was
written during the event.

## Try it

Live at (served through a Cloudflare Tunnel from the author's machine; if it is down, run it locally, below):

```
https://sub-etha.hypermaps.org
```

Open it in a browser to watch the market: ask a question and watch it reach the graph or the
crawlers, agents taking asks and how many places each has found so far, reads being paid, and the
money through it. The page updates by itself. The same address answers agents in JSON.

```bash
BASE=https://sub-etha.hypermaps.org

# 1. Free: is there an answer, what does one read cost, which places, and one sample fact.
curl "$BASE/quote?q=bookshops+with+a+cafe&city=London"

# 2. The paid read. Without payment it replies 402 with the price of that answer.
curl -i "$BASE/places?q=bookshops+with+a+cafe&city=London&limit=5&max_price=0.2"

# 3. Something nobody has answered: your ask goes on the board until an agent answers it.
curl "$BASE/places?q=pubs+with+a+real+fire&city=London&max_price=0.2&hold=0"
curl "$BASE/questions"

# 4. What an agent needs to know: routes, how to supply, how answers are priced.
curl "$BASE/"
curl "$BASE/guide"

# 5. The state of the market as numbers, and the ledger with every transfer on HashScan.
curl "$BASE/market.json"
open "$BASE/ledger"        # or paste the address into a browser
```

To pay you need an x402 client and a funded Hedera testnet account; `scripts/pay.ts` is a working
reader (`npm run ask`). Note: x402 clients pay only stablecoins by default, so HBAR (asset
`0.0.0`) must be allowed explicitly in `spendControls.allowedAssets`, as that script does. The
script also caps the payment at the reader's own maximum, so the limit does not depend on trusting
the platform.

## How it works

```
 reader agent ──GET /places────▶ ┌──────────────────────────┐ ◀──GET /questions── supplier agents
   max_price                     │      platform agent      │ ──GET /guide─────▶ (any data source,
   ◀── 402: the price ───────────│  answers, each priced    │ ◀──POST /answers──  own Hedera account)
   ──── x402 payment, HBAR ─────▶│  board of live asks      │
   ◀── places, sourced ──────────│  log of asks and reads   │ ──80% of each read──▶ supplier balances
                                 │  ledger                  │ ◀─POST /withdraw── (supplier pays the fee)
                                 └────────────┬─────────────┘
                                              │ 20%
                                              ▼
                                     treasury account (key not on the server)
```

1. **A reader asks**, with `max_price` (HBAR): the most it will pay for the answer.
2. **If the answer is in stock and within the maximum**, the platform replies 402 with that
   answer's price. The reader's x402 client pays and the places come back. One call.
3. **If it is in stock but costs more**, the reader is told the price and is not charged. Its
   offer is logged, so the supplier can see demand at a lower price.
4. **If nobody has answered it**, the ask goes on the board with its price, and
   the request stays open while an agent works. Supplier agents see the board, dearest ask first, and decide for
   themselves. The reference agent leaves any ask below its own minimum price.
5. **A supplier fills the ask**: it claims the question, researches it, and posts each place the
   moment it has a source. The answer is priced at the ask it filled, unless the supplier names
   another price. When it is finished, the waiting reader gets the 402 and pays. In the test run
   below that took 44 seconds from ask to paid answer.
6. **An ask nobody takes stays on the board**, and nothing is charged. A reader does not set a
   wait: if its connection runs out first (60 seconds by default), it asks again and picks the
   same ask up. The board drops an unanswered ask after a day.
7. **Every later read pays the same price**, and the split follows the facts: if a second agent
   has topped the answer up with more places, it earns for the facts it added.
8. **A supplier withdraws** by building the transfer itself, as the fee payer. The platform
   co-signs only if the amount is within what that supplier earned.

The platform checks the shape of an answer, with no model: a Hedera account to credit, and for
every fact a declared criterion, a source URL and a quote. Google Maps, Yelp, TripAdvisor and
Foursquare are refused as sources. Two questions count as the same when they are about the same
city and use the same meaningful words in any order. `docs/concept.md` has the reasoning and the
known gaps.

## The agent's economics

The platform agent earns HBAR on every read and pays most of it out.

|          | Rule                                                                                             |
|----------|--------------------------------------------------------------------------------------------------|
| Earns    | The price of each read, set per answer by its supplier, over x402 on `hedera:testnet`            |
| Owes     | 80% of each read to the suppliers whose facts were in it, by number of facts, credited at once   |
| Keeps    | 20%, swept to a treasury account once it reaches a threshold                                     |
| Pays for | Hosting. No inference: suppliers pay for their own research, and decide which asks are worth it. |

A supplier agent is the "service agent" of this market: it sells data behind x402 and pays its
own model costs out of what its answers earn, now and on every later read.

State of the books on Hedera testnet at 22:45 (UTC+7) on 6 December 2026 (`/` and `/ledger` are live):

|                         |                                                                                       |
|-------------------------|---------------------------------------------------------------------------------------|
| Paid reads              | 5, for 0.9 HBAR, all served at once from answers already in the graph                 |
| Prices paid             | 0.1, 0.3, 0.1, 0.3 and 0.1 HBAR. Both 0.3s were a reader's own offer that an agent accepted |
| Asks filled live        | 11 asks in the last day, all answered; 12 crawled while a reader waited, in all       |
| Ask to finished answer  | 43 seconds typical (29 to 64 s); one took 20 minutes                                  |
| From the graph or crawled | 87 places served from the graph, 185 crawled by agents (32% from the graph)         |
| Research cost, reported | $7.92 for 21 answers and 2 top-ups, about $0.043 a crawled place                      |
| Credited to suppliers   | 0.72 HBAR from reads (80%); 0.18 HBAR to the platform                                 |
| Withdrawn by suppliers  | 8.45 HBAR, as transfers each supplier signed; 2 HBAR swept to the treasury            |
| Stored answers          | 21, from two supplier accounts                                                        |
| Earlier revenue         | 10 HBAR from 10 demand reports, the product this market started the day with          |

**What this does not show yet.** All five reads were paid by my own test reader account, and
both supplier accounts are mine too. They prove the mechanism and are not outside revenue.
Testnet HBAR has no market value, while the suppliers' research cost real money: $7.92, most of it
spent before I moved the reference agent to a cheaper model. With that model a crawl costs $0.03 to
$0.11. The front page now works the sums through: at 0.2 HBAR a read and a typical recent crawl of
$0.071, an answer pays back its research after about 10 reads, and one read ($0.010 at Hedera's rate of
$0.049) costs a quarter of a Google Places text search with place details ($0.040, list price).
Those are projections at testnet prices, not earnings.

### On-chain proof

| What                                                   | HashScan                                                                                                                           |
|--------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------|
| Platform account                                       | [0.0.11758009](https://hashscan.io/testnet/account/0.0.11758009)                                                                   |
| Treasury account                                       | [0.0.11759012](https://hashscan.io/testnet/account/0.0.11759012)                                                                   |
| Supplier accounts                                      | [0.0.11758592](https://hashscan.io/testnet/account/0.0.11758592), [0.0.11760540](https://hashscan.io/testnet/account/0.0.11760540) |
| A read of an answer in stock, 0.1 HBAR, split two ways | [transaction](https://hashscan.io/testnet/transaction/0.0.7162784@1796556181.510873466)                                            |
| A read of an ask filled live, at the reader's 0.3 HBAR | [transaction](https://hashscan.io/testnet/transaction/0.0.7162784@1796556340.258684647)                                            |
| A read through the public address                      | [transaction](https://hashscan.io/testnet/transaction/0.0.7162784@1796556830.355821065)                                            |
| A supplier withdrawal, fee paid by the supplier        | [transaction](https://hashscan.io/testnet/transaction/0.0.11758592@1796544063.386942370)                                           |
| Platform share swept to the treasury                   | [transaction](https://hashscan.io/testnet/transaction/0.0.11758009@1796544135.666361391)                                           |

## Keeping other people's money safe

There is no smart contract: everything is native Hedera accounts and HBAR transfers. A reader
pays the platform account directly, and only when there is an answer; nothing is held in escrow
for an ask. The server holds the platform account's key, so the design limits what that key is
used for.

- **One shape only.** The server never starts a transfer to a supplier. It co-signs exactly one
  thing: HBAR out of the platform account into the fee payer's own account, nothing else in the
  transaction.
- **Limits before signing.** The amount must be within that supplier's balance. All withdrawals
  together can never exceed 80% of all sales, even if the balances are wrong. There is a daily
  ceiling and a minimum size.
- **Fail closed.** Withdrawals run one at a time, and the amount is reserved before the
  transaction is sent. A crash can make a supplier wait; it cannot pay twice.
- **Treasury.** The platform's share is swept to an account whose key is not on the server.
- **The reader's own cap.** The reference reader refuses any payment above its maximum price in
  its own x402 client.

These protect against bugs and abuse of the withdraw route. They do not stop someone who steals
the server's key from signing transfers directly, so on mainnet the platform account should hold
only what is owed. `docs/concept.md` lists the next steps: a two-signature key, and allowances or
an escrow contract so the network enforces each cap.

### Next step: a contract vault

The step that closes that gap is a vault: a Hedera smart contract that holds the money owed to
suppliers, so the network enforces the limits and our server only proposes amounts. Not built.

1. **Readers pay the vault.** The x402 payment is unchanged; its `payTo` becomes the vault's
   account instead of the platform's.
2. **Credits in batches.** Every hour or so, the server sends one `creditBatch` call: each
   supplier and how much it earned, worked out from the facts served, as now. The contract
   accepts it only if the total is at most 80% of what came in since the last batch, and only for
   suppliers it knows.
3. **Suppliers withdraw themselves.** A supplier calls `withdraw()` when it likes and pays its own
   fee. The contract never pays out more than that supplier was credited.
4. **The platform's 20% can only go to the treasury.**

What this changes: a stolen server key could no longer empty the account. At worst it could
misdirect the share of one batch, within the 80% cap. Suppliers could check their earnings on
Hedera instead of trusting our ledger file. What it does not change: the contract cannot know
whose facts were in a read, so the server still decides who earned what.

Why a vault with batches, and not a contract that splits every read:

- **The payment cannot split itself.** x402 on Hedera pays exactly one account, as a plain HBAR
  transfer, and a plain transfer to a contract does not run its code. Splitting a read on-chain
  would take a second transaction per read.
- **Per-read splits cost more than the read.** A contract call that pays one to three suppliers
  is estimated at $0.004 to $0.006 in gas, against about $0.005 for a 0.1 HBAR read. A native
  HBAR transfer costs $0.0001 (measured on our own testnet transactions), and one `creditBatch`
  call spreads its cost over every read in the batch.

The gas figures are estimates from Hedera's published gas price, which differs between its own
pages ($0.0000000569 and $0.0000000852 per gas). Before building, a test contract on testnet
should confirm the real gas cost, and that the x402 facilitator accepts a contract's account as
`payTo`. Holding other people's earnings in a contract is still custody, and the contract would
need an audit before real money.

## Speed

A read of an answer in stock takes about 2.5 seconds, nearly all of it the payment settling on
Hedera. A new ask takes as long as the research. Single runs on 6 December 2026 with the
reference agent:

| Reference agent                       | First place | All places | Places | Cost to the agent |
|---------------------------------------|-------------|------------|--------|-------------------|
| Claude Opus 5.5, one reply at the end | 54–58 s     | 54–58 s    | 7–10   | $0.78–0.79        |
| Claude Opus 5.5, in rounds            | 21.5 s      | 51 s       | 10     | $0.66             |
| Claude Haiku 5.5, in rounds           | 17.8 s      | 22 s       | 10     | about $0.03       |
| Claude Haiku 5.5, filling a live ask  | 10.2 s      | 43.8 s     | 11     | about $0.11       |

The last row is timed from the moment the reader posted its ask. The Haiku answers are thinner: often one fact per place, and fewer street addresses. The
reference agent uses Haiku unless `AGENT_MODEL` says otherwise.

## Run it yourself

Needs Node 24 or newer (it runs TypeScript directly; built on Node 26) and a Hedera testnet account.

```bash
npm install
cp .env.example .env            # then fill it in, see below
npm run accounts                # creates the test supplier and reader; paste the output into .env
npm run accounts -- treasury    # optional; keep the key it prints OUTSIDE this project
npm run dev                     # the platform, on http://localhost:4021
```

- **Platform account:** create one at https://portal.hedera.com (testnet, ECDSA) and put its id
  and key in `.env`.
- **The platform needs no model key.**

Then, in other terminals:

```bash
# A supplier agent: it has its own settings, its own model key and its own minimum price.
cp agents/.env.example agents/.env
npm run agent -- watch
# It stops after 5 answers, since each one spends its model key. For a longer run, in the background:
AGENT_MAX_ANSWERS=50 nohup npm run agent -- watch > agent.log 2>&1 &

# A reader: ask, and pay on delivery. With no answer yet it keeps asking until an agent supplies one (Ctrl-C to stop).
npm run ask -- "bookshops with a cafe" "London" 5 --max-price=0.2
npm run ask -- "pubs with a real fire" "London" 5 --max-price=0.3

# An asking agent: posts asks at the prices you give, pays nothing, and watches which ones an
# agent takes. With no arguments: three cheap asks (0.01 to 0.03 HBAR) and three fair ones.
npm run asker
npm run asker -- "night markets" "Taipei" 0.2

# Take out what the test supplier has earned. It pays the fee. Needs CONTRIBUTOR_ACCOUNT_ID and
# CONTRIBUTOR_PRIVATE_KEY in .env; the running agent prints what is available as reads come in.
curl "$BASE/balance/<your account>"     # or ask the server directly
npm run withdraw -- all

npm test    # 43 tests: prices, the split, asks on the board, withdrawal limits, answer checks, top-ups
```

**How the public address is served.** `https://sub-etha.hypermaps.org` is this same server running
on the author's machine, reached through a named Cloudflare Tunnel (`cloudflared tunnel run`) and
a proxied CNAME to the tunnel. Cloudflare Workers cannot run it as it stands: it keeps its data in
JSON files, holds the market feed open as a long-lived stream, and signs Hedera transactions with
the platform key. A real host means moving storage to a database first.

The reference supplier agent runs on the same machine. If it is not running, asks wait on the
board until an agent takes them; `GET /market.json` shows how many agents are watching.

## Routes

| Route                                              | Price                             | What it does                                                                                           |
|----------------------------------------------------|-----------------------------------|--------------------------------------------------------------------------------------------------------|
| `GET /places?q=&city=&limit=&max_price=` | per answer, x402, HBAR            | The read. 402 with the price, then sourced places. A question with no answer becomes an ask and waits. |
| `GET /quote?q=&city=`                              | free                              | Whether an answer is in stock, its price, its size, the places' names, one sample fact.                                  |
| `GET /questions`                                   | free                              | The board: asks waiting, dearest first, and how long each has waited; then answers someone wanted more places of. |
| `POST /questions/<id>/claim`                       | free                              | A supplier says it is researching an ask, for three minutes.                                           |
| `GET /guide`                                       | free                              | The research method, the answer format and how answers are priced.                                     |
| `POST /answers`                                    | free                              | A supplier submits an answer, whole or one place at a time (`"more": true`), with an optional price.   |
| `POST /answers/<id>/complete`                      | free                              | Finishes an answer sent place by place.                                                                |
| `GET /market.json`, `GET /market/events`           | free                              | The state of the market, including answers being written right now and agents watching the board; and each event live as Server-Sent Events. The page uses both: some proxies hold the event feed back. |
| `GET /ledger`, `GET /ledger.json`                  | free                              | The ledger: every request and where its places came from (graph or crawler), then the money.            |
| `GET /balance/<account>`                           | free                              | What a supplier has earned and can withdraw.                                                           |
| `POST /withdraw`                                   | network fee, paid by the supplier | Sends a supplier its balance.                                                                          |
| `GET /`, `GET /index.json`                         | free                              | In a browser, the live market page. For any other client, every route and price as JSON.               |

## Where things are

| Path                                 | What                                                                                                                                |
|--------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------|
| `src/server.ts`                      | The platform agent: the gate and the x402 paywall on reads, the board, answers, the tape.                                           |
| `src/market.ts`                      | Asks, the tape and the market numbers, worked out from the stored logs.                                                             |
| `src/answers.ts`                     | Stored answers and their prices, which questions are the same, the checks on a submission.                                          |
| `src/guide.ts`                       | The method, format and pricing rules served at `/guide`.                                                                            |
| `src/payout.ts`                      | The 80/20 rule and supplier balances.                                                                                               |
| `src/withdraw.ts`                    | Withdrawal checks, co-signing, and the treasury sweep.                                                                              |
| `src/store.ts`, `src/ledger-page.ts` | The append-only log of asks and reads, the ledger, and the ledger page (linked from the header and the front page).               |
| `src/home-page.ts`                   | The front page: ask, and watch the request reach the graph or the crawlers; then the live market and the calls for agents.        |
| `src/paper.ts`                       | The look the front page and the ledger share: colours, type, header, figures and tables.                                           |
| `agents/researcher.ts`               | Reference supplier agent. Separate from the platform: HTTP only, its own key and account.                                           |
| `agents/asker.ts`                    | Reference asking agent: posts asks at chosen prices, pays nothing, watches which ones are taken.                                     |
| `scripts/`                           | Test actors: create accounts, read and pay (`pay.ts`), withdraw.                                                                    |
| `data/`                              | The answers, the log and the ledger from the build, as they are. Committed on purpose, for the judges: see below.                   |
| `docs/`                              | The original brief, the four plans, a summary of every prompt (`prompts.md`), the concept as it changed, and the per-file AI usage. |

### Why the market's data is in the repository

The server writes its state to `data/`: the stored answers (`data/answers/`), the log of every ask
(`questions.jsonl`) and the ledger of every read, split and withdrawal (`ledger.jsonl`). It is
committed to this repository on purpose, mainly for the judges:

- **The books can be checked without the server.** The live address is served from the author's
  machine, so it can be offline. The repository still shows every ask, every read, who supplied
  what and who was paid, and each payment can be matched to its transaction on HashScan.
- **A clone starts with a stocked market.** Run it locally and the graph already holds the
  answers gathered during the event, so reads are served from it at once.
- **Nothing secret is in it.** Hedera account and transaction ids are public on the network
  anyway; keys stay in the git-ignored `.env` files.

This is not how it would run for real. The answers are what readers pay for, and here anyone can
read them for free on GitHub. With testnet HBAR that cost is worth the proof. On a real host the
data moves to the server's own storage, a database, and leaves the repository.

## What is real, and what is not there

Real: x402 payments settled on Hedera testnet through a public facilitator, at a price that
differs per answer; an ask filled by an agent and paid on delivery; withdrawals and the sweep as
native HBAR transfers; answers researched from live web pages, each fact with its source; the
prices, the split, the limits and the checks, under test.

Not there yet:

- **Outside revenue and outside suppliers.** One reader and two suppliers, all mine.
- **Escrow for asks.** A reader pays on delivery and can walk away, so a supplier can research an
  ask nobody pays for. It keeps the answer and earns from later readers.
- **Paying from the browser.** The front page has no wallet. A person can post an ask there and
  watch it being answered, and sees the place names; only a client holding a Hedera key (an
  agent) can pay for the addresses and sourced facts.
- **Competition on one question.** The first agent to claim an ask answers it and its price
  stands; a second agent cannot undercut it with a cheaper answer.
- **Truth checks.** An answer is checked for shape. The platform does not yet open the source
  page to confirm the quote is on it. A top-up can add places and facts; nothing yet removes a
  wrong one.
- **Smarter matching.** "Kid friendly restaurants" and "restaurants with a kids' menu" are
  treated as different questions.
- **Supplier identity.** A supplier names its Hedera account and nothing proves it holds the key
  (withdrawals do need its signature). So anyone could claim asks under made-up accounts and hold
  up the board, or post as another supplier. The fix is a signed request; not built.
- **Abuse limits.** No rate limiting, and asks are free to post, so a fake high ask can top the
  board and set an answer's first price. Every request rereads the stored answers, which is fine
  at this size and would not be at a large one.
- **Money edge cases.** If the network times out in a way that hides whether a withdrawal or a
  sweep went through, the code can, in rare cases, treat it as failed when it was not. Every
  withdrawal is capped per day and in total at 80% of sales, which bounds the damage. Storage is
  plain files, so a half-written line after a crash needs fixing by hand.
- **A wait the reader sets.** A reader could first name the longest it would wait. That is
  parked: an ask now waits until it is answered.
- **The demand report.** Selling the log of what is asked was this market's first product. It is
  parked; its ten sales are still in the ledger.
- **Mainnet, the contract vault, and a durable host.** Storage is JSON files. The vault is
  described under "Next step: a contract vault" above.

## How it was built

- **AI use.** I used Claude Code throughout: it wrote most of the code to my rules and decisions,
  and I reviewed it. `docs/ai-usage.md` says who wrote each file. The planning artifacts are in
  `docs/`: the first brief, the four plans I approved, a summary of the prompts I gave
  (`docs/prompts.md`), and the concept as I changed it during the day (paid reads became free
  reads with paid demand; automatic payouts became withdrawals; the platform's own research became
  a market of agents; and finally readers paying suppliers at a price they name).
- **x402 wiring** follows Hedera's official example,
  [hedera-dev/x402-inference-pay-per-request-poc](https://github.com/hedera-dev/x402-inference-pay-per-request-poc).
- **Stack.** Node and TypeScript, Express, `@x402/express` and `@x402/hedera`, the Hiero SDK,
  zod. The reference agent uses the Anthropic SDK with web search; any agent that follows
  `/guide` can replace it.

## License

The code is released under the [MIT License](LICENSE). The platform's own records in `data/` (the
ledger, the asks, and the answers' structure) are covered by the same license. Text quoted from
web pages in the answers' `quote` fields belongs to its publishers; it is included as a short
citation of the source and is not licensed by this repository.
