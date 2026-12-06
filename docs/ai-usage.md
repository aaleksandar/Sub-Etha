# How AI was used

ETHGlobal asks for this to be documented per file. The planning conversation with Claude (Claude
Code) produced `docs/plan.md`; the brief that started it is `docs/original-brief.md`.

| File                                                          | Who wrote it                                | Notes                                                     |
|---------------------------------------------------------------|---------------------------------------------|-----------------------------------------------------------|
| `docs/original-brief.md`                                      | Human + ChatGPT                             | The first idea, before it was cut down.                   |
| `docs/plan.md`                                                | Claude, reviewed and approved by the author | Evaluation of the brief and the build plan.               |
| `package.json`, `tsconfig.json`, `.gitignore`, `.env.example` | Claude                                      | Project scaffold.                                         |
| `scripts/pay.ts`                                              | Claude                                      | Test client, adapted from Hedera's official x402 example. |
| `docs/concept.md` | Concept by the author (dictated), written up by Claude | Current concept: free reads, paid demand, 50/50 split. |
| `src/server.ts` | Claude, reviewed by the author | The platform agent: free `/places`, question log, paid `/demand`, sale rows in the ledger. |
| `src/gather.ts` | Claude | Research step and its prompt: Claude with web search answers one question with sourced claims. |
| `src/match.ts` | Claude | Asks Claude whether a stored answer already covers a new question. |
| `scripts/gather.ts` | Claude | Command-line wrapper around `src/gather.ts`. |
| `scripts/accounts.ts` | Claude | Creates the contributor and buyer testnet accounts. |

Add a row for every new file. Use one of: **Human**, **Human, reviewed by Claude**,
**Claude, edited by human**, **Claude**.
