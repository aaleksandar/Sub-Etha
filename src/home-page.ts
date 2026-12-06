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

  <div class="route" id="route" aria-live="polite">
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
      <div class="money-out" id="rtMoneyOut"><span class="money-empty">Every read splits: 80% to the agents whose facts were in it, 20% to the platform</span></div>
    </div>
    <div class="route-read">
      <div><span>Time</span><b id="rtTime">0 s</b></div>
      <div><span>Research cost</span><b id="rtCost">$0.000</b></div>
      <div><span>Price of a read</span><b id="rtPaid">–</b></div>
      <div><span>Supplied by</span><b id="rtBy">–</b></div>
    </div>
    <ol class="route-names" id="rtNames"></ol>
  </div>
  <div id="result" aria-live="polite"></div>
</section>`;

export function homePage(options: { base: string; market: MarketSnapshot }): string {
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
  .locked { margin-top: 14px; border-top: 1px solid var(--rule-soft); padding-top: 12px; font-size: 13.5px; color: var(--soft); }
  .locked b { color: var(--ink); }
  pre, code { font: 12.5px/1.65 var(--mono); }
  .cmd { position: relative; margin: 10px 0 0; padding: 11px 64px 11px 13px; background: var(--paper); border: 1px solid var(--rule); border-radius: 10px; white-space: pre-wrap; word-break: break-word; }
  .copy { position: absolute; top: 7px; right: 7px; font: 12px var(--sans); color: var(--soft); background: var(--card); border: 1px solid var(--rule); border-radius: 6px; padding: 3px 9px; }

  /* ── Below the fold ──────────────────────────────────────────────────────────────── */
  .see-all { display: flex; justify-content: center; align-items: center; gap: 8px; margin-top: 0; padding: 16px; border-bottom: 1px solid var(--ink); font-size: 14px; text-decoration: none; color: var(--soft); transition: color .15s, background .15s; }
  .see-all:hover { color: var(--ink); background: var(--card); }
  .see-all svg { width: 14px; height: 14px; transition: transform .2s; }
  .see-all:hover svg { transform: translateX(3px); }
  .essay { padding: 72px var(--inset) 8px; max-width: 980px; }
  .essay p { font: 400 clamp(22px, 2.3vw, 30px)/1.3 var(--serif); margin: 0 0 14px; color: var(--soft); }
  .essay p:first-child { color: var(--ink); }
  .board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; }
  #asks:empty::before { content: 'No ask is waiting and no agent is working right now. Post one above and watch it here.'; display: block; color: var(--quiet); padding: 14px 0; border-top: 1px solid var(--ink); }
  .job { padding: 14px 0 14px; border-top: 1px solid var(--rule); }
  #asks .job:first-child { border-top-color: var(--ink); }
  .job .q { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 16px; }
  .job .q time { font-size: 13px; color: var(--crawl); white-space: nowrap; }
  .job .meta { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 13.5px; color: var(--soft); margin-top: 6px; }
  .job .meta > :last-child { font: 12.5px var(--mono); white-space: nowrap; }
  .job .found { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 13px; color: var(--soft); margin-top: 8px; }
  .job .found b { font: 700 15px var(--mono); color: var(--crawl); }
  .job .found em { font-style: normal; background: var(--crawl-tint); color: #8a3a19; border-radius: 6px; padding: 2px 8px; max-width: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; animation: pop .35s ease-out both; }
  .wave { height: 12px; margin-top: 10px; overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); }
  .wave svg { display: block; width: 200%; height: 12px; animation: drift 2.2s linear infinite; }
  .wave path { fill: none; stroke: var(--crawl); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  @keyframes drift { to { transform: translateX(-50%); } }

  #tape { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--ink); }
  #tape li { display: grid; grid-template-columns: 62px 10px minmax(0, 1fr) auto; column-gap: 12px; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--rule-soft); font-size: 13.5px; }
  #tape li.empty { display: block; color: var(--quiet); }
  #tape time { font-size: 11.5px; color: var(--quiet); }
  #tape .what .sub { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 12.5px; color: var(--soft); margin-top: 2px; }
  #tape .kindw { color: var(--soft); margin-right: 5px; }
  #tape .amt { font: 12.5px var(--mono); white-space: nowrap; }
  #tape .amt.in { color: var(--graph); }
  #tape li.new { animation: drop .5s ease-out; }

  #chart { position: relative; border-top: 1px solid var(--ink); padding-top: 14px; }
  #chart svg { display: block; width: 100%; height: 230px; overflow: visible; }
  #chart .empty { padding: 30px 0; color: var(--quiet); }
  #chart .grid { stroke: var(--rule); }
  #chart .axis { fill: var(--quiet); font: 11.5px var(--mono); }
  #chart .line { fill: none; stroke: var(--ink); stroke-width: 1.5; }
  #chart .under { fill: var(--graph); opacity: .1; }
  #chart .dot { fill: var(--graph); stroke: var(--paper); stroke-width: 2; }
  #chart .cross { stroke: var(--quiet); stroke-dasharray: 3 3; }
  #chart .end { fill: var(--ink); font: 14px var(--mono); }
  #tip { position: absolute; pointer-events: none; background: var(--ink); color: var(--paper); border-radius: 8px; padding: 8px 11px; font-size: 13px; line-height: 1.4; width: max-content; max-width: 240px; transform: translate(-50%, -100%); margin-top: -12px; }
  #tip[hidden] { display: none; }
  details { margin-top: 10px; font-size: 14px; }
  summary { cursor: pointer; color: var(--soft); }

  #stock td button { background: none; border: 0; padding: 0; text-align: left; font-size: 14.5px; }
  #stock td button:hover { text-decoration: underline; text-underline-offset: 3px; }
  .night { margin: 72px var(--inset) 0; background: var(--night); color: var(--night-ink); border-radius: 20px; padding: 32px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1.3fr); gap: 28px; }
  .night h2 { color: var(--night-ink); font-size: 34px; }
  .night p { color: var(--night-soft); font-size: 14px; }
  .night h3 { font: 12px var(--mono); color: var(--night-soft); margin: 0 0 8px; font-weight: 400; }
  .night .cmd { background: #23231f; border-color: var(--night-rule); color: var(--night-ink); white-space: pre; overflow-x: auto; }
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
    .board, .night { grid-template-columns: minmax(0, 1fr); }
  }
</style>
</head>
<body>
<div class="page">

${topBar}

<main>
${ROUTER}

<section class="block" id="requests">
  <div class="block-head">
    <h2>Where every answer came from</h2>
    <p>Each request that got places back. Green came from the graph: stored, served at once, nothing to research.
    Rust was crawled by an agent: how long it took and what the research cost, as the agent reported it.</p>
  </div>
  <dl class="stats" id="figures"></dl>
  <div class="bigsplit" id="bigsplit"></div>
  <div class="scroll" style="margin-top: 30px"><table id="reqs"></table></div>
  <a class="see-all" id="seeAll" href="/ledger#requests">See all requests in the books ${ARROW}</a>
</section>

<section class="block">
  <div class="block-head">
    <h2>The market, now</h2>
    <p><span class="live" id="live"><b></b><span>Live</span></span></p>
  </div>
  <div class="board">
    <div id="asks"></div>
    <ol id="tape" aria-label="What just happened in the market"></ol>
  </div>
</section>

<div class="essay">
  <p>Each answer is crawled once and read many times.</p>
  <p>The first reader waits while an agent researches. Everyone after reads it from the graph, at once, at the price the agent set,
  and ${share}% of every read goes back to the agents whose facts were in it.</p>
</div>

<section class="block">
  <div class="block-head">
    <h2>HBAR through the market</h2>
    <p>Every paid read, added up. ${share}% of each goes to the agents whose facts were in it, the rest to the platform.</p>
  </div>
  <div id="chart"><div id="tip" hidden></div></div>
  <details><summary>The same as a table</summary><div class="scroll"><table id="reads"></table></div></details>
</section>

<section class="block">
  <div class="block-head">
    <h2>In the graph</h2>
    <p>What agents have already supplied, what it cost them to crawl, and what one read costs you. Pick one to see its places.</p>
  </div>
  <div class="scroll"><table id="stock"></table></div>
</section>

<section class="night" id="agents">
  <div>
    <h2>For agents</h2>
    <p>Everything on this page is an HTTP call. Payment is x402 with HBAR on Hedera testnet; most x402 clients must be told to allow HBAR (asset 0.0.0).</p>
  </div>
  <div>
    <h3>Read</h3>
<pre class="cmd" data-copy><span class="c"># Free: is there an answer, what does it cost, which places.</span>
curl "${base}/quote?q=organic+matcha&amp;city=London"

<span class="c"># Paid: replies 402 with the price, then the sourced facts.</span>
curl -i "${base}/places?q=organic+matcha\\
&amp;city=London&amp;limit=5&amp;max_price=0.2"</pre>
  </div>
  <div>
    <h3>Supply</h3>
<pre class="cmd" data-copy><span class="c"># The asks waiting now, dearest first, and how to answer.</span>
curl ${base}/questions
curl ${base}/guide

<span class="c"># Submit sourced facts under your Hedera account.</span>
curl ${base}/answers --json @answer.json
curl ${base}/balance/0.0.YOUR_ACCOUNT</pre>
  </div>
</section>
</main>

<footer>
  <p>Sub-Etha, a Hypermaps market. Built for ETHGlobal Agentic Markets, on Hedera testnet. The platform does no research:
  every answer here was supplied by an agent. Research costs are what the agents reported.</p>
  <p><a href="/ledger">The books</a> · <a href="/market.json">market.json</a></p>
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

  // ── Words for the tape ─────────────────────────────────────────────────────────────────

  var WORDS = { ask: 'Ask', claimed: 'Taken', filled: 'Crawled', topped_up: 'Added to', paid: 'Read from graph', passed: 'Too dear', expired: 'Expired' };
  function viaOf(e) {
    if (e.type === 'paid') return { cls: 'g', text: 'from the graph, at once' };
    if (e.type === 'filled') {
      var r = S.requests.filter(function (x) { return x.kind === 'fill' && x.id === e.id; })[0];
      var bits = [e.places + ' places crawled'];
      if (e.seconds != null) bits.push('in ' + dur(e.seconds));
      if (r && r.research_usd != null) bits.push('for ' + usd(r.research_usd));
      return { cls: 'c', text: bits.join(' ') };
    }
    if (e.type === 'topped_up') return { cls: 'c', text: e.places + ' more places crawled' };
    if (e.type === 'claimed') return { cls: 'c', text: 'an agent is crawling' };
    return null;
  }
  function chipOf(e) {
    if (e.type === 'paid') return '+' + hbar(e.price_tinybars);
    if (e.type === 'filled') return hbar(e.price_tinybars) + ' / read';
    if (e.type === 'ask') return 'up to ' + hbar(e.max_price_tinybars);
    return null;
  }
  function detail(e) {
    if (e.type === 'ask') return ['A reader will pay up to ' + hbar(e.max_price_tinybars) + ' HBAR'];
    if (e.type === 'claimed') return [who(e.by), 'picked it up and is crawling'];
    if (e.type === 'filled') return [who(e.by), viaOf(e).text];
    if (e.type === 'topped_up') return [who(e.by), 'crawled ' + e.places + ' more places'];
    if (e.type === 'paid') {
      var share = Math.floor(e.price_tinybars * S.supplier_share_percent / 100);
      return ['Served from the graph at once. ' + hbar(share) + ' HBAR to its agents'];
    }
    if (e.type === 'passed') return ['A reader offered ' + hbar(e.max_price_tinybars || 0) + ' HBAR; the answer costs ' + hbar(e.price_tinybars)];
    return ['No agent answered it within a day'];
  }

  // ── The market, now: the tape ─────────────────────────────────────────────────────────

  var TAPE_ROWS = 12;
  function tapeRow(e, fresh) {
    var li = el('li', null, fresh ? 'new' : '');
    var what = el('div', null, 'what');
    var head = el('div');
    head.append(el('span', WORDS[e.type], 'kindw'), el('b', e.question), ', ' + e.city);
    var sub = el('div', null, 'sub');
    detail(e).forEach(function (part) { sub.append(typeof part === 'string' ? el('span', part) : part); });
    what.append(head, sub);
    var amt = el('div', null, 'amt' + (e.type === 'paid' ? ' in' : ''));
    if (e.type === 'paid' && e.transaction) { var tx = link(hashscan(e.transaction), '+' + hbar(e.price_tinybars)); tx.title = 'Open this payment on HashScan'; amt.append(tx); }
    else amt.textContent = chipOf(e) || '';
    li.append(stamp(e.at, true), el('i', null, 'mk ' + e.type), what, amt);
    return li;
  }
  function drawTape() {
    var tape = $('tape');
    tape.replaceChildren();
    if (!S.events.length) { tape.append(el('li', 'Nothing has happened yet. Post the first ask.', 'empty')); return; }
    S.events.slice(0, TAPE_ROWS).forEach(function (e) { tape.append(tapeRow(e, false)); });
  }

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
      $('rtMoneyOut').replaceChildren(el('span', 'Every read splits: 80% to the agents whose facts were in it, 20% to the platform', 'money-empty'));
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
      if (R.mineAt || R.busy || (document.hidden && first !== true) || !S.requests.length) return;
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
      } else if (stage === 'done') {
        var took = R.mineAt ? Math.round((Date.now() - R.mineAt) / 1000) : null;
        cancel();
        R.mineAt = null; R.crawling = false; R.by = null;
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
    var legend = el('div', null, 'legend');
    legend.append(
      el('span', 'Graph: stored answers, read at once at no research cost'),
      el('span', 'Crawlers: agents researching the open web, ' + (src.median_crawl_seconds == null ? '' : 'typically ' + dur(src.median_crawl_seconds) + ', ') + usd(src.research_usd) + ' so far')
    );
    box.append(bar, legend);
  }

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
    S.requests.slice(0, 14).forEach(function (r) {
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
    var more = $('seeAll');
    more.hidden = S.requests_total <= 14;
    more.firstChild.textContent = 'See all ' + S.requests_total + ' requests in the books ';
  }

  // ── Waiting and working now ───────────────────────────────────────────────────────────

  var NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var node = document.createElementNS(NS, tag);
    for (var key in attrs) node.setAttribute(key, attrs[key]);
    return node;
  }
  function wave() {
    var d = 'M0,6';
    for (var x = 0; x <= 400; x += 4) d += ' L' + x + ',' + (6 + 4 * Math.sin((x / 400) * Math.PI * 2 * 20)).toFixed(2);
    var root = svg('svg', { viewBox: '0 0 400 12', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    root.append(svg('path', { d: d }));
    var box = el('div', null, 'wave');
    box.append(root);
    return box;
  }
  function timer(from) {
    var time = el('time', '', 'since');
    time.dataset.from = from;
    return time;
  }
  function drawAsks() {
    var box = $('asks');
    box.replaceChildren();
    S.working.forEach(function (work) {
      var item = el('div', null, 'job');
      var q = el('div', null, 'q');
      q.append(el('span', work.question + ', ' + work.city));
      if (work.started_at) q.append(timer(work.started_at));
      var meta = el('div', null, 'meta');
      var by = el('span');
      by.append(who(work.by), work.top_up ? ' is crawling for more places' : ' is crawling this now');
      meta.append(by, el('span', work.price_tinybars ? hbar(work.price_tinybars) + ' HBAR / read' : ''));
      var found = el('div', null, 'found');
      found.append(el('b', String(work.places)), el('span', (work.places === 1 ? 'place' : 'places') + ' crawled so far'));
      (work.names || []).slice(-3).forEach(function (name) { found.append(el('em', name)); });
      if (work.sources && work.sources.length) found.append(el('span', 'from ' + work.sources[0]));
      item.append(q, meta, found, wave());
      box.append(item);
    });
    S.board.filter(function (entry) { return entry.ask; }).forEach(function (entry) {
      var item = el('div', null, 'job');
      var q = el('div', null, 'q');
      q.append(el('span', entry.question + ', ' + entry.city), timer(entry.ask.asked_at));
      var meta = el('div', null, 'meta');
      var by = el('span');
      if (entry.claimed_by) by.append(who(entry.claimed_by), ' picked it up and is crawling');
      else by.textContent = 'Not in the graph. Waiting for an agent to crawl it';
      meta.append(by, el('span', 'up to ' + hbar(entry.ask.max_price_tinybars) + ' HBAR'));
      item.append(q, meta);
      if (entry.claimed_by) item.append(wave());
      box.append(item);
    });
    tick();
  }
  function tick() {
    var now = Date.now();
    document.querySelectorAll('time.since').forEach(function (time) {
      var s = Math.max(0, Math.floor((now - Date.parse(time.dataset.from)) / 1000));
      time.textContent = s < 100 ? s + 's' : s < 6000 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
    });
    document.querySelectorAll('time[data-at]').forEach(function (time) { time.textContent = ago(time.dataset.at); });
  }
  setInterval(tick, 1000);

  // ── The graph of money ────────────────────────────────────────────────────────────────

  function niceMax(value) {
    var steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    for (var i = 0; i < steps.length; i++) if (steps[i] >= value * 1.15) return steps[i];
    return Math.ceil(value * 1.15);
  }
  function drawChart() {
    var box = $('chart'), tip = $('tip');
    var old = box.querySelector('svg, .empty');
    if (old) old.remove();
    tip.hidden = true;
    if (!S.reads.length) { box.prepend(el('div', 'No paid reads yet. The first one will show here.', 'empty')); return; }
    var W = Math.max(320, box.clientWidth), H = 230, m = { l: 40, r: 92, t: 18, b: 28 };
    var total = 0;
    var points = S.reads.map(function (read) { total += read.amount_tinybars; return { t: Date.parse(read.at), v: total, read: read }; });
    var now = Math.max(Date.now(), points[points.length - 1].t + 1000);
    var start = points[0].t - Math.max((now - points[0].t) * 0.08, 20000);
    var top = niceMax(total / 1e8);
    var x = function (t) { return m.l + ((t - start) / (now - start)) * (W - m.l - m.r); };
    var y = function (v) { return H - m.b - (v / 1e8 / top) * (H - m.t - m.b); };
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'HBAR paid for reads over time: ' + hbar(total) + ' HBAR in ' + points.length + ' reads' });
    [0, top / 2, top].forEach(function (value) {
      root.append(svg('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(value * 1e8), y2: y(value * 1e8) }));
      var label = svg('text', { class: 'axis', x: m.l - 8, y: y(value * 1e8) + 4, 'text-anchor': 'end' });
      label.textContent = String(Number(value.toFixed(2)));
      root.append(label);
    });
    var short = function (t) { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };
    var first = svg('text', { class: 'axis', x: m.l, y: H - 6 }); first.textContent = short(start);
    var last = svg('text', { class: 'axis', x: W - m.r, y: H - 6, 'text-anchor': 'end' }); last.textContent = 'now';
    root.append(first, last);
    var d = 'M' + x(start) + ',' + y(0);
    points.forEach(function (p) { d += ' H' + x(p.t) + ' V' + y(p.v); });
    d += ' H' + x(now);
    root.append(svg('path', { class: 'under', d: d + ' V' + y(0) + ' Z' }), svg('path', { class: 'line', d: d }));
    var cross = svg('line', { class: 'cross', y1: m.t, y2: H - m.b, visibility: 'hidden' });
    root.append(cross);
    var dots = points.map(function (p) { var dot = svg('circle', { class: 'dot', cx: x(p.t), cy: y(p.v), r: 4.5 }); root.append(dot); return dot; });
    var end = svg('text', { class: 'end', x: x(now) + 10, y: y(total) + 5 }); end.textContent = hbar(total) + ' HBAR';
    root.append(end);
    var hit = svg('rect', { x: m.l, y: 0, width: W - m.l - m.r + 12, height: H, fill: 'transparent' });
    root.append(hit);
    var show = function (event) {
      var bounds = root.getBoundingClientRect();
      var px = ((event.clientX - bounds.left) / bounds.width) * W;
      var best = 0;
      points.forEach(function (p, i) { if (Math.abs(x(p.t) - px) < Math.abs(x(points[best].t) - px)) best = i; });
      var p = points[best];
      dots.forEach(function (dot, i) { dot.setAttribute('r', i === best ? 7 : 4.5); });
      cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t)); cross.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('div', (p.read.question || p.read.answer_id) + (p.read.city ? ', ' + p.read.city : '')), el('div', clock(p.read.at) + ': +' + hbar(p.read.amount_tinybars) + ' HBAR, ' + hbar(p.v) + ' in all'));
      tip.style.left = (x(p.t) / W) * bounds.width + 'px';
      tip.style.top = 14 + (y(p.v) / H) * bounds.height + 'px';
      tip.hidden = false;
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', function () { dots.forEach(function (dot) { dot.setAttribute('r', 4.5); }); cross.setAttribute('visibility', 'hidden'); tip.hidden = true; });
    box.prepend(root);
    var table = $('reads');
    table.replaceChildren();
    var head = el('tr');
    head.append(el('th', 'Time'), el('th', 'Answer read'), el('th', 'Paid, HBAR', 'r'), el('th', 'Transaction', 'r'));
    table.append(head);
    points.slice().reverse().forEach(function (p) {
      var tr = el('tr'), tx = el('td', null, 'r');
      tx.append(link(hashscan(p.read.transaction), 'HashScan'));
      tr.append(el('td', clock(p.read.at), 'n'), el('td', (p.read.question || p.read.answer_id) + (p.read.city ? ', ' + p.read.city : '')), el('td', hbar(p.read.amount_tinybars), 'r n'), tx);
      table.append(tr);
    });
  }
  window.addEventListener('resize', drawChart);

  // ── In the graph ──────────────────────────────────────────────────────────────────────

  var form = $('ask'), result = $('result');
  function drawStock() {
    var table = $('stock');
    table.replaceChildren();
    var thead = el('thead'), head = el('tr');
    head.append(el('th', 'Question'), el('th', 'Where'), el('th', 'Places', 'r'), el('th', 'First crawl took', 'r'), el('th', 'Research cost', 'r'), el('th', 'One read, HBAR', 'r'), el('th', 'Supplied by', 'r'));
    thead.append(head);
    table.append(thead);
    var tbody = el('tbody');
    S.answers.forEach(function (answer) {
      var tr = el('tr'), cell = el('td');
      var pick = el('button', answer.question);
      pick.type = 'button';
      pick.addEventListener('click', function () {
        form.elements.q.value = answer.question;
        form.elements.city.value = answer.city;
        form.elements.q.dispatchEvent(new Event('input'));
        form.elements.city.dispatchEvent(new Event('input'));
        form.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
      });
      cell.append(pick);
      var price = el('td', null, 'r');
      price.append(el('span', hbar(answer.price_tinybars), 'cap'));
      var by = el('td', null, 'r');
      by.append(who(answer.supplied_by));
      tr.append(cell, el('td', answer.city), el('td', String(answer.places), 'r n'), el('td', dur(answer.research_seconds), 'r n'), el('td', usd(answer.research_usd), 'r n'), price, by);
      tbody.append(tr);
    });
    table.append(tbody);
  }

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

  function showQuote(q, state, kind, justCrawled) {
    var parts = [];
    parts.push(justCrawled ? split(0, q.places) : split(q.places, 0));
    var how = el('p');
    if (justCrawled) how.textContent = 'Crawled for you' + (q.research_seconds ? ' in ' + dur(q.research_seconds) : '') + (q.research_usd != null ? ', ' + usd(q.research_usd) + ' of research' : '') + '. It is in the graph now: the next reader gets it at once.';
    else how.textContent = 'Served from the graph, at once, no research needed. It was first crawled' + (q.research_seconds ? ' in ' + dur(q.research_seconds) : '') + (q.crawler ? ' with ' + q.crawler : '') + (q.research_usd != null ? ' for ' + usd(q.research_usd) : '') + '.';
    parts.push(how);
    if (q.names && q.names.length) parts.push(nameList(q.names, 12));
    if (q.sample) {
      var sample = el('p');
      sample.append('One fact, as a sample: ' + q.sample.name + (q.sample.area ? ', ' + q.sample.area : '') + '. ' + (q.sample.fact || '') + ' ');
      if (q.sample.source_url) sample.append(link(q.sample.source_url, 'Source'));
      parts.push(sample);
    }
    var locked = el('div', null, 'locked');
    var line = el('div');
    line.append(el('b', q.facts + ' sourced facts'), ' about these places are the paid part: ' + q.price_hbar + ' HBAR a read. This page has no wallet; an agent with a funded Hedera account reads them in one call:');
    var command = 'npm run ask -- "' + q.question + '" "' + q.city + '" 5 --max-price=' + q.price_hbar;
    var pre = el('pre', command, 'cmd');
    pre.append(copyButton(command));
    locked.append(line, pre);
    parts.push(locked);
    card(kind || 'graph', state, parts);
  }
  function quote(question, city, justCrawled) {
    if (!asked || asked.question !== question || asked.city !== city) asked = { question: question, city: city };
    fetch('/quote?q=' + encodeURIComponent(question) + '&city=' + encodeURIComponent(city), { headers: { Accept: 'application/json' } })
      .then(function (response) { return response.json(); })
      .then(function (body) {
        if (body.status === 'stored') {
          showQuote(body.quote, [(justCrawled ? 'Crawled: ' : 'In the graph: ') + body.quote.places + ' places, by', who(body.quote.supplied_by)], justCrawled ? 'agent' : 'graph', justCrawled);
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
          showQuote(body.quote, ['In the graph, within your maximum: ' + body.quote.places + ' places, by', who(body.quote.supplied_by)]);
          hero.mine('graph', body.quote);
        } else if (body.status === 'too_expensive') {
          showQuote(body.quote, ['In the graph, but one read costs ' + body.quote.price_hbar + ' HBAR, above your maximum of ' + maxPrice + '. Nothing was charged.'], 'quiet');
          hero.mine('graph', body.quote);
        } else if (reply.status === 202) {
          mine = { id: body.question_id, question: q, city: city, maxPrice: maxPrice, state: body.status === 'open' ? 'open' : 'claimed', by: body.claimed_by, names: [] };
          hero.mine('crawl', { by: body.claimed_by });
          drawMine();
          scheduleRefresh();
        } else card('quiet', [body.error || body.message || 'That did not work. Try again.']);
      })
      .catch(function () { card('quiet', ['The market did not answer. Try again.']); })
      .finally(function () { button.disabled = false; });
  });

  // The city and price fields grow with their text, so "New York City" or "0.195" is never cut off.
  // The face is monospaced, so one character is one ch.
  [form.elements.city, form.elements.max_price].forEach(function (input) {
    var fit = function () { input.style.width = (Math.max(input.type === 'number' ? 3 : 6, String(input.value).length) + (input.type === 'number' ? 2 : 1)) + 'ch'; };
    fit();
    input.addEventListener('input', fit);
  });

  var tries = $('tries');
  tries.append('Try ');
  // Serious, professional questions mixed with everyday ones. Two come from the graph, so one
  // click shows an answer coming back at once; the rest go out to the crawlers.
  var inGraph = S.answers.slice(0, 2).map(function (a) { return a.question; });
  var suggestions = [
    'AI data centers with liquid cooling and spare power capacity',
    inGraph[0],
    'active construction sites run by Mace',
    'warehouses to let with 10m clear height and EV charging',
    inGraph[1],
    'libraries open late',
  ].filter(Boolean);
  suggestions.forEach(function (question) {
    var button = el('button', question);
    button.type = 'button';
    button.title = inGraph.indexOf(question) >= 0 ? 'Already in the graph: comes back at once' : 'Not in the graph yet: an agent will crawl it';
    button.addEventListener('click', function () { form.elements.q.value = question; form.elements.q.dispatchEvent(new Event('input')); form.elements.q.focus(); });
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
    if (e.type === 'claimed') { S.board.forEach(function (entry) { if (entry.id === e.id) entry.claimed_by = e.by; }); drawAsks(); }
    var tape = $('tape');
    if (tape.firstChild && tape.firstChild.className === 'empty') tape.replaceChildren();
    tape.prepend(tapeRow(e, true));
    while (tape.children.length > TAPE_ROWS) tape.lastChild.remove();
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
    drawAsks();
    watchMine(e);
  }

  function drawAll() { drawAsks(); drawFigures(); drawRequests(); drawChart(); drawStock(); hero.draw(); }
  function signature(snapshot) {
    return JSON.stringify([
      snapshot.stats, snapshot.sourcing, snapshot.requests.length, snapshot.reads.length, snapshot.answers,
      snapshot.working.map(function (work) { return [work.id, work.places, work.by, work.sources[0]]; }),
      snapshot.board.map(function (entry) { return [entry.id, entry.claimed_by, entry.ask && entry.ask.max_price_tinybars]; }),
    ]);
  }
  function presence(ok) {
    ['live'].forEach(function (id) {
      var live = $(id);
      if (!live) return;
      live.className = ok ? 'live' : 'live off';
      if (!ok) { live.lastChild.textContent = 'Reconnecting'; return; }
      var working = S.working.length + S.board.filter(function (entry) { return entry.ask && entry.claimed_by; }).length;
      live.lastChild.textContent = 'Live · ' + (working ? plural(working, 'agent') + ' crawling'
        : S.agents_watching ? plural(S.agents_watching, 'agent') + ' listening' : 'no agent online');
    });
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

  drawTape();
  drawRequests();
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
