/**
 * The agents' lanes on a user issue's card (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md):
 * one lane for each agent and for the people and machines that hand work to them, each step a box from left to
 * right in the order it happened, an arrow from each box to the next with what passes, and on each box of a Claude
 * agent the tokens its session used. Caleb Koster, 2026-12-17: "for each and every issue, I should be able to look at
 * the agentic bpmn diagram for each one and see how many tokens were spent at each step (if possible)". No special
 * kinds of node: what passes back and forth, over time. The button is on the opened card, not under Details, and the
 * lanes' names stay at the left while the steps scroll (2026-12-22: "show a button in the card's simple view to open up
 * the bpmn diagram with sticky swimlane labels"). The dates stay at the top while the lanes scroll, and the date of the
 * steps in view stays beside the names (2026-12-22: "The bpmn swimlane diagram should have a sticky date").
 *
 * The facts come from diag.ops_issue_flow (sources/issueFlow.ts): the issue's steps (ops.user_issue_steps), the
 * research item that found it, its after-merge checks, the times of the instructions sent from its card, and the
 * Claude sessions that worked on it (ops.claude_sessions, kept each hour from the jobs' "Claude usage" notes since
 * PR 1282). A session that also worked on other items says so, and the box gives this issue's part. A box from
 * before the notes says "Tokens not kept".
 *
 * FLOW_LOGIC is pure, and apps/admin/test/flow.test.ts runs it with new Function. The drawing is a row of dates over
 * two SVG strings side by side, the names and the steps, sized by their own attributes (the page allows no style
 * attribute), so a redraw of the card keeps it.
 */

/** The look, inside page.ts's style element. Every class starts with fl-, so no other file's rule reaches it. */
export const FLOW_CSS = String.raw`
.ibar > [data-flow] { min-height: 44px; font-size: 14px; }
.ibar > .fl-wrap { flex-basis: 100%; min-width: 0; }
.fl-wrap { display: grid; gap: 8px; margin: 4px 0 8px; } .fl-wrap > * { min-width: 0; }
.fl-wrap .fl-say { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ink2); }
.fl-wrap .fl-say b { color: var(--ink); }
/* The diagram scrolls both ways in its own box, as the timelines do (.il-view), so the dates and the names stay in view. */
.fl-scroll { overflow: auto; max-height: min(640px, 72vh); scroll-padding: 34px 0 0 150px; overscroll-behavior-x: contain; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
.fl-in { width: max-content; }
.fl-rows { display: flex; }
/* The dates stay at the top. Each day is as wide as its steps, and its words stay beside the names until the next day comes. */
.fl-days { display: flex; position: sticky; top: 0; z-index: 2; background: var(--card); border-bottom: 1px solid var(--line); }
.fl-corner { flex: none; position: sticky; left: 0; z-index: 1; background: var(--card); box-shadow: 1px 0 0 var(--line); }
.fl-day { flex: none; display: grid; align-items: center; justify-items: start; }
.fl-day > * { grid-area: 1 / 1; }
.fl-day + .fl-day { box-shadow: -1px 0 0 var(--line); }
.fl-day > span { position: sticky; left: 150px; padding: 0 8px; font-size: 12px; font-weight: 600; color: var(--ink2); white-space: nowrap; }
.fl-svg { display: block; flex: none; font-family: inherit; }
/* The names of the lanes stay at the left while the steps scroll under them. */
.fl-svg.fl-names { position: sticky; left: 0; z-index: 1; background: var(--card); box-shadow: 1px 0 0 var(--line); }
.fl-svg .fl-lane { fill: rgb(0 0 0 / .022); }
.fl-svg .fl-lane.fl-odd { fill: transparent; }
.fl-svg .fl-lname { font-size: 12px; font-weight: 600; fill: var(--ink); }
.fl-svg .fl-ltok { font-size: 11px; fill: var(--muted); }
.fl-svg .fl-sep { stroke: var(--line); stroke-dasharray: 4 4; }
.fl-svg .fl-arrow { fill: none; stroke: var(--ink2); stroke-width: 1.2; }
.fl-svg .fl-head { fill: var(--ink2); }
.fl-svg .fl-what { font-size: 10.5px; fill: var(--ink2); paint-order: stroke; stroke: var(--card); stroke-width: 4px; stroke-linejoin: round; }
.fl-node { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 8px; border: 1.5px solid #9A9CA3;
  background: var(--card); color: var(--ink); text-decoration: none; overflow: hidden; font-size: 11.5px; line-height: 1.3; }
a.fl-node:hover { box-shadow: 0 0 0 3px rgb(0 0 0 / .08); }
.fl-node b { font-size: 12px; font-weight: 600; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.fl-node .fl-meta { color: var(--muted); }
.fl-node .fl-tok { color: var(--muted); }
.fl-node .fl-tok.fl-kept { color: #3B32B8; font-weight: 600; }
.fl-node.fl-research { border-color: #1F9D6B; background: #E8F6EF; }
.fl-node.fl-watch { border-color: #C2410C; background: #FDF0E8; }
.fl-node.fl-strategist { border-color: #7C3AED; background: #F3EDFD; }
.fl-node.fl-fix { border-color: #3B4BDB; background: #ECEEFD; }
.fl-node.fl-web { border-color: #0E7490; background: #E6F4F7; }
.fl-node.fl-reviewer { border-color: #6D28D9; background: #F1EAFB; }
.fl-node.fl-firstlook { border-color: #0891B2; background: #E6F6FA; }
.fl-node.fl-proofs { border-color: #D97706; background: #FDF3E6; }
.fl-node.fl-other { border-color: #64748B; background: #F1F4F7; }
.fl-node.fl-bad { border-color: var(--red); }
.fl-node.fl-done { border-color: var(--green); }
@media (prefers-color-scheme: dark) {
  .fl-svg .fl-lane { fill: rgb(255 255 255 / .03); }
  .fl-node.fl-research, .fl-node.fl-watch, .fl-node.fl-strategist, .fl-node.fl-fix, .fl-node.fl-web, .fl-node.fl-reviewer,
  .fl-node.fl-firstlook, .fl-node.fl-proofs, .fl-node.fl-other { background: var(--card); }
  .fl-node .fl-tok.fl-kept { color: #A99CF5; }
}
`;

/** The pure parts: the lanes, the boxes, the arrows and the drawing. Tested in apps/admin/test/flow.test.ts. Uses the page's esc. */
export const FLOW_LOGIC = String.raw`
/** The lanes from top to bottom: id, name, and whether Claude works in it (its boxes count tokens). */
const FL_LANES = [['you', 'You, other admins and Claude threads', false], ['research', 'Research team', true], ['watch', 'Watch', true],
  ['strategist', 'Strategist', true], ['fix', 'Fix team', true], ['web', 'Web researcher', true], ['reviewer', 'Fix reviewer', true],
  ['github', 'GitHub and the issues (no Claude)', false], ['firstlook', 'Merge first look', true], ['proofs', 'Merge proofs', true], ['other', 'Other agents', true]];
const FL_CLAUDE = Object.fromEntries(FL_LANES.map((l) => [l[0], l[2]]));
const FL_ORDER = Object.fromEntries(FL_LANES.map((l, i) => [l[0], i]));
/** The lane of an agent, by the name its "Claude usage" note gives (scripts/claude-usage.mjs). */
function flLaneOf(agent) {
  const a = String(agent || '');
  if (/web researcher/.test(a)) return 'web';
  if (a === 'watch') return 'watch';
  if (a === 'strategist') return 'strategist';
  if (/^research/.test(a)) return 'research';
  if (a === 'fix team') return 'fix';
  if (a === 'fix reviewer') return 'reviewer';
  if (a === 'merge first look') return 'firstlook';
  if (a === 'merge proofs') return 'proofs';
  return 'other';
}
/** The run id in a run's address. */
const flRunId = (url) => { const m = /\/actions\/runs\/([0-9]{1,20})/.exec(String(url || '')); return m ? m[1] : null; };
/** A link this card may open: a run or a pull request of this repository. */
const flLink = (url) => /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/(actions\/runs|pull)\/[0-9]/.test(String(url || '')) ? String(url) : '';
const FL_PR = 'https://github.com/genesis-ai-dev/langquest-next/pull/';
/** What a fix record says, short: the box's title and what passes to the next box. */
function flFixSaid(d) {
  if (d.decision === 'merge') return ['Writes the fix. It merges by itself', 'fix'];
  if (d.decision === 'waits') return ['Writes the fix. It waits for a person', 'draft fix'];
  if (d.reason === 'app') return ['The system loses the fix', 'lost fix'];
  if (d.reason === 'paths') return ['Writes a fix in files it may not change', 'no fix'];
  if (!d.verdict) return ['Ends with no result', 'no result'];
  return { not_a_bug: ['Finds that it is not a bug', 'not a bug'], unconfirmed: ['Does not prove the cause yet', 'not proven'], decision: ['Finds that a person must decide', 'a choice'] }[d.verdict] || ['Makes no change', 'no change'];
}
/** What an after-merge check found, short. */
const FL_FOUND = { fixed: ['Proves it fixed', 'proven fixed'], gone: ['Proves the problem is gone', 'gone'], still: ['Finds it still a problem', 'still there'],
  wait: ['Cannot prove it yet. Looks again later', 'not proven'], not: ['Finds that this merge does not fix it', 'not fixed'], unproven: ['Could not prove it in its last try', 'not proven'],
  closed: ['Finds the issue closed', 'closed'] };
const FL_TAKEN = 'Starts on the instruction';
/** One step (ops.user_issue_steps) as a box's lane, title and what passes on; null for a step with no box. */
function flStepSaid(s, issue) {
  const d = s.detail || {};
  switch (s.kind) {
    case 'filed': return { lane: 'watch', title: 'Finds the problem and files ' + issue, out: issue };
    case 'known': return { lane: 'watch', title: 'Adds a new kind of the problem to ' + issue, out: 'new kind' };
    case 'grew': return { lane: 'watch', title: 'Sees more people hit it (' + Number(d.people || 0) + ' in 7 days)', out: 'more people' };
    case 'taken': return { lane: 'fix', title: FL_TAKEN, out: 'work' };
    case 'handed': return { lane: 'fix', title: 'Starts a try', out: 'work' };
    case 'plan': return { lane: 'fix', title: 'Makes a plan to prove the cause', out: 'plan' };
    case 'fix': { const f = flFixSaid(d); return { lane: 'fix', title: f[0], out: s.pr ? 'PR ' + s.pr : f[1], look: d.decision === 'merge' ? 'done' : '', reviewed: Boolean(d.reviewed) }; }
    case 'merged': return { lane: 'github', title: 'Pull request ' + (s.pr || '') + ' merges', out: 'merge', look: 'done' };
    case 'state': return { lane: 'github', title: 'The issue moves to ' + (d.state || 'a new state'), out: 'state' };
    case 'closed': return { lane: 'github', title: 'The issue closes' + (d.state ? ' as ' + d.state : ''), out: '', look: 'done' };
    case 'reopened': return { lane: 'github', title: 'The issue opens again', out: 'open again', look: 'bad' };
    default: return null;
  }
}
/** A session's box title when no step names it. */
const FL_SESSION_SAID = { watch: 'Looks at the new problems', strategist: 'Picks the next issue for the fix team', research: 'Looks ahead and finds problems',
  fix: 'Works on the issue', web: 'Answers a question from the web', reviewer: 'Reads the fix', firstlook: 'Reads the merge', proofs: 'Checks it after a merge', other: '' };
const FL_SESSION_OUT = { watch: issueOut => issueOut, strategist: () => 'next issue', research: (i) => i, fix: () => 'result', web: () => 'answer', reviewer: () => 'review',
  firstlook: () => 'may fix', proofs: () => 'check', other: () => 'result' };
/**
 * The issue's boxes and lanes from diag.ops_issue_flow's answer (flow), the oldest first. A box is the steps of one
 * lane in one run (a job), with the sessions that ran there. A box: { lane, at, end, titles, out, look, run, runId,
 * pr, sessions, thread }.
 */
function flowModel(flow, issue) {
  const f = flow || {};
  const boxes = [];
  const add = (b) => { const x = { at: 0, end: null, titles: [], out: '', look: '', run: '', runId: null, pr: null, sessions: [], thread: false, ...b }; boxes.push(x); return x; };
  if (f.found && f.found.at) add({ lane: 'research', at: Date.parse(f.found.at), titles: ['Finds the problem and files ' + issue], out: issue, run: f.found.run || '', runId: flRunId(f.found.run) });
  for (const n of f.notes || []) {
    if (n.claude) { add({ lane: 'other', at: Date.parse(n.at), titles: ['Claude\'s look at the tutorial films finds a fault of the app'], out: 'instruction' }); continue; }
    add({ lane: 'you', at: Date.parse(n.at), titles: [(n.thread ? 'A Claude thread sends ' : 'An admin sends ') + (n.kind ? String(n.kind).slice(0, 80) : 'an instruction')], out: 'instruction', thread: Boolean(n.thread) });
  }
  // Steps at the same time in the order they happen: a merge, then Linear's state, then its close.
  const rank = { merged: 0, state: 1, closed: 2 };
  for (const s of (f.steps || []).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (rank[a.kind] ?? 0) - (rank[b.kind] ?? 0))) {
    const said = flStepSaid(s, issue);
    if (!said) continue;
    const at = Date.parse(s.at), runId = flRunId(s.run);
    // The steps of one lane in one run are one box: a try that starts, plans and writes its fix.
    let b = runId ? boxes.find((x) => x.lane === said.lane && x.runId === runId) : null;
    // A merge, Linear's state and its close in the same few minutes are one box too (two merges are two).
    if (!b && said.lane === 'github') b = boxes.find((x) => x.lane === 'github' && Math.abs(x.at - at) <= 300000 && !(s.kind === 'merged' && x.pr && x.pr !== s.pr));
    if (b) {
      // A try that an instruction started says so once: "Starts on the instruction", not "then starts a try" too.
      const again = s.kind === 'handed' && b.titles.includes(FL_TAKEN);
      if (!again && b.titles[b.titles.length - 1] !== said.title) b.titles.push(said.title);
      b.out = said.out; b.look = said.look || b.look; b.pr = s.pr || b.pr; b.end = Math.max(b.end || b.at, at);
    } else {
      b = add({ lane: said.lane, at, titles: [said.title], out: said.out, look: said.look || '', run: s.run || '', runId, pr: s.pr || null });
    }
    if (said.reviewed) add({ lane: 'reviewer', at: at + 1, titles: ['Reads the fix before it can merge'], out: 'review', run: s.run || '', runId });
  }
  // The after-merge checks: the first look that named the issue, and what the proof found.
  for (const c of f.checks || []) {
    // With no pull request, a person asked whether the problem is still there (an admin, or a Claude thread for Caleb).
    if (c.firstAt) add(c.pr ? { lane: 'firstlook', at: Date.parse(c.firstAt), titles: ['Names it: PR ' + c.pr + ' may fix it'], out: 'may fix', pr: c.pr }
      : { lane: 'you', at: Date.parse(c.firstAt), titles: ['Asks: is it still a problem?'], out: 'check again' });
    const found = FL_FOUND[c.finding];
    if (found && c.at) add({ lane: 'proofs', at: Date.parse(c.at), titles: [found[0]], out: found[1], look: c.finding === 'fixed' || c.finding === 'gone' ? 'done' : c.finding === 'still' ? 'bad' : '',
      run: c.run || '', runId: flRunId(c.run) });
  }
  // The Claude sessions: on the box of their lane and run, or on a box of their own.
  for (const s of f.sessions || []) {
    const lane = flLaneOf(s.agent), runId = String(s.run), t0 = Date.parse(s.startedAt), t1 = s.completedAt ? Date.parse(s.completedAt) : t0;
    let b = boxes.find((x) => x.lane === lane && x.runId === runId && (lane !== 'fix' || !x.sessions.some((y) => y.agent === s.agent)));
    if (!b && lane === 'firstlook') b = boxes.find((x) => x.lane === 'firstlook' && !x.sessions.length && !x.runId && x.at >= t0 - 60000 && x.at <= t1 + 300000);
    if (!b) b = add({ lane, at: t0, titles: [FL_SESSION_SAID[lane] || String(s.agent)], out: (FL_SESSION_OUT[lane] || (() => 'result'))(issue),
      run: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/' + runId, runId });
    b.sessions.push(s);
    if (lane === 'proofs' && b.titles[0] === FL_SESSION_SAID.proofs && s.share > 1) b.titles[0] = 'Checks it after a merge, with ' + (s.share - 1) + ' other item' + (s.share === 2 ? '' : 's');
    b.at = Math.min(b.at, t0); b.end = Math.max(b.end || b.at, t1);
  }
  boxes.sort((a, b) => a.at - b.at || FL_ORDER[a.lane] - FL_ORDER[b.lane]);
  const since = f.tokensSince ? Date.parse(f.tokensSince) : null;
  for (const b of boxes) b.tok = flBoxTokens(b, since);
  const lanes = FL_LANES.filter((l) => boxes.some((b) => b.lane === l[0])).map((l) => {
    const mine = boxes.filter((b) => b.lane === l[0]);
    return { id: l[0], name: l[1], claude: l[2], own: mine.reduce((n, b) => n + b.tok.own, 0), kept: mine.some((b) => b.tok.kept) };
  });
  const sessions = (f.sessions || []).length;
  const own = boxes.reduce((n, b) => n + b.tok.own, 0), all = (f.sessions || []).reduce((n, s) => n + (Number(s.tokens) || 0), 0);
  const notKept = boxes.filter((b) => FL_CLAUDE[b.lane] && !b.tok.kept && b.tok.said === 'Tokens not kept').length;
  return { issue, boxes, lanes, own, all, sessions, notKept, since };
}
/** A count with commas. */
const flNum = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
/**
 * A box's tokens: own (this issue's part), kept (a session's count is here), and the words. A session that worked
 * on several items at once (a proof of 6, a watch that filed 3) gives this issue its share.
 */
function flBoxTokens(b, since) {
  if (!FL_CLAUDE[b.lane]) return { own: 0, kept: false, said: b.lane === 'you' && b.thread ? 'On the thread\'s own Claude plan' : 'No Claude' };
  if (b.sessions.length) {
    const all = b.sessions.reduce((n, s) => n + (Number(s.tokens) || 0), 0);
    const own = b.sessions.reduce((n, s) => n + (Number(s.tokens) || 0) / Math.max(1, Number(s.share) || 1), 0);
    const share = Math.max(...b.sessions.map((s) => Number(s.share) || 1));
    return { own, kept: true, said: share > 1 ? flNum(all) + ' tokens for ' + share + ' items, about ' + flNum(own) + ' for this one' : flNum(all) + ' tokens' };
  }
  return { own: 0, kept: false, said: since !== null && b.at >= since ? 'No count yet' : 'Tokens not kept' };
}
/** A box's steps in one line: "Starts a try, then writes the fix." */
const flTitle = (titles) => titles.map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x).join(', then ');
/** Short numbers for a lane's name: 6.5M, 480K. */
const flShort = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(Math.round(n));
const FL = { label: 150, col: 232, box: 164, boxH: 112, lane: 128, head: 34 };
/** An empty drawing that gives its box a size: the page allows no style attribute. */
const flSize = (w, h) => '<svg class="fl-svg" width="' + w + '" height="' + h + '" aria-hidden="true"></svg>';
/** A lane's name in lines of at most 20 letters, so it stays in its column. */
function flLines(name) {
  const lines = [''];
  for (const w of String(name).split(' ')) { const l = lines[lines.length - 1]; if (l && (l + ' ' + w).length > 20) lines.push(w); else lines[lines.length - 1] = l ? l + ' ' + w : w; }
  return lines;
}
/**
 * The drawing: a row of dates, which stays at the top, over one SVG for the lanes' names, which stays at the left, and
 * one for the steps: its lanes, a box for each step in its own column (the oldest at the left), a line between days,
 * and an arrow from each box to the next with what passes. fmt gives the time and the day in the admin's own
 * clock (the page's), so the tests can give fixed words.
 */
function flowSvg(m, fmt) {
  const t = fmt || { time: (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), day: (ms) => new Date(ms).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) };
  const row = Object.fromEntries(m.lanes.map((l, i) => [l.id, i]));
  const W = m.boxes.length * FL.col + 24, H = m.lanes.length * FL.lane + 8;
  const x = (i) => i * FL.col + 20, y = (lane) => row[lane] * FL.lane + (FL.lane - FL.boxH) / 2;
  const lane = (i, w) => '<rect class="fl-lane' + (i % 2 ? ' fl-odd' : '') + '" x="0" y="' + (i * FL.lane) + '" width="' + w + '" height="' + FL.lane + '"/>';
  const names = '<svg class="fl-svg fl-names" xmlns="http://www.w3.org/2000/svg" width="' + FL.label + '" height="' + H + '" viewBox="0 0 ' + FL.label + ' ' + H + '" role="img" aria-label="' +
    esc('The lanes: ' + m.lanes.map((l) => l.name).join(', ')) + '">' + m.lanes.map((l, i) => {
      const said = flLines(l.name), mid = i * FL.lane + FL.lane / 2 - (said.length - 1) * 7.5;
      return lane(i, FL.label) + '<text class="fl-lname" y="' + (mid - 4) + '">' + said.map((w, n) => '<tspan x="12" dy="' + (n ? 15 : 0) + '">' + esc(w) + '</tspan>').join('') + '</text>' +
        '<text class="fl-ltok" x="12" y="' + (mid + 13 + (said.length - 1) * 15) + '">' + esc(!l.claude ? 'no Claude' : l.kept ? 'about ' + flShort(l.own) + ' tokens' : 'tokens not kept') + '</text>';
    }).join('') + '</svg>';
  let out = '<svg class="fl-svg" xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
    esc('How ' + m.issue + ' moved between the agents, step by step') + '"><defs><marker id="fl-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="fl-head" d="M0 0 L8 4 L0 8 z"/></marker></defs>';
  m.lanes.forEach((l, i) => { out += lane(i, W); });
  // A line where a new day starts. Its date is in the row over the drawing, over all the steps of that day.
  const days = [];
  m.boxes.forEach((b, i) => {
    const d = t.day(b.at);
    if (days.length && days[days.length - 1].day === d) return;
    const from = i ? x(i) - (FL.col - FL.box) / 2 : 0;
    if (i) out += '<line class="fl-sep" x1="' + from + '" y1="0" x2="' + from + '" y2="' + H + '"/>';
    days.push({ day: d, from });
  });
  const dates = '<div class="fl-days"><div class="fl-corner">' + flSize(FL.label, FL.head) + '</div>' + days.map((d, i) =>
    '<div class="fl-day">' + flSize((i + 1 < days.length ? days[i + 1].from : W) - d.from, FL.head) + '<span>' + esc(d.day) + '</span></div>').join('') + '</div>';
  // The arrows under the boxes: from each box to the next, with what passes.
  for (let i = 0; i + 1 < m.boxes.length; i++) {
    const a = m.boxes[i], b = m.boxes[i + 1];
    const x1 = x(i) + FL.box, y1 = y(a.lane) + FL.boxH / 2, x2 = x(i + 1), y2 = y(b.lane) + FL.boxH / 2, xm = x1 + (x2 - x1) / 2;
    out += '<path class="fl-arrow" marker-end="url(#fl-head)" d="M' + x1 + ' ' + y1 + (y1 === y2 ? '' : ' H' + xm + ' V' + y2) + ' H' + (x2 - 2) + '"/>';
    if (a.out) out += '<text class="fl-what" x="' + (x1 + 4) + '" y="' + (y1 - 6) + '">' + esc(a.out) + '</text>';
  }
  m.boxes.forEach((b, i) => {
    const mins = b.end && b.end - b.at >= 60000 ? Math.round((b.end - b.at) / 60000) + ' min' : '';
    const meta = (i + 1) + '. ' + t.time(b.at) + (mins ? ' · ' + mins : '');
    const link = flLink(b.run) || (b.pr ? FL_PR + b.pr : '');
    const turns = b.sessions.reduce((n, s) => n + (Number(s.turns) || 0), 0), usd = b.sessions.reduce((n, s) => n + (Number(s.usd) || 0), 0);
    const tip = [b.titles.join('. '), b.sessions.length ? b.sessions.length + (b.sessions.length === 1 ? ' Claude session' : ' Claude sessions') + ', ' + turns + ' turns, $' + usd.toFixed(2) + ' at list price' : '',
      link ? 'Tap to open ' + (flLink(b.run) ? 'the run' : 'pull request ' + b.pr) + ' on GitHub.' : ''].filter(Boolean).join('\n');
    const tag = link ? 'a' : 'div';
    out += '<foreignObject x="' + x(i) + '" y="' + y(b.lane) + '" width="' + FL.box + '" height="' + FL.boxH + '"><' + tag + ' xmlns="http://www.w3.org/1999/xhtml" class="fl-node fl-' + b.lane +
      (b.look ? ' fl-' + b.look : '') + '"' + (link ? ' href="' + esc(link) + '" target="_blank" rel="noopener"' : '') + ' title="' + esc(tip) + '"><b>' + esc(flTitle(b.titles)) + '</b>' +
      '<span class="fl-meta">' + esc(meta) + '</span><span class="fl-tok' + (b.tok.kept ? ' fl-kept' : '') + '">' + esc(b.tok.said) + '</span></' + tag + '></foreignObject>';
  });
  return '<div class="fl-in">' + dates + '<div class="fl-rows">' + names + out + '</svg></div></div>';
}
/** The words over the drawing: the issue's tokens, and what the boxes without a count mean. */
function flowSaid(m) {
  if (!m.boxes.length) return 'This page has no record of an agent that worked on ' + esc(m.issue) + '.';
  const parts = [m.sessions
    ? '<b>About ' + esc(flNum(m.own)) + ' Claude tokens</b> for ' + esc(m.issue) + ', from ' + m.sessions + (m.sessions === 1 ? ' session' : ' sessions') + '.' +
      (m.all > m.own + 1 ? ' Some sessions also worked on other items: they used ' + esc(flNum(m.all)) + ' tokens in all, and this count has only this issue\'s part.' : '')
    : '<b>No Claude tokens are kept</b> for ' + esc(m.issue) + ' yet.'];
  if (m.notKept) parts.push(m.notKept + (m.notKept === 1 ? ' step of an agent' : ' steps of agents') + ' came before the agents kept their tokens (16 December), so ' + (m.notKept === 1 ? 'it says' : 'they say') + ' "Tokens not kept".');
  parts.push('Tap a box to open its run on GitHub.');
  return parts.join(' ');
}
`;

/** Uses page.ts's $, esc and api. */
export const FLOW_SCRIPT = String.raw`
// ---- the agents' lanes on a user issue's card (pageFlow.ts) ----
/** The issues whose lanes are open, and each one's flow (sources/issueFlow.ts) or why it could not be read. */
const flowOpen = new Set(), FLOWS = new Map();
const flowWords = (open) => open ? 'Hide the agents\' diagram' : 'Show the agents\' diagram';
/** The button on an opened card that shows the diagram of the agents, and the diagram while it is open (flowBody). */
function flowHtml(issue) {
  if (!issue) return '';
  const open = flowOpen.has(issue);
  return '<button type="button" class="button" data-flow="' + esc(issue) + '" aria-expanded="' + open + '">' + flowWords(open) + '</button>';
}
function flowBody(issue) {
  if (!issue || !flowOpen.has(issue)) return '';
  const f = FLOWS.get(issue);
  if (!f) return '<div class="fl-wrap" data-flowbox="' + esc(issue) + '"><p class="fl-say">Reading every step of ' + esc(issue) + ' and its Claude sessions…</p></div>';
  if (f.error) return '<div class="fl-wrap" data-flowbox="' + esc(issue) + '"><p class="fl-say">Could not read the steps: ' + esc(f.error) + '</p></div>';
  const m = flowModel(f, issue);
  return '<div class="fl-wrap" data-flowbox="' + esc(issue) + '"><p class="fl-say">' + flowSaid(m) + '</p>' +
    (m.boxes.length ? '<div class="fl-scroll">' + flowSvg(m) + '</div>' : '') + '</div>';
}
/** Draws the lanes again in every card of the issue that shows them (a card can be in the list and over the timeline). */
function flowShow(issue) {
  for (const b of document.querySelectorAll('[data-flow]')) {
    if (b.dataset.flow !== issue) continue;
    const open = flowOpen.has(issue);
    b.setAttribute('aria-expanded', String(open));
    b.textContent = flowWords(open);
    const old = b.nextElementSibling && b.nextElementSibling.dataset.flowbox ? b.nextElementSibling : null;
    const was = old && old.querySelector('.fl-scroll'), left = was ? was.scrollLeft : 0, top = was ? was.scrollTop : 0;
    if (old) old.remove();
    if (!open) continue;
    b.insertAdjacentHTML('afterend', flowBody(issue));
    // The answer that comes while the person reads keeps the place they scrolled to.
    const box = b.nextElementSibling.querySelector('.fl-scroll');
    if (box) { box.scrollLeft = left; box.scrollTop = top; }
  }
}
async function flowLoad(issue) {
  try {
    const s = await api('/ops/api/flow?issue=' + encodeURIComponent(issue));
    FLOWS.set(issue, s && s.state === 'ok' && s.data ? s.data : { error: s && s.state === 'off' ? s.setup : (s && s.error) || 'No answer.' });
  } catch (err) {
    FLOWS.set(issue, { error: err.message });
  }
  flowShow(issue);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-flow]');
  if (!b) return;
  const issue = b.dataset.flow;
  if (flowOpen.has(issue)) { flowOpen.delete(issue); flowShow(issue); return; }
  flowOpen.add(issue);
  flowShow(issue);
  // Read again each time the lanes open, so a new step shows; the drawing from before stays until the answer comes.
  flowLoad(issue);
});
`;
