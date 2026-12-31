/**
 * Claude's work, the tab Now (#claude, docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md): one
 * screen that says what Claude does: the next run with the issues it takes, the issues that Claude acts on next by who
 * found them, the newest research report, and the newest sessions of the test agents. Each box leads to its whole page,
 * a tab beside this one (pageHomes.ts). The numbers are those of the Issues page (pageIssueTable.ts itRows) and of the
 * Overview (pageOverview.ts wayItems), read from what the page already loads. Plain JavaScript run inside page.ts's
 * script; everything shown is escaped.
 */

export const NOW_CSS = String.raw`
#nowv:not([hidden]) { display: grid; gap: 20px; } #nowv .ovpair { gap: 20px; }
#nowv .sh a.more { margin-inline-start: auto; font-size: 14px; font-weight: 600; color: var(--primary); text-decoration: none; min-height: 32px; display: inline-flex; align-items: center; }
#nowv p { margin: 0 0 8px; } #nowv .lead { font-size: 16px; font-weight: 600; } #nowv p a { color: var(--primary); font-weight: 600; }
.nbar { display: grid; grid-template-columns: 110px minmax(0, 1fr) 34px; gap: 12px; align-items: center; min-height: 34px; font-size: 14.5px; color: var(--ink); text-decoration: none; } .nbar:hover, .nbar:focus-visible { background: var(--soft); }
.nbar .meter { height: 14px; border-radius: 4px; background: none; } .nbar .meter > i { border-radius: 4px; background: var(--primary); }
.nxrow.nxc::before { background: var(--primary); } .nxrow.nxc { grid-template-columns: 11px minmax(0, 1fr); }
.sblock .cnt.day { background: var(--soft); color: var(--ink2); }
`;

/** Pure: apps/admin/test/issueTable.test.ts runs these with new Function. */
export const NOW_LOGIC = String.raw`
/** The issues that Claude acts on next by who found them, the most first: [id, name, count]. rows: pageIssueTable.ts issueTable. */
function claudeBySource(rows) {
  return FOUND_BY.map(([id, name]) => [id, name, rows.filter((r) => r.who === 'claude' && r.found === id).length]).filter((x) => x[2]).sort((a, b) => b[2] - a[2]);
}
/** The page's sentence. n: how many issues, or null before they are read; plan: pageOverview.ts planOf. */
function claudeSaid(n, plan) {
  const out = [n === null ? '' : n ? 'Claude acts next on ' + n + (n === 1 ? ' issue.' : ' issues.') : 'Claude has no issue to work on.', plan.used === null ? '' : 'Claude used ' + Math.round(plan.used * 100) + '% of the plan for this week.'].filter(Boolean);
  return out.length ? { tone: plan.level === 'problem' ? 'need' : 'claude', text: out.join(' ') } : { tone: 'wait', text: 'Checking…' };
}
`;

export const NOW_SCRIPT = String.raw`
/** The next run: the issues it takes, in order, with why each one is first, and the look at new problems. */
function nowNext(work, now) {
  const line = claudeLine(userIssuesData(), work), take = line.slice(0, FIX_ROOM), rest = line.length - take.length, ud = userIssuesData();
  const row = (title, small, how) => '<div class="nxrow urg nxc"><div class="tx"><b>' + title + '</b><small>' + small + '</small></div>' + (how || '') + '</div>';
  const doing = work.filter((w) => w.state === 'working');
  const open = ud ? row(doing.length ? 'Claude works on ' + countOf(doing.length, 'issue', 'issues') + ' now' : '', doing.map((i) => issueLink(i) + ' ' + esc(plainTitle(i.title))).join('<br>')) : '';
  return '<section class="sblock"><div class="sh"><h2>Next run</h2><span class="cnt day">' + esc(whenOf(nextRunAt(now), now)[0]) + '</span><span class="sp"></span></div>' + (doing.length ? open : '') +
    (line.length ? row('Claude tries to fix ' + countOf(take.length, 'issue', 'issues'), take.map((i) => issueLink(i) + ' ' + esc(plainTitle(i.title)) + (i.whyFirst ? ' · ' + esc(i.whyFirst) : '')).join('<br>') + (rest > 0 ? '<br>' + num(rest) + ' more ' + (rest === 1 ? 'waits' : 'wait') + ' in line.' : '')) : ud ? row('No issue waits for a fix', 'A new issue starts Claude at once.') : skel('lines')) +
    row('Claude looks for new problems', 'Every 15 minutes.' + (ud && ud.last ? ' The last look was ' + esc(ago(ud.last.at)) + '.' : '')) + '</section>';
}
function nowSources(rows) {
  const by = rows ? claudeBySource(rows) : [], n = by.reduce((a, x) => a + x[2], 0), top = Math.max(1, ...by.map((x) => x[2]));
  return '<section class="sblock"><div class="sh"><h2>' + (rows ? countOf(n, 'issue', 'issues') + ' that Claude acts on' : 'Issues that Claude acts on') + '</h2><span class="sp"></span></div>' + (rows ? by.map(([id, name, c]) =>
    '<a class="nbar" href="#g/issues" data-nowgo="' + id + '"><span>' + esc(name) + '</span><span class="meter"><i class="' + wcls(c / top) + '"></i></span><b>' + num(c) + '</b></a>').join('') || '<p class="sempty">None now.</p>' : skel('lines')) + '</section>';
}
function nowResearch(rows) {
  const d = researchNow(), rep = d ? researchReport(d.reports) : null, c = rep && rep.counts, wait = (rows || []).filter((r) => r.who === 'you' && r.found === 'research').length;
  const day = rep ? new Date(rep.day + 'T12:00:00Z').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  return '<section class="sblock"><div class="sh"><h2>Newest research report</h2>' + (day ? '<span class="cnt day">' + esc(day) + '</span>' : '') + '<a class="more" href="#g/research">All reports</a></div>' + (!d ? skel('lines') : !rep ? '<p class="sempty">No report yet.</p>'
    : '<p class="lead">' + esc(rep.headline) + '</p><p>' + (c ? countOf(c.found, 'finding', 'findings') + '. ' : '') + (wait ? countOf(wait, 'waits', 'wait') + ' for you in <a href="#g/issues" data-nowwait="research">Issues</a>.' : 'None waits for you.') + '</p>' +
      '<details class="nfold"><summary>How the research team works</summary>' + researchMap(rep, d.team, wait) + '</details>') + '</section>';
}
function nowAgents() {
  const list = okData(results, 'agentruns'), run = list ? agRuns(Array.isArray(list) ? list : list.runs || [])[0] : null;
  return '<section class="sblock"><div class="sh"><h2>Newest sessions of the test agents</h2>' + (run ? '<span class="cnt day">' + esc(new Date(run.at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + '</span>' : '') + '<a class="more" href="#g/agentsessions">All sessions</a></div>' + (!list ? partSaid(results, 'agentruns') === 'Loading…' ? skel('lines') : '<p class="sempty">' + esc(partSaid(results, 'agentruns')) + '</p>' : !run ? '<p class="sempty">No session yet.</p>'
    : '<table class="wt"><thead><tr><th>Group</th><th>Sessions</th><th>Found</th></tr></thead><tbody>' + run.groups.map((g) => {
      const [, name, what] = AG_GROUPS.find((x) => x[0] === g.group) || ['', g.group, ''], ids = [...new Set((g.findings || []).map((f) => f.issue).filter(Boolean))];
      return '<tr><td class="ti"><b>' + esc(name) + '</b><small>' + esc(what) + '</small></td><td class="nw">' + esc(agEnded(g.sessions || [])) + '</td><td>' + (ids.map(ixIssueLink).join(', ') || 'Nothing') + '</td></tr>';
    }).join('') + '</tbody></table>') + '</section>';
}
function drawNow() {
  const el = $('nowv');
  if (!el || el.hidden) return;
  const now = Date.now(), rows = itRows(), work = claudeWork(countedIssues());
  sayVerdict(claudeSaid(rows ? rows.filter((r) => r.who === 'claude').length : null, planOf(results, now)));
  redraw(el, '<div class="ovpair">' + nowNext(work, now) + nowSources(rows) + '</div>' + nowResearch(rows) + nowAgents());
}
// A bar opens the Issues page at the same issues.
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('[data-nowgo], [data-nowwait]');
  if (!a) return;
  itWho = a.dataset.nowgo ? 'claude' : 'you';
  itFound = a.dataset.nowgo || a.dataset.nowwait;
  ixQ = ''; ixLabel = ''; ixState = 'all'; ixAll = false;
});
`;
