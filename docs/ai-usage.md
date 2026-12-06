# How AI was used

ETHGlobal asks for this to be documented per file. The planning conversation with Claude (Claude
Code) produced `docs/plan.md`; the brief that started it is `docs/original-brief.md`.

| File                                                          | Who wrote it                                | Notes                                                     |
|---------------------------------------------------------------|---------------------------------------------|-----------------------------------------------------------|
| `docs/original-brief.md`                                      | Human + ChatGPT                             | The first idea, before it was cut down.                   |
| `docs/plan.md`                                                | Claude, reviewed and approved by the author | Evaluation of the brief and the build plan.               |
| `package.json`, `tsconfig.json`, `.gitignore`, `.env.example` | Claude                                      | Project scaffold.                                         |
| `scripts/pay.ts`                                              | Claude                                      | Test client, adapted from Hedera's official x402 example. |
| `docs/concept.md` | Concept by the author (dictated), written up by Claude | Current concept: free reads, paid demand, 80/20 split, withdrawals. |
| `src/server.ts` | Claude, reviewed by the author | The platform agent: free `/places`, question log, paid `/demand`, `/balance`, `/withdraw`, sale rows in the ledger. |
| `src/payout.ts` | Claude, to the author's rule, reviewed by the author | The 80/20 split, the hold rule, and contributor balances. |
| `src/payout.test.ts` | Claude | Tests for the split. |
| `src/withdraw.ts` | Claude, to the author's rule (contributors withdraw and pay the fee; a separate treasury; capped at what was earned), reviewed by the author | Checks and co-signs withdrawals, the limits, and the sweep to the treasury. |
| `src/withdraw.test.ts` | Claude | Tests for the withdrawal limits. |
| `scripts/withdraw.ts` | Claude | A contributor's command to take out its balance. |
| `src/store.ts` | Claude, reviewed by the author | Question log and ledger files, and their row types. |
| `src/ledger-page.ts` | Claude | The books as a page and as JSON. |
| `src/gather.ts` | Claude | Research step and its prompt: Claude with web search answers one question with sourced claims. |
| `src/match.ts` | Claude | Asks Claude whether a stored answer already covers a new question. |
| `scripts/gather.ts` | Claude | Command-line wrapper around `src/gather.ts`. |
| `scripts/accounts.ts` | Claude | Creates the contributor, buyer and treasury testnet accounts. |

Add a row for every new file. Use one of: **Human**, **Human, reviewed by Claude**,
**Claude, edited by human**, **Claude**.
