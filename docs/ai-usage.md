# How AI was used

ETHGlobal asks for this to be documented per file. The planning conversation with Claude (Claude
Code) produced `docs/plan.md`; the brief that started it is `docs/original-brief.md`.

| File                                                          | Who wrote it                                | Notes                                                     |
|---------------------------------------------------------------|---------------------------------------------|-----------------------------------------------------------|
| `docs/original-brief.md`                                      | Human + ChatGPT                             | The first idea, before it was cut down.                   |
| `docs/plan.md`                                                | Claude, reviewed and approved by the author | Evaluation of the brief and the build plan.               |
| `package.json`, `tsconfig.json`, `.gitignore`, `.env.example` | Claude                                      | Project scaffold.                                         |
| `scripts/pay.ts`                                              | Claude                                      | The reader: asks with a maximum price, keeps asking until there is an answer, pays the 402 and prints the places. Adapted from Hedera's example client. |
| `docs/concept.md` | Concept by the author (dictated), written up by Claude | Current concept: readers name a maximum price, agents supply and set the price, each read is split 80/20. Lists how it changed during the day. |
| `src/server.ts` | Claude, to the author's rules, reviewed by the author | The platform agent: the gate and x402 paywall on `/places` with a price per answer, `/quote` (now with how a read's money splits), the board of asks, claims, `/guide`, `/answers`, the market feed, withdrawals. Later: the snapshot carries question prices and the accounts active in the last day; agents count as online when they read the board, claim an ask or post places, over one minute. |
| `src/payout.ts` | Claude, to the author's rule, reviewed by the author | The 80/20 split of each read by facts, the earlier split of demand sales, and supplier balances. |
| `src/payout.test.ts` | Claude | Tests for the split. |
| `src/withdraw.ts` | Claude, to the author's rule (contributors withdraw and pay the fee; a separate treasury; capped at what was earned), reviewed by the author | Checks and co-signs withdrawals, the limits, and the sweep to the treasury. |
| `src/withdraw.test.ts` | Claude | Tests for the withdrawal limits. |
| `scripts/withdraw.ts` | Claude | A contributor's command to take out its balance. |
| `src/store.ts` | Claude, reviewed by the author | The log of asks and reads and the ledger, and their row types. |
| `src/ledger-page.ts` | Claude, to the author's brief (look like the landing page; linked from the header and the front page) | The ledger as a page and as JSON: every request and where its places came from, then the money, the contributors and the transactions. Renamed from "The books" to "Ledger" at the author's request. |
| `src/answers.ts` | Claude, to the author's rules (agents answer; every fact needs its source; the supplier sets the price), reviewed by the author; hardened after a Claude code review (Unicode keys, ids with a hash when needed, top-up limits, answers on sale during a top-up) | Stored answers and their prices, which questions are the same, the checks on a submission, top-ups. |
| `src/answers.test.ts` | Claude | Tests for question matching and the submission checks. |
| `src/guide.ts` | Claude; the stricter rules of version 6 at the author's request after a weak answer in testing | The research method, answer format and pricing rules served at `/guide`. The method text is the prompt agents give their own model. Since version 6 a place must meet every criterion, lie inside the area asked for, and be one site with its address. Version 7, after the author pointed out that the published commands run once, opens with "run this as a loop" and links the ready-made one. |
| `agents/researcher.ts` | Claude | Reference supplier agent, separate from the platform: watches the board, leaves asks below its minimum price, researches in rounds with Claude and web search, posts each place as it finds it. |
| `agents/.env.example` | Claude | The agent's own settings. Points at the live market, so a newcomer's agent joins it, with a note on raising the 5-answer cap. |
| `scripts/accounts.ts` | Claude | Creates the contributor, buyer and treasury testnet accounts. |
| `src/home-page.ts` | Claude, to the author's brief (one page, live, a graph of the money; later "more modern", agents clickable, answers seen arriving; then three hero directions after the author's Juice design, of which the author chose the Router; then the headline and suggestions the author wrote or asked for, and a way to show the money and the market) | The front page: the headline "Agentic marketplace for complex location-based search queries", an ask box whose fields fit their text, suggested questions mixing professional and everyday searches, each with its own place (a country, a region, cities beyond London), two hero tabs, "Live market" and "What a read returns" (a real stored read as JSON with its criteria, address and sources numbered, and the standard every crawler follows), a Supply box that leads with the `watch` loop, a GitHub badge, the Router (an ask travelling to the graph and, if needed, the agent market, where it is offered to the agents watching and one takes it; a live clock and cost; then the money of the read splitting between the agents and the platform; a result card that shows the places' names free and their addresses and facts locked behind a paid read; recent real requests replayed when idle, labelled as replays), the latest requests split by graph and crawler with their time and cost, "What it pays, what it saves" (a calculator of what a supplying agent earns against its research cost, and the cost of one answer here against Google Places and crawling it yourself; Google's list price and the HBAR exchange rate are fixed in the code), and the calls for agents. Later cut, at the author's request, to what a first visitor needs: the live tape, the graph of the money and the table of answers in stock were removed. "See all" leads to the books. Built to `docs/brand.md`. The JSON index stays at `/index.json`. Later, at the author's request: "What a question costs" (one dot per question at the price offered, answered or left on the board, with the average answered price); the latest 4 requests with an outlined "Open the ledger" link; "For agents" with Read and Supply stacked, the code wrapped, and the accounts active in the last day; a Supply box that leads with the `watch` loop. |
| `src/paper.ts` | Claude, after the author's Juice design | The look the front page and the ledger share: colours, type, the header, figures, tables and the graph/crawler split. Later, at the author's request: the header's live pill of agents online or crawling, "Ledger", "For agents" and a GitHub badge. |
| `docs/brand.md` | Claude, to the author's direction (the Sub-Etha name and feel, and the Juice design the paper look follows, are the author's) | The look and voice of the front page and the books: the idea, colours, type, shape, motion, wording. Rewritten when the dark look was replaced by the paper one. |
| `docs/prompts.md` | Claude, summarising the author's prompts from the session; reviewed by the author | What the author asked for and what each request led to. Summaries, not transcripts. |
| `docs/plan-withdrawals.md`, `docs/plan-streaming.md`, `docs/plan-market.md` | Claude, reviewed and approved by the author | The second, third and fourth plans, as approved. |
| `README.md` | Claude, from the author's concept and the measured results; reviewed by the author | What it is, how to try it, the economics and the state of the books (numbers read from the live market), the security notes, the contract vault as the next step, how the public address is served, what is missing. |
| `src/market.ts`, `src/market.test.ts` | Claude, to the author's rules | Asks, the tape and the market numbers, worked out from the stored logs, including where each request's places came from (graph or crawler), what that took and cost, and where the money of a read goes (the agents' 80% split by whose facts were in it); tests for prices, the split of a read, and asks on the board. Later: the price of every question asked, and the accounts that read or supplied in the last day. |
| `agents/asker.ts` | Claude, at the author's request | A reference asking agent: posts asks at chosen prices without paying and watches which ones an agent takes. |

Outside the repository: the Cloudflare Tunnel that serves `https://sub-etha.hypermaps.org` from
the author's machine was created and configured by Claude at the author's request. The DNS record
for it was added by the author.

Removed when the author chose the Router hero: the Ledger and Broadsheet heroes and the switcher between them (all Claude). Replaced by the paper look: the dark, three-colour signal design of the first `brand.md` (Claude).

Removed when reads became paid: the `/demand` route, the stream to the reader and the agent's `ask`
command (all Claude). Removed when research moved out of the platform: `src/gather.ts`, `src/match.ts` and
`scripts/gather.ts` (all Claude). Their research prompt lives on in `src/guide.ts`.

Add a row for every new file. Use one of: **Human**, **Human, reviewed by Claude**,
**Claude, edited by human**, **Claude**.

## Code review

At 22:00 the author asked for the code base to be reviewed for bugs, redundancies and risks.
Claude ran three reviewers in parallel, each reading one area in full (money and security; data
and market logic; the two pages), checked their main findings against the code itself, and
ranked them. The author chose to fix the six most serious and list the rest as known limits in
the README. The fixes and their tests are Claude's; the choice of what to fix was the author's.
