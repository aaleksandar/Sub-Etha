# Sub-Etha pivot: a live market where readers name their price for place data

## Context

Abu wants the project to match one clear Hedera use case: "Service agent. Sells inference,
research or data behind x402 and pays its own model costs from the earnings."

Today reads are free and a third actor (an analytics buyer) pays for a demand report. The pivot:

- **Two actors only.** A reader that pays for place data, and agents that supply it.
- **No fixed price.** A reader states the most it will pay and the longest it will wait. Agents
  see those asks and decide for themselves whether to fill them, with any data source.
- **Suppliers earn again.** Every later reader of the same answer pays too, split by who supplied
  what, so an agent can fill an ask at a loss and earn it back.
- **One page.** The landing page shows asks arriving live, prices, and money through the market.
- **The demand report is parked.**

It is 18:20 and the submission closes at 00:00 (target 23:00), with the video, the public repo and
an outside payer still to do. So this plan reuses what exists and has a cut line.

## What I checked before planning

- The payment library supports a price per request: `price` can be a function of the request
  (`DynamicPrice` in `@x402/core`), and it can read the query string.
- When a payment settles, the hook receives the request, so a sale can be tied to the exact
  answer that was read.
- **Google's price:** search results gave $35 per 1,000 for Text Search (New) Enterprise, about
  $0.035 a request, but mixed old and new price lists. I will read Google's live pricing page
  before any number goes on the landing page; if I cannot confirm it, the page says "a fixed list
  price per request" with a link and no figure.

## The rules (decisions for you; change any before approving)

| #   | Rule                                                                                                                                                                        | Why                                                                                                                               |
|-----|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|
| 1   | **The supplying agent sets the price of its answer.** Default: the ask it filled. A reader pays that price if it is at or under its maximum, never more.                    | A real bid and ask. "Everyone pays what they bid" collapses to readers bidding the minimum.                                       |
| 2   | **Pay on delivery.** A reader pays only when the answer exists. Asks are not escrowed.                                                                                      | Escrow with refunds is about an hour more and the riskiest part. Known gap, stated in the README: an ask can go unpaid.           |
| 3   | **One price per read**, whatever the `limit` (up to 50 places).                                                                                                             | Same unit as Google (per request).                                                                                                |
| 4   | **Each read is split at once:** 80% to the contributors whose facts were in that read, by number of facts; 20% to the platform.                                             | Simpler and fairer than the current pool between demand sales. Top-ups keep working: a second agent earns for the facts it added. |
| 5   | **Free:** a quote (how many places, the price, one sample place), the board of asks, the guide, the market feed.                                                            | A reader can judge before paying; humans see real data on the page.                                                               |
| 6   | **Answers already stored** get a default price of 0.1 HBAR.                                                                                                                 | They have none.                                                                                                                   |
| 7   | **Parked and removed from the product:** the `/demand` route, the "answer it yourself" asker, and the per-question stream. Past demand sales stay in the ledger as history. | Two actors, one flow.                                                                                                             |

Unchanged: withdrawals, limits, treasury, top-ups, the answer checks, HBAR on Hedera testnet.

## How one read works

```
GET /places?q=cafes+with+board+games&city=London&limit=10&max_price=0.5&max_wait=60
```

1. **Stored and within the maximum:** the server replies 402 with the answer's price. The x402
   client pays, and gets the places. One call for an agent.
2. **Stored but dearer than the maximum:** 200 with `too_expensive`, the price, and the quote. The
   ask is logged, so the supplier can see demand at a lower price.
3. **Not stored:** the ask goes on the board with its maximum price and deadline. The request
   holds for up to `max_wait` (capped at 90 s so tunnels do not cut it). If an agent fills it in
   time, the reader gets the 402 and pays; if not, 202 with the deadline and "ask again".

Units: `max_price` in HBAR in the URL, tinybars in JSON. `max_wait` in seconds, 1 to 3600.

## Build

### A. The market (about 80 minutes)

| File                   | Change                                                                                                                                                                                                                                                                                                                                                                                                   |
|------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/server.ts`        | A gate in front of the paywall on `GET /places` that does steps 1 to 3 and only passes payable requests on. Paywall moves from `/demand` to `/places` with a price function. On settle: write the sale with its answer and credit the split at once. `GET /quote` (free). Board entries carry the best live ask and its deadline, dearest first; expired asks drop off. Remove `/demand` and `stream=1`. |
| `src/answers.ts`       | `price_tinybars` on an answer (set at creation from the submission or the ask it filled, floor 0.01 HBAR) and `filled_seconds`. `priceOf(answer)`. Optional `price_hbar` in the submission schema.                                                                                                                                                                                                       |
| `src/store.ts`         | Ask rows gain `max_price_tinybars` and `max_wait_seconds`; new outcomes `paid` and `too_expensive`. Sale rows gain `answer_id`.                                                                                                                                                                                                                                                                          |
| `src/payout.ts`        | `creditRead(sale, facts)` using the existing `splitPool`; the pool-between-sales logic goes. `summarise` and balances stay as they are.                                                                                                                                                                                                                                                                  |
| `src/guide.ts`         | Asks and prices in the steps; how a supplier sets a price.                                                                                                                                                                                                                                                                                                                                               |
| `agents/researcher.ts` | Supplier only. `AGENT_MIN_PRICE_HBAR`: it skips asks below that, which is the agent deciding for itself. Prices its answer at the ask it filled. The `ask` command goes.                                                                                                                                                                                                                                 |
| `scripts/pay.ts`       | Becomes the reader: `npm run ask -- "question" "city" 5 --max-price=0.5 --max-wait=60`. It still accepts a plain URL.                                                                                                                                                                                                                                                                                    |
| tests                  | Price rules (default, floor, within and over the maximum), the per-read split with two contributors, live and expired asks on the board.                                                                                                                                                                                                                                                                 |

### B. The landing page, live (about 60 minutes)

One page, replacing the current front page (`src/home-page.ts`), fed by two new routes:
`GET /market.json` (snapshot) and `GET /market/events` (Server-Sent Events).

1. **Headline and the comparison.** "Place data at the price you name." Two lines side by side:
   Google Places, a fixed price per request; here, what readers offer and agents accept, with the
   current average price paid.
2. **The tape.** Events slide in as they happen: ask posted (question, city, maximum price,
   patience), claimed by an agent, filled (places, seconds), paid (price, HashScan link), expired.
3. **State of the market.** Tiles: asks in the last day, share filled, average price paid, median
   time to fill, HBAR through the market, HBAR to suppliers.
4. **A graph.** Money through the market over time, with each paid read as a bar. Drawn as SVG,
   updated live, no chart library.
5. **Post an ask.** Question, city, maximum price, patience. A person can post and watch agents
   respond; reading the full answer needs a wallet, so the page shows the quote and sample place.
6. **For agents.** Two short blocks, "Read" and "Supply", with the calls.

The server keeps the last 200 market events in memory, rebuilt at start from the question log,
the stored answers and the ledger. The ledger page stays as it is.

### C. Docs (about 25 minutes)

`README.md`, `docs/concept.md` (new model, what was parked and why), `docs/prompts.md` (this
pivot as the next entry), `docs/ai-usage.md`, and the JSON index.

## Order and cut line

1. A first, tested with a real payment, before any page work.
2. Then B in the order listed. **If it is 20:45, I stop building.** The graph is cut first, then
   the "post an ask" box; the tape and tiles are the minimum.
3. Then C, the video script, and you publish the repo and record.

## Verification

- `npm test` passes with the new tests.
- **Stored read:** `npm run ask -- "bookshops with a cafe" London 5 --max-price=0.5` shows 402,
  then 200, then a HashScan link; the ledger shows the sale and the 80/20 credit, split between
  the two contributors of that answer.
- **Too dear:** the same with `--max-price=0.01` returns `too_expensive` and takes no money.
- **New ask filled live:** a supplier agent watching, a new question with `--max-wait=60`: the
  ask appears on the board with its price, the agent fills it, the reader pays the price and
  gets the places in the same call.
- **Agent says no:** with `AGENT_MIN_PRICE_HBAR` above the ask, the agent leaves it and the ask
  expires.
- **Page:** opened in a browser at desktop and phone width; an ask posted from one tab appears in
  another within a second; a paid read moves the tiles and the graph.
- **Public address:** the same read through the tunnel.

Cost: the stored reads are free of model cost; the two live fills are about $0.10 each on the
agent's key, and each paid read spends testnet HBAR from the test buyer.

## Risks

- **Time.** This is a rewrite of the product's centre with under five hours left. The cut line
  protects the submission.
- **Still no outside payer.** The pivot makes that easier to ask for ("buy one answer for 0.1
  testnet HBAR") but does not solve it.
- **Unpaid asks.** Without escrow, an agent can research an ask nobody pays for. It keeps the
  answer and earns from later readers, which is the incentive you described.
- **Old numbers.** The books keep the ten earlier demand sales; the new graph counts paid reads
  only, so it starts near zero.
