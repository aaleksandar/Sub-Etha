# Agentic Markets: a place-knowledge agent that earns more than it spends

> **Superseded in part.** The concept changed in the first hour of the build: reads are free and
> the demand log is what gets sold. See `concept.md` for the current concept and the list of what
> changed. The build order and clock below still apply.

## Context

Abu is accepted and staked for ETHGlobal Agentic Markets, **solo, Classic track (all code new)**.
Submissions close **Sunday 6 Dec, 12:00 EST = 00:00 on 7 Dec at UTC+7**. Planning finished about
13:00 local, so there are roughly 10 working hours, including the video and the write-up.

The ChatGPT brief ("make Hypermaps discoverable and economically attractive to agents") is six
projects. Its headline goal, agents choosing Hypermaps on their own, is the part least in our
control: agent wallets and the main x402 index cover Base and Solana, not Hedera, and published
data shows agents rarely shop for providers yet. The hackathon's best-fit prize (Hedera "Most
Profitable Agent", $7,000) asks for something narrower and more useful to Hypermaps: an agent with
its own Hedera account that earns from outsiders, pays for its own inputs, and shows its books.

**The single question this MVP answers:** can a place-knowledge agent sell an answer for more than
it paid to get it? That is the litepaper's loop (gather once, serve many times, pay the
contributor) at the smallest size that still works.

## What gets built

One Node/TypeScript service, one world (**saunas in London**), three routes, two Hedera testnet
accounts.

| Piece                                                    | What it does                                                                                                                                                                                                                        |
|----------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `GET /quote?q=…` (free)                                  | Says what the agent holds for the question: places matched, which attributes are filled, source count, age of the data, and the price. Lets a buyer decide before paying.                                                           |
| `GET /places?q=…` (paid, x402 on `hedera:testnet`, HBAR) | Returns the places with every fact carrying its source URL, a short quote and a retrieval date.                                                                                                                                     |
| Payout on each sale                                      | The seller account sends 60% of the fee to the gatherer account that supplied the claims (litepaper split: 20% compute, 60% claims, 20% verifiers; the verifier share stays unpaid and is listed as such).                          |
| `GET /ledger`                                            | Revenue and cost table for the demo period, every row linked to HashScan, with gather cost in USD shown next to it and a running profit line.                                                                                       |
| `gather` script                                          | Claude with web search collects about 25 London saunas and about 8 attributes (cold plunge, wood-fired, price, booking, opening hours and so on), each with a source. Run tonight; its API cost is the agent's measured cost basis. |
| `buyer` script                                           | A small Claude tool loop with a Hedera wallet: reads `/quote`, decides, pays, answers "a wood-fired sauna in East London with a cold plunge, open after 8pm". Also the one-file client outsiders use to pay.                        |

**Left out on purpose:** landing page, `llms.txt`, MCP wrapper, marketplaces and registries, the
Google comparison benchmark, Base as a second network, ENS, any Hyperlist or HyperNode code or
data. They are listed in the README as next steps.

**Why fresh data and fresh code.** The Classic track bans pre-existing project code and assets,
and a gather run tonight gives a real, measured cost to set against revenue.

## Who writes what

ETHGlobal allows AI as an assistant but not as the author, wants AI use documented per file, and
wants specs and prompts in the repo. So:

- **Abu writes:** the pricing and payout rule, `/quote` and `/places` handlers, the ledger logic,
  the README's economic model, and records the video in his own voice.
- **Claude guides and reviews:** explains the x402 and Hedera SDK calls from the official example,
  reviews each step before commit, and writes only the marked boilerplate (ledger HTML, the gather
  prompt, the test client).
- **In the repo:** this plan as `docs/plan.md`, the gather prompt, and `docs/ai-usage.md` listing
  which files were AI-written or AI-assisted. Small commits, one per step.

## Build order (clock times at UTC+7)

Each step ends with something that can be submitted if the next one fails.

1. **13:00–13:30 Setup.**
   - New public repo.
   - Two testnet accounts (seller, gatherer) at portal.hedera.com, funded from the faucet.
   - **Post in the hackathon Discord now** asking for a team to trade paid calls with; replies take
     hours. Line up a colleague as a backup outside payer.
   - Open the submission form to see its required fields.
2. **13:30–15:30 Paid endpoint.** Follow Hedera's official example
   (`hedera-dev/x402-inference-pay-per-request-poc`): Express, `@x402/express`, `@x402/hedera`,
   `@x402/core`, Blocky402 testnet facilitator (`https://api.testnet.blocky402.com`). Charge in HBAR
   so no token association is needed. Done when a client script pays and the transfer shows on
   HashScan.
3. **15:30–17:00 Data and quote.** Run `gather` (starts in the background at 15:30), store claims
   as JSON, write `/quote`. Record the gather's API cost.
4. **17:00–18:30 Payout and ledger.** Transfer to the gatherer after each settled sale with
   `@hashgraph/sdk`; append to a JSONL ledger; render `/ledger`.
5. **18:30–19:30 Public URL and buyer.** Expose the service (cloudflared tunnel, already used on
   this machine, or a small Node host) and finish `buyer`.
6. **19:30–21:00 Outside revenue.** Get at least one payment from a wallet that is not Abu's:
   a trade partner's agent first, a colleague second. **No new features after 19:30.**
7. **21:00–22:30 README and video.** Setup, architecture, economic model, what is mocked, AI
   usage, HashScan links. Video 2–4 minutes, 720p, spoken, not sped up.
8. **22:30–23:00 Submit.** One hour of slack before the deadline.

**If time is left after step 6, in this order:** publish the ledger to an HCS topic (Hedera
bonus); pay the gatherer over x402 on a miss so a gap is filled live; switch to mainnet with a few
real HBAR (Hedera bonus).

## Risks

- **Outside revenue is the one requirement not in our control.** Without it the project still
  qualifies for the finalist pool but not the Hedera prize. The README must say plainly who paid.
- **The payout goes to a second account Abu controls.** The rule restricts revenue, not costs, but
  the README states this. Buying an input from a trade partner's service would replace it.
- **Package details are unverified.** The `@x402/hedera` API and Blocky402 behaviour come from
  docs, not from a run here. Step 2 starts by reading the example repo; if it is not working by
  16:00, fall back to the x402.org testnet facilitator, then to USDC.

## Verification

- `curl /quote?q=…` returns counts, filled attributes and a price with no payment.
- `curl /places?q=…` returns HTTP 402 with a `hedera:testnet` payment option.
- `node buyer.mjs "…"` pays, gets sourced places, and prints an answer; the payment and the payout
  both appear on HashScan under the seller account.
- `/ledger` totals match the seller account's transfers on the Hedera mirror node.
- A payment from a wallet that is not Abu's appears in the ledger.
- From a second machine or phone network, the public URL answers.
