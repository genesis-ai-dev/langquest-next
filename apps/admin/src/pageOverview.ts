/**
 * The Overview, the ops dashboard's first page
 * (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md, which changed
 * docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md and
 * docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md): one screen that says what to act on. First every
 * thing that waits for a person, with its answer beside it (pageWaits.ts); then the urgent problems, each with who acts
 * next, beside what happens next, in time order; then four numbers of today against their usual range. What the
 * dashboard itself could not read is one row above them. The changes that go live without a person, the lines to watch
 * and the resolved lines are folded at the end.
 * Every number and dot comes from a part the page already loads; a part that has not answered, is not connected or
 * could not be read says so, never a guess. Plain JavaScript run inside page.ts's script after pageStart.ts and
 * pageFixes.ts; everything shown is escaped.
 */

/** The Overview's look, inside page.ts's style element. */
export const OVERVIEW_CSS = String.raw`
#start:not([hidden]) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; } #start > * { margin: 0; }
.strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 16px; background: var(--card); box-shadow: var(--sh); }
.strip a { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; min-height: 54px; padding: 10px 20px; border-inline-start: 1px solid var(--line); color: var(--muted); font-size: 14px; text-decoration: none; } .strip a:first-child { border: 0; } .strip a:hover, .strip a:focus-visible { background: var(--soft); }
.strip b { font-size: 21px; line-height: 1.2; color: var(--ink); } .strip b.none { font-size: 14px; color: var(--muted); } .strip .said { margin-inline-start: auto; font-size: 13px; font-weight: 600; }
.nxrow { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; gap: 2px 14px; align-items: start; padding: 11px 0; border-top: 1px solid var(--line); } .nxrow:first-child { border-top: 0; } .nxrow.urg { grid-template-columns: 11px minmax(0, 1fr) auto; } .nxrow.urg::before { content: ""; width: 11px; height: 11px; margin-top: 5px; border-radius: 50%; background: var(--red); }
.nxrow .when { font-weight: 650; font-size: 14.5px; } .nxrow .when small { display: block; font-weight: 400; font-size: 12px; color: var(--muted); }
.nxrow .tx { min-width: 0; overflow-wrap: anywhere; } .nxrow .tx b a { color: var(--ink); text-decoration: none; font-size: 15px; } .nxrow .tx b a:hover, .nxrow .tx b a:focus-visible { text-decoration: underline; } .nxrow .tx small { display: block; color: var(--muted); font-size: 13px; margin-top: 1px; } .nxrow .tx small a { color: var(--primary); }
.nxrow .wh { font-size: 13.5px; width: 128px; } .ovpair .sblock:last-child .nxrow .wh { width: 76px; } .nxrow .wh .how { font-size: 12px; white-space: normal; }
.wchips { padding: 0 20px 18px; }
@media (max-width: 760px) {
  .strip { order: 1; } .ovpair, .ovpair ~ * { order: 2; } .strip a { flex-direction: column; justify-content: center; gap: 0; padding: 8px 4px; font-size: 12.5px; } .strip .said { margin: 0; font-size: 11.5px; text-align: center; } .strip a .sl { display: none; }
  .nxrow { grid-template-columns: 74px minmax(0, 1fr); } .nxrow .wh, .ovpair .sblock:last-child .nxrow .wh { grid-column: 2; width: auto; }
}
.ovpair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr)); gap: 22px; align-items: start; }
.sblock .alerts { gap: 0; }
.sblock .alert { border: 0; border-top: 1px solid var(--line); border-inline-start: 4px solid var(--line); border-radius: 0; box-shadow: none; padding: 12px 14px; background: none; }
.sblock .alert:first-child { border-top: 0; }
.sblock .alert.urgent { border-inline-start-color: var(--red); box-shadow: none; } .sblock .alert.problem { border-inline-start-color: var(--red); }
.sblock .alert.watch { border-inline-start-color: var(--yellow); }
.alert p.why { margin: 4px 0 0; font-size: 13px; color: var(--ink2); } .sblock .alert.info { border-inline-start-color: var(--primary); } .sblock .alert.clear { border-inline-start-color: var(--green); }
.sblock .alert .text > b { font-weight: 600; font-size: 15px; }
.ovpair .alert { grid-template-columns: minmax(0, 1fr) auto; } .ovpair .alert .lvl, .ovpair .alert .pic { display: none; }
.wchips { display: flex; flex-wrap: wrap; gap: 8px; }
.wchips a.chip { text-decoration: none; min-height: 30px; white-space: normal; }
.wchips a.chip small { font-weight: 400; opacity: .85; } .wchips a.chip small::before { content: '· '; }
.wchips a.chip:hover, .wchips a.chip:focus-visible { box-shadow: 0 0 0 1px var(--amber); }
h2.oh { font-size: 17px; font-weight: 650; letter-spacing: -.01em; color: var(--ink); margin: 0 0 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
h2.oh .said { text-transform: none; letter-spacing: 0; font-weight: 400; font-size: 13px; }
h2.oh a.more { margin-inline-start: auto; text-transform: none; letter-spacing: 0; font-weight: 600; font-size: 13px; color: var(--primary); text-decoration: none; display: inline-flex; gap: 4px; align-items: center; min-height: 32px; }
.alerts { display: grid; gap: 8px; }
.alert { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 4px 14px; align-items: start; padding: 12px 14px; border-radius: 12px; background: var(--card); border: 1px solid var(--line); border-inline-start-width: 4px; }
.alert.urgent { border-inline-start-color: var(--red); box-shadow: 0 0 0 1px var(--red); } .alert.problem { border-inline-start-color: var(--orange); }
.alert.watch { border-inline-start-color: var(--yellow); } .alert.clear { border-inline-start-color: var(--green); } .alert.info { border-inline-start-color: var(--primary); }
.alert.fixing { border-style: dashed; border-inline-start-style: solid; box-shadow: none; }
.alert .text { min-width: 0; overflow-wrap: anywhere; } .alert .text > b { font-weight: 500; }
.alert .from { font-size: 12px; color: var(--muted); margin-top: 2px; } .alert .from a { color: var(--primary); }
.alert p.next { margin: 4px 0 0; font-size: 13.5px; }
.alert ul.also { margin: 4px 0 0; padding-inline-start: 18px; font-size: 13px; } .alert ul.also li { margin: 2px 0; }
.alert .pic { width: 200px; background: var(--bg); border-radius: 10px; padding: 8px; } .alert .pic:empty { display: none; }
.alert .pic small { display: block; font-size: 11px; margin-top: 4px; }
@media (max-width: 1180px) { .alert .pic { display: none; } }
.alert .gos { display: grid; gap: 2px; justify-items: end; }
.alert a.go { font-size: 13px; font-weight: 600; color: var(--primary); text-decoration: none; white-space: nowrap; display: inline-flex; gap: 4px; align-items: center; min-height: 32px; }
.lvl { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; line-height: 22px; text-transform: uppercase; letter-spacing: .07em; white-space: nowrap; min-width: 88px; }
.lvl.urgent, .lvl.problem { color: var(--red); } .lvl.watch { color: var(--amber); } .lvl.clear { color: var(--green); } .lvl.info { color: var(--primary); }
.dot.off { background: transparent; border: 1.5px solid var(--grey); } .dot.error { background: transparent; border: 2px solid var(--red); } .dot.wait { background: var(--line); }
.alerts.own { margin-bottom: 22px; } .alerts.own .alert { background: var(--soft); border-inline-start-color: var(--grey); }
.alert .gos button.go { font: inherit; font-size: 13px; font-weight: 600; color: var(--primary); background: none; border: 0; padding: 0; min-height: 32px; cursor: pointer; white-space: nowrap; display: inline-flex; gap: 4px; align-items: center; }
.alert .gos button.go:disabled { color: var(--muted); cursor: default; }
button.ovmore { width: 100%; min-height: 48px; padding: 0 14px; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: none; font: inherit; font-size: 13.5px; font-weight: 600; color: var(--primary); text-align: start; cursor: pointer; } [data-rest] > .nxrow:first-child { border-top: 1px solid var(--line); }
@media (max-width: 900px) {
  .alert { grid-template-columns: minmax(0, 1fr); } .alert .gos { justify-items: start; grid-auto-flow: column; justify-content: start; gap: 16px; } .alert a.go { min-height: 48px; }
}
`;

/** The Overview's markup, inside page.ts's #board. */
export const OVERVIEW_HTML = String.raw`
    <div id="start" hidden>
      <div class="alerts own" id="start-own" aria-label="What the dashboard itself could not do" hidden></div>
      <section class="sblock waits" id="ov-waits" aria-label="Waits for you"></section>
      <div class="ovpair">
        <section class="sblock" aria-labelledby="ov-urgent"><div class="sh"><h2 id="ov-urgent">Urgent problems</h2><span class="cnt need" id="ov-urgent-n" hidden></span><span class="sp"></span></div><div id="start-urgent"></div></section>
        <section class="sblock" aria-labelledby="ov-next"><div class="sh"><h2 id="ov-next">Next</h2><span class="sp"></span></div><div id="start-way"></div></section>
      </div>
      <section class="strip" id="start-tiles" aria-label="Today"></section>
      <details class="sblock wlater" id="ov-later" hidden></details>
      <details class="sblock wlater" id="ov-watch" hidden><summary>Watching <span class="cnt" id="ov-watch-n"></span></summary><div class="wchips lbox" id="start-watch"></div></details>
      <details class="resolved" id="start-resolved" hidden></details>
    </div>`;

/** Pure: apps/admin/test/overview.test.ts runs these with new Function, so what the Overview says is tested without a browser. */
export const OVERVIEW_LOGIC = String.raw`
/** A part's data once it answered, else null. */
function okData(results, part) { const s = results[part]; return s && s.state === 'ok' && s.data ? s.data : null; }
/** Why a part has nothing to show, in the page's own words. */
function partSaid(results, part) { const s = results[part]; return !s ? 'Loading…' : s.state === 'off' ? 'Not connected' : s.state === 'error' ? 'Could not read' : ''; }

/**
 * The parts the dashboard could not read, as one row's words: how many, which, and why. Parts that failed
 * with the same words (GitHub answered 403 for each) say the reason once.
 */
function unreadSaid(parts) {
  if (!parts.length) return null;
  const by = new Map();
  for (const p of parts) { const k = String(p.error || 'unknown').replace(/\.$/, ''); by.set(k, (by.get(k) || []).concat(p.title)); }
  return {
    title: 'The dashboard could not read ' + parts.length + (parts.length === 1 ? ' part' : ' parts'),
    said: [...by].map(([why, titles]) => titles.join(', ') + ': ' + why + '.').join(' ')
  };
}

const WEEK_MS = 7 * 864e5;
/** A reading older than this says how old it is: the reading runs every hour. */
const PLAN_OLD_H = 3;
/**
 * The Frontier Claude plan this week (sources/claudePlan.ts): the share used
 * against the share of the week gone. Used faster than the week by over 10
 * points is a watch, with when it runs out at that speed; 90% used is a
 * problem. No reading is never a zero: it says why.
 */
function planOf(results, now) {
  const s = results.claudeplan;
  const none = (said) => ({ used: null, gone: null, level: 'none', said, resetsAt: null, runsOut: null, readAt: null, old: false });
  if (!s || s.state !== 'ok' || !s.data) return none(partSaid(results, 'claudeplan') || 'No reading');
  const d = s.data, w = d.week;
  if (!w) return none(d.said || 'No reading yet');
  const end = Date.parse(w.resetsAt), start = end - WEEK_MS;
  // A reading from before the week started again is last week's.
  if (!(end > now)) return none('The week started again. The next reading comes within the hour.');
  const gone = Math.min(1, Math.max(0, (now - start) / WEEK_MS));
  const used = Math.max(0, Number(w.used));
  const read = d.readAt ? Date.parse(d.readAt) : NaN;
  const level = used >= 0.9 ? 'problem' : used - gone > 0.1 ? 'watch' : 'ok';
  // At the speed so far, when the plan is all used; only when that comes before the week starts again.
  const spent = (Number.isFinite(read) ? read : now) - start;
  const runsOutAt = used > 0 && used < 1 && spent > 0 ? start + spent / used : null;
  const runsOut = runsOutAt !== null && runsOutAt < end ? new Date(runsOutAt).toISOString() : null;
  const said = used >= 1 ? 'Used up. The automatic jobs stop until the week starts again.'
    : level === 'problem' ? 'Almost used up. The automatic jobs stop at 100%.'
    : level === 'watch' ? 'Used faster than the week goes.'
    : used > gone ? 'About even with the week.' : 'Less used than the week gone.';
  return { used, gone, level, said, resetsAt: w.resetsAt, runsOut, readAt: d.readAt || null, old: Number.isFinite(read) && (now - read) / 36e5 > PLAN_OLD_H };
}

`;

/** Drawing the Overview. */
export const OVERVIEW_SCRIPT = String.raw`
const LVL_ICON = { urgent: 'alert', problem: 'alert', watch: 'look', info: 'look', clear: 'safety' };
const lvl = (level, title) => '<span class="lvl ' + level + '">' + svgIcon(LVL_ICON[level]) + esc(title) + '</span>';
const goLink = (href, text, out) => '<a class="go" href="' + esc(href) + '"' + (out ? ' target="_blank" rel="noopener"' : '') + '>' + esc(text) + ' ' + svgIcon('go') + '</a>';
/** The row's own button: it opens the row's card on its section's page (pageCards.ts). */
const rowOpenLink = (href) => '<a class="go open" href="' + esc(href) + '">Open ' + svgIcon('go') + '</a>';
const issueLink = (i) => safeLink(i.issueUrl) ? '<a href="' + esc(i.issueUrl) + '" target="_blank" rel="noopener">' + esc(i.issue || 'Issue') + '</a>' : esc(i.issue || '');
const prOut = (n) => '<a href="' + PR_URL + Number(n) + '" target="_blank" rel="noopener">pull request ' + Number(n) + '</a>';
const filedSaid = (i) => [issueLink(i), i.firstAt ? 'filed ' + esc(ago(i.firstAt)) : '', i.people ? num(i.people) + (i.people === 1 ? ' person' : ' people') : ''].filter(Boolean).join(' · ');

/** A time as two lines for the first column: "5:10 PM" over "today", "tomorrow" or "Mon, Nov 23". */
function whenOf(ms, now) {
  const d = new Date(ms), day = (x) => x.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return [time, day(d) === day(new Date(now)) ? 'today' : day(d) === day(new Date(now + 864e5)) ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })];
}

/** One row of Next: when it happens (the first column), what, and who acts. */
function wayRow(x) {
  return '<div class="nxrow"><div class="when">' + esc(x.when[0]) + (x.when[1] ? '<small>' + esc(x.when[1]) + '</small>' : '') + '</div>' +
    '<div class="tx"><b><a href="' + esc(x.href) + '">' + esc(x.title) + '</a></b><small>' + (x.short || x.said) + '</small></div><div class="wh">' + whoMark(x.who, '') + '</div></div>';
}
/** One urgent problem: what, where it is from, and who acts next. */
const urgentRow = (x) => '<div class="nxrow urg"><div class="tx"><b><a href="' + esc(x.href) + '">' + esc(x.title) + '</a></b><small>' + x.from + '</small></div><div class="wh">' + (x.who ? whoMark(x.who, x.how) : '') + '</div></div>';

/**
 * What is on its way, in time order (docs/decisions/2026-11-21-on-its-way-says-what-happens-next.md):
 * what Claude works on now, the next run's issues, Claude's fixes that merge alone, each merged
 * fix by the time its check should clear its problem, what a developer has in Linear, then the
 * stores. A time shows only where the page knows it.
 */
function wayItems(plan, work, store, now) {
  const out = [];
  const add = (i, at, who, when, more) => out.push({ at, who, when, title: plainTitle(i.title) || i.issue || 'An issue', said: esc(WAY_WORDS[i.state].said) + (more || ''), from: filedSaid(i), href: i.issue ? cardHref('userissues', i.issue) : '#g/userissues' });
  const next = nextRunAt(now), of = (...states) => work.filter((w) => states.includes(w.state));
  for (const i of of('working')) add(i, 0, 'claude', ['Now', i.startedAt ? 'since ' + new Date(i.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '']);
  for (const i of of('again', 'video-change')) add(i, 1, 'claude', ['Soon', 'Claude writes it']);
  for (const i of of('told', 'repairs')) add(i, next, 'claude', [whenOf(next, now)[0], 'next run, about'], i.pr ? ' ' + prOut(i.pr) + '.' : '');
  const line = claudeLine(userIssuesData(), work);
  const take = line.slice(0, FIX_ROOM), taken = new Set(take.map((i) => i.issue));
  if (line.length) {
    const rest = line.length - take.length, ordered = take.some((i) => i.whyFirst);
    out.push({ at: next, who: 'claude', when: [whenOf(next, now)[0], 'next run, about'],
      title: 'Claude tries to fix ' + countOf(take.length, 'issue', 'issues'), short: take.map(issueLink).join(', ') + (rest > 0 ? '. ' + num(rest) + ' more ' + (rest === 1 ? 'waits' : 'wait') + ' in line.' : ''),
      said: ordered ? '<span class="order">' + take.map((i) => '<span><b>' + i.place + '.</b> ' + issueLink(i) + (i.title ? ' ' + esc(i.title) : '') + '<small>' + esc(i.whyFirst) + '</small></span>').join('') + '</span>'
        : take.map(issueLink).join(' · ') + ', the oldest first. New problems the watch finds go first.',
      from: (rest > 0 ? num(rest) + ' more ' + (rest === 1 ? 'waits' : 'wait') + ' in line, ' + FIX_ROOM + ' in each run. ' : '') +
        (ordered ? 'Your instructions on a card go first. Then the order is the priority of the issue: Urgent, High, Medium, Low. In each priority, what a person sent goes first.' : rest > 0 ? 'Claude has not tried ' + (rest === 1 ? 'it' : 'them') + ' yet.' : ''),
      href: take[0].issue ? cardHref('userissues', take[0].issue) : '#g/userissues' });
  }
  // The cause is not proven yet: Claude goes on with its plan at the time it chose (docs/agent-team.md "When the cause is not proven yet").
  // An issue the next run takes is in the row above.
  for (const i of of('plan', 'writesAgain').filter((w) => !taken.has(w.issue))) {
    const at = Math.max(Date.parse(i.nextAt || '') || 0, next);
    add(i, at, 'claude', [whenOf(at, now)[0], 'Claude goes on, about'], i.why ? ' ' + esc(i.why) : '');
  }
  for (const i of of('merges')) add(i, now + 1, 'check', ['Soon', 'when checks pass'], ' ' + prOut(i.pr) + '.');
  for (const i of of('deploys')) add(i, now + 1, 'check', ['Soon', 'goes live'], i.pr ? ' ' + prOut(i.pr) + '.' : '');
  // After a time, when no person stops it.
  for (const i of of('day')) { const at = Math.max(Date.parse(i.nextAt || '') || 0, next); add(i, at, 'claude', whenOf(at, now), ' ' + prOut(i.pr) + '.'); }
  for (const r of plan.way) {
    for (const a of r.alerts) {
      const f = fixOf(a), t = lineWords(a.text);
      const at = (f.state === 'merged' || f.state === 'closing') && Number.isFinite(f.at) ? f.at : null;
      const said = f.state === 'closing' ? 'The issue closed with no fix. The next check shows if the problem is gone.' : 'Fixed in ' + prLink(f.pr) + '. The next check shows if the fix works.';
      out.push({ at: at || now + 2, who: 'check', when: at ? whenOf(at, now) : ['Soon', ''],
        title: t.title.replace(/\.$/, ''), said, from: esc(titleOf(r.group)), href: cardHref(r.group, lineCardId(a)) });
    }
  }
  for (const i of of('developer')) add(i, Infinity, 'later', ['No time', 'an issue'], i.linear ? ' (' + esc(i.linear) + ')' : '');
  for (const w of store) {
    out.push({ at: Infinity, who: 'store', when: [w.lane === 'iPhone' ? 'Apple' : 'Google', ''], title: 'Reviews ' + w.lane + ' ' + (w.title || ''),
      short: w.at ? 'Sent ' + esc(ago(w.at)) : '', said: esc(w.stage), from: [w.at ? 'sent ' + esc(ago(w.at)) : '', w.state ? esc(w.state) : ''].filter(Boolean).join(' · '),
      href: cardHref('releases', storeCardId(w.laneId, w.title)) });
  }
  return out.sort((x, y) => x.at - y.at);
}

/** How many rows of a list show before the rest wait under one line, so the Overview stays one screen. Open, the list scrolls in its own box (pageMore.ts). */
const OV_ROWS = 6;
const foldRows = (key, rows) => rows.length <= OV_ROWS + 1 ? rows.join('') : moreBox(key, 'ovrows') + rows.slice(0, OV_ROWS).join('') +
  '<div' + moreRest(key) + '>' + rows.slice(OV_ROWS).join('') + '</div></div>' + moreButton(key, num(rows.length - OV_ROWS) + ' more', 'ovmore');

/** Each user issue with its way on the User issues page (pageIssues.ts issueWay) and the agent team's record: what the questions read (pageQuestions.ts). */
function issueWays() {
  const d = countedIssues();
  if (!d) return null;
  const prs = fixData && fixData.state === 'ok' && fixData.data ? fixData.data.prs : null;
  const claims = mineClaims();
  return (d.issues || []).map((r) => {
    const fix = r.issue && d.fixes ? d.fixes[r.issue] || null : null;
    return { row: r, fix, way: claimedWay(issueWay(r, prs, r.issue && d.notes ? d.notes[r.issue] : null, fix), r.issue, claims) };
  });
}

let startQueued = false;
function renderStart() {
  if (startQueued) return;
  startQueued = true;
  requestAnimationFrame(() => { startQueued = false; drawNav(); drawStart(); if (!$('mapv').hidden) drawSysMap(); });
}

/**
 * The Overview's rows, from what waits on each page (pageSummary.ts pageActs, as the menu counts it): one row
 * for a part's lines in one bucket, led by its most urgent, so a flood of lines in one part (30 new error
 * kinds) is still one row; 'lists', a row for each page whose own list has items that wait on a person;
 * 'reports', the open problems people sent; 'unread', the parts the dashboard could not read.
 */
function overviewPlan() {
  const out = { need: [], decide: [], way: [], watch: [], lists: [], unread: [], reports: 0 };
  const rank = (l) => LEVELS.indexOf(l);
  for (const g of SECTIONS) {
    if (!g.parts.length) continue;
    const c = pageActs(g);
    const rows = {};
    for (const l of c.lines) {
      if (l.a.key === 'unreadable') { out.unread.push({ part: l.a.part, title: PART_TITLE[l.a.part] || titleOf(g.id), error: (results[l.a.part] || {}).error }); continue; }
      const k = l.a.part + '|' + l.bucket;
      (rows[k] = rows[k] || { group: g.id, part: l.a.part, bucket: l.bucket, lines: [] }).lines.push(l);
    }
    for (const r of Object.values(rows)) {
      const a = r.lines.map((l) => l.a);
      out[r.bucket].push({ level: r.lines[0].level, group: r.group, part: r.part, text: a[0].text, link: a[0].link, more: a.slice(1).map((x) => x.text), alerts: a, n: a.length });
    }
    // The page's own list: its lines that only count the list say what waits, in the row's second line.
    if (c.you) out.lists.push({ g, n: c.you, said: groupLines(g).filter(ownListLine).filter((l) => l.a.key !== 'user-issues-open').map((l) => lineWords(l.a.text).title.replace(/\.$/, '')).join(' · ') });
    if (g.id === 'userreports') out.reports = c.sent;
  }
  for (const k of ['need', 'decide', 'way', 'watch']) out[k].sort((x, y) => rank(x.level) - rank(y.level));
  return out;
}
const linesIn = (rows) => rows.reduce((n, r) => n + r.n, 0);
function setCount(id, n) { const el = $(id); el.hidden = !n; el.textContent = n ? num(n) : ''; }

/**
 * The urgent problems: the open problems that people sent, then each line at Act now or Fix soon, with who acts next. A
 * problem that waits for a person is in the box above, and not here: each thing shows one time.
 */
function urgentItems(plan, claude, waits) {
  const out = [], d = reportsData(), inBox = new Set(waits.flatMap((r) => [r.issue].concat((r.q && r.q.also) || [])).filter(Boolean));
  for (const r of (d && d.reports) || []) {
    if (!['open', 'waiting'].includes(reportTab(r)) || inBox.has(r.issue)) continue;
    const w = r.issue ? whoOf(r.way || ruleOf(r.issue)) : { who: 'claude', how: 'Looks at it at the next run' };
    out.push({ title: reportTitle(r), from: [r.issue ? issueLink(r) : '', 'from a person'].filter(Boolean).join(' · '), href: cardHref('userreports', 'report:' + r.id), who: w.who || 'claude', how: w.how });
  }
  if (claude.level === 'problem') out.push({ title: 'The Claude plan is almost used up', from: esc(claude.said), href: '#g/access', who: '', how: '' });
  for (const row of plan.need) for (const a of row.alerts) {
    const f = fixOf(a);
    // Claude looked and found nothing to repair: a line to watch, below.
    if (f.state === 'person' || f.state === 'noise') continue;
    if (f.issues.length && f.issues.every((i) => inBox.has(i))) continue;
    const issue = f.issues[0], w = lineWho(f, issue ? whoOf(ruleOf(issue)) : null);
    out.push({ title: lineWords(a.text).title.replace(/\.$/, ''), from: [issue ? issueLink({ issue, issueUrl: f.row && f.row.issueUrl }) : '', esc(homeTitle(row.group))].filter(Boolean).join(' · '), href: cardHref(row.group, lineCardId(a)), who: w.who, how: w.how });
  }
  return out;
}

function drawStart() {
  if ($('start').hidden) return;
  const plan = overviewPlan(), now = Date.now();
  const waiting = startPlan(SECTIONS, results, LEVELS).waiting.length;
  const work = claudeWork(countedIssues());
  const store = storeWaits(results.pipeline && results.pipeline.state === 'ok' ? results.pipeline.data : null);
  const way = wayItems(plan, work, store, now), claude = planOf(results, now);
  const waits = waitsNow(), urgent = urgentItems(plan, claude, waits.rows);
  sayVerdict(overviewSaid(waits.rows.length, urgent.map((u) => u.who), waits.loading || waiting > 0));
  // What the dashboard itself could not read: one row with the way to read all of it again, not a thing for the reader to do.
  const own = unreadSaid(plan.unread);
  $('start-own').hidden = !own;
  redraw($('start-own'), own ? '<div class="alert">' + lvl('info', 'The dashboard') + '<div class="text"><b>' + esc(own.title) + '</b><p class="next">' + esc(own.said) + '</p></div><div class="pic"></div>' +
    '<div class="gos"><button type="button" class="go" data-reread="' + esc(plan.unread.map((u) => u.part).join(',')) + '">Read again</button></div></div>' : '');
  drawWaits();
  const none = (words) => waiting ? skel('lines') : '<p class="sempty">' + esc(words) + '</p>';
  setCount('ov-urgent-n', urgent.length);
  if (redraw($('start-urgent'), foldRows('ov-urgent', urgent.map(urgentRow)) || none('No problem is urgent now.'))) annotate($('start-urgent'));
  redraw($('start-way'), foldRows('ov-next', way.map(wayRow)) || none('Nothing starts by itself now.'));
  // What to watch: a chip for each line, each opening its card. A line that waits for a person is in the first box.
  const chips = plan.watch.concat(plan.need.map((r) => ({ ...r, alerts: r.alerts.filter((a) => fixOf(a).state === 'noise') }))).flatMap((r) => r.alerts.map((a) => '<a class="chip watch" href="' + esc(cardHref(r.group, lineCardId(a))) + '">' + esc(lineWords(a.text).title.replace(/\.$/, '')) + '<small>' + esc(titleOf(r.group)) + '</small></a>'));
  if (claude.level === 'watch') chips.unshift('<a class="chip watch" href="#g/access">Claude plan: ' + esc(claude.said.replace(/\.$/, '')) + '<small>Keys and access</small></a>');
  $('ov-watch').hidden = !chips.length;
  setCount('ov-watch-n', chips.length);
  redraw($('start-watch'), chips.join(''));
  drawResolved();
  drawTiles();
}

// One tap reads again every part the dashboard could not read.
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-reread]');
  if (!b || b.disabled) return;
  b.disabled = true;
  b.textContent = 'Reading again…';
  await reread([...new Set(b.dataset.reread.split(',').filter(Boolean).map(readOf))]);
  if (b.isConnected) { b.disabled = false; b.textContent = 'Read again'; }
});
/**
 * Under one closed heading: the lines an admin resolved, which stay hidden until their problem comes
 * back (pageResolve.ts), then the lines the watch tied to Linear that this page no longer shows.
 */
function drawResolved() {
  const ud = userIssuesData(), el = $('start-resolved'), hand = handResolved();
  el.hidden = !hand.length && (!ud || !ud.lines);
  if (el.hidden) return;
  // A line hidden as resolved is still on the page: the watch's list says only what its check no longer finds.
  const now = new Set(PARTS.flatMap((p) => ((RAW[p] && RAW[p].alerts) || []).map(watchKeyOf)));
  const answered = (part) => Boolean(results[part]) && results[part].state === 'ok';
  redraw(el, resolvedHtml(ud && ud.lines ? resolvedLines(ud, now, answered, KINDS, Date.now()) : [], hand));
}

/**
 * The Overview's four numbers of today, each against its usual range: the
 * value is the part's own count of the last 24 hours, the line and the range
 * its days before today of the same kind (pageSummary.ts usualFor). Most of
 * the last 24 hours is the day 12 hours ago, so on a Monday morning the
 * number is read as a Sunday's.
 */
const OV_TILES = [
  { group: 'people', label: 'people today', short: 'people', part: 'people', metric: 'active_accounts', value: (d) => d.activeProfiles.day, src: 'people' },
  { group: 'phones', label: 'phones and browsers', short: 'phones', part: 'clients', metric: 'installs', value: (d) => d.installs.day, src: 'clients' },
  { group: 'phones', label: 'errors today', short: 'errors', part: 'clients', metric: 'errors', value: (d) => d.errors.reduce((a, e) => a + Number(e.day || 0), 0), src: 'clients' },
  { group: 'phones', label: 'crashes today', short: 'crashes', part: 'clients', metric: 'crashes', value: (d) => d.errors.filter((e) => e.fatal).reduce((a, e) => a + Number(e.day || 0), 0), src: 'clients' }
];
function drawTiles() {
  redraw($('start-tiles'), OV_TILES.map((t) => {
    const d = okData(results, t.src);
    let value = null;
    if (d) { try { value = Number(t.value(d)); } catch { value = null; } }
    sumHistory(t.part);
    const got = seriesOf(t.part, t.metric);
    const days = got ? got.s.values.slice(0, -1) : null;
    const dates = got && got.hst.step === 'day' && got.hst.buckets ? got.hst.buckets.slice(0, days.length).concat([new Date(Date.now() - 12 * 3600e3).toISOString()]) : null;
    const usual = days ? usualFor(days.concat([value]), dates, days.length, (i) => got.hst.counted[i] !== false) : null;
    const said = comparedTo(value, usual);
    const tone = said === 'normal' ? 'ok' : said === 'none' ? 'none' : (said === 'high') === WORSE_UP.test(t.metric) ? 'warn' : 'note';
    const words = healthWords({ said, usual, grow: null }, '');
    const none = value === null, [first, ...rest] = [t.short].concat(t.label.slice(t.short.length));
    return '<a href="#g/' + esc(t.group) + '"' + (words.more ? ' title="' + esc(words.more) + '"' : '') + '>' + (none && !results[t.src] ? '<span class="sk big w40"></span>' : '<b' + (none ? ' class="none"' : '') + '>' + esc(none ? partSaid(results, t.src) || 'No number' : num(value)) + '</b>') +
      '<span data-help-key="metric:' + esc(t.part + '.' + t.metric) + '">' + esc(first) + '<span class="sl">' + esc(rest.join('')) + '</span></span><span class="said ' + tone + '">' + esc(none ? '' : words.said) + '</span></a>';
  }).join(''));
}

$('start-look').addEventListener('submit', (e) => {
  e.preventDefault();
  lookUp($('start-q').value.trim());
});
/** Opens Look up with this text, from the top line or a detail row. */
function lookUp(text) {
  if (!text) return;
  closeDetail();
  topOpen('finding', 'find-open', false);
  // The number of an issue opens the issue.
  const issue = /^(?:lan)[- ]?(\d+)$/i.exec(text);
  if (issue) { location.hash = 'g/issues/LAN-' + issue[1]; return; }
  location.hash = 'g/lookup';
  $('q').value = text;
  $('lookup-form').requestSubmit();
}
`;
