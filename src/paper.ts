// The look shared by the front page and the books: paper, a serif for headings, a typewriter
// face for anything you could copy, and two colours for where places came from. Green is the
// graph (answers already stored, served at once); rust is a crawler (an agent researching).
// Each also has a word and a shape, so nothing is told by colour alone.
//
// AI-written (see docs/ai-usage.md).

export const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&family=Instrument+Sans:wght@400..700&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet">`;

export const CSS = `
  :root {
    color-scheme: light;
    --paper: #f3f3ee; --card: #faf9f6; --tint: #ebeae3; --rule: #dcdcd5; --rule-soft: #e6e5df;
    --ink: #2b2b28; --soft: #5f5f5a; --quiet: #8a8a84;
    --graph: #2f7d5b; --graph-tint: rgba(47, 125, 91, .13);
    --crawl: #c0552a; --crawl-tint: rgba(192, 85, 42, .12);
    --night: #2b2b28; --night-ink: #e9e8e2; --night-soft: #a3a29b; --night-rule: #3d3d39;
    --serif: 'Instrument Serif', 'Tinos', Georgia, serif;
    --sans: 'Instrument Sans', 'Arimo', system-ui, sans-serif;
    --mono: 'Courier Prime', 'Courier New', ui-monospace, monospace;
    --inset: clamp(20px, 5.7vw, 82px);
  }
  * { box-sizing: border-box; }
  html { background: var(--paper); }
  body { margin: 0; color: var(--ink); font: 15px/1.5 var(--sans); -webkit-font-smoothing: antialiased; overflow-x: hidden; }
  a { color: inherit; }
  button { font: inherit; color: inherit; cursor: pointer; }
  input { font: inherit; color: inherit; }
  :focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 4px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .mono, time, .n { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .page { max-width: 1440px; margin: 0 auto; }
  .inset { padding: 0 var(--inset); }

  /* ── Top ─────────────────────────────────────────────────────────────────────────── */
  header.top { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 20px 24px; }
  .brand { display: inline-flex; align-items: center; gap: 8px; font-size: 19px; text-decoration: none; white-space: nowrap; }
  .brand svg { width: 21px; height: 21px; }
  .brand small { color: var(--quiet); font-size: 13px; }
  nav { display: flex; gap: 4px; }
  nav a { white-space: nowrap; font-size: 13px; color: var(--soft); text-decoration: none; padding: 6px 12px; border: 1px solid var(--rule); border-radius: 30px; transition: background .15s, color .15s; }
  nav a:hover { background: var(--card); color: var(--ink); }
  nav a.gh { display: inline-flex; align-items: center; gap: 6px; background: var(--ink); color: var(--paper); border-color: var(--ink); }
  nav a.gh:hover { background: var(--soft); color: var(--paper); }
  nav a.gh svg { width: 14px; height: 14px; }

  .display { font-family: var(--serif); font-weight: 400; letter-spacing: -0.02em; line-height: .96; margin: 0; }
  .display em { font-style: italic; color: var(--soft); }
  .center { text-align: center; }
  .lead { font-size: 17px; color: var(--soft); max-width: 46ch; margin: 22px 0 28px; }

  .live { display: inline-flex; align-items: center; gap: 8px; font: 12px var(--mono); color: var(--soft); }
  .live b { width: 7px; height: 7px; border-radius: 50%; background: var(--graph); box-shadow: 0 0 0 3px var(--graph-tint); animation: pulse 2s ease-in-out infinite; }
  .live.off b { background: var(--quiet); box-shadow: none; animation: none; }
  .live.crawling b { background: var(--crawl); box-shadow: 0 0 0 3px var(--crawl-tint); }
  nav a.live { font: 13px var(--sans); gap: 8px; color: var(--ink); }
  nav a.live .n { display: none; font-family: var(--mono); }
  @media (prefers-reduced-motion: reduce) { .live b { animation: none; } }
  /* Phone: the pill shrinks to its dot and number, and the JSON link goes. */
  @media (max-width: 560px) { nav a:not(.gh):not(.live):not(.books) { display: none; } .brand small { display: none; } nav a.live .word { display: none; } nav a.live .n { display: inline; } }
  @keyframes pulse { 50% { opacity: .35; } }

  .post { display: inline-flex; align-items: center; gap: 8px; background: var(--ink); color: var(--paper); border: 0; border-radius: 30px; padding: 10px 18px; font-size: 14px; transition: transform .1s, opacity .15s; white-space: nowrap; }
  .post svg { width: 14px; height: 14px; transition: transform .2s; }
  .post:hover svg { transform: translateX(3px); }
  .post:active { transform: scale(.97); }
  .post[disabled] { opacity: .5; cursor: default; }

  .tries { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 14px; font-size: 13px; color: var(--quiet); }
  .tries.center { justify-content: center; }
  .tries button { max-width: 100%; text-align: left; background: var(--card); border: 1px solid var(--rule); border-radius: 30px; padding: 4px 12px; color: var(--soft); transition: border-color .15s, color .15s; }
  .tries button:hover { border-color: var(--ink); color: var(--ink); }
  .tries button .where { color: var(--quiet); }

  /* Who acted, as a mark: shape and colour together. Green: served from the graph. Rust: a crawler. */
  .mk { width: 9px; height: 9px; display: inline-block; flex: none; }
  .mk.ask { border: 1.5px solid var(--ink); border-radius: 50%; }
  .mk.claimed { border: 1.5px solid var(--crawl); border-radius: 2px; }
  .mk.filled, .mk.topped_up, .mk.found { background: var(--crawl); border-radius: 2px; }
  .mk.paid { background: var(--graph); border-radius: 50%; }
  .mk.passed, .mk.expired { height: 2px; background: var(--quiet); }

  /* An agent: a beacon coloured from its account, and the account itself. */
  .who { display: inline-flex; align-items: center; gap: 5px; font: 12.5px var(--mono); white-space: nowrap; text-decoration: none; padding: 1px 8px 1px 3px; border: 1px solid var(--rule); border-radius: 30px; background: var(--card); vertical-align: baseline; }
  .who i { width: 12px; height: 12px; border-radius: 50%; flex: none; }
  a.who:hover { border-color: var(--ink); }

  /* The split: places from the graph against places crawled, as a bar and in words. */
  .split { display: inline-flex; flex-direction: column; gap: 5px; min-width: 150px; }
  .split .bar { display: flex; height: 8px; border-radius: 8px; overflow: hidden; background: var(--rule-soft); }
  .split .bar i { display: block; height: 100%; transition: flex-grow .6s cubic-bezier(.2, .7, .2, 1); }
  .split .bar .g { background: var(--graph); }
  .split .bar .c { background: repeating-linear-gradient(135deg, var(--crawl) 0 4px, #d4703f 4px 7px); }
  .split .words { display: flex; gap: 10px; font: 12px var(--mono); color: var(--soft); white-space: nowrap; }
  .split .words .g { color: var(--graph); }
  .split .words .c { color: var(--crawl); }

  /* ── Sections, figures and tables ───────────────────────────────────────────────── */
  section.block { padding: 56px var(--inset) 0; }
  .block-head { display: flex; justify-content: space-between; align-items: end; gap: 24px; margin-bottom: 18px; flex-wrap: wrap; }
  h2 { font: 400 clamp(30px, 3.2vw, 44px)/1 var(--serif); letter-spacing: -0.02em; margin: 0; }
  .block-head p { margin: 0; color: var(--soft); max-width: 52ch; font-size: 14.5px; }

  .stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); border-top: 1px solid var(--ink); margin: 0; }
  .stats > div { padding: 16px 18px 18px 0; }
  .stats > div + div { padding-left: 18px; border-left: 1px solid var(--rule); }
  .stats dd { margin: 0; font: 400 clamp(34px, 3.6vw, 50px)/1 var(--serif); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .stats dd small { font: 13px var(--sans); color: var(--soft); margin-left: 4px; letter-spacing: 0; }
  .stats dd.g { color: var(--graph); } .stats dd.c { color: var(--crawl); }
  .stats dt { font-size: 13.5px; margin-top: 8px; }
  .stats .sub { font-size: 12.5px; color: var(--quiet); }
  .bigsplit { margin: 26px 0 0; }
  .bigsplit .bar { display: flex; height: 40px; border-radius: 10px; overflow: hidden; background: var(--rule-soft); }
  .bigsplit .bar i { display: flex; align-items: center; padding: 0 14px; font: 13px var(--mono); color: #fff; white-space: nowrap; overflow: hidden; transition: flex-grow .8s cubic-bezier(.2, .7, .2, 1); }
  .bigsplit .bar .g { background: var(--graph); }
  .bigsplit .bar .c { background: repeating-linear-gradient(135deg, var(--crawl) 0 8px, #cc6334 8px 14px); justify-content: flex-end; }
  .bigsplit .legend { display: flex; justify-content: space-between; gap: 16px; margin-top: 8px; font-size: 13px; color: var(--soft); flex-wrap: wrap; }

  table { border-collapse: collapse; width: 100%; font-size: 14.5px; }
  th, td { text-align: left; padding: 13px 14px 13px 0; border-bottom: 1px solid var(--rule); vertical-align: middle; }
  thead th { font: 400 12px var(--mono); color: var(--quiet); border-bottom: 1px solid var(--ink); border-top: 0; }
  td.r, th.r { text-align: right; padding-right: 0; padding-left: 14px; }
  td.n { font: 13.5px var(--mono); }
  td.q b { font-weight: 500; }
  td.q span { color: var(--quiet); }
  .kind { display: flex; align-items: center; gap: 6px; margin-top: 3px; font: 12px var(--mono); color: var(--soft); white-space: nowrap; }
  tr.new td { animation: flash 1.8s ease-out; }
  @keyframes flash { from { background: var(--tint); } }
  .scroll { overflow-x: auto; }
  .took { font: 13.5px var(--mono); white-space: nowrap; }
  .took .g { color: var(--graph); }
  .clocks { display: inline-flex; align-items: center; gap: 6px; }
  .clock-bar { display: inline-block; height: 4px; border-radius: 4px; background: var(--crawl); min-width: 2px; }
  .cap { font: 12.5px var(--mono); border: 1px solid var(--rule); border-radius: 30px; padding: 2px 10px; background: var(--card); white-space: nowrap; }

  footer { display: flex; justify-content: space-between; gap: 24px; flex-wrap: wrap; padding: 48px var(--inset) 64px; font-size: 13px; color: var(--quiet); }
  footer p { max-width: 60ch; margin: 0; }
  @media (max-width: 960px) {
    .stats { grid-template-columns: 1fr 1fr; }
    .stats > div:nth-child(odd) { border-left: 0; padding-left: 0; }
    .brand small { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition: none !important; }
  }
`;

/** How many agents are watching the board, as the header says it. */
export const onlineText = (agents: number) => (agents ? `${agents} agent${agents === 1 ? '' : 's'} online` : 'No agents online');

/**
 * The bar along the top of every page. `agents` is how many agents were watching the board when
 * the page was made; the front page keeps it live.
 */
export const topBar = (agents: number) => `<header class="top">
  <a class="brand" href="/">
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="4,5 20,5 22,9 2,9"/><polygon points="2,11 22,11 19,19 14,19 16,14 11,19 5,19"/></svg>
    Sub-Etha <small>a Hypermaps market</small>
  </a>
  <nav><a class="live${agents ? '' : ' off'}" id="live" href="/#agents" title="Agents seen on the board, claiming or answering in the last minute"><b></b><span class="n">${agents}</span><span class="word">${onlineText(agents)}</span></a><a class="books" href="/ledger">Ledger</a><a href="/index.json">For agents</a><a class="gh" href="https://github.com/aaleksandar/Sub-Etha" rel="noopener"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>GitHub</a></nav>
</header>`;
