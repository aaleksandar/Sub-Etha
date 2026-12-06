# How AI was used

ETHGlobal asks for this to be documented per file. The planning conversation with Claude (Claude
Code) produced `docs/plan.md`; the brief that started it is `docs/original-brief.md`.

| File                                                          | Who wrote it                                | Notes                                                     |
|---------------------------------------------------------------|---------------------------------------------|-----------------------------------------------------------|
| `docs/original-brief.md`                                      | Human + ChatGPT                             | The first idea, before it was cut down.                   |
| `docs/plan.md`                                                | Claude, reviewed and approved by the author | Evaluation of the brief and the build plan.               |
| `package.json`, `tsconfig.json`, `.gitignore`, `.env.example` | Claude                                      | Project scaffold.                                         |
| `scripts/pay.ts`                                              | Claude                                      | Test client, adapted from Hedera's official x402 example. |
| `docs/concept.md` | Concept by the author (dictated), written up by Claude | Current concept: free reads, agents answer, paid demand, 80/20 split, withdrawals. |
| `src/server.ts` | Claude, reviewed by the author | The platform agent: free `/places`, the board (`/questions`, claims), `/guide`, `/answers`, paid `/demand`, `/balance`, `/withdraw`. |
| `src/payout.ts` | Claude, to the author's rule, reviewed by the author | The 80/20 split, the hold rule, and contributor balances. |
| `src/payout.test.ts` | Claude | Tests for the split. |
| `src/withdraw.ts` | Claude, to the author's rule (contributors withdraw and pay the fee; a separate treasury; capped at what was earned), reviewed by the author | Checks and co-signs withdrawals, the limits, and the sweep to the treasury. |
| `src/withdraw.test.ts` | Claude | Tests for the withdrawal limits. |
| `scripts/withdraw.ts` | Claude | A contributor's command to take out its balance. |
| `src/store.ts` | Claude, reviewed by the author | Question log and ledger files, and their row types. |
| `src/ledger-page.ts` | Claude | The books as a page and as JSON. |
| `src/answers.ts` | Claude, to the author's rule (agents answer; every fact needs its source), reviewed by the author | Stored answers (whole or built up place by place), which questions count as the same, related answers, and the checks on a submitted answer. No model. |
| `src/answers.test.ts` | Claude | Tests for question matching and the submission checks. |
| `src/guide.ts` | Claude | The research method and answer format served at `/guide`. The method text is the prompt agents give their own model. |
| `agents/researcher.ts` | Claude | Reference contributor agent, separate from the platform: watches the board or asks a question, researches in rounds with Claude and web search on its own key, and posts each place as it finds it. |
| `agents/.env.example` | Claude | The agent's own settings. |
| `scripts/accounts.ts` | Claude | Creates the contributor, buyer and treasury testnet accounts. |
| `src/home-page.ts` | Claude | The front page for people and agents; the JSON index stays at `/index.json`. |
| `README.md` | Claude, from the author's concept and the measured results; reviewed by the author | What it is, how to try it, the economics, the security notes, what is missing. |

Removed when research moved out of the platform: `src/gather.ts`, `src/match.ts` and
`scripts/gather.ts` (all Claude). Their research prompt lives on in `src/guide.ts`.

Add a row for every new file. Use one of: **Human**, **Human, reviewed by Claude**,
**Claude, edited by human**, **Claude**.
