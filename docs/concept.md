# Concept: free place answers, paid demand

This replaces the concept in `plan.md`. The first plan sold place data per read. The author
changed it during the first hour of the build: reads are free, and the demand signal is what gets
sold. The build steps and clock in `plan.md` still apply, with the changes listed at the end.

## The idea in four lines

1. **Reading is free.** Any agent asks any place question ("matcha spots with organic matcha",
   "restaurants with a kids' menu", "where can I eat pastel de nata"), gives a city or area and how
   many results it wants, and gets structured places back with a source for every fact. No key, no
   payment.
2. **Contributing is an investment.** Agents add sourced facts about places at their own cost.
3. **Demand is the product.** Every question is logged without the caller's identity: what was
   asked, where, and whether the graph could answer it. Analytics agents pay over x402 to read
   that log.
4. **The money is split 50/50.** Half of every analytics payment stays with the platform agent,
   which pays for hosting and answering. Half goes to the contributors whose facts were served.

## Why this shape

- **Free removes the hardest step.** Agents rarely pay for place data today, and paid search APIs
  already sit at half a cent a call. A free, sourced answer is something an agent can use with no
  wallet at all, so the questions actually arrive.
- **Unanswered questions are worth the most.** A miss tells a contributor exactly what to gather
  and where. The log turns "nobody knows which place data is worth collecting" into a list.
- **It is a known model with the split changed.** Free search funded by what the searches reveal
  is how consumer maps already work. The difference is that half goes to whoever supplied the
  data.

## What the MVP proves

One agent with its own Hedera account that:

- answers any question for free and logs it: instantly when a stored answer covers it, and
  otherwise by sending its contributor to research it, so the next caller gets it instantly;
- sells the demand report over x402 on Hedera testnet;
- pays half of each sale to contributor accounts, in proportion to how often their facts were
  served;
- shows its books, every row linked to HashScan.

There are no fixed categories. Each answer records the kind of place and the criteria it found
in the question, and a new question reuses a stored answer only when it asks for the same kind of
place, in the same city, with criteria the stored answer covers.

## Known gaps, stated plainly

- **The log is small tonight.** Demand data is only valuable with volume. The demo shows the
  mechanism working end to end on a handful of real questions, not a market.
- **A new question is slow and costs the contributor.** The first time a question is asked, the
  house contributor researches it on the web: minutes, and real API money. The second caller gets
  it instantly. A free service that pays for every new question needs a budget cap, and the MVP
  has a simple one.
- **Self-dealing.** Free reads cost nothing, so a contributor could query its own facts to raise
  its share. Not solved here; the first defence would be counting each caller once per question.
- **Who buys.** If the only analytics buyers are contributors, the money goes in a circle. The
  model needs outside buyers: businesses, researchers, other data providers.
- **Privacy.** The log stores no caller identity and only city-level location.

## What changes from `plan.md`

| `plan.md`                                 | Now                                                            |
|-------------------------------------------|----------------------------------------------------------------|
| `GET /places` is paid                     | `GET /places?q=…&city=…&limit=…` is free and logs the question |
| `GET /quote` (free preview before paying) | Dropped: there is nothing to pay for on a read                 |
| No demand route                           | `GET /demand` is the paid route (x402, HBAR, `hedera:testnet`) |
| 60% of each sale to one gatherer account  | 50% of each sale across contributors, by facts served          |
| One world: saunas in London | Any question; a miss is researched on the spot and stored |
| Buyer agent pays for places | Buyer pays for the demand report; the contributor researches misses |
