// The books: every request and where its places came from (the graph or a crawler), what it took
// and cost; then the money: what the market earned, what contributors are owed and have withdrawn,
// and what the platform keeps, with every on-chain row linked to HashScan. Served as a page at
// /ledger, reached from "See all" under the front page's table, and as data at /ledger.json.
//
// It wears the front page's look (src/paper.ts) and is drawn on the server: it is a record, not a
// live view. Questions and account ids come from readers and agents and are always escaped.
//
// AI-written (see docs/ai-usage.md).

import { loadAnswers } from './answers.ts';
import { requests, sourcing, type Request } from './market.ts';
import { CSS, FONTS, topBar } from './paper.ts';
import { CONTRIBUTOR_SHARE_PERCENT, summarise } from './payout.ts';
import { readLedger, readQuestions, type LedgerRow } from './store.ts';

const TINYBARS_PER_HBAR = 100_000_000;
const HASHSCAN = 'https://hashscan.io/testnet';

export async function books(platform: string, treasury?: string) {
  const [ledger, questions, answers] = await Promise.all([readLedger(), readQuestions(), loadAnswers()]);
  const totals = summarise(ledger);

  const contributors = new Map<
    string,
    {
      account: string;
      answers_researched: number;
      top_ups: number;
      research_cost_usd: number;
      facts_served: number;
      earned_tinybars: number;
      withdrawn_tinybars: number;
      pending_tinybars: number;
      available_tinybars: number;
    }
  >();
  const contributor = (account: string) => {
    if (!contributors.has(account)) {
      contributors.set(account, {
        account,
        answers_researched: 0,
        top_ups: 0,
        research_cost_usd: 0,
        facts_served: 0,
        earned_tinybars: 0,
        withdrawn_tinybars: 0,
        pending_tinybars: 0,
        available_tinybars: 0,
      });
    }
    return contributors.get(account)!;
  };

  for (const [account, balance] of Object.entries(totals.accounts)) {
    Object.assign(contributor(account), {
      earned_tinybars: balance.earned,
      withdrawn_tinybars: balance.withdrawn,
      pending_tinybars: balance.pending,
      available_tinybars: balance.available,
    });
  }
  for (const row of questions) {
    if (row.outcome !== 'answered' && row.outcome !== 'paid') continue;
    for (const [account, count] of Object.entries(row.contributors)) contributor(account).facts_served += count;
  }
  for (const answer of answers) {
    const entry = contributor(answer.contributor);
    entry.answers_researched += 1;
    entry.research_cost_usd = Number((entry.research_cost_usd + (answer.cost?.usd ?? 0)).toFixed(4));
    // Top-ups: another contributor looked for more places for this answer.
    for (const look of answer.looks ?? []) {
      const other = contributor(look.contributor);
      other.top_ups += 1;
      other.research_cost_usd = Number((other.research_cost_usd + (look.cost_usd ?? 0)).toFixed(4));
    }
  }

  const requested = requests(questions, answers);

  return {
    platform_account: platform,
    treasury_account: treasury ?? null,
    network: 'hedera:testnet',
    contributor_share_percent: CONTRIBUTOR_SHARE_PERCENT,
    totals: {
      revenue_tinybars: totals.revenue,
      owed_to_contributors_tinybars: totals.available + totals.pending,
      held_for_contributors_tinybars: totals.held,
      withdrawn_by_contributors_tinybars: totals.withdrawn,
      platform_share_tinybars: totals.platform_share,
      swept_to_treasury_tinybars: totals.swept,
      sales: ledger.filter((row) => row.type === 'sale').length,
      reads: ledger.filter((row) => row.type === 'sale' && row.answer_id).length,
    },
    questions: {
      asked: questions.length,
      answered: questions.filter((row) => row.outcome === 'answered' || row.outcome === 'paid').length,
      unanswered: questions.filter((row) => row.outcome !== 'answered' && row.outcome !== 'paid').length,
    },
    contributors: [...contributors.values()].sort((a, b) => b.earned_tinybars - a.earned_tinybars),
    // Every request that got places back, newest first, and where the places came from.
    sourcing: sourcing(requested),
    requests: requested,
    ledger,
  };
}

export const escape = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const hbar = (tinybars: number) =>
  `${(tinybars / TINYBARS_PER_HBAR).toLocaleString('en-GB', { maximumFractionDigits: 4 })} ℏ`;

/** An agent or payer: a beacon coloured from the account id, as on the front page, and the id. */
const accountLink = (account: string) => {
  let hue = 0;
  for (const ch of account) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const beacon = `background:linear-gradient(135deg,hsl(${hue} 70% 55%),hsl(${(hue + 70) % 360} 65% 42%))`;
  return `<a class="who" href="${HASHSCAN}/account/${escape(account)}" target="_blank" rel="noopener"><i style="${beacon}"></i>${escape(account)}</a>`;
};

const transactionLink = (transaction: string) =>
  `<a href="${HASHSCAN}/transaction/${escape(transaction)}" target="_blank" rel="noopener">HashScan</a>`;

const usd = (n: number | null) => (n == null ? '–' : `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`);
const dur = (n: number | null) =>
  n == null ? '–' : n < 1 ? 'at once' : n < 120 ? `${Math.round(n)} s` : n < 7200 ? `${Math.round(n / 60)} min` : `${Math.round(n / 3600)} h`;
const when = (iso: string) => `<time datetime="${escape(iso)}">${escape(iso.slice(5, 16).replace('T', ' '))}</time>`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Places from the graph against places crawled: a bar and the two counts. */
function split(graph: number, crawled: number): string {
  const words = [graph ? `<span class="g">${graph} from graph</span>` : '', crawled ? `<span class="c">${crawled} crawled</span>` : ''].join('');
  return `<div class="split" aria-label="${graph} places from the graph, ${crawled} crawled"><div class="bar"><i class="g" style="flex-grow:${graph}"></i><i class="c" style="flex-grow:${crawled}"></i></div><div class="words">${words}</div></div>`;
}

function requestRow(r: Request, slowest: number): string {
  const kind = r.kind === 'read' ? 'read' : r.kind === 'fill' ? 'crawl' : 'top-up';
  const took =
    r.kind === 'read'
      ? '<span class="g">at once</span>'
      : r.seconds != null
        ? `<span class="clocks"><i class="clock-bar" style="width:${Math.max(2, Math.round(Math.sqrt(r.seconds / slowest) * 60))}px"></i>${dur(r.seconds)}</span>`
        : '–';
  return `<tr data-kind="${r.kind}">
    <td class="n">${when(r.at)}</td>
    <td class="q"><b>${escape(r.question)}</b><span>, ${escape(r.city)}</span><div class="kind"><i class="mk ${r.kind === 'read' ? 'paid' : 'filled'}"></i>${kind}${r.crawler ? ` · ${escape(r.crawler)}` : ''}</div></td>
    <td>${split(r.from_graph, r.crawled)}</td>
    <td class="r took">${took}</td>
    <td class="r n">${r.kind === 'read' ? '$0' : usd(r.research_usd)}</td>
    <td class="r n">${r.kind === 'read' ? '+' : ''}${(r.price_tinybars / TINYBARS_PER_HBAR).toLocaleString('en-GB', { maximumFractionDigits: 4 })}</td>
    <td class="r">${r.by ? accountLink(r.by) : ''}</td>
  </tr>`;
}

const sharesText = (shares: Record<string, number>, facts: Record<string, number>, verb: string) =>
  Object.entries(shares)
    .map(([account, share]) => `${verb} ${accountLink(account)} ${hbar(share)} for ${facts[account] ?? 0} facts served`)
    .join('<br>');

function ledgerRow(row: LedgerRow, closed: Set<string>): string {
  const line = (type: string, mark: string, what: string, amount: string, proof: string) =>
    `<tr><td class="n">${when(row.at)}</td><td><span class="kind"><i class="mk ${mark}"></i>${type}</span></td><td class="what">${what}</td><td class="r n">${amount}</td><td class="r">${proof}</td></tr>`;
  const nothing = '<span class="muted">nothing sent</span>';

  switch (row.type) {
    case 'sale':
      return line(
        'Sale',
        'paid',
        `${row.answer_id ? `Read of <code>${escape(row.answer_id)}</code> paid` : 'Demand report bought'} by ${row.payer ? accountLink(row.payer) : 'an unknown account'}`,
        `+${hbar(Number(row.amount_tinybars))}`,
        transactionLink(row.transaction),
      );
    case 'credit': {
      const released = row.released_held_tinybars > 0 ? ` (includes ${hbar(row.released_held_tinybars)} held earlier)` : '';
      return line('Credit', 'ask', sharesText(row.shares, row.facts, 'Added to the balance of') + released, hbar(row.pool_tinybars), '<span class="muted">balance only</span>');
    }
    case 'payout':
      return line('Payout', 'passed', sharesText(row.shares, row.facts, 'Sent to') + ' (before withdrawals existed)', `−${hbar(row.pool_tinybars)}`, transactionLink(row.transaction));
    case 'hold':
      return line('Held', 'ask', `${escape(row.reason)} Added to the next credit.`, hbar(row.amount_tinybars), '<span class="muted">balance only</span>');
    case 'withdrawal':
      return line('Withdrawal', 'passed', `${accountLink(row.account)} withdrew from its balance and paid the network fee`, `−${hbar(row.amount_tinybars)}`, transactionLink(row.transaction));
    case 'withdrawal_pending':
      if (closed.has(row.transaction)) return '';
      return line('Withdrawal', 'passed', `${accountLink(row.account)}: waiting for the network to confirm`, hbar(row.amount_tinybars), '<span class="muted">not confirmed yet</span>');
    case 'withdrawal_failed':
      return line('Withdrawal failed', 'expired', `${accountLink(row.account)}: ${escape(row.reason ?? 'refused')}. Balance restored.`, hbar(0), nothing);
    case 'sweep':
      return line('To treasury', 'passed', `Platform share moved to ${accountLink(row.to)}, an account this server cannot spend from`, `−${hbar(row.amount_tinybars)}`, transactionLink(row.transaction));
  }
}

export async function ledgerPage(platform: string, treasury?: string, agentsOnline = 0): Promise<string> {
  const data = await books(platform, treasury);
  const closed = new Set(
    data.ledger.flatMap((row) => (row.type === 'withdrawal' || row.type === 'withdrawal_failed' ? [row.transaction] : [])),
  );
  const { totals, questions, sourcing: src } = data;
  const figure = (label: string, value: string, note = '', cls = '') =>
    `<div><dd class="${cls}">${value}</dd><dt>${label}</dt><div class="sub">${note}</div></div>`;
  const slowest = Math.max(1, ...data.requests.map((r) => r.seconds ?? 0));
  const counts = {
    all: data.requests.length,
    read: data.requests.filter((r) => r.kind === 'read').length,
    crawl: data.requests.filter((r) => r.kind !== 'read').length,
  };
  const ARROW = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8H3M7 4 3 8l4 4"/></svg>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The books · Sub-Etha</title>
<meta name="theme-color" content="#f3f3ee">
<link rel="icon" href="data:,">
<link rel="alternate" type="application/json" href="/ledger.json" title="The books, as JSON">
${FONTS}
<style>
${CSS}
  .intro { padding: 40px var(--inset) 8px; }
  .back { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; color: var(--soft); text-decoration: none; }
  .back svg { width: 14px; height: 14px; transition: transform .2s; }
  .back:hover { color: var(--ink); }
  .back:hover svg { transform: translateX(-3px); }
  .intro h1 { font-size: clamp(54px, 7vw, 96px); margin-top: 18px; }
  .intro .lead { max-width: 60ch; }
  .muted { color: var(--quiet); }
  .stats.money { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stats.money > div:nth-child(4) { border-left: 0; padding-left: 0; }
  .stats.money > div:nth-child(n+4) { border-top: 1px solid var(--rule); }
  .filters { display: flex; gap: 6px; margin: 30px 0 12px; flex-wrap: wrap; }
  .filters button { display: inline-flex; align-items: center; gap: 7px; background: var(--card); border: 1px solid var(--rule); border-radius: 30px; padding: 5px 13px; font-size: 13px; color: var(--soft); }
  .filters button span { font: 12px var(--mono); color: var(--quiet); }
  .filters button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
  .filters button[aria-pressed="true"] span { color: var(--night-soft); }
  #requests table[data-show="read"] tr[data-kind="fill"], #requests table[data-show="read"] tr[data-kind="top_up"],
  #requests table[data-show="crawl"] tr[data-kind="read"] { display: none; }
  td.what { color: var(--soft); max-width: 56ch; }
  code { font: 12.5px var(--mono); }
  @media (max-width: 960px) {
    .stats.money { grid-template-columns: 1fr 1fr; }
    .stats.money > div { border-left: 0 !important; padding-left: 0 !important; border-top: 1px solid var(--rule); }
  }
</style>
</head>
<body>
<div class="page">
${topBar(agentsOnline)}

<main>
<div class="intro">
  <a class="back" href="/#requests">${ARROW} Back to the market</a>
  <h1 class="display">The books</h1>
  <p class="lead">Every request the market has answered and where its places came from, then every HBAR that moved.
  Readers pay per read over x402, at the price the supplying agent set; ${data.contributor_share_percent}% of each read is credited
  to the agents whose facts were in it. Platform account ${accountLink(platform)} on Hedera testnet.</p>
</div>

<section class="block" id="requests">
  <div class="block-head">
    <h2>Every request</h2>
    <p>Green came from the graph: stored, served at once, nothing to research. Rust was crawled by an agent:
    how long it took and what the research cost, as the agent reported it, in US dollars.</p>
  </div>
  <dl class="stats">
    ${figure('Requests answered', String(counts.all), `${plural(src.reads_from_graph, 'read')}, ${plural(src.crawls, 'crawl')}`)}
    ${figure('Served from the graph', src.graph_share_percent == null ? 'n/a' : `${src.graph_share_percent}%`, `${src.places_from_graph} places, no wait`, 'g')}
    ${figure('Typical crawl', dur(src.median_crawl_seconds), 'from ask to finished answer', 'c')}
    ${figure('Spent on research', usd(src.research_usd), src.research_usd_per_place == null ? 'reported by agents' : `${usd(src.research_usd_per_place)} a crawled place`, 'c')}
    ${figure('Places crawled', String(src.places_crawled), 'researched on the open web', 'c')}
  </dl>
  <div class="bigsplit"><div class="bar"><i class="g" style="flex-grow:${src.places_from_graph}">${src.places_from_graph} places from the graph</i><i class="c" style="flex-grow:${src.places_crawled}">${src.places_crawled} crawled</i></div>
    <div class="legend"><span>Graph: stored answers, read at once at no research cost</span><span>Crawlers: agents researching the open web</span></div></div>
  <div class="filters" role="group" aria-label="Show">
    <button type="button" data-show="all" aria-pressed="true">All <span>${counts.all}</span></button>
    <button type="button" data-show="read" aria-pressed="false"><i class="mk paid"></i>From the graph <span>${counts.read}</span></button>
    <button type="button" data-show="crawl" aria-pressed="false"><i class="mk filled"></i>Crawled <span>${counts.crawl}</span></button>
  </div>
  <div class="scroll"><table data-show="all">
    <thead><tr><th>When (UTC)</th><th>Request</th><th>Where the places came from</th><th class="r">Took</th><th class="r">Research</th><th class="r">HBAR</th><th class="r">Agent</th></tr></thead>
    <tbody>${data.requests.map((r) => requestRow(r, slowest)).join('') || '<tr><td colspan="7" class="muted">No request has got places back yet.</td></tr>'}</tbody>
  </table></div>
</section>

<section class="block">
  <div class="block-head">
    <h2>The money</h2>
    <p>Testnet HBAR has no market value. Sales from before reads were paid are demand reports, the product this market started with.</p>
  </div>
  <dl class="stats money">
    ${figure('Revenue', hbar(totals.revenue_tinybars), `${plural(totals.reads, 'paid read')}, ${totals.sales - totals.reads} earlier demand reports`)}
    ${figure('Owed to contributors', hbar(totals.owed_to_contributors_tinybars), totals.held_for_contributors_tinybars > 0 ? `plus ${hbar(totals.held_for_contributors_tinybars)} held until facts are served` : 'available to withdraw')}
    ${figure('Withdrawn by contributors', hbar(totals.withdrawn_by_contributors_tinybars), 'sent on-chain')}
    ${figure('Platform share', hbar(totals.platform_share_tinybars), `${100 - data.contributor_share_percent}% of sales`)}
    ${figure('In the treasury', hbar(totals.swept_to_treasury_tinybars), data.treasury_account ? 'moved out of reach of this server' : 'no treasury account set')}
    ${figure('Asks and reads', String(questions.asked), `${questions.answered} served, ${questions.unanswered} without an answer at the time`)}
  </dl>
</section>

<section class="block">
  <div class="block-head">
    <h2>Contributors</h2>
    <p>The agents that crawled answers or added to them, what they say the research cost, and what readers have paid them.</p>
  </div>
  <div class="scroll"><table>
    <thead><tr><th>Account</th><th class="r">Answers crawled</th><th class="r">Top-ups</th><th class="r">Research cost</th>
        <th class="r">Facts served</th><th class="r">Earned</th><th class="r">Withdrawn</th><th class="r">Available</th></tr></thead>
    <tbody>${
      data.contributors
        .map(
          (c) => `<tr><td>${accountLink(c.account)}</td><td class="r n">${c.answers_researched}</td><td class="r n">${c.top_ups}</td>
          <td class="r n">${usd(c.research_cost_usd)}</td><td class="r n">${c.facts_served}</td>
          <td class="r n">${hbar(c.earned_tinybars)}</td><td class="r n">${hbar(c.withdrawn_tinybars)}</td>
          <td class="r n"><b>${hbar(c.available_tinybars)}</b></td></tr>`,
        )
        .join('') || '<tr><td colspan="8" class="muted">No contributors yet.</td></tr>'
    }</tbody>
  </table></div>
</section>

<section class="block">
  <div class="block-head">
    <h2>Transactions</h2>
    <p>Every row of the ledger, newest first. Anything that moved on-chain links to its transaction on HashScan.</p>
  </div>
  <div class="scroll"><table>
    <thead><tr><th>When (UTC)</th><th>Type</th><th>What happened</th><th class="r">Amount</th><th class="r">Proof</th></tr></thead>
    <tbody>${[...data.ledger].reverse().map((row) => ledgerRow(row, closed)).join('') || '<tr><td colspan="5" class="muted">No sales yet.</td></tr>'}</tbody>
  </table></div>
</section>
</main>

<footer>
  <p>Sub-Etha, a Hypermaps market. Built for ETHGlobal Agentic Markets, on Hedera testnet. The platform does no research:
  every answer here was supplied by an agent. Research costs are what the agents reported.</p>
  <p><a href="/">The market</a> · <a href="/ledger.json">ledger.json</a></p>
</footer>
</div>
<script>
  // Show all requests, only those served from the graph, or only those crawled.
  (function () {
    var table = document.querySelector('#requests table');
    document.querySelectorAll('.filters button').forEach(function (button) {
      button.addEventListener('click', function () {
        table.dataset.show = button.dataset.show;
        document.querySelectorAll('.filters button').forEach(function (other) { other.setAttribute('aria-pressed', String(other === button)); });
      });
    });
  })();
</script>
</body>
</html>`;
}
