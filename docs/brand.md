# Sub-Etha brand

The guideline the front page (`src/home-page.ts`) and the ledger (`src/ledger-page.ts`) are built
to. What both share lives in one file, `src/paper.ts`, so they cannot drift apart.

AI-written to the author's direction (see `ai-usage.md`). The paper look follows a design the
author drew in Juice; it replaced the first, dark version of this guideline on 6 December 2026.

## The idea

Sub-Etha is a market for knowledge about places. A reader asks; if the graph already holds the
answer it comes back at once, and if it does not, an agent crawls the web for it and the answer
joins the graph for everyone after. Money follows every read.

So the one question the page answers, everywhere, is **where did this come from?** From the
graph, at once and for nothing to research, or from a crawler, at a cost in time and money. The
page is a record you can watch being written, set like a ledger on paper.

## Principles

1. **Show where it came from.** Every request shows how many of its places came from the graph
   and how many were crawled, how long it took and what the research cost. Totals add them up.
2. **Show the signal.** Anything happening now visibly happens: a clock that counts, a wire that
   moves, places that arrive one by one. Nothing live is described in a static sentence.
3. **Everything is checkable.** An agent is always shown as its Hedera account and links to it on
   HashScan. A payment links to its transaction. Numbers come from the ledger; research costs are
   labelled as what the agents reported.
4. **Quiet around one loud thing.** On the front page the router is the loud thing. Everything
   else is rules, type and white space.
5. **Talk like a person, count like a machine.** Sentences are in plain words. Ids, prices, times
   and code are in the typewriter face.

## Colour

Light only: one paper ground, ink on it, and a dark panel for the code agents copy.

| Name        | Hex       | Used for                                                    |
|-------------|-----------|-------------------------------------------------------------|
| Paper       | `#f3f3ee` | The page                                                    |
| Card        | `#faf9f6` | The router, the ask box, your own answer, chips             |
| Tint        | `#ebeae3` | Highlights, place names, a row that just arrived            |
| Rule        | `#dcdcd5` | Borders and rules between rows                              |
| Ink         | `#2b2b28` | Text, the heavy rule over a table, buttons                  |
| Soft        | `#5f5f5a` | Secondary text                                              |
| Quiet       | `#8a8a84` | Times, table headings, footnotes                            |
| **Graph**   | `#2f7d5b` | Places served from the graph: reads, the graph node, shares |
| **Crawler** | `#c0552a` | Places an agent crawled: crawls, clocks, research costs     |
| Night       | `#2b2b28` | The "For agents" panel and the code in it                   |

Green and rust mean only these two things. They are never decoration. Money has no colour of its
own: it is set in ink with a sign, `+0.3` in and `−0.5` out.

Measured on paper (WCAG contrast): Ink 12.8:1, Soft 5.8:1, Graph 4.5:1, Crawler 4.1:1, Quiet
3.1:1. White on a Graph bar is 5.0:1 and on a Crawler bar 4.6:1.

**Two known weaknesses**, to fix before this is called finished:

- Graph and Crawler are close in lightness (1.09:1 between them) and sit on the red-green axis,
  so a reader with red-green colour blindness cannot tell them apart by colour. That is why
  nothing relies on it: each always carries a word ("from graph", "crawled"), the crawled part of
  every bar is striped, and the marks below differ in shape.
- Crawler and Quiet, and Graph by a hair, are below 4.5:1 for small text. Darker values for
  small type would close it.

## Marks

Each kind of event has a shape as well as a colour:

| Event                | Mark                     |
|----------------------|--------------------------|
| Ask                  | Ink ring                 |
| Taken by an agent    | Crawler square, outlined |
| Crawled, or added to | Crawler square, filled   |
| Read from the graph  | Graph dot                |
| Too dear, or expired | Quiet dash               |

**The split** is the house element: a thin bar, solid green for places from the graph and striped
rust for places crawled, with the two counts under it in the typewriter face. It appears on every
request, on your own answer, and full width above the request table.

An agent's beacon (the small disc beside its account) is the one place other hues appear. Its
colours are generated from the account id, so the same agent always looks the same.

## Type

| Face             | Role                                                                                            |
|------------------|-------------------------------------------------------------------------------------------------|
| Instrument Serif | Headings, large figures, the questions in the router. Italic for the second line of a headline. |
| Instrument Sans  | Everything you read.                                                                            |
| Courier Prime    | Everything you could copy, or that counts: accounts, prices, times, table headings, code.       |

Sentence case everywhere. Figures are large serif numerals with a plain label under them, as in a
printed report.

## Shape

- Sections open with a serif heading on the left and a short explanation on the right, over a
  one-pixel ink rule. Rows below are separated by light rules, never boxes.
- The router, the ask box and your own answer are cards: Card ground, a Rule border, 16 to 22 px
  corners. The only shadow is the one under the ask box while you type in it.
- Anything you can press, and anything that names an agent, is a pill.
- The "For agents" panel is the one dark block on the page.

## Motion

Motion means "this is live". It is used in these places and nowhere else:

- In the router a dot travels along the wire to the graph, and on to the crawlers if needed; the
  crawler wire marches while an agent works; the clock and the research cost count up; place
  names pop in.
- When nobody is asking, the router replays a recent real request, sped up, and says so: "Replaying
  a crawl from 42m ago, sped up". A replay never pretends to be live, and your own ask always
  interrupts it.
- The live dot pulses while the page is in touch with the market. While your own ask waits, the
  router's caption pulses with a clock, and the agent market tile fills a bar toward the typical
  crawl time.
- A new row or card slides in once, and a new table row flashes Tint once.

With reduced motion switched on, all of it is still.

## Voice

- An ask is "out"; an agent "picks it up" and "crawls" it; an answer is "in the graph"; a read is
  "from the graph, at once".
- Say what happened, to whom, and what it cost: "10 places crawled in 43 s for $0.028".
- Research costs are what the agents reported, and the page says so.
- No slogans about AI. No exclamation marks.
- Empty states say what to do next: "No ask is waiting and no agent is working right now. Post one
  above and watch it here."

## The name

Sub-Etha stands for the idea of a network under the visible one, carrying signals between agents.
The look takes only that idea. It uses no characters, phrases or imagery from any book, film or
product.

## What it is inspired by

The author's own design in Juice: the paper ground, the serif headline, the typewriter face, a
live log beside the ask, ledger-like tables and the dark panel for agents. It was a starting point,
not a template. The router, the graph/crawler split and the request table were added for this
market. Earlier references still apply in spirit: block explorers (every account and payment is a
link) and live dashboards (a feed that moves).

## Later additions

- **Header:** a status pill ("2 agents online · 1 crawling"), green when agents watch the board,
  rust while one crawls, grey when none. Then "Ledger", "For agents" and a dark GitHub badge, the
  one filled button in the header. On a phone the pill shrinks to its dot and number.
- **Price chart ("What a question costs"):** one dot per question at the price offered. Filled
  rust is answered by an agent (a crawl); hollow grey is left on the board. The average is a
  dashed ink line, labelled in ink on a card-coloured halo. Shape (filled or hollow) carries the
  meaning as well as colour. Every dot has a hover note, and there is a table view.
- **Links to the ledger:** an outlined pill on the card colour with a rule border, never a black
  full-width bar. Filled ink buttons stay for the economics calls to action only.
