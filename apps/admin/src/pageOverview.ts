/**
 * The Overview, the ops dashboard's first page
 * (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md and
 * docs/decisions/2026-11-21-ops-dashboard-summary-and-details.md, as
 * docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md changed
 * them): one screen that says what to act on. Four numbers of today against
 * their usual range; what the dashboard itself could not read, as one row;
 * the first of your questions, with the way to all of them (pageQuestions.ts);
 * then the rows by who acts (Needs you, You decide, On its way, Watching),
 * most urgent first. A page whose work is a list of its own (User issues,
 * Research, Tutorial videos) is one row of You decide with how many of its
 * items wait, the number its menu line shows. The Frontier Claude plan shows
 * here only when it runs high; its card is on Keys and access. The map has a
 * page of its own (#map); the merges are on Releases.
 * Every number and dot comes from a part the page already loads; a part that
 * has not answered, is not connected or could not be read says so, never a
 * guess. Plain JavaScript run inside page.ts's script after pageStart.ts and
 * pageFixes.ts; everything shown is escaped.
 */

import { QUESTIONS_FEW_HTML } from './pageQuestions';

/** The Overview's look, inside page.ts's style element. */
export const OVERVIEW_CSS = String.raw`
#start > section, #start > div, #start > details { margin-bottom: 22px; }
.ovpair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr)); gap: 22px; align-items: start; }
.sblock .alerts { gap: 0; }
.sblock .alert { border: 0; border-top: 1px solid var(--line); border-inline-start: 4px solid var(--line); border-radius: 0; box-shadow: none; padding: 12px 14px; background: none; }
.sblock .alert:first-child { border-top: 0; }
.sblock .alert.urgent { border-inline-start-color: var(--red); box-shadow: none; } .sblock .alert.problem { border-inline-start-color: var(--red); }
.sblock .alert.watch { border-inline-start-color: var(--yellow); }
.sblock .alert.by-claude { border-inline-start-color: var(--primary); } .sblock .alert.by-check { border-inline-start-color: var(--green); }
.sblock .alert.by-store { border-inline-start-color: var(--grey); } .sblock .alert.by-dev { border-inline-start-color: var(--yellow); }
.waykey { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 12.5px; color: var(--ink2); margin: -4px 0 8px; }
.waykey i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-inline-end: 6px; }
.waykey i.by-claude, .who.by-claude { background: var(--primary); } .waykey i.by-check, .who.by-check { background: var(--green); }
.waykey i.by-store, .who.by-store { background: var(--grey); } .waykey i.by-dev, .who.by-dev { background: var(--yellow); }
.sblock .alert.wayrow { grid-template-columns: 104px minmax(0, 1fr) auto; }
.wayrow .when { font-weight: 650; font-size: 14px; line-height: 1.25; color: var(--ink); } .wayrow .when small { display: block; font-weight: 400; font-size: 12px; color: var(--muted); }
.wayrow .order { display: flex; flex-direction: column; gap: 2px; margin-top: 2px; } .wayrow .order > span { display: block; } .wayrow .order small { display: block; color: var(--muted); font-size: 12px; margin-left: 18px; }
.who { display: inline-block; font-size: 11px; font-weight: 700; line-height: 18px; padding: 0 7px; border-radius: 6px; color: #111; margin-inline-end: 6px; }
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
details.ovmore > summary { cursor: pointer; min-height: 48px; display: flex; align-items: center; padding: 0 14px; font-size: 13.5px; font-weight: 600; color: var(--primary); border-top: 1px solid var(--line); }
@media (max-width: 900px) {
  .alert { grid-template-columns: minmax(0, 1fr); } .alert .gos { justify-items: start; grid-auto-flow: column; justify-content: start; gap: 16px; } .alert a.go { min-height: 48px; }
}
`;

/** The Overview's markup, inside page.ts's #board. */
export const OVERVIEW_HTML = String.raw`
    <div id="start" hidden>
      <section class="stiles" id="start-tiles" aria-label="Today"></section>
      <div class="alerts own" id="start-own" aria-label="What the dashboard itself could not do" hidden></div>
      ${QUESTIONS_FEW_HTML}
      <section class="sblock" aria-labelledby="ov-attention">
        <div class="sh"><h2 id="ov-attention">Needs you</h2><span class="cnt need" id="ov-need-n" hidden></span><span class="sp"></span></div>
        <div class="alerts" id="start-you"></div>
      </section>
      <div class="ovpair">
        <section class="sblock" aria-labelledby="ov-decide"><div class="sh"><h2 id="ov-decide">You decide</h2><span class="cnt watch" id="ov-decide-n" hidden></span><span class="sp"></span></div><div class="alerts" id="start-decide"></div></section>
        <section class="sblock" aria-labelledby="ov-way"><div class="sh"><h2 id="ov-way">On its way</h2><span class="cnt way" id="ov-way-n" hidden></span><span class="sp"></span></div><div class="waykey" aria-label="Who acts next"><span><i class="by-claude"></i>Claude does it</span><span><i class="by-check"></i>A check shows that the fix works</span><span><i class="by-dev"></i>A developer</span><span><i class="by-store"></i>Apple or Google</span></div><div class="alerts" id="start-way"></div></section>
      </div>
      <section class="sblock" aria-labelledby="ov-watch"><div class="sh"><h2 id="ov-watch">Watching</h2><span class="cnt" id="ov-watch-n" hidden></span><span class="sp"></span></div><div class="wchips" id="start-watch"></div></section>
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

/** A run of Claude's that ended before it wrote its verdict (scripts/agent-team.mjs ENDED): a run that failed, not a choice for a person. */
const RUN_ENDED = /ended before it wrote its verdict/;
/**
 * The user issues that wait on a person, by what waits (each list is the issues' rows): a fix to read, an
 * issue where Claude stopped or asks a question, and those where Claude's run ended with no verdict. ways: each issue with its way (pageIssues.ts issueWay) and the agent team's record.
 */
function issuesYou(ways) {
  const out = { read: [], fixes: 0, stopped: [], ended: [] };
  for (const w of ways) {
    // One that Claude works on now needs no answer (pageIssues.ts waitsOnYou).
    if (w.way.tab !== 'you' || w.way.level === 'claude') continue;
    (w.way.pr ? out.read : w.fix && RUN_ENDED.test(w.fix.why || '') ? out.ended : out.stopped).push(w.row);
  }
  // One pull request can fix several issues: it is one fix to read (pageIssues.ts decisions).
  out.fixes = new Set(ways.filter((w) => w.way.tab === 'you' && w.way.level !== 'claude' && w.way.pr).map((w) => Number(w.way.pr.number))).size;
  return out;
}
/** issuesYou in a few words: "5 fixes to read, for 9 issues · 4 where Claude stopped". */
function issuesYouSaid(y) {
  const n = (list, one, many) => list.length ? list.length + ' ' + (list.length === 1 ? one : many) : '';
  return [y.fixes ? y.fixes + (y.fixes === 1 ? ' fix to read' : ' fixes to read') + (y.read.length > y.fixes ? ', for ' + y.read.length + ' issues' : '') : '', n(y.stopped, 'where Claude stopped', 'where Claude stopped'),
    n(y.ended, 'where Claude\'s run ended with no answer', 'where Claude\'s run ended with no answer')].filter(Boolean).join(' · ');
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
const ALSO_SHOWN = 3;

/** Every card line is a merged fix (or an issue Linear closed) that waits for its check. */
const fixing = (c) => Boolean(c.alerts && c.alerts.length) && waitingFixes(c.alerts) === c.alerts.length;

/** One row for a part's alerts of one kind: the most urgent leads, up to 3 more follow, the rest are counted. */
function alertRow(c) {
  const t = lineWords(c.text);
  const link = safeLink(c.link);
  const lines = c.alerts || [];
  // Each line opens its own card on its section's page (pageCards.ts).
  const href = (a) => cardHref(c.group, lineCardId(a || { key: 'unreadable', subject: c.part }));
  const also = c.more.slice(0, ALSO_SHOWN).map((x, i) => '<li><a class="card" href="' + esc(href(lines[i + 1])) + '">' + esc(lineWords(x).title) + '</a>' + fixHtml(lines[i + 1], true) + '</li>').join('');
  const rest = c.more.length - ALSO_SHOWN;
  // A row that needs a person has its part's own picture, on a wide screen: its runs or its list as squares, or its number over 14 days.
  const gl = c.level === 'watch' ? null : glanceOf(c.group);
  // A picture the page cannot draw from its part's answer is left out: the row and the rest of the Overview still show.
  const drawn = () => { try { return SQUARES[c.part] ? squarePic(c.part, c.text) : listCardPic(c.part); } catch { return ''; } };
  const pic = c.level === 'watch' ? '' : drawn() || (gl ? miniSvg(gl.s.values, gl.s.agg, 200, 48, gl.say) + '<small>' + esc(gl.said) + '</small>' : '');
  return '<div class="alert ' + c.level + (fixing(c) ? ' fixing' : '') + '" data-href="' + esc(href(lines[0])) + '">' + lvl(c.level, LEVEL[c.level].title) +
    '<div class="text"><b><a class="card" href="' + esc(href(lines[0])) + '">' + esc(t.title) + '</a>' + backTag(lines[0], 'backtag') + '</b>' + backWhy(lines[0]) + fixHtml(lines[0]) +
    (also ? '<ul class="also">' + also + (rest > 0 ? '<li>' + num(rest) + ' more in ' + esc(titleOf(c.group)) + '</li>' : '') + '</ul>' : '') +
    (t.next ? '<p class="next"><b>Next:</b> ' + esc(t.next) + '</p>' : '') +
    '<div class="from">' + esc(whereOf(c)) + '</div></div><div class="pic">' + pic + '</div>' +
    '<div class="gos">' + rowOpenLink(href(lines[0])) + (link ? goLink(link, 'Open the page', true) : '') + resolveButton(lines, c.part, 'go') + '</div></div>';
}

/** Who acts next on a row of On its way, with the colour of its edge and its key. */
const WAY_WHO = { claude: ['by-claude', 'Claude'], check: ['by-check', 'Check'], dev: ['by-dev', 'Developer'], store: ['by-store', 'Store'] };
const issueLink = (i) => safeLink(i.issueUrl) ? '<a href="' + esc(i.issueUrl) + '" target="_blank" rel="noopener">' + esc(i.issue || 'Issue') + '</a>' : esc(i.issue || '');
const prOut = (n) => '<a href="' + PR_URL + Number(n) + '" target="_blank" rel="noopener">pull request ' + Number(n) + '</a>';
const filedSaid = (i) => [issueLink(i), i.firstAt ? 'filed ' + esc(ago(i.firstAt)) : '', i.people ? num(i.people) + (i.people === 1 ? ' person' : ' people') : ''].filter(Boolean).join(' · ');

/** A time as two lines for the first column: "5:10 PM" over "today", "tomorrow" or "Mon, Nov 23". */
function whenOf(ms, now) {
  const d = new Date(ms), day = (x) => x.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return [time, day(d) === day(new Date(now)) ? 'today' : day(d) === day(new Date(now + 864e5)) ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })];
}

/** One row of On its way: when it happens (the first column), who acts, what, and its card. */
function wayRow(x) {
  const who = WAY_WHO[x.who];
  return '<div class="alert wayrow ' + who[0] + '" data-href="' + esc(x.href) + '"><div class="when">' + esc(x.when[0]) + (x.when[1] ? '<small>' + esc(x.when[1]) + '</small>' : '') + '</div>' +
    '<div class="text"><b><a class="card" href="' + esc(x.href) + '">' + esc(x.title) + '</a></b><p class="next"><span class="who ' + who[0] + '">' + esc(who[1]) + '</span>' + x.said + '</p>' +
    (x.from ? '<div class="from">' + x.from + '</div>' : '') + '</div><div class="gos">' + rowOpenLink(x.href) + '</div></div>';
}

/**
 * What is on its way, in time order (docs/decisions/2026-11-21-on-its-way-says-what-happens-next.md):
 * what Claude works on now, the next run's issues, Claude's fixes that merge alone, each merged
 * fix by the time its check should clear its problem, what a developer has in Linear, then the
 * stores. A time shows only where the page knows it.
 */
function wayItems(plan, work, store, now) {
  const out = [];
  for (const i of work.filter((w) => w.state === 'working')) {
    out.push({ at: 0, who: 'claude', when: ['Now', i.startedAt ? 'since ' + new Date(i.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''], title: i.title || i.issue || 'An issue',
      said: esc(CLAUDE_WORK.working), from: filedSaid(i), href: i.issue ? cardHref('userissues', i.issue) : '#g/userissues' });
  }
  const line = claudeLine(userIssuesData(), work);
  const take = line.slice(0, FIX_ROOM), taken = new Set(take.map((i) => i.issue));
  if (line.length) {
    const next = nextRunAt(now), rest = line.length - take.length, ordered = take.some((i) => i.whyFirst);
    out.push({ at: next, who: 'claude', when: [whenOf(next, now)[0], 'next run, about'],
      title: 'Claude tries a fix for ' + (take.length === 1 ? '1 problem' : take.length + ' problems, ' + (ordered ? 'the most urgent first' : 'one after the other')),
      said: ordered ? '<span class="order">' + take.map((i) => '<span><b>' + i.place + '.</b> ' + issueLink(i) + (i.title ? ' ' + esc(i.title) : '') + '<small>' + esc(i.whyFirst) + '</small></span>').join('') + '</span>'
        : take.map(issueLink).join(' · ') + ', the oldest first. New problems the watch finds go first.',
      from: (rest > 0 ? num(rest) + ' more ' + (rest === 1 ? 'waits' : 'wait') + ' in line, ' + FIX_ROOM + ' in each run. ' : '') +
        (ordered ? 'Your instructions on a card go first. Then the order is the priority of the issue: Urgent, High, Medium, Low. In each priority, what a person sent goes first.' : rest > 0 ? 'Claude has not tried ' + (rest === 1 ? 'it' : 'them') + ' yet.' : ''),
      href: take[0].issue ? cardHref('userissues', take[0].issue) : '#g/userissues' });
  }
  // The cause is not proven yet: Claude goes on with its plan at the time it chose (docs/agent-team.md "When the cause is not proven yet").
  // An issue the next run takes is in the row above.
  for (const i of work.filter((w) => w.state === 'proving' && !taken.has(w.issue))) {
    const at = Math.max(Date.parse(i.nextAt || '') || 0, nextRunAt(now));
    out.push({ at, who: 'claude', when: [whenOf(at, now)[0], 'Claude goes on, about'], title: i.title || i.issue || 'An issue',
      said: esc(CLAUDE_WORK.proving) + (i.why ? ' ' + esc(i.why) : ''), from: filedSaid(i), href: i.issue ? cardHref('userissues', i.issue) : '#g/userissues' });
  }
  for (const i of work.filter((w) => w.state === 'merging')) {
    // After a time, when no person stops it (sources/fixes.ts mergesAt).
    const later = laterOf({ pr: i.pr, decision: 'merge' }), at = later ? Math.max(Date.parse(later), nextRunAt(now)) : now + 1;
    out.push({ at, who: later ? 'claude' : 'check', when: later ? whenOf(at, now) : ['Soon', 'when checks pass'], title: i.title || i.issue || 'An issue',
      said: esc(later ? 'Claude wrote a fix. It merges by itself.' : CLAUDE_WORK.merging) + ' ' + prOut(i.pr) + '.', from: filedSaid(i), href: i.issue ? cardHref('userissues', i.issue) : '#g/userissues' });
  }
  for (const r of plan.way) {
    for (const a of r.alerts) {
      const f = fixOf(a), t = lineWords(a.text);
      const at = (f.state === 'merged' || f.state === 'closing') && Number.isFinite(f.at) ? f.at : null;
      const said = f.state === 'closing' ? 'The issue closed with no fix. The next check shows if the problem is gone.' : 'Fixed in ' + prLink(f.pr) + '. The next check shows if the fix works.';
      out.push({ at: at || now + 2, who: 'check', when: at ? whenOf(at, now) : ['Soon', ''],
        title: t.title.replace(/\.$/, ''), said, from: esc(titleOf(r.group)), href: cardHref(r.group, lineCardId(a)) });
    }
  }
  for (const i of work.filter((w) => w.state === 'person')) {
    out.push({ at: Infinity, who: 'dev', when: ['No time', 'an issue'], title: i.title || i.issue || 'An issue', said: esc(CLAUDE_WORK.person) + (i.linear ? ' (' + esc(i.linear) + ')' : ''),
      from: filedSaid(i), href: i.issue ? cardHref('userissues', i.issue) : '#g/userissues' });
  }
  for (const w of store) {
    out.push({ at: Infinity, who: 'store', when: [w.lane === 'iPhone' ? 'Apple' : 'Google', 'decides'], title: w.lane + ' ' + (w.title || ''),
      said: 'Waits on ' + (w.lane === 'iPhone' ? 'Apple' : 'Google') + ' · ' + esc(w.stage), from: [w.at ? 'sent ' + esc(ago(w.at)) : '', w.state ? esc(w.state) : ''].filter(Boolean).join(' · '),
      href: cardHref('releases', storeCardId(w.laneId, w.title)) });
  }
  return out.sort((x, y) => x.at - y.at);
}

/** How many rows of a list show before the rest fold under one line, so the Overview stays one screen. */
const OV_ROWS = 4;
const foldRows = (rows) => rows.length <= OV_ROWS + 1 ? rows.join('') : rows.slice(0, OV_ROWS).join('') +
  '<details class="ovmore"><summary>' + num(rows.length - OV_ROWS) + ' more</summary>' + rows.slice(OV_ROWS).join('') + '</details>';

/** Each user issue with its way on the User issues page (pageIssues.ts issueWay) and the agent team's record: what issuesYou reads. */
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

/**
 * One row of You decide for a page whose work is a list of its own: how many of its items wait on a person
 * (the number its menu line shows), what they are in a few words, and the way to the list.
 */
function listRow(g, n, said, more) {
  const href = '#g/' + g.id;
  return '<div class="alert watch" data-href="' + esc(href) + '">' + lvl('watch', 'You decide') + '<div class="text"><b><a class="card" href="' + esc(href) + '">' +
    esc(g.title + ': ' + n + (n === 1 ? ' waits on you' : ' wait on you')) + '</a></b>' + (said ? '<p class="next">' + esc(said) + '</p>' : '') + '</div><div class="pic"></div>' +
    '<div class="gos">' + (more || '') + rowOpenLink(href) + '</div></div>';
}

/** The Frontier Claude plan as a row, only when it runs high (planOf): its card is on Keys and access. */
function planRow(p) {
  const pct = (x) => Math.round(x * 100) + '%';
  return '<div class="alert ' + p.level + '" data-href="#g/access">' + lvl(p.level, LEVEL[p.level].title) + '<div class="text"><b><a class="card" href="#g/access">Frontier Claude plan: ' + pct(p.used) + ' used, ' + pct(p.gone) + ' of the week gone</a></b>' +
    '<p class="next">' + esc(p.said) + (p.runsOut ? ' At this speed it runs out ' + esc(new Date(p.runsOut).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '.' : '') + '</p>' +
    '<div class="from">Keys and access</div></div><div class="pic"></div><div class="gos">' + rowOpenLink('#g/access') + '</div></div>';
}

let startQueued = false;
function renderStart() {
  if (startQueued) return;
  startQueued = true;
  requestAnimationFrame(() => { startQueued = false; drawNav(); drawStart(); drawQuestions(); if (!$('mapv').hidden) drawSysMap(); });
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

function drawStart() {
  if ($('start').hidden) return;
  const plan = overviewPlan();
  const waiting = startPlan(SECTIONS, results, LEVELS).waiting.length;
  const now = Date.now();
  const work = claudeWork(countedIssues(), now);
  const store = storeWaits(results.pipeline && results.pipeline.state === 'ok' ? results.pipeline.data : null);
  const way = wayItems(plan, work, store, now);
  const claude = planOf(results, now);
  // A row of the next run counts each issue in line; every other row counts one.
  const queued = claudeLine(userIssuesData(), work).length;
  // Each number is the rows that wait, as each page's menu line counts them (pageSummary.ts pageActs).
  const needN = linesIn(plan.need) + plan.reports + (claude.level === 'problem' ? 1 : 0);
  const decideN = linesIn(plan.decide) + plan.lists.reduce((n, l) => n + l.n, 0);
  const wayN = way.length + (queued ? queued - 1 : 0), watchN = linesIn(plan.watch) + (claude.level === 'watch' ? 1 : 0);
  const say = [
    needN ? needN + (needN === 1 ? ' needs you now.' : ' need you now.') : '',
    decideN ? decideN + (decideN === 1 ? ' choice waits for you.' : ' choices wait for you.') : '',
    wayN ? wayN + (wayN === 1 ? ' is on its way.' : ' are on their way.') : '',
    watchN ? watchN + ' to watch.' : '',
    waiting ? waiting + (waiting === 1 ? ' page still loads.' : ' pages still load.') : ''
  ].filter(Boolean);
  // While a page still loads, "Nothing needs you" is not yet known: the mark turns and says so.
  if (view().name === 'start') sayVerdict({ tone: needN ? 'need' : decideN || watchN ? 'watch' : waiting ? 'wait' : 'ok', text: say.length ? (needN || waiting ? '' : 'Nothing needs you now. ') + say.join(' ') : waiting ? 'Checking…' : 'Nothing needs you now.' });
  setCount('ov-need-n', needN); setCount('ov-decide-n', decideN); setCount('ov-way-n', wayN); setCount('ov-watch-n', watchN);
  const none = (words) => waiting ? skel('lines') : '<p class="sempty">' + esc(words) + '</p>';
  // What the dashboard itself could not read: one row with the way to read all of it again, not a thing for the reader to do.
  const own = unreadSaid(plan.unread);
  $('start-own').hidden = !own;
  redraw($('start-own'), own ? '<div class="alert">' + lvl('info', 'The dashboard') + '<div class="text"><b>' + esc(own.title) + '</b><p class="next">' + esc(own.said) + '</p></div><div class="pic"></div>' +
    '<div class="gos"><button type="button" class="go" data-reread="' + esc(plan.unread.map((u) => u.part).join(',')) + '">Read again</button></div></div>' : '');
  const reports = plan.reports ? '<div class="alert problem" data-href="#g/userreports">' + lvl('problem', LEVEL.problem.title) + '<div class="text"><b><a class="card" href="#g/userreports">' +
    esc(plan.reports + (plan.reports === 1 ? ' problem a person sent waits for a fix' : ' problems people sent wait for a fix')) + '</a></b><p class="next">The fix team takes them first.</p><div class="from">User reports</div></div><div class="pic"></div>' +
    '<div class="gos">' + rowOpenLink('#g/userreports') + '</div></div>' : '';
  const youHtml = (claude.level === 'problem' ? planRow(claude) : '') + reports + plan.need.map(alertRow).join('') ||
    (waiting ? skel('cards') : '<div class="alert clear">' + lvl('clear', 'All clear') + '<div class="text"><b>Nothing needs you now.</b></div><div class="pic"></div><span></span></div>');
  if (redraw($('start-you'), youHtml)) annotate($('start-you'));
  // You decide: a row for each page's own list, then a row for each part's lines.
  const ways = issueWays();
  const lists = plan.lists.map((l) => {
    // The page's own count, which knows what GitHub says now: the part's line was counted before that.
    if (l.g.id === 'research') return listRow(l.g, l.n, l.n + (l.n === 1 ? ' research item waits for a developer' : ' research items wait for a developer'));
    if (l.g.id !== 'userissues' || !ways) return listRow(l.g, l.n, l.said);
    const y = issuesYou(ways);
    // A run that ended with no verdict is a run that failed: one tap asks Claude to try each again.
    const again = y.ended.length ? '<button type="button" class="go" data-again-issues="' + esc(y.ended.map((r) => r.issue).filter(Boolean).join(',')) + '" data-help="Asks Claude to try again on each issue where its run ended with no answer.">Try ' +
      (y.ended.length === 1 ? 'it' : 'the ' + y.ended.length) + ' again</button>' : '';
    return listRow(l.g, l.n, issuesYouSaid(y), again);
  });
  if (redraw($('start-decide'), foldRows(lists.concat(plan.decide.map(alertRow))) || none('No choice waits for you.'))) annotate($('start-decide'));
  redraw($('start-way'), foldRows(way.map(wayRow)) || none('Nothing is on its way.'));
  // What to watch: a chip for each line, each opening its card.
  const chips = plan.watch.flatMap((r) => r.alerts.map((a) => '<a class="chip watch" href="' + esc(cardHref(r.group, lineCardId(a))) + '">' + esc(lineWords(a.text).title.replace(/\.$/, '')) + '<small>' + esc(titleOf(r.group)) + '</small></a>'));
  if (claude.level === 'watch') chips.unshift('<a class="chip watch" href="#g/access">Frontier Claude plan: ' + esc(claude.said.replace(/\.$/, '')) + '<small>Keys and access</small></a>');
  redraw($('start-watch'), chips.join('') || none('Nothing to watch.'));
  drawFewQuestions();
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
// One tap asks Claude to try again on each issue where its run ended with no answer: an instruction on each, as its card's box sends.
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-again-issues]');
  if (!b || b.disabled) return;
  const issues = b.dataset.againIssues.split(',').filter(Boolean);
  if (!issues.length || !confirm('Ask Claude to try again on ' + (issues.length === 1 ? issues[0] : 'these ' + issues.length + ' issues') + '?')) return;
  const text = 'Try again: your last run ended before it wrote its verdict.';
  for (const issue of issues) await perform({ kind: 'user-issue-note', issue, text }, b, { talk: { key: 'issue:' + issue, text } });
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
  { group: 'people', label: 'People active today', part: 'people', metric: 'active_accounts', value: (d) => d.activeProfiles.day, src: 'people' },
  { group: 'phones', label: 'Phones and browsers today', part: 'clients', metric: 'installs', value: (d) => d.installs.day, src: 'clients' },
  { group: 'phones', label: 'Errors today', part: 'clients', metric: 'errors', value: (d) => d.errors.reduce((a, e) => a + Number(e.day || 0), 0), src: 'clients' },
  { group: 'phones', label: 'Crashes today', part: 'clients', metric: 'crashes', value: (d) => d.errors.filter((e) => e.fatal).reduce((a, e) => a + Number(e.day || 0), 0), src: 'clients' }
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
    return '<a class="stile" href="#g/' + esc(t.group) + '"><span class="lb" data-help-key="metric:' + esc(t.part + '.' + t.metric) + '">' + esc(t.label) + '</span>' +
      (value === null && !results[t.src] ? '<span class="sk big w40"></span>' : '<span class="v' + (value === null ? ' none' : '') + '">' + esc(value === null ? partSaid(results, t.src) || 'No number' : num(value)) + '</span>') +
      (days ? sparkSvg(days.concat(value === null ? [] : [value]), usual, tone === 'warn' ? 'warn' : '', 240, 46) : '') +
      '<span class="ft"><span class="said ' + tone + '">' + esc(value === null ? '' : words.said) + '</span>' + (value !== null && words.more ? ' · ' + esc(words.more) : '') + '</span></a>';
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
  location.hash = 'g/lookup';
  $('q').value = text;
  $('lookup-form').requestSubmit();
}
`;
