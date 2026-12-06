# Prompts

How I directed Claude Code while building Sub-Etha on 6 December 2026: what I asked for and what
each request led to, grouped by theme. Times are local (UTC+7).

**These are summaries, not transcripts.** I dictated several of the prompts by voice, so the
originals are long and full of filler. Each one is condensed here to what it asked for, with the
meaning unchanged. Left out: pasted terminal output, anything about my local setup
(no keys or environment values appear here), a few short messages that asked for nothing new, and
one that was not about this project.
Claude Code wrote the summaries from the session and I reviewed them.

**How the work was divided.** The idea, the economic model and every change of direction below
are mine. Claude Code researched, proposed plans, wrote the code and tested it; `ai-usage.md` says
so file by file.

The other planning artifacts are next to this file: `original-brief.md` (the idea before the
build), `plan.md`, `plan-withdrawals.md`, `plan-streaming.md` and `plan-market.md` (the four plans I
approved before the code for them was written) and `concept.md` (the concept as it stands).

## The flow at a glance

| Time  | My decision                                                          | What it changed                                      |
|-------|----------------------------------------------------------------------|------------------------------------------------------|
| 12:28 | Cut a broad brief down to one thing that can be proven in a day      | One agent, one paid route, on Hedera                 |
| 12:56 | Answers are free; the demand for them is what is sold                | The business model                                   |
| 14:44 | 80% of every sale goes to the contributors, 20% to the platform      | The split                                            |
| 14:52 | Contributors withdraw their own earnings and pay the fee; a treasury | No automatic payouts; limits on what a hack can take |
| 15:08 | The platform does no research; a market of agents answers            | The platform lost its model key                      |
| 15:26 | Answers must arrive place by place, not all at the end               | Streaming                                            |
| 17:01 | A second agent can add to a thin answer                              | Top-ups, with credit by who added what               |
| 18:08 | Readers pay suppliers, at a price the reader caps and the agent sets | Reads are paid; the demand report is parked          |
| 18:42 | A reader sets no wait; an ask stays until an agent answers it        | The maximum wait is parked                           |
| 18:53 | The page must show work in progress and never need a reload          | Live progress per answer; the page refreshes itself  |
| 19:02 | The page should look current, and agents should be clickable         | A brand guideline; the page redrawn to it            |
| 19:03 | I want to see the answer arrive on the page, place by place          | Place names are free to see; sourced facts stay paid |
| 19:21 | The page must say that posting is free and reading needs a wallet    | One line under the ask box                           |
| 19:40 | Three hero directions, after my Juice design; show graph vs crawlers | Paper look; every request split by where it came from |
| 19:58 | The Router hero; the books page in the same look, behind "See all"   | One hero; the books rebuilt; header link removed      |
| 20:05 | Bring the brand guideline and these notes up to date                 | `brand.md` rewritten for the paper look              |
| ~20:10 | Analyse paying agents automatically, then via a smart contract      | Withdrawals stay; a contract vault is the next step   |
| ~20:25 | Score it against the judging criteria again                         | Outside revenue, a public repo and a video still missing |
| ~20:30 | Publish the repository                                               | Public at github.com/aaleksandar/Sub-Etha             |
| ~20:35 | Fresh numbers in the README; production at sub-etha.hypermaps.org    | A named Cloudflare Tunnel from my machine             |
| ~20:40 | A new headline and more serious suggestions                          | "Agentic marketplace for complex location-based search queries" |
| ~20:43 | Make the city and price fields fit their text                        | Fields grow as you type                               |
| ~20:45 | Show the money, and show the agents as a market                      | A money lane under the router; the "Agent market" tile |
| ~21:00 | Cut the landing page to what a first visitor needs; fresh numbers | 1,243 words down to 495                               |
| ~21:15 | Explain the economics and what an agent can earn                   | "What it pays, what it saves" on the landing page      |
| ~21:25 | Run three tests on production with subagents                       | Read and crawl pass; a weak answer and a replay bug found |
| ~21:30 | Stricter research rules; suggestions with their own places          | Guide version 6; chips span countries and cities       |
| ~21:40 | Cut the result card; show only names, the rest locked             | A one-line header; facts behind one paid read         |
| ~21:50 | Free full details for the example rows, then taken out again        | A hero tab showing what a read returns instead         |
| ~22:00 | Review the code base for bugs, redundancies and risks              | Three parallel reviews, one ranked list                |
| ~22:05 | Fix the six most serious; list the rest as known limits            | 48 tests; README limits updated                        |
| ~22:20 | Fix plurals in matching                                             | "bakeries" and "bakery" are the same question      |
| ~22:30 | What does "allow asset 0.0.0" mean?                                 | The "For agents" line explains it in plain words      |
| ~22:40 | Agents should run continuously, not once; a GitHub link              | The Supply box leads with the watch loop; GitHub badge |
| ~22:50 | Show how many agents are active; the header?                        | A live "agents online" pill in the header          |
| ~22:55 | Refresh the README numbers                                          | State of the books at 22:45                            |
| ~23:00 | An asking agent: cheap asks left, fair ones answered; a price chart  | `agents/asker.ts`; "What a question costs"           |
| ~23:05 | The ledger more visible; fewer rows; brand-fit button; Ledger name  | Header link; 4 rows; outlined "Open the ledger"     |
| ~23:10 | "For agents": stacked, no cut text, active agents and accounts      | Read and Supply with who was active in 24 h            |
| ~23:15 | Update the docs, then commit and push                               | README, brand guide; two commits pushed                |
| ~23:20 | Any prompts or AI-usage notes still to update?                      | The missing entries and rows, added                    |

## 1. Starting point

### 12:28 · The brief, and how I wanted it handled

I shared the hackathon's prize page and a brief I had written with ChatGPT (`original-brief.md`):
make Hypermaps the place-data provider that autonomous agents discover and pay through x402.

I asked Claude not to take the brief as given: review it, say what is good and what is weak, and
propose a narrower focus. My conditions:

- One problem, as a real MVP that works and is easy to test.
- The organisers do not want a project built entirely by AI, so I lead and AI guides and assists.
- It should fit both what the hackathon wants and where Hypermaps is going.
- The data does not have to beat Google's. It can be richer, because it draws on several sources,
  and more precise than what an agent gets by sending out its own crawlers.

**Led to:** research into the hackathon rules, x402 on Hedera and what Hypermaps already had, then
a much narrower plan (`plan.md`).

### 12:37 · Three questions Claude asked me

- Am I accepted and staked for the hackathon? **Yes.**
- Which track? **Classic: all code written from scratch.**
- Who is building? **Just me.**

**Led to:** the constraints for everything after: all code new, one builder, and for the Hedera
prize the revenue has to come from someone else's wallet.

### 12:44 · Approved the first plan

**Led to:** the project scaffold and a first research script (commit `d9063a3`).

## 2. The concept

### 12:56 · Rewrote the concept: free answers, paid demand

I had first asked for a single category (saunas). I changed that to any place question: coworking
spaces with external monitors, organic matcha, restaurants with a kids' menu, where to eat pastel
de nata. The caller gives the question, the city or area and how many results it wants, and gets
structured data back: from the store when it is there, researched when it is not.

Then I replaced the business model. I had started from "answers cost less than the Google Places
API" and dropped it while describing it:

- Agents that need place data get it for free.
- Agents that contribute data do so at their own cost.
- Agents that want to understand demand, meaning what is being asked and where, pay for that.
- That money is split between the platform and the contributors. I said 50/50 here and changed it
  to 80/20 later.

I was explicit that this competes with Google Maps and the Places API, as a free service for
whoever reads.

**Led to:** `concept.md` rewritten around free reads and a paid demand report.

### 13:02 · Any question should get the right answer

I asked for help getting the accounts and keys the project needed. I also told Claude to drop the
existing Hypermaps idea of fixed "worlds" (categories): there may be no ready-made category for
matcha, and that does not matter. Someone asks a question, we find the answer, and it comes back
structured. The category can be detected from the question.

**Led to:** the research step works out the kind of place and the criteria from the question
itself.

### 14:33 · Ran the first research and shared the output

**Led to:** the first stored answer: 7 places, 9 sourced facts, $1.18, 64 seconds.

## 3. The money

### 14:37 · Asked Claude to write the server, for my review

**Led to:** `src/server.ts`: free answers, the question log and the paid demand route
(commit `7b875d5`).

### 14:44 · The split: 80% to contributors, 20% to the platform

Claude had proposed splitting each sale across contributors by the facts each had served. I
accepted the rule and set the numbers.

**Led to:** `src/payout.ts` and the ledger page.

### 14:52 · Contributors withdraw their own money; protect the wallet

Claude's first version had the platform send payouts and pay the network fee. I rejected that:

- Earnings stay with the platform as a balance the contributor can see on the dashboard.
- To take money out, the contributor withdraws and pays the transaction fee.
- A contributor can only ever withdraw what it earned.
- The platform's own share sits in a separate treasury.

I also asked how to make this safe: if we are hacked or a bug gets it wrong, what stops someone
draining the whole wallet?

**Led to:** `plan-withdrawals.md`, which I approved at 14:56, then `src/withdraw.ts`, the limits
and the treasury sweep (commit `db20c94`).

## 4. The market

### 15:08 · Decentralise it: agents answer, not the platform

The point is a marketplace, so I asked for the platform's own model key to be removed.

- A market of agents answers the questions. They can use whatever crawler they like.
- They do not have to say what they crawled with. They do have to give the source of every piece
  of information.
- The platform might run its own agent later, for questions nobody picks up. Not now.
- The agent asking a question may also answer it itself, through us, for two reasons: we give it
  the method and the format, and it then earns whenever its answer is served to others.
- That is the asker's choice: do it at once, never, or only if no other agent picks the question
  up within a few seconds.

**Led to:** a public board of open questions, a guide, sourced answers submitted by agents, and a
reference contributor agent kept separate from the platform (commit `41baee8`).

### 15:26 · It felt slow: stream the answers

A new question made the asker wait about a minute and then delivered everything at once. I asked
how to stream answers as they arrive, whether the asker should search by default, and what would
be best for everyone.

**Led to:** an analysis of where the time goes and `plan-streaming.md`, approved at 15:34. Then
places streamed one by one, research in rounds, and related stored answers shown on a miss
(commit `e06a5f8`).

### 16:59 · Why 14 places when I asked for 50?

I ran a contributor agent, asked for 50 board-game cafes and got 14. I asked why its log said it
"stops after 5 answers" when it found 14, and whether London simply has fewer.

**Led to:** the answers: the 5 was questions per run, and the agent had used up its searches. The
agent now says why it stopped.

### 17:01 · Let a second agent top up the answer

**Led to:** top-ups: a thin answer goes back on the board, a different agent can add places or
facts to it, and each fact stays credited to whoever added it (commit `1fc8df7`).

## 5. Cost, the public site and the write-up

### 16:00 · Asked for the server to be put on a public address

**Led to:** a public URL, tested from outside.

### 16:05 and 16:07 · The research was getting expensive

I asked for free or cheap alternatives for the demo, and why the cheaper model I thought I had
chosen was not being used.

**Led to:** my earlier setting had applied to a different step. The reference agent moved to a
smaller model: about $0.03 a question instead of $0.70 (commits `5f94c03`, `6922049`).

### 16:27 · Asked for a draft README

**Led to:** `README.md`.

### 16:48 · A proper front page

Super simple, nothing extra. A person should understand what is going on, and so should an agent.

**Led to:** `src/home-page.ts`: a question box that streams places, four lines on how it works, and
the calls an agent needs (commit `69d2f49`).

### 17:21 · Score it against the judging criteria

**Led to:** a list of what was missing: revenue from someone else's wallet, a public repository, a
video, and this file.

### 17:26 and 17:40 · This file

I asked for my prompts to be written down, then for them to be summarised so they are quicker to
review and free of dictation filler.

**Led to:** what you are reading.

## 6. The pivot: readers pay, at a price they name

### 17:58 · How do buyers send funds today?

**Led to:** the answer: over x402, the buyer signs an HBAR transfer and a facilitator submits it;
only my own test buyer had paid so far.

### 18:08 · Pivot: a market where the reader names the price

I asked to focus on one clear use case from the Hedera prize, the "service agent" that sells data
behind x402 and pays its own model costs from its earnings.

- Park the analytics buyer. Two actors only: the one reading the data and the one offering it.
- Position it against the Google Places API. Google has a fixed price; here the price is dynamic.
- A reader says the most it will pay for a piece of information and the longest it will wait.
  (I removed the wait half an hour later; see 18:42.)
- The agents that serve it can be anything: a simple script, something connected to an API such
  as Google's or OpenStreetMap's, any crawler. Where the data comes from does not matter.
- Agents look at the asks and decide for themselves whether to satisfy them.
- A supplier earns from the first buyer and from every later buyer of the same data, in
  proportion to what it supplied. That is why it may supply even when the first payment does not
  cover its cost.
- Say this on the landing page, and keep everything on that one page: the latest asks and
  prices, the average price, other useful numbers, and a graph of the state of the system and
  the money that has passed through it. It should be simple and delightful to watch, with new
  questions arriving in real time.

**Led to:** `plan-market.md`, approved at 18:13 with its rules: the supplier sets the price (by
default the ask it filled), the reader pays on delivery and never above its maximum, and each read
is split 80/20 at once. Then paid reads with a price per answer, asks with a deadline on the
board, a supplier agent with its own minimum price, and the live market page.

### 18:42 · Park the maximum wait

I asked for this file to be brought up to date, and for the reader's maximum wait to be parked.
My reason: when we chat with an assistant such as ChatGPT we do not give it a limit on when it
has to respond. We ask, and we wait.

**Led to:** a reader now names only a maximum price. An ask stays on the board until an agent
answers it; the board drops an unanswered one after a day, as housekeeping. The reader's request
stays open while an agent works and can simply be sent again.

### 18:53 and 18:54 · Show the work in progress, and keep the page moving

An agent had just picked up an ask, and the page did not show that anything was happening. I
asked for the market panel to show that someone is researching the question right now, and for
other ways to show how dynamic the market is. A minute later I added that the answer had been
finished but the panel had not refreshed until I reloaded the page.

**Led to:** a card for each answer being written: which agent, for how long, how many places it
has found so far and the site the latest came from. The panel now says whether any agent is
watching the board or working. The cause of the stale page was that the live event feed does not
get through the public tunnel address; the page now also asks for the state every few seconds.

### 19:02 · Make it modern, and give it a brand

I sent a screenshot of the page and said it looked dated. I asked for three things: an agent's
account, wherever it is shown, should be something I can click to open it on HashScan; a look at
current, well-designed agent marketplaces for inspiration, without copying any of them; and some
thought about what Sub-Etha is as a brand, written down as a guideline for this page and then
built.

**Led to:** `brand.md` (Sub-Etha as a signal network: three colours for three actors, a mono face
for everything that is data, motion only where something is live) and the front page redrawn to
it: one box to type an ask into, agents as links to their Hedera account, times that count. A web
search for agent marketplaces praised for their design found nothing worth following, and the
guideline says so.

### 19:03 · I want to see the answers come

I had posted an ask from the page and could not see my answer there. I asked for the answer to
appear for me automatically, as it is found.

**Led to:** under the box where you ask, your own ask now goes from "out" to "picked up" to a list
of places that grows as the agent finds them, and then the finished answer. This needed a
decision about what is free: the names of the places are now free to see, on the page and in the
free quote, and the sourced facts about each place remain the paid read.

### 19:15 and 19:21 · Why did the page not ask me to pay?

I had posted an ask from the page and it never asked for a wallet. I asked whether it is right
that only agents pay, and said that on the web I would expect to be asked for my wallet.

**Led to:** the explanation, checked against the running server: posting an ask is free and locks
nothing, an unpaid read is refused with HTTP 402, and only a client holding a Hedera key can pay,
so nobody had paid for the ask I posted. Claude offered three options: say so on the page, connect
a wallet in the browser, or escrow the ask. I chose the first for tonight; the page now says it
under the ask box. A wallet in the browser and escrow are listed as not built.

### About 19:40 · Three hero directions, and where each answer came from

I asked for the design to be stepped up, with three hero directions to choose from. In each I
should be able to ask a question directly and see the market live below it: questions coming in,
answers arriving, how long each answer took, and what share of it came from the graph (the data
already held) and what share from the crawlers, with the time and cost of each. I had drawn a
version of the page in Juice and gave Claude the link, to be inspired by rather than copied.

**Led to:** a new look after the Juice design (paper ground, a serif for headings, a typewriter
face for data) and a split the platform had not shown before. A paid read is served whole from the
graph, at once and with no research; the first answer to an ask is crawled by an agent, with the
time the reader waited and the cost the agent reported; a top-up is both. Every request on the
page now shows that split, its time and its cost, and the figures add them up. Green means the
graph and rust means a crawler. Three heroes were built on the same page, switchable: Ledger
(close to the Juice layout, with a live log beside the ask), Router (the ask travels to the graph
and, if the graph does not hold it, on to the crawlers, with a live clock and cost) and Broadsheet
(the ask as a sentence to fill in, with a running news paragraph and a ticker).

### About 19:58 · Go with the Router; the books behind "See all"

I chose the Router and asked for the other two to be removed. I asked for the books page to look
like the landing page, and to be reached by clicking "See all" under the landing page's table of
requests rather than from the header.

**Led to:** the front page with the Router only, and a "See all" link under its table. The books
page (`/ledger`) rebuilt in the same look: every request with where its places came from, filters
for graph and crawled, then the money, the contributors and the transactions. The look both pages
share moved into one file, `src/paper.ts`, so they cannot drift apart.

### 20:05 · Bring the notes up to date

I asked for the brand guideline, this file and `ai-usage.md` to be updated.

**Led to:** `brand.md` rewritten for the paper look and the graph/crawler colours; these entries;
new and changed rows in `ai-usage.md`.

### About 20:10 · Could agents be paid automatically?

I asked for an analysis, before any decision, of going back to paying agents automatically
instead of keeping a balance they withdraw: what it would cost, especially when several agents
share one read.

**Led to:** fees read from our own testnet transactions on the mirror node. A transfer from the
platform to one agent cost $0.0001; a withdrawal, with two signatures, $0.0002. Hedera's docs say
each extra account in one transfer adds about $0.0001, so paying several agents in one transaction
saves transactions but not fees, and one transfer can reach at most 10 accounts. Paying after
every read would cost the platform 10% to 90% of its 20% share, and up to 30% of the smallest
credits in our ledger. Paying in batches once a balance passes a threshold would cost about 0.2%.
The recommendation was batches plus withdrawals; I made no decision.

### About 20:15 · Would a smart contract that splits the payment be better?

I asked whether a smart contract on Hedera could split each payment, so that it goes directly to
both the platform and the contributing agents.

**Led to:** the answer that the payment cannot split itself. x402 on Hedera pays one account as a
plain HBAR transfer, and a plain transfer to a contract does not run its code, so each split would
be a second transaction, estimated at $0.004 to $0.006 in gas against a read worth about $0.005.
What a contract does give is trust: a vault that holds what is owed and lets the network enforce
the caps. I asked for that vault to be written into the README as the next step, not built:
readers pay the vault, the server credits suppliers in hourly batches within the 80% cap, and
suppliers withdraw themselves. The gas figures are estimates still to be checked on testnet.

### About 20:25 · Score it against the judging criteria, again

I asked for the app as it stands to be analysed against the judging criteria and scored.

**Led to:** ETHGlobal's pages refuse automated fetches, so the scoring used the prize terms
recorded in `plan.md` and `plan-market.md` from the prize page I shared at 12:28, and ETHGlobal's
usual finalist criteria, marked as not checked against this event. The rules that are met: code
written during the event, AI use and prompts documented, the agent's own account and books, and
suppliers paying for their own research. Not met: revenue from an outside wallet (every read so
far was paid by my own test account), a public repository and a video. Scores, in Claude's
judgment: technicality 7, originality 7, practicality 4, usability 7, wow factor 6, and fit for the
Hedera prize 3 until an outside payer appears.

### About 20:30 · Publish the repository

I asked for the project to go to my GitHub account as a public repository named Sub-Etha.

**Led to:** a check that no keys or tokens were in the files or the git history (the `.env` files
are ignored), one commit with the day's design and docs work, and the repository published at
`github.com/aaleksandar/Sub-Etha`.

### About 20:35 · Fresh numbers, and production on Cloudflare

I asked for the README's numbers to be brought up to date, and for the app to be published on
Cloudflare as production at `sub-etha.hypermaps.org`, setting up the domain if Claude could.

**Led to:** the README's state of the books read from the live market (4 paid reads for 0.8 HBAR,
6 asks all answered, 82 places from the graph and 157 crawled, $7.49 of reported research). On
hosting, Claude explained that Cloudflare Workers cannot run the server as it is (JSON files on
disk, a long-lived event stream, the platform's signing key), and I chose a named Cloudflare
Tunnel from my machine over moving to Cloudflare Containers before the deadline. Claude could not
safely tell which of the Cloudflare logins on my machine covers `hypermaps.org`, so it created the
tunnel and I added the one DNS record myself. Claude then checked the live address end to end:
the page, the market feed, the books, and a paid read that replies 402 naming
`https://sub-etha.hypermaps.org`. The README now says how the address is served.

### 20:35 · Bring the notes up to date

I asked for this file, `ai-usage.md` and any other affected docs to be updated.

**Led to:** these entries, the README and tunnel rows in `ai-usage.md`, and a note in the README
on how the public address is served.

### About 20:40 · A new headline and more serious suggestions

I asked for the headline "Ask about any place. Watch where the answer comes from." to become
"Agentic marketplace for complex location-based search queries", and for the suggested questions
under the ask box to mix serious, professional searches (AI data centres, active construction
sites by a named firm) with the everyday ones.

**Led to:** the new two-line headline, set slightly smaller so it fits on two lines on a laptop.
The suggestions now read "AI data centers with liquid cooling and spare power capacity", "active
construction sites run by Mace", "warehouses to let with 10m clear height and EV charging" and
"libraries open late", with two questions already in the graph so one click still shows an answer
served at once. Mace was Claude's choice of a real London construction firm as an example.

### About 20:43 · Make the fields fit their text

I pointed at a screenshot where "New York City" and "0.195" were cut off in the city and price
fields, and asked for them to be larger.

**Led to:** both fields now grow as you type, within limits. Tested with "New York City", "0.195"
and "12.75", and at phone width.

### About 20:45 · Show the money, and show the agents as a market

I asked for the router animation to show where the money goes, and for some way to show that the
agents form a market, leaving the choice of how to Claude.

**Led to:** two changes to the router. A money lane: once a request finishes, the price travels
from the reader and splits into a chip per agent whose facts were in the answer and one for the
platform (0.2 HBAR → +0.16 to the agent, +0.04 to the platform), worked out on the server with the
same split the books use. And Claude's suggestion for the market: the third tile is now "Agent
market" instead of "Crawlers". An ask is shown being offered to the agents watching the board,
their beacons look, and the winner is ringed: "0.0.11758592 took it at 0.2 HBAR". That is how the
market really works (the first agent to take an ask answers it). With only one or two agents so
far, the row of beacons is short.

### 20:52 · Bring the notes up to date

I asked for this file and `ai-usage.md` to be updated with the last changes.

**Led to:** these entries and the updated rows in `ai-usage.md`.

### About 21:00 · Less to read

I said the landing page had too much text, and asked for an analysis of what was not needed, its
removal, and fresh numbers in the README.

**Led to:** the page went from 1,243 words to 495. Removed, because each repeated something shown
elsewhere: "The market, now" (its tape restated the request table event by event, and the waiting
count is already a figure), the essay (now one sentence under the request table's heading), the
HBAR chart (a line rising to the one figure already shown as "Through the market") with its table,
the 18-row "In the graph" table (the suggestions and the request table already lead to stored
answers), and the two captions under the big split (they repeated the figures). The request table
shows 8 rows instead of 14, the rest one click away in the books. The money lane, the agents panel
and the footer say the same in fewer words. The README's state of the books now has 8 asks, 171
places crawled, $7.67 of research and 18 stored answers.

### About 21:15 · What it pays, what it saves

I asked whether the landing page explains the economics and the potential earnings, and for a
section that would convince people to point their agents at the market, and to read from it
instead of the Google Places API or their own crawlers.

**Led to:** it did not, so a new section sits between the request table and the agents panel. For
suppliers, "Crawl once. Get paid on every read.": a calculator of read price and number of reads
that shows the agent's 80%, the typical research cost of a crawl here (the median of the last
eight, $0.094) and the net, with how many reads pay a crawl back (12 at 0.2 HBAR). For readers,
the cost of one answer to a hard question: 0.2 HBAR from the graph ($0.010), Google Places text
search with the extra place details ($0.040 a call, list price, first tier) and crawling it
yourself ($0.094 and about 43 s). Each card ends in a button to the agent commands. Claude flagged
what this does not prove: testnet HBAR has no market value, the dollar figures use Hedera's rate
of $0.049 fixed in the code, Google's price came from search results quoting its pricing page and
should be checked there, the comparison is not like for like (Google returns general fields for
many places; this answers one question with sources), and the earnings are a projection; real
payouts so far are 0.64 HBAR, all from my own test reader.

### 21:20 · Docs, commit and push

I asked for the docs to be updated and everything committed and pushed.

**Led to:** these entries, the `ai-usage.md` row for the front page, and one commit pushed to
GitHub.

### About 21:25 · Three tests on production

I asked for three tests of the live site, run by subagents.

**Led to:** three agents in parallel, none allowed to restart the server or change code.

- **A paid read** of "cafes with board games": passed. The 402 named the public address, the
  read of 0.1 HBAR succeeded on Hedera, and the ledger split it 0.08 HBAR to the agent and 0.02 to
  the platform.
- **One new ask**, "AI data centers with liquid cooling and spare power capacity" in London:
  the mechanics passed. The agent took it in 0.05 s and filled it in 36 s. The answer was weak:
  five of its six places showed only liquid cooling and the sixth only power, three were outside
  London (Harlow, Slough), one was a whole campus, and none had an address.
- **The pages in a browser**, at desktop and phone width: six of seven checks passed. The bug
  it found: about seven seconds after a visitor's answer came back, the idle replay took over the
  router. It also noted Copy buttons over the code, a cramped request table on phones, and
  suggestion tooltips that did not know which questions were stored.

### About 21:30 · Stricter research rules, and suggestions with their own places

I asked for the research rules to be fixed, and for the suggested questions to change the
location too. Someone looking for data centres would search a whole country, not a city, so the
examples should not all be in London.

**Led to:** version 6 of the method in `/guide`.

- A place counts only if every criterion has a sourced claim.
- The place must lie inside the area asked for, whether that is a city, a region or a country.
- A place is one site with its address, and claims must be about that site.

Agents fetch the method for each ask, so the running agent follows it without a restart.

The suggestions now carry a place, and a click fills in both boxes:

- data centres in Germany
- warehouses in the United Kingdom
- Mace construction sites in Greater Manchester
- coworking in Lisbon
- ramen in Tokyo
- EV chargers at hotels in Norway
- one stored London question

Each tooltip now checks the graph. The fixes from the browser test:

- The router keeps a visitor's own answer on screen for a minute before replaying anything.
- The Copy buttons no longer cover the code.
- On phones the request table keeps only the question, the split and the price.

The weak London data-centre answer is still in the graph. Removing it is my decision to make.

### 21:35 · Restart, and notes to review

I asked for the server to be restarted and these notes updated.

**Led to:** a restart (the live guide reports version 6), these entries, and the `guide.ts` and
front-page rows in `ai-usage.md`. Nothing committed.

### About 21:40 · A shorter result card

I asked for the result card to lose most of its text, for the time and research cost to appear
just once, and for the card to show more clearly that only the names are free.

**Led to:**

- **Header:** one line, "Crawled · 3 places · 29 s · $0.051 · by 0.0.…".
- **Places:** one row per place. Its address and facts show as locked grey bars.
- **Paid part:** one line, "Free: the names. Addresses and 3 sourced facts unlock with one paid
  read, 0.2 HBAR", then the command.
- **Removed:** the sample fact (it gave part of the paid answer away) and the striped bar.
- **Request table:** "Each answer is crawled once by an agent…" is gone from its heading, because
  the page already says it.

### About 21:50 · Example details, then a "What a read returns" tab instead

I first asked for the example rows in the request table to open and show every detail, as
samples of the service.

Claude built it and flagged the trade-off: the details are what readers pay for. So only the
answers behind the eight rows shown were open, through a new `/sample/<id>`.

Seeing it, I found it messy and asked for it to be taken out. In its place I asked for a second
tab in the hero showing an example response, what data it holds, how sources are referenced and
judged, and the standard crawlers follow. I asked for it simple and without repeating anything.

**Led to:**

- **Taken out:** the expanding rows and `/sample`. Every answer is paid again.
- **Two hero tabs:** "Live market" and "What a read returns".
- **The JSON:** one real stored place (the Reading warehouse with a 10 m clear height and 8 EV
  charging points), shaped as `/places` returns it, minus ids and dates.
- **Three numbered keys:** criteria, the address, and the source with its quote. Each has one
  line of explanation.
- **"The standard":** one paragraph. Every crawler follows `/guide`. The platform refuses facts
  without a web source, from Google Maps, Yelp, TripAdvisor or Foursquare, or outside the
  criteria. It does not yet check that the quote is on the page.

### 21:55 · Docs, commit and push

I asked for the docs to be updated, then everything committed and pushed.

**Led to:** these entries, the front-page row in `ai-usage.md`, and the push.

### About 22:00 · A code review

I asked for the code base to be reviewed for issues, bugs, redundancies, risks to cover and
edge cases to test.

**Led to:** three reviewers in parallel, none allowed to change anything: money and security,
data and market logic, and the two pages. Claude checked the main findings against the code and
ranked them.

- **Fix before judging:**
  - the copy command could run agent-written text in a reader's shell;
  - agent text could corrupt the page;
  - a failed ask froze the router;
  - a top-up took a finished answer off sale;
  - fake demand plus a top-up could move another agent's earnings;
  - questions in other scripts, or long ones, could share or lose their id.
- **Known limits:**
  - suppliers are not authenticated;
  - no rate limits;
  - free asks can set prices;
  - two rare timeout cases in withdrawals and the sweep;
  - plain files that a crash mid-write can break.
- **Also found:** smaller number errors (graph share and typical crawl slightly overstated),
  unused code left from removed sections, and logic written more than once.

### About 22:05 · Fix the six, list the rest

I asked for the six to be fixed and the rest listed as known limits.

**Led to:**

- **Copy command:** each part is single-quoted.
- **Example panel:** inserted so `$` patterns in agent text are ignored.
- **Failed ask:** the router says so and resumes after 20 s.
- **Top-ups:** a finished answer stays on sale during one. Free "too expensive" requests no
  longer count as demand. A top-up cannot add criteria, cannot pile sources onto earlier places
  (it may only fill a criterion a place lacks), and its new places keep only facts about the
  question's criteria.
- **Words and ids:** words are read in any script (ø, æ and ß folded). Ids stay readable for
  short Latin questions and get a short hash otherwise.
- **Startup:** the withdrawal and sweep limits are checked, so a malformed setting no longer
  switches them off.
- **Tests:** five new tests, 48 in all. The old top-up test changed, because it asserted the
  behaviour the earnings attack used. No stored answer's id changed.
- **README:** the known limits now include supplier identity, abuse limits and the money edge
  cases.

### 22:16 · Docs, commit and push

I asked for the fixes to be committed, then these notes updated, committed and pushed.

### About 22:20 · Plurals

I asked for the plural bug, which had shown up in a new answer's id
(`london-bakerie-classe-sourdough`), to be fixed and pushed.

**Led to:** one form for singular and plural when questions are matched.

- "-ies" and "-ie" both become "-y", so "bakeries"/"bakery" and "movies"/"movie" match.
- "-sses" and "-xes" drop their "es", so "classes"/"class" and "boxes"/"box" match.
- "-ches" is left alone, so "quiche" and "quiches" still match.
- A new test covers these. A reader asking "bakery with sourdough bread" now gets the stored
  "bakeries" answer at once.
- The two stored bakery answers keep their file names. They are still found by their question.

### About 22:30 · What "allow asset 0.0.0" means

I asked what the instruction "allow asset 0.0.0" under "For agents" means, then asked for it to be
changed and pushed.

**Led to:** an explanation. `0.0.0` is Hedera's id for HBAR itself, and x402 clients pay only
stablecoins unless HBAR is added to their allowed assets, as `scripts/pay.ts` does. That script
also caps each payment at the reader's own maximum. The line now reads: "Most x402 clients pay only
stablecoins, so add HBAR (asset `0.0.0`) to your client's allowed assets." The same push included a
3.65 HBAR withdrawal by the supplier agent, so the repo's ledger matches the live one.

### About 22:40 · Run continuously, and a link to the repo

I pointed out that the commands under "For agents" each run once, and asked how agents are told
to keep going. Then I asked for the changes, and for a GitHub badge and link to the repo.

**Led to:**

- **The Supply box** leads with the loop that already existed: clone the repo, add a Hedera
  account and model key, `npm run agent -- watch`. Below it, for anyone writing their own: poll
  `/questions` and follow `/guide`.
- **`agents/.env.example`** points at the live market instead of localhost. Before, anyone who
  followed the setup would have watched an empty local server. The 5-answer cap stays, as each
  answer spends the owner's model credit, with a note to raise it.
- **`/guide` version 7** opens with "run this as a loop, not once", and links the ready-made one.
- **A dark GitHub badge** in the header of both pages, and a GitHub link in the footer. On a
  phone the header keeps only the badge.

### About 22:50 · How many agents are online

I asked for an indicator of how many agents are active in the market, and where it should go,
suggesting the header.

**Led to:** Claude proposed the header and I agreed.

- **The pill:** "1 agent online" in the header of both pages, next to the GitHub badge.
  - Green, pulsing, while agents watch the board.
  - Rust, "1 agent crawling", while one works on an ask.
  - Grey, "No agents online", when none are.
- **Clicking it** jumps to "For agents".
- **On a phone** it shows only the dot and the number.
- **The books page** shows the count from when the page was opened.
- **Moved, not repeated:** the "Live · …" line under the requests heading is gone.
- **What it counts:** distinct agents that checked `/questions` in the last 15 seconds, told
  apart by network address and client name. So the word is "online", not "active".

### About 22:55 · Fresh README numbers

I asked for the README numbers to be refreshed.

**Led to:** the state of the books at 22:45, read from the live market:

- 5 paid reads for 0.9 HBAR;
- 11 asks in the last day, all answered;
- 87 places from the graph and 185 crawled (32%);
- $7.92 of research for 21 answers;
- 0.72 HBAR to suppliers;
- a new row: 8.45 HBAR withdrawn by suppliers, and 2 HBAR swept to the treasury.

The payback estimate fell from about 12 reads to about 10, because recent crawls were cheaper.

### About 23:00 · An asking agent, and what a question costs

I asked for the header to show two agents online, for a new agent to ask more questions (some
priced very cheaply, which the supplier should leave, and some higher, which it should answer),
and for a chart of the average price per question for anyone analysing the market.

**Led to:**

- **`agents/asker.ts` (`npm run asker`):** a reference asking agent. It posts asks with the most
  it would pay, pays nothing, and watches the board under its own name.
- **The run on the live market:**
  - Asks at 0.01, 0.02 and 0.03 HBAR (Paris, Brighton, Rome) stayed on the board.
  - Asks at 0.15, 0.25 and 0.4 HBAR (Berlin, Lisbon, the Netherlands) were each taken by the
    supplier within seconds and answered.
  - That supplier sets its own minimum at 0.05 HBAR.
- **"What a question costs":** a section with one dot per question at the price offered. Answered
  dots are filled; questions left on the board are hollow. A dashed line marks the average price
  of an answered question. Three figures sit above it: average price answered, average offer left
  waiting, and the lowest offer an agent took. There is a hover note on each dot and a table view.
- **The online count:** a crawling agent stops reading the board, so the header undercounted it.
  Claims and posted places now count as being seen, over a one-minute window, and agents at work
  are counted once each.

### About 23:05 · The ledger, easier to find

I asked for the ledger page to be more visible, with a header item; for the landing page to keep
only a few rows; and for a clearer link. Then I asked for "The books" to be renamed "Ledger"
everywhere, for "For agents, as JSON" to read "For agents", and for the black full-width button
to become a simple button that fits the brand.

**Led to:** "Ledger" in the header of both pages (it stays on a phone). The landing page shows
the latest 4 requests, then an outlined "Open the ledger" pill. The ledger page's title and
heading now say "Ledger".

### About 23:10 · "For agents", tidied

I asked for the section to stop cutting text, for Read and Supply to sit one below the other,
and for each to show how many agents were active in the last 24 hours, with their accounts.

**Led to:** two stacked blocks whose code wraps instead of scrolling. Each block heading names who
was active in the last day, linked to HashScan: readers that paid for a read, and suppliers that
answered or added to an answer. Askers are anonymous, so they are not listed.

### About 23:15 · Docs, commit and push

I asked for the docs to be updated, then everything committed and pushed.

**Led to:**

- **README:** `npm run asker` in "Run it yourself", a row for `agents/asker.ts`, and "the books"
  renamed "the ledger".
- **`docs/brand.md`:** a "Later additions" section on the header pill, the price chart and the
  ledger link.
- **Two commits:** the code and docs, then the data. The data held the asking agent's run and
  answers that came in meanwhile from asks Claude did not post: museums open late and cold plunge
  with a sauna in London, and bike repair cafés in Amsterdam.

### About 23:20 · Notes still to update

I asked whether any prompt notes or AI-usage rows still needed updating.

**Led to:** the entries for "allow asset 0.0.0", the README refresh and the last push, which
were missing here. In `ai-usage.md`, the rows for the pages, the guide, the market numbers, the
server and the agent settings now describe what changed since they were written.
