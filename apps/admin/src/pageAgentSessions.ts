/**
 * The page Agent sessions (docs/app-agents.md, "Each session on the dashboard"): once a week four groups of Claude
 * agents use the app as people do, and this page has a brief record of each session. A group has a heading with how its
 * sessions ended, the week's situation and what it found, each with its issue; under it each session is one line, who
 * the agent played, its goal and how it ended, and a tap opens what it did. The newest week is open, the earlier runs
 * fold into a line each. Nothing here waits on a person: what a group finds is an issue. Browser code; everything
 * shown is escaped, because Claude wrote it. Names start with ag.
 */

export const AGENT_SESSIONS_CSS = String.raw`
.agfound { margin: 4px 0 0; padding-inline-start: 20px; display: grid; gap: 4px; }
.aglist { display: grid; gap: 6px; margin: 10px 0 20px; }
.agrow { border: 1px solid var(--line); border-radius: 10px; background: var(--raised); font-size: 13.5px; line-height: 1.4; }
.agrow > summary { display: grid; grid-template-columns: 10px minmax(0, 5fr) minmax(0, 4fr) 74px 56px; gap: 10px; align-items: center; min-height: 48px; padding: 8px 12px; cursor: pointer; list-style: none; }
.agrow > summary::-webkit-details-marker { display: none; }
.agrow > summary::before { content: '▸'; color: var(--muted); } .agrow[open] > summary::before { content: '▾'; }
.agrow > summary > span { overflow-wrap: anywhere; } .agrow .tag { justify-self: start; margin: 0; }
.agrow .agmin { text-align: end; white-space: nowrap; }
.agbody { display: grid; gap: 8px; justify-items: start; padding: 2px 12px 14px 32px; } .agbody p { margin: 0; max-width: 75ch; }
.agbody img { display: block; max-width: 100%; max-height: 480px; border: 1px solid var(--line); border-radius: 8px; }
.agold > summary { gap: 10px; } .agold > summary::before { content: '▸'; color: var(--muted); } .agold[open] > summary::before { content: '▾'; }
@media (max-width: 760px) {
  .agrow > summary { grid-template-columns: 10px minmax(0, 1fr) auto; gap: 2px 10px; }
  .agrow > summary > .aggoal { grid-column: 2; grid-row: 2; } .agrow > summary > .agmin { grid-column: 3; grid-row: 2; }
}
`;

/** Pure: apps/admin/test/agentSessions.test.ts runs these with new Function, with the page's own esc, num and outLink. */
export const AGENT_SESSIONS_LOGIC = String.raw`
/** The groups, in the order of docs/app-agents.md, with what each does (scripts/app-agents/groups.mjs). */
const AG_GROUPS = [
  ['new-people', 'New people', 'People who do not know the app get only a goal, and try to reach it.'],
  ['full-team', 'A full team', 'An admin, translators and reviewers do the work of weeks together.'],
  ['team-followers', 'Team followers', 'One agent for each real team reads what the team did, as counts, and says why it stopped.'],
  ['problem-makers', 'Problem makers', 'Agents invent hard situations, such as a full phone, and look for lost work.']
];
/** How a session ended: its word and its color. */
const AG_ENDS = { done: ['Done', 'good'], stopped: ['Stopped', 'warn'], failed: ['Failed', 'bad'] };
const AG_DAY = 86400000;
const agMany = (n, one) => num(n) + ' ' + one + (n === 1 ? '' : 's');
const agDay = (iso) => new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
/** "5 done, 2 stopped, 1 failed". */
const agEnded = (sessions) => Object.keys(AG_ENDS).map((e) => [sessions.filter((s) => s.ended === e).length, e]).filter((x) => x[0]).map((x) => num(x[0]) + ' ' + x[1]).join(', ');
/** The groups of one run on GitHub together, the newest run first. fresh: a run of the newest week, also one started by hand for one group. */
function agRuns(list) {
  const runs = new Map();
  for (const g of list || []) {
    const r = runs.get(g.run) || { run: g.run, at: g.at, groups: [] };
    if (Date.parse(g.at) > Date.parse(r.at)) r.at = g.at;
    r.groups.push(g);
    runs.set(g.run, r);
  }
  const place = (g) => AG_GROUPS.findIndex((x) => x[0] === g.group);
  const out = [...runs.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const r of out) { r.groups.sort((a, b) => place(a) - place(b)); r.fresh = Date.parse(out[0].at) - Date.parse(r.at) < 6 * AG_DAY; }
  return out;
}
/** What a group found, with its issue: the one it became, or that had it already. */
const agFinding = (f) => (/^LAN-[0-9]{1,9}$/.test(String(f.issue || '')) ? '<a href="#g/issues/' + esc(f.issue) + '">' + esc(f.issue) + '</a> ' + esc(f.title) : esc(f.title) + ' <span class="muted">(not filed as an issue)</span>');
/** One session: a line, and what it did behind a tap. Its picture loads when the line opens (AGENT_SESSIONS_SCRIPT). */
function agSession(s, findings) {
  const end = AG_ENDS[s.ended] || [s.ended, ''], f = typeof s.finding === 'number' ? findings[s.finding] : null;
  const used = (s.features || []).join(', ');
  const body = [
    s.did ? '<p>' + esc(s.did) + '</p>' : '',
    s.ended === 'failed' ? '<p class="muted">The session itself broke. This says nothing about the app.</p>' : '',
    f ? '<p><b>Found:</b> ' + agFinding(f) + '</p>' : '',
    used || s.steps > 0 ? '<p class="muted">' + [used ? 'Used: ' + esc(used) : '', s.steps > 0 ? agMany(s.steps, 'step') : ''].filter(Boolean).join(' · ') + '</p>' : '',
    /^https:\/\/app\.langquest\.org\/ops-dashboard\/org\/[A-Za-z0-9-]+$/.test(String(s.look || '')) ? '<p>' + outLink(s.look, 'This team on the dashboard') + '</p>' : '',
    s.picture ? '<img alt="The screen at the end" data-agpic="' + esc(s.picture) + '">' : ''
  ].filter(Boolean).join('');
  return '<details class="agrow"><summary><span><b>' + esc(s.who) + '</b></span> <span class="aggoal">' + esc(s.goal) + '</span> <span class="tag ' + end[1] + '">' + esc(end[0]) + '</span> ' +
    '<span class="agmin muted">' + (typeof s.minutes === 'number' ? num(Math.max(1, Math.round(s.minutes))) + ' min' : '') + '</span></summary>' +
    '<div class="agbody">' + (body || '<p class="muted">The agent wrote nothing about this session.</p>') + '</div></details>';
}
/** One group of one run: how its sessions ended, the situation, what it found, and its sessions. */
function agGroup(g, fresh) {
  const [, name, does] = AG_GROUPS.find((x) => x[0] === g.group) || [g.group, g.group, ''];
  const sessions = g.sessions || [], findings = g.findings || [], ended = agEnded(sessions);
  return '<section class="aggroup"><h3 class="part">' + esc(name) + ' · ' + esc(agDay(g.at)) + '</h3>' + (fresh && does ? '<p class="muted">' + esc(does) + '</p>' : '') +
    '<p>' + (sessions.length ? agMany(sessions.length, 'session') + (ended ? ': ' + ended : '') : 'No session ran') + '. ' +
    outLink('https://github.com/genesis-ai-dev/langquest-next/actions/runs/' + Number(g.run), 'The run on GitHub') + '</p>' +
    (g.situation ? '<p>' + esc(g.situation) + '</p>' : '') +
    (findings.length ? '<p><b>Found</b></p><ul class="agfound">' + findings.map((f) => '<li>' + agFinding(f) + '</li>').join('') + '</ul>' : '<p class="muted">Nothing found.</p>') +
    (sessions.length ? '<div class="aglist">' + sessions.map((s) => agSession(s, findings)).join('') + '</div>' : '') + '</section>';
}
/** An earlier run, folded to one line. */
function agOldRun(r) {
  const sessions = r.groups.flatMap((g) => g.sessions || []), found = r.groups.reduce((n, g) => n + (g.findings || []).length, 0), ended = agEnded(sessions);
  return '<details class="nfold agold"><summary>' + esc(agDay(r.at)) + ' · ' + agMany(sessions.length, 'session') + (ended ? ': ' + ended : '') + ' · ' + (found ? agMany(found, 'finding') : 'nothing found') + '</summary>' +
    openList(r.groups.map((g) => agGroup(g, false)).join('')) + '</details>';
}
function agentSessionsHtml(list) {
  const runs = agRuns(list);
  if (!runs.length) return '<p class="muted">No session yet. The agents use the app each Saturday.</p>';
  const old = runs.filter((r) => !r.fresh);
  return runs.filter((r) => r.fresh).flatMap((r) => r.groups).map((g) => agGroup(g, true)).join('') +
    (old.length ? '<h3 class="part">Earlier runs</h3>' + old.map(agOldRun).join('') : '');
}
`;

/** Uses the page's wireIssueFiles (pageIssueList.ts), which reads a kept picture for the signed-in admin. */
export const AGENT_SESSIONS_SCRIPT = String.raw`
// A session's picture loads when its line opens, not with the page: ten weeks hold hundreds. toggle does not bubble, so it is caught on its way down.
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d.matches || !d.matches('details.agrow') || !d.open) return;
  const img = d.querySelector('img[data-agpic]:not([data-ixfile])');
  if (!img) return;
  img.dataset.ixfile = img.dataset.agpic;
  wireIssueFiles();
}, true);
`;
