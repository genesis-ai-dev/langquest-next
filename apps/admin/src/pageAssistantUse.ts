/**
 * Support, Assistant use today (docs/own-content.md): what the assistant of Bring in our own content cost each
 * organization today, against its limit for the day, and the limit staff set. Browser code, run after pageOpsActions.ts
 * (perform) and joined in pageOps.ts OPS_SCRIPT.
 */
import { ASSISTANT_NEAR } from './sources/ops';

/** What draws it; apps/admin/test/renderText.test.ts runs it with no browser. */
export const ASSISTANT_USE_LOGIC = String.raw`
const AU_NEAR = ${ASSISTANT_NEAR};
const auUsd = (n) => '$' + (Number(n) || 0).toFixed(2);
const auShare = (used, limit) => Number(limit) > 0 ? Math.min(1, Number(used) / Number(limit)) : 1;
/** The box and the button that set a limit: org is '*' for all; name is what a screen reader calls the box. */
const auSet = (org, limit, name) => '<input id="au-' + esc(org) + '" aria-label="' + esc(name) + '" type="number" min="0" max="1000" step="0.5" value="' + esc(limit) + '"> <button data-au-set="' + esc(org) + '">Set the limit</button>';

function assistantUseHtml(a) {
  if (!a) return '<h3>Assistant use today</h3><p class="muted">Could not read it (the database lacks diag.ops_content_assistant).</p>';
  const sum = (k) => a.orgs.reduce((n, o) => n + (Number(o[k]) || 0), 0);
  return '<h3>Assistant use today</h3>' +
    '<p class="muted">The assistant helps an organization to bring in its own content. At the limit the assistant stops for that organization until ' + esc(new Date(a.again).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) + ' your time. All other work goes on. The app shows the assistant only while the key OPENROUTER_API_KEY is set.</p>' +
    '<p>All organizations: <b>' + auUsd(sum('used')) + '</b> today, ' + auUsd(sum('month')) + ' in 30 days.</p>' +
    '<p>' + 'Dollars a day for each organization: ' + auSet('*', a.limit, 'Dollars a day for each organization') + '</p>' +
    (a.orgs.length ? table([
      { h: 'Organization', v: (o) => esc(o.orgName || o.orgId) },
      { h: 'Today', v: (o) => { const s = auShare(o.used, o.limit), c = s >= 1 ? ' bad' : s >= AU_NEAR ? ' warn' : ''; return '<span class="meter"><i class="' + wcls(s) + c + '"></i></span><small>' + auUsd(o.used) + ' of ' + auUsd(o.limit) + '</small>'; } },
      { h: 'State', v: (o) => { const s = auShare(o.used, o.limit); return s >= 1 ? '<span class="bad">Stopped for today</span>' : s >= AU_NEAR ? '<span class="warn">Near the limit</span>' : '<span class="good">OK</span>'; } },
      { h: 'Answers today', n: true, v: (o) => num(o.answers) },
      { h: '30 days', n: true, v: (o) => auUsd(o.month) },
      { h: 'Dollars a day', v: (o) => auSet(o.orgId, o.limit, 'Dollars a day for ' + (o.orgName || o.orgId)) + (o.own ? ' <button data-au-same="' + esc(o.orgId) + '">Same as all</button>' : '') }
    ], a.orgs) : '<p class="muted">No organization used the assistant in the last 30 days.</p>');
}
`;

export const ASSISTANT_USE_SCRIPT = String.raw`
${ASSISTANT_USE_LOGIC}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-au-set], [data-au-same]');
  if (!b) return;
  if (b.dataset.auSame) return void await perform({ kind: 'assistant-limit', org: b.dataset.auSame, usd: null }, b);
  const org = b.dataset.auSet, box = $('au-' + org), usd = box && box.value.trim() !== '' ? Number(box.value) : NaN;
  if (!(usd >= 0 && usd <= 1000)) return say('Give an amount from 0 to 1000 dollars.', 'red');
  await perform({ kind: 'assistant-limit', org, usd }, b);
});
`;
