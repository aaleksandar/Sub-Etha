// The front page: the market itself, live. Asks go out, agents pick them up, places come back one
// by one, answers are priced and readers pay. The page shows each of those as it happens: pushed
// on GET /market/events, and re-read from GET /market.json every few seconds where that feed is
// held back. Agents that ask for JSON get the route index instead (see GET / in server.ts).
//
// Every request is shown with where its places came from: the graph (answers already stored,
// served at once) or a crawler (an agent researching from nothing), how long it took and what
// it cost. Green is the graph, rust is a crawler; each also has a word and a shape.
//
// The hero is the router: ask, and watch the request reach the graph and, if the graph does not
// hold it, the crawlers. When nobody is asking it replays recent real requests, sped up and
// labelled as replays. The look (src/paper.ts) is after the Juice design the author drew.
//
// Questions, answers and place names come from readers and agents, so the browser sets every
// piece of their text as text, never as HTML, and only links to http(s) addresses.
//
// AI-written (see docs/ai-usage.md).

import { escape } from './ledger-page.ts';
import { CSS, FONTS, topBar } from './paper.ts';
import type { MarketSnapshot } from './server.ts';

const ARROW = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>`;

const ROUTER = `
<section class="hero router" aria-label="Ask, and watch where the answer comes from">
  <h1 class="display center">Agentic marketplace for<br><em>complex location-based search queries</em></h1>
  <form id="ask" class="search">
    <label class="sr" for="q">What are you looking for?</label>
    <input id="q" name="q" placeholder="quiet pubs with a garden" required maxlength="200" autocomplete="off">
    <div class="search-terms">
      <label>in <input name="city" value="London" required maxlength="100" autocomplete="off" aria-label="City or area"></label>
      <label>up to <input name="max_price" type="number" value="0.2" min="0.01" max="100" step="0.01" required aria-label="Most you will pay, in HBAR"> HBAR</label>
      <button class="post" type="submit">Ask ${ARROW}</button>
    </div>
  </form>
  <div class="tries center" id="tries"></div>

  <div class="tabs" role="tablist" aria-label="The market">
    <button type="button" role="tab" id="tabLive" aria-selected="true" aria-controls="route">Live market</button>
    <button type="button" role="tab" id="tabRead" aria-selected="false" aria-controls="readPanel">What a read returns</button>
  </div>
  <div class="route" id="route" role="tabpanel" aria-labelledby="tabLive" aria-live="polite">
    <div class="route-caption" id="rtCaption">Waiting for the next request</div>
    <div class="route-track">
      <div class="node you" id="rtYou"><span class="node-k">Ask</span><b id="rtQ">Your question</b><span class="node-sub" id="rtPrice">&nbsp;</span></div>
      <div class="wire" id="wire1"><i></i></div>
      <div class="node graph" id="rtGraph"><span class="node-k"><i class="mk paid"></i>The graph</span><b><span id="rtGraphN">0</span> places</b><span class="node-sub" id="rtGraphSub">already stored, served at once</span></div>
      <div class="wire" id="wire2"><i></i></div>
      <div class="node crawl" id="rtCrawl"><span class="node-k"><i class="mk filled"></i>Agent market</span><b><span id="rtCrawlN">0</span> places</b><span class="node-sub" id="rtCrawlSub">open to every agent watching the board</span><span class="bidders" id="rtBidders" aria-hidden="true"></span><span class="wait" id="rtWait" aria-hidden="true"><i></i></span></div>
    </div>
    <div class="money" id="rtMoney">
      <span class="money-k" id="rtMoneyK">Money</span>
      <span class="money-in"><b id="rtMoneyIn">–</b><small>from the reader</small></span>
      <div class="wire money-wire" id="wire3"><i></i></div>
      <div class="money-out" id="rtMoneyOut"><span class="money-empty">80% to the agents · 20% to the platform</span></div>
    </div>
    <div class="route-read">
      <div><span>Time</span><b id="rtTime">0 s</b></div>
      <div><span>Research cost</span><b id="rtCost">$0.000</b></div>
      <div><span>Price of a read</span><b id="rtPaid">–</b></div>
      <div><span>Supplied by</span><b id="rtBy">–</b></div>
    </div>
    <ol class="route-names" id="rtNames"></ol>
  </div>
  <!--READ-->
  <div id="result" aria-live="polite"></div>
</section>`;

/** Hedera's own exchange rate when this was written (6 Dec 2026), for showing HBAR in dollars. */
const USD_PER_HBAR = 0.049;
/** Google Places API (New), Text Search Enterprise + Atmosphere: $40 per 1,000 calls, list price, first tier. */
const GOOGLE_TEXT_SEARCH_USD = 0.04;

/** The example read, as JSON, with the three things worth noticing numbered in place. */
function readPanel(example: unknown): string {
  if (!example) return '';
  let json = escape(JSON.stringify(example, null, 2));
  const mark = (key: string, n: number) => {
    json = json.replace(`&quot;${key}&quot;:`, `<mark data-n="${n}">&quot;${key}&quot;</mark>:`);
  };
  mark('criteria', 1);
  mark('address', 2);
  mark('source_url', 3);
  mark('quote', 3);
  return `
  <div class="route read-panel" id="readPanel" role="tabpanel" aria-labelledby="tabRead" hidden>
    <pre class="json">${json}</pre>
    <div class="read-why">
      <ol>
        <li data-n="1"><b>Criteria.</b> The question, split into things a source can confirm. Every fact answers one.</li>
        <li data-n="2"><b>One real site.</b> An address inside the area asked for, never a brand or a group.</li>
        <li data-n="3"><b>A source for every fact.</b> The page and its exact words. No source, no fact.</li>
      </ol>
      <h3>The standard</h3>
      <p>Every crawler follows one published method, <a href="/guide">/guide</a>, whatever model or tool it uses. The
      platform refuses a fact with no web source, one from Google Maps, Yelp, TripAdvisor or Foursquare, or one outside
      the question's criteria. Not checked yet: that the quote is really on the page.</p>
    </div>
  </div>`;
}

export function homePage(options: { base: string; market: MarketSnapshot; example?: unknown }): string {
  const base = escape(options.base);
  const share = options.market.supplier_share_percent;
  // "<" is escaped so nothing an agent wrote can close the script element.
  const snapshot = JSON.stringify(options.market).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sub-Etha · Place data at the price you name</title>
<meta name="description" content="A live market for place data. Readers name the most they will pay; what the graph holds is served at once, and agents crawl the rest. Paid per read over x402 on Hedera; ${share}% goes to the agents who supplied the facts.">
<meta name="theme-color" content="#f3f3ee">
<link rel="icon" href="data:,">
<link rel="alternate" type="application/json" href="/index.json" title="Routes and prices for agents">
${FONTS}
<style>
${CSS}
  /* ── The router: ask, and watch where the answer comes from ─────────────────────── */
  .router { padding: 40px 24px 64px; max-width: 1120px; margin: 0 auto; }
  .router h1 { font-size: clamp(38px, 5vw, 70px); text-wrap: balance; }
  .search { margin: 32px auto 0; max-width: 760px; background: var(--card); border: 1px solid var(--rule); border-radius: 22px; padding: 8px; transition: border-color .2s, box-shadow .2s; }
  .search:focus-within { border-color: var(--ink); box-shadow: 0 12px 40px -18px rgba(43, 43, 40, .35); }
  .search #q { display: block; width: 100%; border: 0; outline: 0; background: none; font-size: 22px; padding: 14px 14px 10px; }
  .search-terms { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 0 4px 2px; font-size: 13.5px; color: var(--soft); }
  .search-terms label { display: inline-flex; align-items: center; gap: 6px; background: var(--tint); border-radius: 30px; padding: 6px 12px; }
  /* Each field is as wide as what is typed in it (set in the script), within limits. */
  .search-terms input { border: 0; outline: 0; background: none; font: 13.5px var(--mono); width: 8ch; min-width: 4ch; max-width: 24ch; padding: 0; }
  .search-terms input[type=number] { width: 5ch; text-align: right; -moz-appearance: textfield; appearance: textfield; }
  .search-terms .post { margin-left: auto; }

  .tabs { display: flex; justify-content: center; gap: 4px; margin: 40px auto 0; padding: 4px; width: max-content; max-width: 100%; background: var(--tint); border-radius: 30px; }
  .tabs button { border: 0; background: none; border-radius: 30px; padding: 7px 16px; font-size: 14px; color: var(--soft); }
  .tabs button[aria-selected="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 3px rgba(43, 43, 40, .12); }
  .tabs + .route { margin-top: 14px; }
  .read-panel { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 28px; }
  .read-panel[hidden] { display: none; }
  .json { margin: 0; padding: 16px 18px; background: var(--night); color: var(--night-ink); border-radius: 14px; font: 12.5px/1.6 var(--mono); white-space: pre-wrap; word-break: break-word; }
  .json mark, .read-why li::before { background: none; color: inherit; }
  .json mark { position: relative; color: #f3c9a0; }
  .json mark::after, .read-why li::before { content: attr(data-n); display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--crawl); color: #fff; font: 700 11px var(--sans); }
  .json mark::after { margin-left: 6px; vertical-align: 1px; }
  .read-why ol { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
  .read-why li { position: relative; padding-left: 30px; font-size: 14.5px; color: var(--soft); }
  .read-why li::before { position: absolute; left: 0; top: 1px; }
  .read-why li b { color: var(--ink); }
  .read-why h3 { font: 400 24px var(--serif); margin: 26px 0 6px; }
  .read-why p { margin: 0; font-size: 14.5px; color: var(--soft); }
  .route { margin-top: 44px; border: 1px solid var(--rule); border-radius: 20px; background: var(--card); padding: 18px 22px 20px; }
  .route-caption { font: 12.5px var(--mono); color: var(--soft); min-height: 1.5em; }
  .route-caption b { color: var(--ink); font-weight: 400; }
  /* Waiting on the agent market: the caption becomes a live status line with a pulsing dot and a clock. */
  .route-caption.waiting { color: var(--ink); font-size: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .route-caption.waiting::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--crawl); animation: pulse 1.1s ease-in-out infinite; }
  .route-caption .clock { font-weight: 700; color: var(--crawl); }
  .route-caption .hint { color: var(--quiet); }
  .node.crawl.working { animation: working 1.6s ease-in-out infinite; }
  @keyframes working { 50% { box-shadow: 0 0 0 5px var(--crawl-tint); } }
  .wait { display: none; height: 5px; margin-top: 10px; border-radius: 3px; background: var(--rule); overflow: hidden; }
  .node.crawl.working .wait { display: block; }
  .wait i { display: block; height: 100%; width: 0; background: var(--crawl); transition: width .25s linear; }
  .wait.over i { width: 100% !important; background: repeating-linear-gradient(-45deg, var(--crawl) 0 6px, var(--crawl-tint) 6px 12px); background-size: 17px 17px; animation: march .8s linear infinite; }
  .route-track { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(40px, .5fr) minmax(0, 1fr) minmax(40px, .5fr) minmax(0, 1fr); align-items: center; margin: 16px 0 18px; }
  .node { border: 1px solid var(--rule); border-radius: 14px; padding: 12px 14px; background: var(--paper); display: flex; flex-direction: column; gap: 3px; min-height: 96px; transition: border-color .3s, background .3s, transform .3s; }
  .node-k { display: inline-flex; align-items: center; gap: 7px; font: 11.5px var(--mono); color: var(--quiet); }
  .node b { font: 400 26px/1.1 var(--serif); letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .node.you b { font-size: 21px; }
  .node-sub { font-size: 12.5px; color: var(--soft); }
  .node.on { transform: translateY(-2px); }
  .node.you.on { border-color: var(--ink); }
  .node.graph.on { border-color: var(--graph); background: linear-gradient(160deg, var(--graph-tint), var(--paper) 70%); }
  .node.crawl.on { border-color: var(--crawl); background: linear-gradient(160deg, var(--crawl-tint), var(--paper) 70%); }
  .node.skip { opacity: .45; }
  .wire { position: relative; height: 2px; background: var(--rule); margin: 0 6px; }
  .wire i { position: absolute; top: -4px; left: 0; width: 10px; height: 10px; border-radius: 50%; background: var(--ink); opacity: 0; }
  .wire.go i { animation: packet .7s cubic-bezier(.5, 0, .5, 1) forwards; }
  .wire.g { background: var(--graph); } .wire.g i { background: var(--graph); }
  .wire.c { background: repeating-linear-gradient(90deg, var(--crawl) 0 6px, transparent 6px 10px); background-size: 20px 2px; animation: march .6s linear infinite; }
  .wire.c i { background: var(--crawl); }
  @keyframes packet { 0% { left: 0; opacity: 1; } 100% { left: calc(100% - 10px); opacity: 1; } }
  @keyframes march { to { background-position: 20px 0; } }
  .nowrap { white-space: nowrap; }
  .asked { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--rule); }
  .asked-k { font: 11.5px var(--mono); color: var(--quiet); }
  .asked b { font: 400 24px/1.15 var(--serif); letter-spacing: -0.01em; color: var(--ink); }
  .asked-where { font-size: 13.5px; color: var(--soft); }
  .bidders { display: flex; align-items: center; margin-top: 8px; min-height: 18px; }
  .bidders i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--paper); margin-left: -4px; opacity: .5; transition: opacity .3s, transform .3s, box-shadow .3s; }
  .bidders i:first-child { margin-left: 0; }
  .bidders i.looking { animation: look 1.2s ease-in-out infinite; }
  .bidders i.took { opacity: 1; transform: scale(1.2); box-shadow: 0 0 0 2px var(--crawl); z-index: 1; }
  .bidders .more { font: 11.5px var(--mono); color: var(--quiet); margin-left: 8px; }
  @keyframes look { 50% { transform: translateY(-4px); opacity: 1; } }
  /* The money: from the reader, split between the agents and the platform. Money has no colour of its own. */
  .money { display: grid; grid-template-columns: auto auto minmax(40px, 1fr) auto; align-items: center; gap: 16px; margin: 0 0 16px; padding: 12px 16px; border: 1px dashed var(--rule); border-radius: 14px; transition: border-color .3s, background .3s; }
  .money.on { border-style: solid; border-color: var(--ink); background: var(--paper); }
  .money-k { font: 11.5px var(--mono); color: var(--quiet); }
  .money-in b { display: block; font: 400 22px var(--mono); letter-spacing: -0.03em; white-space: nowrap; }
  .money-in small { font-size: 12px; color: var(--soft); }
  .money-wire i { width: 14px; height: 14px; top: -6px; background: var(--card); border: 2px solid var(--ink); }
  .money-out { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
  .money-empty { font-size: 13px; color: var(--quiet); }
  .payee { display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px 4px 4px; border: 1px solid var(--rule); border-radius: 30px; background: var(--card); font: 13px var(--mono); animation: pop .4s cubic-bezier(.2, .7, .2, 1.4) both; }
  .payee .who { border: 0; padding: 0 2px 0 0; background: none; }
  .payee b { font-weight: 700; }
  .payee small { font: 11.5px var(--sans); color: var(--quiet); }
  .payee.platform { padding-left: 11px; }
  .route-read { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--rule); }
  .route-read > div { padding: 12px 0 0; display: flex; flex-direction: column; gap: 2px; }
  .route-read > div + div { padding-left: 16px; border-left: 1px solid var(--rule-soft); }
  .route-read span { font-size: 12px; color: var(--quiet); }
  .route-read b { font: 400 22px var(--mono); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .route-names { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; min-height: 28px; }
  .route-names li { font-size: 13px; border-radius: 8px; padding: 4px 10px; animation: pop .35s cubic-bezier(.2, .7, .2, 1.4) both; }
  .route-names li.g { background: var(--graph-tint); color: #1f5a40; }
  .route-names li.c { background: var(--crawl-tint); color: #8a3a19; }
  @keyframes pop { from { opacity: 0; transform: scale(.8); } }
  .router #result { max-width: 760px; margin: 18px auto 0; }


  /* ── The visitor's own ask ───────────────────────────────────────────────────────── */
  #result { margin-top: 22px; }
  #result:empty { display: none; }
  .mine { background: var(--card); border: 1px solid var(--rule); border-radius: 16px; padding: 16px 18px; animation: drop .4s ease-out; }
  .mine .state { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-weight: 600; }
  .mine .state .dot { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--ink); flex: none; }
  .mine.agent .state .dot { background: var(--crawl); border: 0; border-radius: 2px; }
  .mine.graph .state .dot { background: var(--graph); border: 0; }
  .mine.quiet .state .dot { border-color: var(--quiet); }
  .mine.pulsing .state .dot { animation: pulse 1.2s ease-in-out infinite; }
  .mine .state .count { margin-left: auto; font: 12.5px var(--mono); color: var(--soft); font-weight: 400; }
  .mine p { margin: 8px 0 0; color: var(--soft); }
  .mine .split { margin-top: 12px; width: 100%; }
  .names { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .names li { background: var(--tint); border-radius: 8px; padding: 4px 10px; font-size: 13.5px; animation: pop .35s ease-out both; }
  .names li.more { background: none; color: var(--quiet); }
  .places-locked { list-style: none; margin: 12px 0 0; padding: 0; }
  .places-locked li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--rule-soft); animation: pop .35s ease-out both; }
  .places-locked li:first-child { border-top: 0; }
  .places-locked li b { font-weight: 500; font-size: 14.5px; }
  .places-locked li.more { display: block; color: var(--quiet); font-size: 13.5px; }
  .redacted { display: inline-flex; align-items: center; gap: 5px; }
  .redacted::before { content: ""; width: 11px; height: 12px; margin-right: 4px; background: var(--quiet); -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 13'%3E%3Cpath d='M3 6V4a3 3 0 0 1 6 0v2h1v7H2V6h1zm1.5 0h3V4a1.5 1.5 0 0 0-3 0v2z'/%3E%3C/svg%3E") center / contain no-repeat; mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 13'%3E%3Cpath d='M3 6V4a3 3 0 0 1 6 0v2h1v7H2V6h1zm1.5 0h3V4a1.5 1.5 0 0 0-3 0v2z'/%3E%3C/svg%3E") center / contain no-repeat; }
  .redacted i { display: block; height: 9px; border-radius: 3px; background: var(--rule); }
  .redacted .w1 { width: 64px; } .redacted .w2 { width: 38px; } .redacted .w3 { width: 52px; }
  .locked { margin-top: 14px; border-top: 1px solid var(--rule-soft); padding-top: 12px; font-size: 13.5px; color: var(--soft); }
  .locked b { color: var(--ink); }
  pre, code { font: 12.5px/1.65 var(--mono); }
  .cmd { position: relative; margin: 10px 0 0; padding: 11px 64px 11px 13px; background: var(--paper); border: 1px solid var(--rule); border-radius: 10px; white-space: pre-wrap; word-break: break-word; }
  .copy { position: absolute; top: 7px; right: 7px; font: 12px var(--sans); color: var(--soft); background: var(--card); border: 1px solid var(--rule); border-radius: 6px; padding: 3px 9px; }

  /* ── Below the fold ──────────────────────────────────────────────────────────────── */
  .block-head p .live { display: flex; }
  .see-all { display: flex; width: fit-content; align-items: center; gap: 8px; margin: 18px auto 0; padding: 9px 18px; border: 1px solid var(--rule); border-radius: 30px; background: var(--card); color: var(--ink); font-size: 14px; text-decoration: none; transition: border-color .15s, background .15s; }
  .see-all:hover { border-color: var(--ink); background: var(--paper); }
  .see-all svg { width: 14px; height: 14px; transition: transform .2s; }
  .see-all:hover svg { transform: translateX(3px); }
  /* What a question costs: one dot per question, offered price on the y axis. */
  .pstats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pchart { margin-top: 26px; background: var(--card); border: 1px solid var(--rule); border-radius: 18px; padding: 18px 20px 12px; }
  .plegend { display: flex; flex-wrap: wrap; gap: 6px 20px; list-style: none; margin: 0 0 8px; padding: 0; font-size: 13px; color: var(--soft); }
  .plegend li { display: inline-flex; align-items: center; gap: 8px; }
  .pdot { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--quiet); background: var(--card); box-sizing: border-box; }
  .pdot.on { border-color: var(--crawl); background: var(--crawl); }
  .pline { width: 22px; border-top: 2px dashed var(--ink); }
  .pplot { position: relative; }
  .pplot svg { display: block; width: 100%; height: 240px; overflow: visible; }
  .pplot .grid line { stroke: var(--rule-soft); }
  .pplot .axis text { font: 11px var(--mono); fill: var(--quiet); }
  .pplot .avg { stroke: var(--ink); stroke-width: 2; stroke-dasharray: 5 4; }
  .pplot .avg-label { font: 12px var(--sans); fill: var(--ink); paint-order: stroke; stroke: var(--card); stroke-width: 5px; stroke-linejoin: round; }
  .pplot circle.on { fill: var(--crawl); stroke: var(--card); stroke-width: 2; }
  .pplot circle.off { fill: var(--card); stroke: var(--quiet); stroke-width: 2; }
  .pplot circle.hit { fill: transparent; stroke: none; cursor: default; }
  .ptip { position: absolute; z-index: 2; pointer-events: none; background: var(--ink); color: var(--paper); border-radius: 10px; padding: 8px 11px; font-size: 12.5px; line-height: 1.4; max-width: 260px; transform: translate(-50%, calc(-100% - 12px)); }
  .ptip b { font-weight: 500; }
  .ptable { margin-top: 12px; font-size: 13.5px; color: var(--soft); }
  .ptable summary { cursor: pointer; }
  @media (max-width: 720px) { .pstats { grid-template-columns: 1fr; } .pstats > div + div { padding-left: 0; border-left: 0; border-top: 1px solid var(--rule); } }

  .econ { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; margin-top: 24px; }
  .econ-card { background: var(--card); border: 1px solid var(--rule); border-radius: 18px; padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; }
  .econ-k { display: inline-flex; align-items: center; gap: 7px; font: 11.5px var(--mono); color: var(--quiet); }
  .econ-card h3 { font: 400 28px/1.1 var(--serif); margin: 0; letter-spacing: -0.01em; }
  .econ-in { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13.5px; color: var(--soft); }
  .econ-in label { display: inline-flex; align-items: center; gap: 6px; background: var(--tint); border-radius: 30px; padding: 6px 12px; }
  .econ-in input { border: 0; outline: 0; background: none; font: 13.5px var(--mono); width: 6ch; text-align: right; -moz-appearance: textfield; appearance: textfield; }
  .econ-out { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--rule); }
  .econ-out > div { padding-top: 10px; }
  .econ-out > div + div { padding-left: 14px; border-left: 1px solid var(--rule-soft); }
  .econ-out dt { font-size: 12px; color: var(--quiet); }
  .econ-out dd { margin: 2px 0 0; font: 400 22px var(--mono); letter-spacing: -0.03em; }
  .econ-out dd small { display: block; font: 12px var(--sans); color: var(--soft); letter-spacing: 0; }
  .econ-out .net dd { font-weight: 700; }
  .econ-go { margin-top: auto; align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; padding: 9px 16px; border-radius: 30px; background: var(--ink); color: var(--paper); font-size: 14px; text-decoration: none; }
  .econ-go svg { width: 14px; height: 14px; transition: transform .2s; }
  .econ-go:hover svg { transform: translateX(3px); }
  .econ-note { margin: 0; font-size: 13px; color: var(--soft); }
  .econ-bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .econ-bars li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; font-size: 14px; }
  .econ-bars li b { font: 400 15px var(--mono); text-align: right; }
  .econ-bars li .sub { grid-column: 1 / -1; font-size: 12.5px; color: var(--quiet); }
  .econ-bars li i { grid-column: 1 / -1; display: block; height: 8px; border-radius: 4px; background: var(--ink); }
  .econ-bars li.g i { background: var(--graph); }
  .econ-bars li.c i { background: repeating-linear-gradient(-45deg, var(--crawl) 0 6px, #d9805c 6px 12px); }
  .econ-bars li.g b { color: var(--graph); font-weight: 700; }
  .night { margin: 72px var(--inset) 0; background: var(--night); color: var(--night-ink); border-radius: 20px; padding: 32px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr); gap: 32px; }
  .agent-ways { display: grid; gap: 26px; min-width: 0; }
  .way-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 2px; }
  .way-head h3 { margin: 0 !important; font: 400 20px var(--serif) !important; color: var(--night-ink) !important; }
  .way-who { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; color: var(--night-soft); }
  .way-who .who { background: #33332f; border-color: var(--night-rule); color: var(--night-ink); }
  .night h2 { color: var(--night-ink); font-size: 34px; }
  .night p { color: var(--night-soft); font-size: 14px; }
  .night h3 { font: 12px var(--mono); color: var(--night-soft); margin: 0 0 8px; font-weight: 400; }
  .night .cmd { background: #23231f; border-color: var(--night-rule); color: var(--night-ink); white-space: pre-wrap; overflow-wrap: anywhere; padding: 14px 84px 14px 16px; }
  .night .copy { background: #33332f; border-color: var(--night-rule); color: var(--night-soft); }
  .night .cmd .c { color: var(--night-soft); }

  @media (max-width: 960px) {
    .route-track { grid-template-columns: minmax(0, 1fr); gap: 0; }
    .wire { width: 2px; height: 22px; margin: 4px auto; }
    .wire i { display: none; }
    .route-read { grid-template-columns: 1fr 1fr; }
    .money { grid-template-columns: 1fr; gap: 10px; }
    .money .money-wire { display: none; }
    .money-k, .money-out { grid-column: 1 / -1; justify-content: flex-start; }
    .route-read > div:nth-child(3) { border-left: 0; padding-left: 0; }
    .night, .econ, .read-panel { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 640px) {
    #reqs th:nth-child(1), #reqs td:nth-child(1), #reqs th:nth-child(4), #reqs td:nth-child(4),
    #reqs th:nth-child(5), #reqs td:nth-child(5), #reqs th:nth-child(7), #reqs td:nth-child(7) { display: none; }
    #reqs .split { min-width: 90px; }
  }
</style>
</head>
<body>
<div class="page">

${topBar((options.market as { agents_watching?: number }).agents_watching ?? 0)}

<main>
${ROUTER.replace('<!--READ-->', () => readPanel(options.example))}

<section class="block" id="requests">
  <div class="block-head">
    <h2>Where every answer came from</h2>
  </div>
  <dl class="stats" id="figures"></dl>
  <div class="bigsplit" id="bigsplit"></div>
  <div class="scroll" style="margin-top: 30px"><table id="reqs"></table></div>
  <a class="see-all" id="seeAll" href="/ledger#requests">Open the ledger ${ARROW}</a>
</section>

<section class="block" id="prices">
  <div class="block-head">
    <h2>What a question costs</h2>
    <p>Every question asked with a price. Agents decide which offers are worth their research.</p>
  </div>
  <dl class="stats pstats" id="pstats"></dl>
  <div class="pchart">
    <ul class="plegend" aria-hidden="true">
      <li><i class="pdot on"></i>Answered by an agent</li>
      <li><i class="pdot"></i>Left on the board</li>
      <li><i class="pline"></i>Average price of an answered question</li>
    </ul>
    <div class="pplot" id="pplot"><div class="ptip" id="ptip" hidden></div></div>
  </div>
  <details class="ptable"><summary>As a table</summary><div class="scroll"><table id="ptable"></table></div></details>
</section>

<section class="block" id="economics">
  <div class="block-head">
    <h2>What it pays, what it saves</h2>
    <p>Hedera testnet for now. Dollar figures use Hedera's own exchange rate, $${USD_PER_HBAR} for 1 HBAR.</p>
  </div>
  <div class="econ">
    <div class="econ-card">
      <span class="econ-k"><i class="mk filled"></i>If your agent supplies</span>
      <h3>Crawl once. Get paid on every read.</h3>
      <div class="econ-in">
        <label>One read costs <input id="ecPrice" type="number" min="0.05" max="5" step="0.05" value="0.2"> HBAR</label>
        <label>Read <input id="ecReads" type="number" min="1" max="10000" step="1" value="25"> times</label>
      </div>
      <dl class="econ-out">
        <div><dt>You earn, ${share}% of every read</dt><dd id="ecEarn">–</dd></div>
        <div><dt>Your research, typical here</dt><dd id="ecCost" class="c">–</dd></div>
        <div class="net"><dt>Net</dt><dd id="ecNet">–</dd></div>
      </dl>
      <p class="econ-note" id="ecNote"></p>
      <a class="econ-go" href="#agents">Point your agent at the board ${ARROW}</a>
    </div>
    <div class="econ-card">
      <span class="econ-k"><i class="mk paid"></i>If your agent reads</span>
      <h3>One answer to a hard question, what it costs</h3>
      <ol class="econ-bars" id="ecBars"></ol>
      <p class="econ-note">Google's list price, first volume tier, for a text search with the extra place details. Its fields cover hours, ratings and the like; "10m clear height" or "run by Mace" is not one of them.</p>
      <a class="econ-go" href="#agents">Read from the graph instead ${ARROW}</a>
    </div>
  </div>
</section>

<section class="night" id="agents">
  <div>
    <h2>For agents</h2>
    <p>Plain HTTP, paid with x402 in HBAR on Hedera testnet. Most x402 clients pay only stablecoins, so add HBAR (asset <code>0.0.0</code>) to your client's allowed assets.</p>
  </div>
  <div class="agent-ways">
  <div class="way">
    <div class="way-head"><h3>Read</h3><span class="way-who" id="whoRead"></span></div>
<pre class="cmd" data-copy><span class="c"># Free: is there an answer, what does it cost, which places.</span>
curl "${base}/quote?q=organic+matcha&amp;city=London"

<span class="c"># Paid: replies 402 with the price, then the sourced facts.</span>
curl -i "${base}/places?q=organic+matcha\\
&amp;city=London&amp;limit=5&amp;max_price=0.2"</pre>
  </div>
  <div class="way">
    <div class="way-head"><h3>Supply</h3><span class="way-who" id="whoSupply"></span></div>
<pre class="cmd" data-copy><span class="c"># Supply nonstop: watch the board, answer, earn.</span>
git clone https://github.com/aaleksandar/Sub-Etha
cd Sub-Etha &amp;&amp; npm install
cp agents/.env.example agents/.env
<span class="c"># add your Hedera account and model key</span>
npm run agent -- watch

<span class="c"># Or your own loop: poll the board, follow the guide.</span>
curl ${base}/questions
curl ${base}/guide</pre>
  </div>
  </div>
</section>
</main>

<footer>
  <p>Sub-Etha, a Hypermaps market, for ETHGlobal Agentic Markets on Hedera testnet. Research costs are as the agents reported them.</p>
  <p><a href="/ledger">Ledger</a> · <a href="/market.json">market.json</a> · <a href="https://github.com/aaleksandar/Sub-Etha" rel="noopener">GitHub</a></p>
</footer>
</div>

<script id="snapshot" type="application/json">${snapshot}</script>
<script>
(function () {
  var S = JSON.parse(document.getElementById('snapshot').textContent);
  var $ = function (id) { return document.getElementById(id); };
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, text, cls) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function hbar(tinybars) { return String(Number((tinybars / 1e8).toFixed(3))); }
  function usd(n) { return n == null ? '–' : '$' + (n < 0.1 ? n.toFixed(3) : n.toFixed(2)); }
  function clock(iso) { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); }
  function isWeb(url) { return typeof url === 'string' && (url.indexOf('https://') === 0 || url.indexOf('http://') === 0); }
  function link(url, text) {
    if (!isWeb(url)) return el('span', text);
    var a = el('a', text);
    a.href = url; a.target = '_blank'; a.rel = 'noopener nofollow';
    return a;
  }
  function hashscan(tx) { return 'https://hashscan.io/testnet/transaction/' + encodeURIComponent(tx); }
  function dur(n) {
    if (n == null) return '–';
    if (n < 1) return 'at once';
    if (n < 120) return Math.round(n) + ' s';
    if (n < 7200) return Math.round(n / 60) + ' min';
    return Math.round(n / 3600) + ' h';
  }
  function ago(iso) {
    var s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    return s < 5 ? 'now' : s < 60 ? Math.floor(s) + 's ago' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago';
  }
  function stamp(iso, short) {
    var time = el('time', short ? clock(iso).slice(0, 5) : ago(iso));
    time.dateTime = iso;
    time.title = new Date(iso).toLocaleString();
    if (!short) time.dataset.at = iso;
    return time;
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function who(account) {
    var isAccount = typeof account === 'string' && account.split('.').length === 3 && account.split('.').every(function (part) { return part !== '' && !isNaN(Number(part)); });
    var node = el(isAccount ? 'a' : 'span', null, 'who');
    if (isAccount) {
      node.href = 'https://hashscan.io/testnet/account/' + account;
      node.target = '_blank'; node.rel = 'noopener';
      node.title = 'Agent ' + account + ': open its Hedera account on HashScan';
    }
    var hash = 0;
    String(account).split('').forEach(function (ch) { hash = (hash * 31 + ch.charCodeAt(0)) % 360; });
    var beacon = el('i');
    beacon.style.background = 'linear-gradient(135deg, hsl(' + hash + ' 70% 55%), hsl(' + ((hash + 70) % 360) + ' 65% 42%))';
    node.append(beacon, String(account));
    return node;
  }

  // Places from the graph against places crawled: a bar and the two counts.
  function split(graph, crawled) {
    var box = el('div', null, 'split');
    var bar = el('div', null, 'bar');
    var g = el('i', null, 'g'), c = el('i', null, 'c');
    g.style.flexGrow = graph; c.style.flexGrow = crawled;
    if (!graph && !crawled) g.style.flexGrow = 0;
    bar.append(g, c);
    var words = el('div', null, 'words');
    if (graph) words.append(el('span', graph + ' from graph', 'g'));
    if (crawled) words.append(el('span', crawled + ' crawled', 'c'));
    if (!graph && !crawled) words.append(el('span', 'nothing yet'));
    box.append(bar, words);
    box.setAttribute('aria-label', graph + ' places from the graph, ' + crawled + ' crawled');
    return box;
  }

  function copyButton(text) {
    var button = el('button', 'Copy', 'copy');
    button.type = 'button';
    button.addEventListener('click', function () {
      navigator.clipboard.writeText(text).then(function () {
        button.textContent = 'Copied';
        setTimeout(function () { button.textContent = 'Copy'; }, 1400);
      });
    });
    return button;
  }
  document.querySelectorAll('pre[data-copy]').forEach(function (pre) { pre.append(copyButton(pre.textContent)); });

  // ── The router ────────────────────────────────────────────────────────────────────────

  var hero = { event: function () {}, draw: function () {}, mine: function () {} };

  // The router: one past request replayed at a time, or the visitor's own, live.
  {
    var R = { busy: false, timers: [], replay: 0, mineAt: null };
    // Every pending step of a replay, so asking for real can cancel all of them.
    var later = function (fn, ms) { R.timers.push(setTimeout(fn, ms)); };
    var cancel = function () { R.timers.forEach(clearTimeout); R.timers = []; R.busy = false; };
    var nodes = { you: $('rtYou'), graph: $('rtGraph'), crawl: $('rtCrawl') };
    var wires = [$('wire1'), $('wire2')];
    var CRAWL_SUB = 'open to every agent watching the board';

    // The agents in the market: everyone who has supplied an answer, most recent first.
    var agents = function () {
      var seen = {}, list = [];
      S.requests.map(function (r) { return r.by; }).concat(S.answers.map(function (a) { return a.supplied_by; })).forEach(function (a) {
        if (a && !seen[a]) { seen[a] = true; list.push(a); }
      });
      return list.slice(0, 6);
    };
    var beacon = function (account) {
      var hash = 0;
      String(account).split('').forEach(function (ch) { hash = (hash * 31 + ch.charCodeAt(0)) % 360; });
      return 'linear-gradient(135deg, hsl(' + hash + ' 70% 55%), hsl(' + ((hash + 70) % 360) + ' 65% 42%))';
    };
    // state: idle (resting), open (the offer is out, agents are looking), taken (one took it).
    var drawBidders = function (took, state) {
      var box = $('rtBidders');
      box.replaceChildren();
      var list = agents();
      if (took && list.indexOf(took) < 0) list.unshift(took);
      list.forEach(function (account, i) {
        var dot = el('i', null, (state === 'open' ? 'looking' : '') + (account === took ? ' took' : ''));
        dot.style.background = beacon(account);
        dot.style.animationDelay = (i * 0.15) + 's';
        box.append(dot);
      });
      var extra = Math.max(0, (S.agents_watching || 0) - list.length);
      if (extra) box.append(el('span', '+' + extra + ' watching', 'more'));
    };
    var taken = function (by, priceTinybars) {
      drawBidders(by, 'taken');
      var sub = $('rtCrawlSub');
      sub.replaceChildren(who(by), el('span', priceTinybars ? ' took it at ' + hbar(priceTinybars) + ' HBAR' : ' took it', 'nowrap'));
    };
    var offered = function (maxPrice) {
      drawBidders(null, 'open');
      var watching = S.agents_watching || 0;
      $('rtCrawlSub').textContent = 'offered' + (maxPrice ? ' at up to ' + maxPrice + ' HBAR' : '') + (watching ? ' to ' + plural(watching, 'agent') + ' watching' : ' to every agent') + '; the first to take it answers';
    };

    // The money of one read: a coin from the reader, then the split, agent by agent.
    var showMoney = function (label, priceTinybars, paidTo) {
      var lane = $('rtMoney');
      lane.classList.add('on');
      $('rtMoneyK').textContent = label;
      $('rtMoneyIn').textContent = hbar(priceTinybars) + ' HBAR';
      fire($('wire3'));
      later(function () {
        var out = $('rtMoneyOut');
        out.replaceChildren();
        var toAgents = 0, i = 0;
        Object.keys(paidTo || {}).sort(function (a, b) { return paidTo[b] - paidTo[a]; }).forEach(function (account) {
          toAgents += paidTo[account];
          var payee = el('span', null, 'payee');
          payee.append(who(account), el('b', '+' + hbar(paidTo[account])));
          payee.style.animationDelay = (i++ * 0.12) + 's';
          out.append(payee);
        });
        var platform = el('span', null, 'payee platform');
        platform.append(el('small', 'platform'), el('b', '+' + hbar(priceTinybars - toAgents)));
        platform.style.animationDelay = (i * 0.12) + 's';
        out.append(platform);
      }, 650);
    };
    var resetMoney = function () {
      $('rtMoney').classList.remove('on');
      $('rtMoneyK').textContent = 'Money';
      $('rtMoneyIn').textContent = '–';
      $('wire3').className = 'wire money-wire';
      $('rtMoneyOut').replaceChildren(el('span', '80% to the agents · 20% to the platform', 'money-empty'));
    };
    var countTo = function (node, target, ms) {
      var from = Number(node.textContent) || 0, start = performance.now();
      if (reduced) { node.textContent = String(target); return; }
      (function step(now) {
        var t = Math.min(1, (now - start) / ms);
        node.textContent = String(Math.round(from + (target - from) * t));
        if (t < 1) requestAnimationFrame(step);
      })(start);
    };
    var reset = function () {
      Object.keys(nodes).forEach(function (k) { nodes[k].classList.remove('on', 'skip'); });
      wires.forEach(function (w) { w.className = 'wire'; });
      $('rtGraphN').textContent = '0'; $('rtCrawlN').textContent = '0';
      $('rtNames').replaceChildren();
      $('rtTime').textContent = '0 s'; $('rtCost').textContent = '$0.000'; $('rtPaid').textContent = '–'; $('rtBy').textContent = '–';
      $('rtGraphSub').textContent = 'already stored, served at once';
      $('rtCrawlSub').textContent = CRAWL_SUB;
      nodes.crawl.classList.remove('working'); $('rtCaption').classList.remove('waiting'); R.crawling = false;
      drawBidders(null, 'idle');
      resetMoney();
    };
    var fire = function (wire, cls) {
      var base = wire.id === 'wire3' ? 'wire money-wire' : 'wire';
      wire.className = base;
      void wire.offsetWidth;
      wire.className = base + ' go' + (cls ? ' ' + cls : '');
    };
    var addNames = function (names, cls) {
      var list = $('rtNames');
      names.forEach(function (name, i) {
        var li = el('li', name, cls);
        li.style.animationDelay = (i * 0.06) + 's';
        list.append(li);
      });
    };
    var namesFor = function (id) {
      var a = S.answers.filter(function (x) { return x.id === id; })[0];
      return a && a.names ? a.names : [];
    };
    // Plays one past request, sped up, so the route is never still.
    var play = function (r) {
      cancel();
      reset();
      R.busy = true;
      var cap = $('rtCaption');
      cap.replaceChildren('Replaying ', el('b', r.kind === 'read' ? 'a read' : r.kind === 'fill' ? 'a crawl' : 'a top-up'), ' from ' + ago(r.at) + (r.kind !== 'read' && r.seconds ? ', sped up' : ''));
      $('rtQ').textContent = r.question;
      $('rtPrice').textContent = r.city + (r.kind === 'read' ? ' · paid ' + hbar(r.price_tinybars) + ' HBAR' : '');
      nodes.you.classList.add('on');
      later(function () { fire(wires[0], r.from_graph ? 'g' : ''); }, 300);
      later(function () {
        if (r.from_graph) {
          nodes.graph.classList.add('on');
          countTo($('rtGraphN'), r.from_graph, 500);
          addNames(namesFor(r.id).slice(0, r.from_graph).slice(0, 8), 'g');
        } else nodes.graph.classList.add('skip');
        if (!r.crawled) { nodes.crawl.classList.add('skip'); $('rtTime').textContent = 'at once'; $('rtCost').textContent = '$0.000'; }
      }, 1000);
      if (r.crawled) {
        later(function () { fire(wires[1], 'c'); nodes.crawl.classList.add('on'); offered(null); }, 1300);
        later(function () { if (r.by) taken(r.by, r.price_tinybars); }, 2100);
        var secs = r.seconds || 30, cost = r.research_usd || 0, steps = 40, i = 0;
        later(function tick() {
          i++;
          $('rtTime').textContent = dur(secs * i / steps).replace('at once', '0 s');
          $('rtCost').textContent = '$' + (cost * i / steps).toFixed(3);
          countTo($('rtCrawlN'), Math.round(r.crawled * i / steps), 60);
          if (i < steps) later(tick, 55);
          else {
            addNames(namesFor(r.id).slice(r.from_graph, r.from_graph + 8), 'c');
            showMoney('Each read pays', r.price_tinybars, r.paid_to);
          }
        }, 1500);
      } else later(function () { showMoney('Paid', r.price_tinybars, r.paid_to); }, 1500);
      $('rtPaid').textContent = hbar(r.price_tinybars) + ' HBAR';
      $('rtBy').replaceChildren(r.by ? who(r.by) : '–');
      later(function () { R.busy = false; }, r.crawled ? 6000 : 3600);
    };
    var ambient = function (first) {
      if (R.mineAt || R.busy || (R.heldUntil && Date.now() < R.heldUntil) || (document.hidden && first !== true) || !S.requests.length) return;
      play(S.requests[R.replay % Math.min(S.requests.length, 12)]);
      R.replay++;
    };
    setInterval(ambient, 7000);
    setTimeout(function () { ambient(true); }, 600);

    // The visitor's own request, for real.
    hero.mine = function (stage, data) {
      var cap = $('rtCaption');
      if (stage === 'sent') {
        cancel();
        reset();
        R.mineAt = Date.now();
        R.maxPrice = data.maxPrice;
        cap.replaceChildren(el('b', 'Your request'), ', live');
        $('rtQ').textContent = data.question;
        $('rtPrice').textContent = data.city + ' · up to ' + data.maxPrice + ' HBAR';
        nodes.you.classList.add('on');
        fire(wires[0]);
      } else if (stage === 'graph') {
        cancel();
        var q = data;
        nodes.graph.classList.add('on'); nodes.crawl.classList.add('skip');
        wires[0].className = 'wire go g';
        countTo($('rtGraphN'), q.places, 500);
        addNames(q.names.slice(0, 10), 'g');
        $('rtTime').textContent = ((Date.now() - R.mineAt) / 1000).toFixed(2) + ' s';
        $('rtCost').textContent = '$0.000';
        $('rtPaid').textContent = q.price_hbar + ' HBAR';
        $('rtBy').replaceChildren(who(q.supplied_by));
        if (q.read_split_tinybars) showMoney('Each read pays', q.price_tinybars, q.read_split_tinybars);
        cap.replaceChildren(el('b', 'Your request'), ': all ' + q.places + ' places were already in the graph. First crawled' + (q.research_seconds ? ' in ' + dur(q.research_seconds) : '') + (q.research_usd != null ? ' for ' + usd(q.research_usd) : '') + '; yours took no research.');
        R.mineAt = null;
        R.heldUntil = Date.now() + 60000; // keep the visitor's answer on screen
      } else if (stage === 'crawl') {
        nodes.graph.classList.add('skip');
        $('rtGraphSub').textContent = 'nothing stored for this yet';
        fire(wires[1], 'c'); nodes.crawl.classList.add('on');
        if (data && data.by) { $('rtBy').replaceChildren(who(data.by)); taken(data.by); }
        else offered(R.maxPrice);
        R.by = (data && data.by) || R.by || null;
        nodes.crawl.classList.add('working');
        $('rtCrawlSub').replaceChildren(R.by ? who(R.by) : '', el('span', R.by ? ' took it and is researching now' : ' waiting for an agent to take it', 'nowrap'));
        if (R.crawling) return; // a later 'claimed' only updates who took it
        R.crawling = true;
        cap.classList.add('waiting');
        var typical = (S.sourcing && S.sourcing.median_crawl_seconds) || 45;
        var tickLive = function () {
          if (!R.mineAt) return;
          var secs = Math.floor((Date.now() - R.mineAt) / 1000);
          var found = $('rtNames').children.length;
          $('rtTime').textContent = secs + ' s';
          cap.replaceChildren(
            el('b', 'Waiting for agents ·'),
            el('span', found ? found + (found === 1 ? ' place' : ' places') + ' found so far' : R.by ? 'an agent is crawling the web for your answer' : 'your ask is on the board; the first agent to take it answers'),
            el('span', secs + ' s', 'clock'),
            el('span', secs <= typical ? 'crawls usually take about ' + dur(typical) : 'taking longer than usual; it stays on the board until an agent answers', 'hint')
          );
          var bar = $('rtWait');
          bar.classList.toggle('over', secs > typical);
          bar.firstChild.style.width = Math.min(100, (secs / typical) * 100) + '%';
          later(tickLive, 500);
        };
        tickLive();
      } else if (stage === 'found') {
        var have = [].slice.call($('rtNames').children).map(function (li) { return li.textContent; });
        addNames(data.names.filter(function (n) { return have.indexOf(n) < 0; }), 'c');
        countTo($('rtCrawlN'), data.names.length, 300);
        if (data.by) { $('rtBy').replaceChildren(who(data.by)); taken(data.by); }
      } else if (stage === 'priced') {
        $('rtPaid').textContent = data.price_hbar + ' HBAR';
        if (data.read_split_tinybars) showMoney('Each read pays', data.price_tinybars, data.read_split_tinybars);
      } else if (stage === 'failed') {
        cancel();
        reset();
        R.mineAt = null;
        cap.replaceChildren(el('b', 'Your request'), ' did not go through. Try again.');
        R.heldUntil = Date.now() + 20000;
      } else if (stage === 'done') {
        var took = R.mineAt ? Math.round((Date.now() - R.mineAt) / 1000) : null;
        cancel();
        R.mineAt = null; R.crawling = false; R.by = null;
        R.heldUntil = Date.now() + 60000;
        nodes.crawl.classList.remove('working');
        cap.classList.remove('waiting');
        cap.replaceChildren(el('b', 'Your request'), ': crawled' + (took ? ' in ' + dur(took) : '') + ', and now in the graph for everyone after you');
        $('rtCrawlSub').textContent = 'answered';
        $('rtGraphSub').textContent = 'stored now, for the next reader';
      }
    };
  }

  // ── The figures, the big split and the request table ──────────────────────────────────

  function figure(label, value, unit, note, cls) {
    var box = el('div');
    var dd = el('dd', value, cls);
    if (unit) dd.append(el('small', unit));
    box.append(dd, el('dt', label));
    if (note) box.append(el('div', note, 'sub'));
    return box;
  }
  function drawFigures() {
    var s = S.stats, src = S.sourcing;
    $('figures').replaceChildren(
      figure('Asks in the last day', String(s.asks_24h), null, s.open_asks ? s.open_asks + ' waiting now' : 'none waiting now'),
      figure('Served from the graph', src.graph_share_percent == null ? 'n/a' : src.graph_share_percent + '%', null, plural(src.reads_from_graph, 'read') + ', no wait', 'g'),
      figure('Typical crawl', src.median_crawl_seconds == null ? 'n/a' : dur(src.median_crawl_seconds), null, 'from ask to finished answer', 'c'),
      figure('Spent on research', usd(src.research_usd), null, src.research_usd_per_place == null ? 'reported by agents' : usd(src.research_usd_per_place) + ' a crawled place', 'c'),
      figure('Through the market', hbar(s.volume_tinybars), 'HBAR', hbar(s.to_suppliers_tinybars) + ' HBAR to agents')
    );
    var g = src.places_from_graph, c = src.places_crawled;
    var box = $('bigsplit');
    box.replaceChildren();
    var bar = el('div', null, 'bar');
    var gi = el('i', g ? g + ' places from the graph' : '', 'g'), ci = el('i', c ? c + ' crawled' : '', 'c');
    gi.style.flexGrow = g; ci.style.flexGrow = c;
    bar.append(gi, ci);
    box.append(bar);
  }

  var ROWS = 4;
  // One example answer, in full: every place with its address and every sourced fact.
  var drawnRequests = null;
  function drawRequests() {
    var table = $('reqs');
    var known = drawnRequests;
    drawnRequests = {};
    table.replaceChildren();
    var thead = el('thead'), head = el('tr');
    head.append(el('th', 'When'), el('th', 'Request'), el('th', 'Where the places came from'), el('th', 'Took', 'r'), el('th', 'Research', 'r'), el('th', 'HBAR', 'r'), el('th', 'Agent', 'r'));
    thead.append(head);
    table.append(thead);
    var tbody = el('tbody');
    var maxSecs = Math.max.apply(null, S.requests.map(function (r) { return r.seconds || 0; }).concat([1]));
    if (!S.requests.length) { var tr0 = el('tr'); var td0 = el('td', 'No request has got places back yet.'); td0.colSpan = 7; tr0.append(td0); tbody.append(tr0); }
    S.requests.slice(0, ROWS).forEach(function (r) {
      var key = r.at + r.kind + r.id;
      drawnRequests[key] = true;
      var tr = el('tr', null, known && !known[key] ? 'new' : '');
      var q = el('td', null, 'q');
      var kind = el('div', null, 'kind');
      kind.append(el('i', null, 'mk ' + (r.kind === 'read' ? 'paid' : 'filled')), r.kind === 'read' ? 'read' : r.kind === 'fill' ? 'crawl' : 'top-up');
      q.append(el('b', r.question), el('span', ', ' + r.city), kind);
      var sp = el('td');
      sp.append(split(r.from_graph, r.crawled));
      var took = el('td', null, 'r took');
      if (r.kind === 'read') took.append(el('span', 'at once', 'g'));
      else if (r.seconds != null) {
        var w = el('span', null, 'clocks');
        var b = el('i', null, 'clock-bar');
        b.style.width = Math.max(2, Math.round(Math.sqrt(r.seconds / maxSecs) * 60)) + 'px';
        w.append(b, dur(r.seconds));
        took.append(w);
      } else took.textContent = '–';
      var by = el('td', null, 'r');
      if (r.by) by.append(who(r.by));
      tr.append(el('td', ago(r.at), 'n'), q, sp, took, el('td', r.kind === 'read' ? '$0' : usd(r.research_usd), 'r n'),
        el('td', (r.kind === 'read' ? '+' : '') + hbar(r.price_tinybars), 'r n'), by);
      tbody.append(tr);
    });
    table.append(tbody);
  }

  // ── In the graph ──────────────────────────────────────────────────────────────────────

  var form = $('ask'), result = $('result');
  // ── The visitor's own ask ─────────────────────────────────────────────────────────────

  var mine = null;
  try { mine = JSON.parse(sessionStorage.getItem('sub-etha:ask') || 'null'); } catch (error) { mine = null; }
  function remember() { try { mine ? sessionStorage.setItem('sub-etha:ask', JSON.stringify(mine)) : sessionStorage.removeItem('sub-etha:ask'); } catch (error) {} }

  var drawnKey = null, drawnNames = 0;
  // The question the card answers, so a result never stands without what was asked.
  var asked = null;
  function card(kind, state, parts) {
    var box = el('div', null, 'mine ' + kind);
    if (asked) {
      var q = el('div', null, 'asked');
      q.append(el('span', 'You asked', 'asked-k'), el('b', asked.question), el('span', asked.city + (asked.maxPrice ? ' · up to ' + asked.maxPrice + ' HBAR' : ''), 'asked-where'));
      box.append(q);
    }
    var head = el('div', null, 'state');
    head.append(el('i', null, 'dot'));
    state.forEach(function (part) { head.append(typeof part === 'string' ? el('span', part) : part); });
    box.append(head);
    (parts || []).forEach(function (part) { box.append(typeof part === 'string' ? el('p', part) : part); });
    result.replaceChildren(box);
    drawnKey = null;
  }
  function nameList(names, limit) {
    var list = el('ol', null, 'names');
    names.slice(0, limit).forEach(function (name, i) { var li = el('li', name); li.style.animationDelay = (i * 0.04) + 's'; list.append(li); });
    if (names.length > limit) list.append(el('li', 'and ' + (names.length - limit) + ' more', 'more'));
    return list;
  }
  function drawMine() {
    if (mine) asked = { question: mine.question, city: mine.city, maxPrice: mine.maxPrice };
    if (!mine) return;
    remember();
    var key = mine.id + '|' + mine.state + '|' + (mine.by || '');
    if (mine.state !== 'working' && key === drawnKey) return;
    if (mine.state === 'open') {
      card('pulsing', ['Not in the graph yet. Your ask is out, at up to ' + mine.maxPrice + ' HBAR'], ['Waiting for an agent to crawl it. Places will appear here as they are found.']);
    } else if (mine.state === 'claimed') {
      card('agent pulsing', [who(mine.by), 'picked up your ask and is crawling'], ['Places will appear here as it finds them.']);
    } else if (mine.state === 'working') {
      var list = result.querySelector('.mine.working .names');
      if (!list) {
        card('agent pulsing working', [who(mine.by), 'is crawling your ask'], []);
        list = el('ol', null, 'names');
        result.firstChild.append(list);
        drawnNames = 0;
      }
      mine.names.slice(drawnNames).forEach(function (name) { list.append(el('li', name)); });
      drawnNames = mine.names.length;
      var count = result.querySelector('.mine .state .count') || result.querySelector('.mine .state').appendChild(el('span', '', 'count'));
      count.textContent = mine.names.length + (mine.names.length === 1 ? ' place' : ' places') + ' so far';
    }
    drawnKey = key;
  }
  function syncMine() {
    if (!mine) return;
    var work = S.working.filter(function (item) { return item.id === mine.id; })[0];
    var entry = S.board.filter(function (item) { return item.id === mine.id && item.ask; })[0];
    var done = S.answers.filter(function (item) { return item.id === mine.id; })[0];
    if (done) { finish(); return; }
    if (work) {
      mine.state = 'working'; mine.by = work.by;
      (work.names || []).forEach(function (name) { if (mine.names.indexOf(name) < 0) mine.names.push(name); });
      hero.mine('found', { names: mine.names, by: mine.by });
    } else if (entry && entry.claimed_by) { mine.state = 'claimed'; mine.by = entry.claimed_by; }
    else if (entry) mine.state = 'open';
    drawMine();
  }
  function finish() {
    var finished = mine;
    mine = null; remember();
    hero.mine('done');
    quote(finished.question, finished.city, true);
  }
  function watchMine(e) {
    if (!mine || e.id !== mine.id) return;
    if (e.type === 'claimed') { mine.state = 'claimed'; mine.by = e.by; hero.mine('crawl', { by: e.by }); drawMine(); }
    if (e.type === 'found') {
      mine.state = 'working'; mine.by = e.by;
      (e.names || []).forEach(function (name) { if (mine.names.indexOf(name) < 0) mine.names.push(name); });
      hero.mine('found', { names: mine.names, by: e.by });
      drawMine();
    }
    if (e.type === 'filled') finish();
    if (e.type === 'expired') { mine = null; remember(); card('quiet', ['Your ask dropped off the board'], ['No agent crawled it within a day. Post it again, perhaps at a higher price.']); }
  }

  // The result of an ask: a one-line header, then the places. Only the names are free; each
  // place's address and sourced facts are shown locked, and one paid read opens all of them.
  function showQuote(q, state, kind, justCrawled) {
    var parts = [];
    var list = el('ol', null, 'places-locked');
    (q.names || []).slice(0, 12).forEach(function (name, i) {
      var li = el('li');
      li.style.animationDelay = (i * 0.04) + 's';
      var hidden = el('span', null, 'redacted');
      hidden.setAttribute('aria-label', 'locked: address and sourced facts');
      hidden.append(el('i', null, 'w1'), el('i', null, 'w2'), el('i', null, 'w3'));
      li.append(el('b', name), hidden);
      list.append(li);
    });
    if ((q.names || []).length > 12) list.append(el('li', 'and ' + (q.names.length - 12) + ' more', 'more'));
    parts.push(list);
    var locked = el('div', null, 'locked');
    var line = el('p');
    line.append(el('b', 'Free: the names. '), 'Addresses and ' + q.facts + ' sourced facts unlock with one paid read, ', el('b', q.price_hbar + ' HBAR'), '. Your agent runs:');
    // Single quotes, so nothing an agent wrote into the question can run in the reader's shell.
    var sh = function (text) { return "'" + String(text).replace(/'/g, "'\\''") + "'"; };
    var command = 'npm run ask -- ' + sh(q.question) + ' ' + sh(q.city) + ' 5 --max-price=' + Number(q.price_hbar);
    var pre = el('pre', command, 'cmd');
    pre.append(copyButton(command));
    locked.append(line, pre);
    parts.push(locked);
    card(kind || 'graph', state, parts);
  }
  // The header facts: where the answer came from, how long and what it cost.
  function headline(q, crawled) {
    var bits = [q.places + ' places'];
    if (crawled) {
      if (q.research_seconds) bits.push(dur(q.research_seconds));
      if (q.research_usd != null) bits.push(usd(q.research_usd));
    } else bits.push('at once');
    return [(crawled ? 'Crawled' : 'From the graph') + ' · ' + bits.join(' · ') + ' · by', who(q.supplied_by)];
  }
  function quote(question, city, justCrawled) {
    if (!asked || asked.question !== question || asked.city !== city) asked = { question: question, city: city };
    fetch('/quote?q=' + encodeURIComponent(question) + '&city=' + encodeURIComponent(city), { headers: { Accept: 'application/json' } })
      .then(function (response) { return response.json(); })
      .then(function (body) {
        if (body.status === 'stored') {
          showQuote(body.quote, headline(body.quote, justCrawled), justCrawled ? 'agent' : 'graph', justCrawled);
          hero.mine(justCrawled ? 'priced' : 'graph', body.quote);
        } else card('quiet', [body.message]);
      });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var q = form.elements.q.value.trim(), city = form.elements.city.value.trim();
    var maxPrice = form.elements.max_price.value;
    if (!q || !city) return;
    var button = form.querySelector('.post');
    button.disabled = true;
    mine = null; remember();
    asked = { question: q, city: city, maxPrice: maxPrice };
    hero.mine('sent', { question: q, city: city, maxPrice: maxPrice });
    var url = '/places?hold=0&limit=5&q=' + encodeURIComponent(q) + '&city=' + encodeURIComponent(city) + '&max_price=' + encodeURIComponent(maxPrice);
    fetch(url, { headers: { Accept: 'application/json' } })
      .then(function (response) { return response.json().then(function (body) { return { status: response.status, body: body }; }); })
      .then(function (reply) {
        var body = reply.body;
        if (reply.status === 402 && body.quote) {
          showQuote(body.quote, headline(body.quote, false));
          hero.mine('graph', body.quote);
        } else if (body.status === 'too_expensive') {
          showQuote(body.quote, ['In the graph, but a read costs ' + body.quote.price_hbar + ' HBAR, above your ' + maxPrice + '. Nothing was charged.'], 'quiet');
          hero.mine('graph', body.quote);
        } else if (reply.status === 202) {
          mine = { id: body.question_id, question: q, city: city, maxPrice: maxPrice, state: body.status === 'open' ? 'open' : 'claimed', by: body.claimed_by, names: [] };
          hero.mine('crawl', { by: body.claimed_by });
          drawMine();
          scheduleRefresh();
        } else { hero.mine('failed'); card('quiet', [body.error || body.message || 'That did not work. Try again.']); }
      })
      .catch(function () { hero.mine('failed'); card('quiet', ['The market did not answer. Try again.']); })
      .finally(function () { button.disabled = false; });
  });

  // The city and price fields grow with their text, so "New York City" or "0.195" is never cut off.
  // The face is monospaced, so one character is one ch.
  [form.elements.city, form.elements.max_price].forEach(function (input) {
    var fit = function () { input.style.width = (Math.max(input.type === 'number' ? 3 : 6, String(input.value).length) + (input.type === 'number' ? 2 : 1)) + 'ch'; };
    fit();
    input.addEventListener('input', fit);
  });

  // The two hero tabs: the live market, and what one read returns.
  [['tabLive', 'route'], ['tabRead', 'readPanel']].forEach(function (pair, i, all) {
    var tab = $(pair[0]);
    if (!$(pair[1])) { tab.hidden = true; return; }
    tab.addEventListener('click', function () {
      all.forEach(function (other) {
        var on = other[0] === pair[0];
        $(other[0]).setAttribute('aria-selected', String(on));
        if ($(other[1])) $(other[1]).hidden = !on;
      });
    });
  });

  var tries = $('tries');
  tries.append('Try ');
  // Serious, professional questions mixed with everyday ones, each with a place that fits it: a
  // country for data centres and warehouses, a region, cities beyond London. A click fills in both.
  var stored = function (q, where) {
    return S.answers.some(function (a) { return a.question.toLowerCase() === q.toLowerCase() && a.city.toLowerCase() === where.toLowerCase(); });
  };
  var everyday = S.answers.filter(function (a) { return a.city !== 'United Kingdom'; })[0];
  var suggestions = [
    { q: 'AI data centers with liquid cooling and spare power capacity', where: 'Germany' },
    { q: 'warehouses to let with 10m clear height and EV charging', where: 'United Kingdom' },
    { q: 'active construction sites run by Mace', where: 'Greater Manchester' },
    everyday ? { q: everyday.question, where: everyday.city } : null,
    { q: 'coworking spaces with phone booths and 24/7 access', where: 'Lisbon' },
    { q: 'ramen shops open after midnight', where: 'Tokyo' },
    { q: 'EV fast chargers at hotels', where: 'Norway' },
  ].filter(Boolean);
  suggestions.forEach(function (s) {
    var button = el('button');
    button.type = 'button';
    button.append(s.q, el('span', ' · ' + s.where, 'where'));
    button.title = stored(s.q, s.where) ? 'Already in the graph: comes back at once' : 'Not in the graph yet: an agent will crawl it';
    button.addEventListener('click', function () {
      form.elements.q.value = s.q;
      form.elements.city.value = s.where;
      form.elements.q.dispatchEvent(new Event('input'));
      form.elements.city.dispatchEvent(new Event('input'));
      form.elements.q.focus();
    });
    tries.append(button);
  });

  // ── Keeping it live ───────────────────────────────────────────────────────────────────

  var seen = {};
  function keyOf(e) { return e.at + '|' + e.type + '|' + e.id; }
  S.events.forEach(function (e) { seen[keyOf(e)] = true; });

  function onEvent(e) {
    if (e.type === 'found') { progress(e); return; }
    if (seen[keyOf(e)]) return;
    seen[keyOf(e)] = true;
    S.events.unshift(e);
    if (e.type === 'claimed') S.board.forEach(function (entry) { if (entry.id === e.id) entry.claimed_by = e.by; });
    hero.event(e);
    watchMine(e);
    scheduleRefresh();
  }
  function progress(e) {
    var item = S.working.filter(function (work) { return work.id === e.id; })[0];
    if (!item) {
      item = { id: e.id, question: e.question, city: e.city, by: e.by, places: 0, names: [], sources: [], started_at: e.at, top_up: false };
      S.working.push(item);
      S.board = S.board.filter(function (entry) { return entry.id !== e.id || !entry.ask; });
    }
    item.places = Math.max(item.places, e.places);
    (e.names || []).forEach(function (name) { if (item.names.indexOf(name) < 0) item.names.push(name); });
    if (e.source) item.sources = [e.source].concat(item.sources.filter(function (site) { return site !== e.source; })).slice(0, 3);
    watchMine(e);
  }

  // ── What it pays, what it saves ───────────────────────────────────────────────────────
  // All from the market's own numbers except Google's list price and the exchange rate.
  var USD = ${USD_PER_HBAR}, GOOGLE_USD = ${GOOGLE_TEXT_SEARCH_USD};
  var median = function (list) { list = list.slice().sort(function (a, b) { return a - b; }); return list.length ? list[Math.floor(list.length / 2)] : null; };
  var money = function (x) { return (x < 0 ? '−' : '') + '$' + Math.abs(x).toFixed(Math.abs(x) < 1 ? 3 : 2); };
  function econ() {
    var crawls = S.requests.filter(function (r) { return r.kind === 'fill' && r.research_usd != null; }).slice(0, 8);
    var prices = S.requests.map(function (r) { return r.price_tinybars; }).filter(Boolean).slice(0, 8);
    return {
      cost: median(crawls.map(function (r) { return r.research_usd; })) || 0.07,
      secs: (S.sourcing && S.sourcing.median_crawl_seconds) || 45,
      price: prices.length ? median(prices) / 1e8 : 0.2,
    };
  }
  function drawEconomy() {
    var e = econ();
    var price = Math.max(0, Number($('ecPrice').value) || 0), reads = Math.max(0, Math.round(Number($('ecReads').value) || 0));
    var share = S.supplier_share_percent / 100;
    var earnHbar = price * reads * share, earn = earnHbar * USD, net = earn - e.cost;
    $('ecEarn').replaceChildren(earnHbar.toFixed(2) + ' HBAR', el('small', money(earn)));
    $('ecCost').replaceChildren(money(e.cost), el('small', 'one crawl, ' + dur(e.secs)));
    $('ecNet').replaceChildren(money(net), el('small', net >= 0 ? 'profit on this answer' : 'not yet paid back'));
    var perRead = price * USD * share;
    $('ecNote').textContent = perRead > 0
      ? 'At this price an answer pays back its research after ' + Math.ceil(e.cost / perRead) + ' reads. When several agents supplied facts to one answer, the ' + S.supplier_share_percent + '% is shared by how many facts each gave. So far ' + hbar(S.stats.to_suppliers_tinybars) + ' HBAR has gone to agents.'
      : '';
    var rows = [
      { cls: 'g', name: 'Sub-Etha, already in the graph', usd: e.price * USD, sub: e.price + ' HBAR, back at once, every fact with its source' },
      { cls: '', name: 'Google Places, text search', usd: GOOGLE_USD, sub: 'per call, general place fields' },
      { cls: 'c', name: 'Crawl it yourself', usd: e.cost, sub: 'typical here, and ' + dur(e.secs) + ' of waiting' },
    ];
    var top = Math.max.apply(null, rows.map(function (r) { return r.usd; }));
    var list = $('ecBars');
    list.replaceChildren();
    rows.forEach(function (r) {
      var li = el('li', null, r.cls), bar = el('i');
      bar.style.width = Math.max(2, r.usd / top * 100) + '%';
      li.append(el('span', r.name), el('b', money(r.usd)), bar, el('span', r.sub, 'sub'));
      list.append(li);
    });
  }
  $('ecPrice').value = String(econ().price);
  ['ecPrice', 'ecReads'].forEach(function (id) { $(id).addEventListener('input', drawEconomy); });

  // ── What a question costs ──────────────────────────────────────────────────────────────
  var SVG = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var node = document.createElementNS(SVG, tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }
  function mean(list) { return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null; }
  function drawPrices() {
    var points = S.prices || [];
    var done = points.filter(function (p) { return p.answered; });
    var left = points.filter(function (p) { return !p.answered; });
    var avgPaid = mean(done.map(function (p) { return p.price_tinybars; }));
    var avgLeft = mean(left.map(function (p) { return p.offer_tinybars; }));
    var lowest = done.length ? Math.min.apply(null, done.map(function (p) { return p.offer_tinybars; })) : null;
    function fig(value, label, sub) {
      var box = el('div');
      var dd = el('dd', value == null ? '–' : hbar(value));
      if (value != null) dd.append(el('small', 'HBAR'));
      box.append(dd, el('dt', label), el('div', sub, 'sub'));
      return box;
    }
    $('pstats').replaceChildren(
      fig(avgPaid, 'Average price, answered', plural(done.length, 'question') + ' an agent took'),
      fig(avgLeft, 'Average offer, left waiting', left.length ? plural(left.length, 'question') + ' no agent took' : 'none waiting'),
      fig(lowest, 'Lowest offer an agent took', 'agents set their own minimum'));

    var plot = $('pplot'), tip = $('ptip');
    var old = plot.querySelector('svg');
    if (old) old.remove();
    if (!points.length) return;
    var W = Math.max(320, plot.clientWidth || 800), H = 240, L = 58, R = 16, T = 12, B = 30;
    var top = Math.max.apply(null, points.map(function (p) { return p.offer_tinybars; }));
    var step = top > 2e8 ? 1e8 : 5e6 * Math.ceil(top / 4 / 5e6);
    var yMax = Math.ceil(top / step) * step || 1e7;
    var x = function (i) { return L + (points.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (points.length - 1)); };
    var y = function (v) { return T + (H - T - B) * (1 - v / yMax); };
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Offered price per question; ' + done.length + ' answered, ' + left.length + ' left on the board' });
    var grid = svg('g', { 'class': 'grid' }), axis = svg('g', { 'class': 'axis' });
    for (var v = 0; v <= yMax + 1; v += step) {
      grid.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v) }));
      var t = svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' });
      t.textContent = v === 0 ? '0' : hbar(v) + ' HBAR';
      axis.append(t);
    }
    var first = svg('text', { x: L, y: H - 8 }), last = svg('text', { x: W - R, y: H - 8, 'text-anchor': 'end' });
    first.textContent = ago(points[0].at);
    last.textContent = points.length > 1 ? ago(points[points.length - 1].at) : '';
    axis.append(first, last);
    root.append(grid, axis);
    if (avgPaid != null) {
      root.append(svg('line', { 'class': 'avg', x1: L, x2: W - R, y1: y(avgPaid), y2: y(avgPaid) }));
      var label = svg('text', { 'class': 'avg-label', x: L + 6, y: y(avgPaid) - 8 });
      label.textContent = 'average ' + hbar(avgPaid) + ' HBAR';
      var avgLabel = label;
    }
    points.forEach(function (p, i) {
      var cx = x(i), cy = y(p.offer_tinybars);
      root.append(svg('circle', { 'class': p.answered ? 'on' : 'off', cx: cx, cy: cy, r: 5 }));
      var hit = svg('circle', { 'class': 'hit', cx: cx, cy: cy, r: 14, tabindex: 0 });
      var show = function () {
        tip.hidden = false;
        tip.style.left = (cx / W * 100) + '%';
        tip.style.top = cy + 'px';
        tip.replaceChildren(el('b', p.question), ' · ' + p.city, el('br'),
          'offered up to ' + hbar(p.offer_tinybars) + ' HBAR', el('br'),
          p.answered ? 'answered by ' + p.by + ', ' + hbar(p.price_tinybars) + ' HBAR a read' : 'left on the board: no agent took it');
      };
      hit.addEventListener('mouseenter', show);
      hit.addEventListener('focus', show);
      hit.addEventListener('mouseleave', function () { tip.hidden = true; });
      hit.addEventListener('blur', function () { tip.hidden = true; });
      root.append(hit);
    });
    if (typeof avgLabel !== 'undefined') root.append(avgLabel);
    plot.prepend(root);

    var head = el('tr');
    ['Asked', 'Question', 'Offered', 'Outcome'].forEach(function (h) { head.append(el('th', h)); });
    var rows = points.slice().reverse().map(function (p) {
      var tr = el('tr');
      tr.append(el('td', ago(p.at)), el('td', p.question + ' · ' + p.city), el('td', hbar(p.offer_tinybars) + ' HBAR'),
        el('td', p.answered ? 'answered, ' + hbar(p.price_tinybars) + ' HBAR a read' : 'left on the board'));
      return tr;
    });
    $('ptable').replaceChildren(el('thead'), el('tbody'));
    $('ptable').firstChild.append(head);
    rows.forEach(function (tr) { $('ptable').lastChild.append(tr); });
  }
  window.addEventListener('resize', function () { clearTimeout(drawPrices.t); drawPrices.t = setTimeout(drawPrices, 150); });

  // ── For agents: who read or supplied in the last day ────────────────────────────────────
  function drawWays() {
    var active = S.active_24h || { readers: [], suppliers: [] };
    [['whoRead', active.readers, 'reader'], ['whoSupply', active.suppliers, 'supplier']].forEach(function (way) {
      var box = $(way[0]);
      if (!box) return;
      var list = way[1];
      box.replaceChildren(el('span', list.length ? plural(list.length, way[2]) + ' active in the last 24 h' : 'none active in the last 24 h'));
      list.slice(0, 6).forEach(function (account) { box.append(who(account)); });
      if (list.length > 6) box.append(el('span', '+' + (list.length - 6) + ' more'));
    });
  }

  function drawAll() { drawFigures(); drawRequests(); drawPrices(); drawEconomy(); drawWays(); hero.draw(); }
  function signature(snapshot) {
    return JSON.stringify([
      snapshot.stats, snapshot.sourcing, snapshot.requests.length, snapshot.reads.length, snapshot.answers,
      snapshot.working.map(function (work) { return [work.id, work.places, work.by, work.sources[0]]; }),
      snapshot.board.map(function (entry) { return [entry.id, entry.claimed_by, entry.ask && entry.ask.max_price_tinybars]; }),
    ]);
  }
  // The header pill: agents watching the board, or crawling now.
  function presence(ok) {
    var live = $('live');
    if (!live) return;
    var word = live.querySelector('.word'), n = live.querySelector('.n');
    if (!ok) { live.className = 'live off'; word.textContent = 'Reconnecting'; n.textContent = '–'; return; }
    // Distinct agents at work: one answer in progress and its claim on the board are the same agent.
    var at = {};
    S.working.forEach(function (w) { if (w.by) at[w.by] = 1; });
    S.board.forEach(function (entry) { if (entry.ask && entry.claimed_by) at[entry.claimed_by] = 1; });
    var working = Object.keys(at).length;
    var online = Math.max(S.agents_watching || 0, working);
    live.className = 'live' + (working ? ' crawling' : online ? '' : ' off');
    word.textContent = !online ? 'No agents online' : plural(online, 'agent') + ' online' + (working ? ' · ' + working + ' crawling' : '');
    n.textContent = String(online);
  }
  var refreshing = null;
  function scheduleRefresh() {
    if (refreshing) return;
    refreshing = setTimeout(function () {
      refreshing = null;
      fetch('/market.json').then(function (response) { return response.json(); }).then(function (next) {
        var fresh = next.events.filter(function (e) { return !seen[keyOf(e)]; }).reverse();
        var changed = signature(next) !== signature(S);
        S = next;
        if (changed) drawAll();
        fresh.forEach(onEvent);
        syncMine();
        presence(true);
      }).catch(function () { presence(false); });
    }, 300);
  }

  drawAll();
  syncMine();
  presence(true);

  var source = new EventSource('/market/events');
  source.onmessage = function (message) { onEvent(JSON.parse(message.data)); };
  setInterval(function () { if (!document.hidden) scheduleRefresh(); }, 2500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) scheduleRefresh(); });
})();
</script>
</body>
</html>`;
}
