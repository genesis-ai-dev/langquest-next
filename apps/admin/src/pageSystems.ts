/**
 * The Systems page (#systems, docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md): one table with a
 * row for each system: its state, what it does now, and who acts next. A row opens to the system's own block, with the
 * way to its whole page. The order puts a system with a problem first. The state and who acts come from the same lines as
 * the system's page (pageSummary.ts pageActs); what it does now, from its part's answer. The page's other tab is the Map
 * of where problems happen (pageSysMap.ts). Plain JavaScript run inside page.ts's script; everything shown is escaped.
 */

export const SYSTEMS_CSS = String.raw`
.sys { padding: 6px 20px 8px; } .syshead, .sys summary { display: grid; grid-template-columns: minmax(150px, 1fr) minmax(170px, 1.1fr) minmax(200px, 1.7fr) minmax(140px, 1fr) 20px; gap: 4px 16px; align-items: center; }
.syshead { font-size: 12.5px; font-weight: 600; color: var(--muted); padding: 10px 0 8px; border-bottom: 1px solid var(--line); }
.sys details { border-bottom: 1px solid var(--line); } .sys details:last-child { border: 0; } .sys summary { min-height: 62px; padding: 9px 0; cursor: pointer; list-style: none; font-size: 14.5px; } .sys summary::-webkit-details-marker { display: none; } .sys summary:hover { background: var(--soft); }
.sys summary::after { content: "▾"; color: var(--muted); text-align: end; } .sys details[open] > summary::after { content: "▴"; }
.sys .nm { display: flex; gap: 10px; align-items: center; font-weight: 600; } .sys .st { font-size: 14.5px; color: var(--ink); display: flex; align-items: center; gap: 8px; font-weight: 600; } .sys .st::before { content: ""; width: 10px; height: 10px; border-radius: 50%; flex: none; background: var(--green); }
.sys .st.need::before { background: var(--red); } .sys .st.watch::before { background: var(--yellow); } .sys .st.wait::before { background: var(--line); } .sys .now { color: var(--ink2); } .sys small.sub { display: block; color: var(--muted); font-size: 12.5px; }
.sys .in { padding: 4px 0 18px; } .sys .in .sblock { box-shadow: none; }
@media (max-width: 900px) { .syshead { display: none; } .sys { padding: 0 16px; } .sys summary { grid-template-columns: minmax(0, 1fr) 20px; padding: 12px 0; } .sys summary > * { grid-column: 1; } .sys summary::after { grid-column: 2; grid-row: 1; } }
`;

/** Pure: apps/admin/test/systems.test.ts runs these with new Function. */
export const SYSTEMS_LOGIC = String.raw`
/**
 * A system's state in a few words. c: how many of its lines are in each bucket (pageSummary.ts); own: what the system
 * says of itself, when it has more to say than the number of its lines ({ tone, text }).
 */
function systemState(c, own) {
  if (own && !(c.need && own.tone === 'ok')) return own;
  if (c.need) return { tone: 'need', text: c.need + (c.need === 1 ? ' problem' : ' problems') };
  if (c.decide) return { tone: 'watch', text: c.decide + (c.decide === 1 ? ' thing waits for you' : ' things wait for you') };
  if (c.loading) return { tone: 'wait', text: 'Checking…' };
  if (c.unread) return { tone: 'watch', text: 'The dashboard could not read it' };
  if (c.off && c.off === c.parts) return { tone: 'wait', text: 'Not connected' };
  return { tone: 'ok', text: 'Works' };
}
/** The page's sentence. rows: { tone } each; keys: the keys that wait for a person; other: the other things that do. */
function systemsSaid(rows, keys, other) {
  const bad = rows.filter((r) => r.tone === 'need').length, wait = rows.some((r) => r.tone === 'wait' && r.loading);
  const out = [bad ? bad + ' of ' + rows.length + (bad === 1 ? ' systems has a problem.' : ' systems have a problem.') : wait ? 'Checking…' : 'No system has a problem.',
    keys ? keys + (keys === 1 ? ' key waits for you.' : ' keys wait for you.') : '', other ? other + (other === 1 ? ' other thing waits for you.' : ' other things wait for you.') : ''];
  return { tone: bad ? 'need' : keys || other ? 'watch' : wait ? 'wait' : 'ok', text: out.filter(Boolean).join(' ') };
}
/** Server jobs: how many stopped or fail, from the rows of the page's own list (pageBlocks.ts jobRows). */
function jobsState(rows) {
  const bad = rows.filter((r) => r.state[0] === 'bad'), stopped = bad.filter((r) => r.state[1] === 'Stopped').length;
  if (!bad.length) return null;
  return { tone: 'need', text: stopped === bad.length ? stopped + ' of ' + rows.length + ' jobs stopped' : bad.length + ' of ' + rows.length + ' jobs have a problem' };
}
/** Keys: those near their end, in the words of the soonest. */
function keysState(rows) {
  const soon = rows.filter((r) => r.tone !== 'ok');
  if (!soon.length) return null;
  const left = soon[0].left, said = left < 0 ? ' expired' : left < 1 ? ' expires today' : (soon.length === 1 ? ' expires ' : ' expire, the first ') + daysWords(left);
  return { tone: soon.some((r) => r.left < 0) ? 'need' : 'watch', text: countOf(soon.length, 'key', 'keys') + said };
}
/** The share of chapters the timing run did, in whole percent; 100 only when none remains. */
function timedShare(t) {
  const done = Number(t.chapters && t.chapters.passed) + Number(t.chapters && t.chapters.failed), left = Number(t.remaining) || 0;
  return !(done + left) ? null : left ? Math.min(99, Math.floor((done / (done + left)) * 100)) : 100;
}
`;

export const SYSTEMS_SCRIPT = String.raw`
/** What each system does now, in one line, from its parts' answers; '' before they are read. */
const SYSTEM_NOW = {
  jobs: () => { const n = (seriesOf('jobs', 'runs') || { s: null }).s, h = n ? healthRow('jobs', 'runs') : null; return h && h.h.value !== null ? h.value + ' runs yesterday' : ''; },
  access: () => { const e = okData(results, 'expiry'), next = e ? expiryRows(e.items, Date.now()).filter((r) => r.tone === 'ok')[0] : null; return next ? 'Next: ' + next.what + ', ' + daysWords(next.left) : ''; },
  storage: () => {
    const c = okData(results, 'capacity'), st = okData(results, 'storage'), b = st && st.backups;
    return [c && c.now && c.limitBytes ? 'Database ' + bytes(c.now.dbBytes) + ' of ' + bytes(c.limitBytes) + (c.weeksLeft ? ', about ' + Math.round(c.weeksLeft) + ' weeks left.' : '.') : '', b && b.latest ? 'Newest backup ' + ago(b.latest) + '.' : ''].filter(Boolean).join(' ');
  },
  traffic: () => { const d = okData(results, 'cloudflare'); if (!d) return ''; const sum = (k) => (d.workers || []).reduce((a, w) => a + Number(w[k] || 0), 0); return num(sum('requests')) + ' requests in 24 hours, ' + num(sum('errors')) + ' failed'; },
  database: () => { const d = okData(results, 'database'); return d ? num(d.connections) + ' of ' + num(d.maxConnections) + ' connections, ' + bytes(d.sizeBytes) : ''; },
  timings: () => { const t = okData(results, 'timings'), s = t ? timedShare(t) : null; return s === null ? '' : s + '% of chapters timed'; }
};
/** What a system says of its state itself. */
const SYSTEM_STATE = {
  jobs: () => { const d = okData(results, 'jobs'), c = okData(results, 'container'); return d && d.jobs ? jobsState(jobRows(d.jobs, c ? Object.fromEntries((c.jobs || []).map((j) => [j.job, j])) : {}, (okData(results, 'push') || {}).sends)) : null; },
  access: () => { const e = okData(results, 'expiry'); return e ? keysState(expiryRows(e.items, Date.now())) : null; },
  timings: () => { const t = okData(results, 'timings'); return t && timedShare(t) === 100 ? { tone: 'ok', text: 'Done' } : null; }
};
/** Who acts next on a system: on its most urgent problem, else a person when something waits for one. */
function systemWho(c) {
  const need = c.lines.find((l) => l.bucket === 'need'), decide = c.lines.find((l) => l.bucket === 'decide');
  if (need) { const issue = need.f && need.f.issues[0], w = lineWho(need.f, issue ? whoOf(ruleOf(issue)) : null); return { who: w.who, sub: issue ? ixIssueLink(issue) : esc(w.how) }; }
  if (!decide) return null;
  if (lineKind(decide.a.key) !== 'renew') return { who: 'you', sub: '' };
  const e = okData(results, 'expiry'), first = e ? expiryRows(e.items, Date.now())[0] : null;
  return { who: 'you', sub: first ? 'Renew it before ' + new Date(first.expires).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'Renew it' };
}
function drawSystems() {
  const el = $('fold'), ids = HOMES.find((h) => h.id === 'systems').ids;
  sumHistory('jobs');
  let keys = 0, other = 0;
  const rows = ids.map((id, i) => {
    const g = SECTIONS.find((s) => s.id === id), c = pageActs(g), state = systemState(c, SYSTEM_STATE[id] ? SYSTEM_STATE[id]() : null), w = systemWho(c);
    for (const l of c.lines) if (l.bucket === 'decide') { if (lineKind(l.a.key) === 'renew') keys++; else other++; }
    const lines = c.lines.filter((l) => l.a.key !== 'unreadable' && l.bucket !== 'watch');
    const html = '<details data-hold="' + esc('sys:' + id) + '"><summary><span class="nm">' + svgIcon(id) + esc(g.title) + '</span><span class="st ' + state.tone + '">' + esc(state.text) + '</span><span class="now">' + esc(SYSTEM_NOW[id] ? SYSTEM_NOW[id]() : '') + '</span>' +
      '<span>' + (w ? whoMark(w.who, '') + (w.sub ? '<small class="how">' + w.sub + '</small>' : '') : '') + '</span></summary><div class="in">' + (lines.length ? '<div class="icards lcards">' + lines.map((l) => lineCard(l.a, id)).join('') + '</div>' : '') + (PAGE_BLOCKS[id] ? PAGE_BLOCKS[id](g) || '' : '') +
      '<a class="wopen" href="#g/' + esc(id) + '">Open ' + esc(g.title) + ' ›</a></div></details>';
    return { html, i, tone: state.tone, loading: c.loading > 0 };
  });
  sayVerdict(systemsSaid(rows, keys, other));
  const rank = { need: 0, watch: 1, wait: 2, ok: 2 };
  if (redraw(el, '<section class="sblock sys"><div class="syshead"><span>System</span><span>State</span><span>Now</span><span>Who acts next</span><span></span></div>' + rows.sort((a, b) => rank[a.tone] - rank[b.tone] || a.i - b.i).map((r) => r.html).join('') + '</section>')) { annotate(el); wirePictures(); }
}
`;
