// The agent's books: what it earned, what contributors are owed and have withdrawn, and what the
// platform keeps, with every on-chain row linked to HashScan. Served as a page at /ledger and as
// data at /ledger.json.
//
// AI-written (see docs/ai-usage.md).

import { loadAnswers } from './answers.ts';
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
    ledger,
  };
}

export const escape = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const hbar = (tinybars: number) =>
  `${(tinybars / TINYBARS_PER_HBAR).toLocaleString('en-GB', { maximumFractionDigits: 4 })} ℏ`;

const accountLink = (account: string) =>
  `<a href="${HASHSCAN}/account/${escape(account)}">${escape(account)}</a>`;

const transactionLink = (transaction: string) =>
  `<a href="${HASHSCAN}/transaction/${escape(transaction)}">view on HashScan</a>`;

const sharesText = (shares: Record<string, number>, facts: Record<string, number>, verb: string) =>
  Object.entries(shares)
    .map(([account, share]) => `${verb} ${accountLink(account)} ${hbar(share)} for ${facts[account] ?? 0} facts served`)
    .join('<br>');

function ledgerRow(row: LedgerRow, closed: Set<string>): string {
  const time = `<td class="time">${escape(row.at.slice(0, 19).replace('T', ' '))}</td>`;
  const line = (type: string, what: string, amount: string, proof: string) =>
    `<tr>${time}<td>${type}</td><td>${what}</td><td class="num">${amount}</td><td>${proof}</td></tr>`;

  switch (row.type) {
    case 'sale':
      return line(
        '<b class="in">Sale</b>',
        `${row.answer_id ? `Read of <code>${escape(row.answer_id)}</code> paid` : 'Demand report bought'} by ${row.payer ? accountLink(row.payer) : 'an unknown account'}`,
        `<span class="in">+${hbar(Number(row.amount_tinybars))}</span>`,
        transactionLink(row.transaction),
      );
    case 'credit': {
      const released = row.released_held_tinybars > 0 ? ` (includes ${hbar(row.released_held_tinybars)} held earlier)` : '';
      return line('<b>Credit</b>', sharesText(row.shares, row.facts, 'Added to the balance of') + released, hbar(row.pool_tinybars), 'balance only, nothing sent');
    }
    case 'payout':
      return line(
        '<b class="out">Payout</b>',
        sharesText(row.shares, row.facts, 'Sent to') + ' (before withdrawals existed)',
        `<span class="out">−${hbar(row.pool_tinybars)}</span>`,
        transactionLink(row.transaction),
      );
    case 'hold':
      return line('<b>Held</b>', `${escape(row.reason)} Added to the next credit.`, hbar(row.amount_tinybars), 'balance only, nothing sent');
    case 'withdrawal':
      return line(
        '<b class="out">Withdrawal</b>',
        `${accountLink(row.account)} withdrew from its balance and paid the network fee`,
        `<span class="out">−${hbar(row.amount_tinybars)}</span>`,
        transactionLink(row.transaction),
      );
    case 'withdrawal_pending':
      if (closed.has(row.transaction)) return '';
      return line('<b>Withdrawal</b>', `${accountLink(row.account)}: waiting for the network to confirm`, hbar(row.amount_tinybars), 'not confirmed yet');
    case 'withdrawal_failed':
      return line('<b>Withdrawal failed</b>', `${accountLink(row.account)}: ${escape(row.reason ?? 'refused')}. Balance restored.`, hbar(0), 'nothing sent');
    case 'sweep':
      return line(
        '<b class="out">To treasury</b>',
        `Platform share moved to ${accountLink(row.to)}, an account this server cannot spend from`,
        `<span class="out">−${hbar(row.amount_tinybars)}</span>`,
        transactionLink(row.transaction),
      );
  }
}

export async function ledgerPage(platform: string, treasury?: string): Promise<string> {
  const data = await books(platform, treasury);
  const closed = new Set(
    data.ledger.flatMap((row) => (row.type === 'withdrawal' || row.type === 'withdrawal_failed' ? [row.transaction] : [])),
  );
  const { totals, questions } = data;
  const tile = (label: string, value: string, note = '') =>
    `<div class="tile"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ledger · Sub-Etha</title>
<style>
  :root { color-scheme: light dark; --line: #8884; --in: #1a7f4b; --out: #b3541e; }
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 1040px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 36px 0 10px; }
  p { margin: 0 0 8px; max-width: 70ch; }
  .muted, small, .time { opacity: .7; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 20px; }
  .tile { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; display: grid; gap: 2px; }
  .tile span { font-size: 13px; opacity: .75; }
  .tile strong { font-size: 24px; font-variant-numeric: tabular-nums; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 640px; }
  th, td { text-align: left; padding: 9px 12px 9px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 13px; opacity: .75; font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .in { color: var(--in); } .out { color: var(--out); }
  a { color: inherit; }
</style>
</head>
<body>
<h1>Ledger</h1>
<p class="muted"><a href="/">Sub-Etha</a>, a Hypermaps market</p>
<p>Readers pay per read over x402, at the price the supplying agent set. ${data.contributor_share_percent}% of every read is
credited to the agents whose facts were in it; they withdraw when they choose and pay the network fee
themselves. Sales from before reads were paid are demand reports, the product this market started with. Platform account ${accountLink(platform)} on Hedera testnet.</p>
<p class="muted">Testnet HBAR has no market value. Research cost is what each contributor says it spent, in US dollars.</p>

<div class="tiles">
  ${tile('Revenue', hbar(totals.revenue_tinybars), `${totals.reads} paid read${totals.reads === 1 ? '' : 's'}, ${totals.sales - totals.reads} earlier demand reports`)}
  ${tile('Owed to contributors', hbar(totals.owed_to_contributors_tinybars), totals.held_for_contributors_tinybars > 0 ? `plus ${hbar(totals.held_for_contributors_tinybars)} held until facts are served` : 'available to withdraw')}
  ${tile('Withdrawn by contributors', hbar(totals.withdrawn_by_contributors_tinybars), 'sent on-chain')}
  ${tile('Platform share', hbar(totals.platform_share_tinybars), `${100 - data.contributor_share_percent}% of sales`)}
  ${tile('In the treasury', hbar(totals.swept_to_treasury_tinybars), data.treasury_account ? 'moved out of reach of this server' : 'no treasury account set')}
  ${tile('Asks and reads', String(questions.asked), `${questions.answered} served, ${questions.unanswered} without an answer at the time`)}
</div>

<h2>Contributors</h2>
<div class="scroll"><table>
  <tr><th>Account</th><th class="num">Questions answered</th><th class="num">Top-ups</th><th class="num">Research cost</th>
      <th class="num">Facts served</th><th class="num">Earned</th><th class="num">Withdrawn</th>
      <th class="num">Available</th></tr>
  ${
    data.contributors
      .map(
        (c) => `<tr><td>${accountLink(c.account)}</td><td class="num">${c.answers_researched}</td><td class="num">${c.top_ups}</td>
        <td class="num">$${c.research_cost_usd.toFixed(2)}</td><td class="num">${c.facts_served}</td>
        <td class="num">${hbar(c.earned_tinybars)}</td><td class="num">${hbar(c.withdrawn_tinybars)}</td>
        <td class="num in">${hbar(c.available_tinybars)}</td></tr>`,
      )
      .join('') || '<tr><td colspan="8" class="muted">No contributors yet.</td></tr>'
  }
</table></div>

<h2>Transactions</h2>
<div class="scroll"><table>
  <tr><th>Time (UTC)</th><th>Type</th><th>What happened</th><th class="num">Amount</th><th>Proof</th></tr>
  ${[...data.ledger].reverse().map((row) => ledgerRow(row, closed)).join('') || '<tr><td colspan="5" class="muted">No sales yet.</td></tr>'}
</table></div>

<p class="muted" style="margin-top:28px">The same data as JSON: <a href="/ledger.json">/ledger.json</a></p>
</body>
</html>`;
}
