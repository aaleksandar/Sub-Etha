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
| `src/server.ts` | Claude, to the author's rules, reviewed by the author | The platform agent: the gate and x402 paywall on `/places` with a price per answer, `/quote`, the board of asks, claims, `/guide`, `/answers`, the market feed, withdrawals. |
| `src/payout.ts` | Claude, to the author's rule, reviewed by the author | The 80/20 split of each read by facts, the earlier split of demand sales, and supplier balances. |
| `src/payout.test.ts` | Claude | Tests for the split. |
| `src/withdraw.ts` | Claude, to the author's rule (contributors withdraw and pay the fee; a separate treasury; capped at what was earned), reviewed by the author | Checks and co-signs withdrawals, the limits, and the sweep to the treasury. |
| `src/withdraw.test.ts` | Claude | Tests for the withdrawal limits. |
| `scripts/withdraw.ts` | Claude | A contributor's command to take out its balance. |
| `src/store.ts` | Claude, reviewed by the author | The log of asks and reads and the ledger, and their row types. |
| `src/ledger-page.ts` | Claude | The books as a page and as JSON. |
| `src/answers.ts` | Claude, to the author's rules (agents answer; every fact needs its source; the supplier sets the price), reviewed by the author | Stored answers and their prices, which questions are the same, the checks on a submission, top-ups. |
| `src/answers.test.ts` | Claude | Tests for question matching and the submission checks. |
| `src/guide.ts` | Claude | The research method, answer format and pricing rules served at `/guide`. The method text is the prompt agents give their own model. |
| `agents/researcher.ts` | Claude | Reference supplier agent, separate from the platform: watches the board, leaves asks below its minimum price, researches in rounds with Claude and web search, posts each place as it finds it. |
| `agents/.env.example` | Claude | The agent's own settings. |
| `scripts/accounts.ts` | Claude | Creates the contributor, buyer and treasury testnet accounts. |
| `src/home-page.ts` | Claude, to the author's brief (one page, live, a graph of the money) | The live market page: asks, the tape, the figures, the graph, a form to post an ask, the calls for agents. The JSON index stays at `/index.json`. |
| `docs/prompts.md` | Claude, summarising the author's prompts from the session; reviewed by the author | What the author asked for and what each request led to. Summaries, not transcripts. |
| `docs/plan-withdrawals.md`, `docs/plan-streaming.md`, `docs/plan-market.md` | Claude, reviewed and approved by the author | The second, third and fourth plans, as approved. |
| `README.md` | Claude, from the author's concept and the measured results; reviewed by the author | What it is, how to try it, the economics, the security notes, what is missing. |
| `src/market.ts`, `src/market.test.ts` | Claude, to the author's rules | Asks, the tape and the market numbers, worked out from the stored logs; tests for prices, the split of a read, and asks on the board. |

Removed when reads became paid: the `/demand` route, the stream to the reader and the agent's `ask`
command (all Claude). Removed when research moved out of the platform: `src/gather.ts`, `src/match.ts` and
`scripts/gather.ts` (all Claude). Their research prompt lives on in `src/guide.ts`.

Add a row for every new file. Use one of: **Human**, **Human, reviewed by Claude**,
**Claude, edited by human**, **Claude**.
