<!-- Planning artifact: the third plan of the build, written by Claude Code in plan mode and approved by the author before any code for it was written. Unedited. -->

# Make a new question feel fast: stream places as they are found

## Context

A stored answer comes back in about a millisecond. A new question took 54–58 seconds in today's
runs, and the asker saw nothing until all of it arrived. Abu asked how to stream answers as they
arrive, and whether the asker should by default do the search itself.

### Where the 55 seconds go

| Step                                                                        | Time                       | Who                       |
|-----------------------------------------------------------------------------|----------------------------|---------------------------|
| Platform: check the store, post to the board                                | about 1 ms                 | platform                  |
| An agent notices and claims the question                                    | 0.3–2 s                    | contributor agent         |
| Research: about 19 web searches, then one reply with every place at the end | 54–58 s                    | contributor agent's model |
| Delivery to the asker                                                       | up to 20 s more (it polls) | platform                  |

Almost all of the wait is the research itself, and the places only exist at the very end because
the agent's model writes one big JSON reply after it has finished searching.

### Would "the asker searches by default" make it faster?

No, not by itself. The same research takes the same minute whoever runs it. It removes only the
0.3–2 s pick-up, and it means the asker pays (about $0.80 a question today) and needs its own
model and search tool. Its real benefit is a different one: the question never sits unanswered
when no contributor is online, and the asker then earns from the answer.

So the recommendation is to keep it a choice, and make the reference agent's default
"wait 2 seconds for someone to pick it up, otherwise answer it myself". An asker with no model
still gets served by the market.

### What does make it faster, in order of effect

1. **Stream place by place (this plan).** The agent sends each place the moment it has one sourced
   fact, and the asker receives it at once. The total stays about a minute; the first place
   should arrive much sooner. My estimate is 10–20 s, to be measured; it is not proven yet.
2. **Show related stored answers at once (this plan).** On a miss, return answers already stored
   for the same city that share words with the question, in about 1 ms, while the real answer is
   being researched.
3. **A warm store (already the business model, no build).** The demand report tells contributors
   what is asked, so they answer popular questions before the next person asks. Hits are 1 ms.
4. **Several agents on one question (later).** Not tonight: it needs place de-duplication.
5. **A faster model or lower effort in the agent (agent's choice).** One setting to try while
   measuring; quality may drop.

## Design

### 1. An answer can be built up place by place

- `POST /answers` accepts `"more": true`: "this is part of an answer, more is coming". The first
  such post creates the answer as **in progress**; later posts from the same contributor append
  places; a post with `"more": false` (or without it) completes it. Whole answers in one post
  keep working exactly as now.
- Only the contributor who started an in-progress answer can add to it. If it goes quiet for
  3 minutes (the claim time), the answer is closed as it stands.
- A place posted twice (same name, ignoring case and punctuation) is merged, not duplicated.
- Every place still passes the same checks as today (`checkSubmission` in `src/answers.ts`).

### 2. The asker can read a stream

- `GET /places?...&stream=1` replies as Server-Sent Events:
  - `status`: `stored`, `open` or `claimed`, plus `related` stored answers on a miss;
  - `place`: one event per place, sent the moment it is accepted;
  - `done`: how many places, and whether the answer is complete.
- Works for stored answers too (all places at once, then `done`).
- Ends when the answer completes, when `limit` places were sent, or after 120 s. A comment line
  every 10 s keeps tunnels from closing the connection.
- Plain JSON callers are unchanged, with one addition: an in-progress answer is returned as
  `status: "partial"`, `complete: false`, so a simple client can show what exists and ask again.
- One "served" row is logged per stream when it ends, counting the places delivered, so
  contributors are credited the same way as today.

### 3. The agent emits places as it finds them

- The method in `/guide` changes its output format from one JSON block to lines:
  `PLAN {"kind": …, "criteria": […]}` first, then `PLACE {…}` as soon as a place has one sourced
  claim and before searching further, then `DONE`. It also tells the model to print its first
  place after at most a few searches.
- `agents/researcher.ts` reads the model's text as it streams (`stream.on('text', …)`, already in
  the SDK), posts each `PLACE` line with `"more": true`, prints it, and completes at `DONE`.
  If a model ignores the line format and sends the old JSON block, the agent falls back to the
  current one-shot submit.
- `ask` reads the platform's stream and prints places as they arrive. Its default becomes
  `--wait=2`, then answer it myself.

### 4. Related answers on a miss

- A small helper in `src/answers.ts` returns stored answers for the same city that share at
  least one meaningful word with the question (reusing the word logic behind `questionKey`).
- Included in the 202 reply and in the stream's `status` event as `related`: question, id, shared
  words, number of places. The asker can fetch any of them for free.

## Files

| File                                  | Change                                                                                                                                                                                    |
|---------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/answers.ts`                      | `complete` flag on answers (missing means complete); `storeAnswer` creates, appends, merges duplicate places and completes; `relatedAnswers()`; export the word helper.                   |
| `src/answers.test.ts`                 | Append by the same contributor; refusal for another; duplicate place merged; completed answer refuses more; related answers by city and shared word.                                      |
| `src/server.ts`                       | `more` on `POST /answers`; `stream=1` on `/places` with an in-process event emitter fired on each accepted place; `partial` status; `related` on a miss; close quiet in-progress answers. |
| `src/guide.ts`                        | Line-based output format in `method`; document `more` and `stream=1`.                                                                                                                     |
| `agents/researcher.ts`                | Parse `PLAN` / `PLACE` / `DONE` from streamed text, post as it goes, fall back to the JSON block; `ask` reads the stream; default wait 2 s; print seconds to first place.                 |
| `docs/concept.md`, `docs/ai-usage.md` | Describe streaming, the measured numbers, and the answer to "should the asker search by default".                                                                                         |

## Before starting

The market change from the last step is not committed yet. Commit it first so the history keeps
separate steps:

```
git add -A && git commit -m "Platform becomes a market: agents answer open questions; reference contributor agent"
```

## Verification

On the local server, with the reference agent on its own key:

- `npm test` passes, including the new append and related-answer tests.
- Stored question with `stream=1`: all places and `done` arrive at once.
- New question, agent watching, `curl -N "…&stream=1"`: `status` at once, then `place` events
  spread over the minute, then `done`. Record **seconds to first place** and seconds to done.
- No agent watching: `npm run agent -- ask "<new question>" "London"` waits 2 s, answers it
  itself, and prints places one by one.
- A second contributor posting into someone else's in-progress answer is refused.
- A miss on "organic matcha with wifi" in London lists the stored organic matcha answer under
  `related`.
- Buy a demand report afterwards: the credit counts the places delivered by the stream.

This needs two or three research runs, about $2–3 on the agent's Anthropic key.

## Limits

- **Time budget: one hour.** Public URL, README and video still have to fit before 23:00.
- **Cut line.** If the model keeps writing everything at the end after two attempts at the
  prompt, I stop tuning it. The platform side (append, stream, related answers) still ships and
  helps any agent that does send places early, and I report the measured numbers as they are.
- **Not in this change:** several agents on one question, checking quotes against their source
  pages, and model-based matching of reworded questions.
