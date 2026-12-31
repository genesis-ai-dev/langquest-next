/**
 * The Research page's timeline (pageLine.ts; docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md):
 * each thing the research team found is one bar, from the day it was found to its answer: fixed, rejected, or
 * still with someone. The bar's parts come from the item (when it was found, and whether the team asks a
 * developer's choice), the steps of its Linear issue that Claude's agent team kept (ops.user_issue_steps, the same
 * read as the User issues page's timeline: /ops/api/issueline), and the instructions sent from its card. The open
 * bar ends in the state the card's pill says now (pageResearch.ts researchWay). The page's tabs choose the bars, as
 * they choose the cards; a tap on a bar opens the item's own card in a window over the page.
 */

/** The colours of the states. Each class is a spec's colour (lnc-), and its variable gives the strip its colour. */
export const RSL_CSS = String.raw`
.ln-box.ln-rs { --lnc-rs-team: #A9ABB1; --lnc-rs-you: #E8A317; --lnc-rs-claude: #5A43D4; --lnc-rs-proves: #A48BF0; --lnc-rs-merging: #6E8FE8; --lnc-rs-watch: #6FB7B0; }
@media (prefers-color-scheme: dark) { .ln-box.ln-rs { --lnc-rs-team: #6E7077; --lnc-rs-you: #C98B0E; --lnc-rs-claude: #8C74F0; --lnc-rs-proves: #6E58C9; --lnc-rs-merging: #4D6FC9; --lnc-rs-watch: #3F8A83; } }
.lnc-rs-team { background: var(--lnc-rs-team); color: #1d1f24; }
.lnc-rs-you { background: var(--lnc-rs-you); color: #1d1f24; }
.lnc-rs-claude { background: var(--lnc-rs-claude); }
.lnc-rs-proves { background: repeating-linear-gradient(135deg, var(--lnc-rs-proves) 0 4px, transparent 4px 7px); color: #1d1f24; }
.lnc-rs-merging { background: repeating-linear-gradient(135deg, var(--lnc-rs-merging) 0 4px, transparent 4px 7px); color: #1d1f24; }
.lnc-rs-watch { background: repeating-linear-gradient(90deg, var(--lnc-rs-watch) 0 6px, transparent 6px 9px); color: #1d1f24; }
`;

/** Pure: an item's bar. Uses pageIssueLine.ts ilAfter for what an issue's step means. Tested in apps/admin/test/line.test.ts. */
export const RSL_LOGIC = String.raw`
/** The words of each state, the words of each end, and the order of the legend. */
const RSL_STATES = { team: 'Waits on the fix team', you: 'Waits on you', claude: 'Claude acts next', proves: 'Claude proves the cause', merging: 'Merges when checks pass', watch: 'Claude watches it' };
const RSL_ENDS = { fixed: 'Fixed', reject: 'Rejected' };
/** What an issue line state (pageIssueLine.ts ilAfter) is on this page. */
const RSL_FROM_IL = { nofix: 'team', claude: 'claude', proves: 'proves', you: 'you', merging: 'merging', merged: 'fixed', closed: 'fixed', canceled: 'reject' };
/** The state the card's pill says now (pageResearch.ts researchWay), with the state the steps give. */
function rslWayState(way, cur) {
  if (!way) return cur;
  if (way.tab === 'fixed') return 'fixed';
  if (way.tab === 'reject') return 'reject';
  if (way.tab === 'watch') return 'watch';
  if (way.tab === 'you') return 'you';
  if (way.pill && way.pill[0] === 'Claude acts next') return 'claude';
  if (way.pill && /^Merges /.test(way.pill[0])) return 'merging';
  if (way.pill && way.pill[0] === 'Claude proves the cause') return 'proves';
  if (way.pill && way.pill[0] === 'The fix team has it') return cur === 'proves' || cur === 'merging' ? cur : 'claude';
  return 'team';
}
/**
 * One item's bar (pageLine.ts lnParts): item from the Research page's answer; steps, its Linear issue's steps;
 * fix, the agent team's record of the issue; notes, the instructions sent from its card; way, where its card is now.
 */
function rslLife(item, steps, fix, notes, way, now) {
  const found = Date.parse(item.firstAt || item.at || '');
  if (!Number.isFinite(found)) return lnParts([], [], now);
  const m = [];
  if (item.decision === 'reject') m.push({ t: found, st: 'reject' });
  else if (item.decision === 'watch') m.push({ t: found, st: 'watch' });
  else {
    m.push({ t: found, st: item.action === 'ask' ? 'you' : 'team' });
    let cur = 'nofix';
    const list = ilOver((steps || []).map((s) => ({ ...s, t: Date.parse(s.at) })).filter((s) => Number.isFinite(s.t)).sort((a, b) => a.t - b.t));
    list.forEach((s, i) => {
      const next = list[i + 1];
      cur = ilAfter(cur, s, next && next.t - s.t < 600000 ? next : null);
      // Before the team handed it on, a step only says it was filed: the item keeps its first state.
      if (s.k === 'filed' || s.k === 'known') return;
      m.push({ t: Math.max(s.t, found), st: RSL_FROM_IL[cur] || 'team' });
    });
    // With no fix among the steps (an item from before they were kept), the agent team's record says it.
    const fixAt = Date.parse((fix && fix.at) || '');
    if (Number.isFinite(fixAt) && !list.some((s) => s.k === 'fix')) m.push({ t: Math.max(fixAt, found), st: fix.decision === 'merge' ? 'merging' : fix.pr ? 'you' : 'claude' });
    for (const n of notes || []) { const t = Date.parse(n.at); if (Number.isFinite(t)) m.push({ t: Math.max(t, found), st: 'claude' }); }
  }
  m.sort((a, b) => a.t - b.t);
  const said = rslWayState(way, m.length ? m[m.length - 1].st : 'team');
  // Ended with no end among the moments: it ended when its issue closed, else with the last one.
  if (said === 'fixed' || said === 'reject') { if (!m.some((x) => x.st === said)) m.push({ t: Math.max(m[m.length - 1].t, Date.parse(item.closedAt || '') || 0), st: said }); }
  else m.push({ t: Math.max(now, m[m.length - 1].t), st: said });
  return lnParts(m, ['fixed', 'reject'], now);
}
`;

/** Uses pageResearch.ts researchWay and researchTab, pageIssues.ts foldSet, and page.ts's api, groupOf, drawBody and drawnHtml. */
export const RSL_SCRIPT = String.raw`
// ---- the Research page's timeline (pageLineResearch.ts) ----
/** The rows the Research page drew last, and the steps of each Linear issue, when they were read. */
let rslRows = [], rslData = null, rslSteps = null, rslReadAt = 0, rslBusy = false, rslFail = '';
async function rslLoad() {
  if (rslBusy) return;
  rslBusy = true;
  try {
    const s = await api('/ops/api/issueline');
    if (s && s.state === 'ok' && s.data) { rslSteps = s.data.steps || {}; rslReadAt = Date.now(); rslFail = ''; }
    else rslFail = s && s.state === 'off' ? s.setup : (s && s.error) || 'No answer.';
  } catch (err) {
    if (err.message !== 'Signed out' && err.message !== 'Not an admin') rslFail = err.message;
  } finally { rslBusy = false; }
  lnDraw('research');
}
const rslCard = (id) => [...document.querySelectorAll('.rlist .icard[data-card]')].find((c) => c.dataset.card === 'research:' + id);
/** The card, out of the page's hidden list, open. */
function rslTake(id) {
  const card = rslCard(id);
  if (!card) return null;
  card.hidden = false;
  if (typeof foldSet === 'function') foldSet(card, true);
  return card;
}
function rslRedraw() { const g = groupOf('research'), el = g && $('body-' + g.id); if (el) { drawnHtml.delete(el); drawBody(g); } }
lnSpec({
  key: 'research', cls: 'ln-rs', list: 'Cards', aria: 'Show what the team found as',
  states: Object.fromEntries(Object.keys(RSL_STATES).map((k) => [k, [RSL_STATES[k], 'lnc-rs-' + k]])),
  legend: Object.keys(RSL_STATES),
  ends: { fixed: ['✓', 'Fixed'], reject: ['×', 'Rejected', true] },
  say: 'Tap an item to open its card.', gap: 8,
  items() {
    if (!rslSteps || Date.now() - rslReadAt > 300000) rslLoad();
    if (!rslSteps) return rslFail ? 'Could not read the steps of each item: ' + rslFail : 'Reading every step of each item…';
    const d = rslData || {}, now = Date.now();
    return rslRows.filter((x) => onResearchTab(x.way, researchTab || rslTab)).map((x) => {
      const i = x.item;
      const life = rslLife(i, i.issue ? rslSteps[i.issue] : null, i.issue && d.fixes ? d.fixes[i.issue] : null, i.issue && d.notes ? d.notes[i.issue] : null, x.way, now);
      return { id: i.tag, tag: i.issue || '', title: i.title, ...life };
    });
  },
  open: rslTake, again: rslTake, closed: rslRedraw, redraw: rslRedraw
});
/** The tab the page shows: researchTab is null until a tap. */
let rslTab = 'all';
/** From pageResearch.ts researchHtml: the items it draws, and the timeline's frame while the timeline shows. */
function researchLine(rows, d, tab) {
  rslRows = rows; rslData = d; rslTab = tab;
  if (!lnOn('research')) return '';
  lnLater('research');
  return lnFrame('research');
}
// A tab chosen: the timeline shows that tab's items (pageResearch.ts sets researchTab first).
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-rtab]') && lnOn('research')) setTimeout(() => lnDraw('research'), 0); });
`;
