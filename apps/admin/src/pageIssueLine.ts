/**
 * The timeline of the User issues page (docs/decisions/2026-12-15-user-issues-timeline.md): each issue as one
 * bar on a time line that zooms like the Releases page's line of merges. A bar shows the issue's state over
 * time, in the words of the card's pill: No fix yet, Claude acts next, Claude proves the cause, Waits on you,
 * Merges when checks pass, Merged; it ends where the issue closed. Each issue has a row of its own, and a row
 * takes a later issue only after its issue closed. A tap on a bar opens the issue's own card over the page, as
 * the card list shows it; a tap outside the card, or Escape, closes it. Each issue's name starts with its state now,
 * in the card pill's words and the bar's colour, and the arrow at the open bar's end has that colour too. An issue that
 * waits on the admin also says what to do there ("Waits on you: choose a way"), in the card's own words (pageFace.ts
 * issueNext), and the note under the pointer says the card's whole What to do. The box
 * over the timeline finds issues: the timeline then shows, from every tab, only the issues whose LAN number, title or
 * card has all the words typed. The Claimed by row under the box shows only the issues that the admin, one other
 * developer, or no one claimed (pageMine.ts), on the open tab or among the issues found.
 *
 * The states come from the issue's steps (ops.user_issue_steps, read by sources/issueLine.ts): the page keeps
 * no record of each pill. The open bar ends in the state the card's pill says now (pageIssues.ts issueWay).
 *
 * IL_LOGIC is pure, and apps/admin/test/issueLine.test.ts runs it with new Function. IL_SCRIPT draws: plain
 * JavaScript inside page.ts's script; every element's place and size is set from the script (the page allows no
 * style attribute), and every word shown is escaped or set as text.
 */

/** The look, inside page.ts's style element. Every class starts with il-, so no other file's rule reaches it. */
export const IL_CSS = String.raw`
.il-top { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; margin: 12px 0; }
.il-top .itabs { margin: 0; }
.il-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--card); }
.il-seg button { border: 0; border-right: 1px solid var(--line); border-radius: 0; background: none; min-height: 40px; padding: 0 14px; font-weight: 600; font-size: 14px; color: var(--ink); }
.il-seg button:last-child { border-right: 0; }
.il-seg button[aria-pressed="true"] { background: var(--ink); color: var(--card); }
.il-box { --il-nofix: #A9ABB1; --il-claude: #5A43D4; --il-proves: #A48BF0; --il-proves2: #CDBFF6; --il-you: #E8A317; --il-merging: #6E8FE8; --il-merging2: #B3C6F4; --il-merged: #1D5FD6;
  --il-zebra: rgb(0 0 0 / .018); --il-grid: #EFEDE7; }
@media (prefers-color-scheme: dark) { .il-box { --il-nofix: #6E7077; --il-claude: #8C74F0; --il-proves: #6E58C9; --il-proves2: #4B3E8A; --il-you: #C98B0E; --il-merging: #4D6FC9; --il-merging2: #33497F; --il-merged: #3987E5;
  --il-zebra: rgb(255 255 255 / .025); --il-grid: #2A2A28; } }
.il-find { display: flex; align-items: center; gap: 6px; margin: 0 0 10px; min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--muted); max-width: 520px; }
.il-find input { width: auto; border: 0; background: transparent; font: inherit; font-size: 14px; color: var(--ink); min-width: 0; flex: 1; outline: none; min-height: 38px; padding: 0; margin: 0; }
.il-find:focus-within { border-color: var(--primary); }
.il-find svg { width: 15px; height: 15px; flex: none; }
.il-findn { font-size: 13px; white-space: nowrap; }
@media (pointer: coarse) { .il-find { min-height: 48px; } .il-find input { min-height: 46px; } }
.il-claims { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin: 0 0 10px; }
.il-claims[hidden] { display: none; }
.il-claims .itabs { margin: 0; }
@media (pointer: coarse) { .il-claims .itabs button { min-height: 48px; } }
.il-zoom { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 4px 0 8px; }
.il-sq { min-height: 40px; min-width: 44px; font-size: 18px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink); }
.il-zlab { color: var(--ink2); font-size: 14px; }
.il-push { margin-left: auto; }
.il-mini { display: block; width: 100%; height: 50px; background: var(--soft); border-radius: 10px; cursor: pointer; }
.il-miniax { position: relative; height: 20px; font-size: 12px; color: var(--muted); }
.il-miniax span { position: absolute; top: 2px; transform: translateX(-50%); white-space: nowrap; }
.il-view { position: relative; margin-top: 6px; overflow: auto; max-height: min(640px, 72vh); border: 1px solid var(--line); border-radius: 12px; background: var(--card); overscroll-behavior-x: contain; }
.il-can { position: relative; }
.il-axis { position: sticky; top: 0; z-index: 3; height: 30px; background: var(--card); border-bottom: 1px solid var(--line); }
.il-tick { position: absolute; top: 7px; padding-left: 5px; font-size: 12px; color: var(--muted); white-space: nowrap; }
.il-tick.il-day { color: var(--ink2); font-weight: 600; }
.il-grid { position: absolute; width: 1px; background: var(--il-grid); }
.il-grid.il-gday { background: var(--line); }
.il-zebra { position: absolute; left: 0; right: 0; background: var(--il-zebra); }
.il-nowl { position: absolute; width: 0; border-left: 2px dashed var(--ink2); z-index: 2; }
.il-nowt { position: absolute; top: 5px; transform: translateX(-50%); z-index: 4; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; background: var(--ink); color: var(--card); }
.il-bar { position: absolute; display: block; padding: 0; margin: 0; border: 0; background: none; text-align: start; cursor: pointer; color: inherit; font: inherit; min-height: 0; }
.il-bar:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 6px; }
.il-lab { position: absolute; left: 0; top: 4px; font-size: 12px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink2); pointer-events: none; }
.il-lab b { font-weight: 600; color: var(--ink); margin-right: 5px; }
/* Inline, so a long state is cut with … where the name has little room, and never left out whole. */
.il-now { margin-right: 6px; padding: 1px 6px; border-radius: 7px; font-size: 11px; line-height: 15px; font-weight: 700; color: #fff; }
.il-now.il-n-nofix { background: var(--il-nofix); color: #1d1f24; } .il-now.il-n-claude { background: var(--il-claude); } .il-now.il-n-proves { background: var(--il-proves); color: #1d1f24; }
.il-now.il-n-you { background: var(--il-you); color: #1d1f24; } .il-now.il-n-merging { background: var(--il-merging); color: #1d1f24; } .il-now.il-n-merged { background: var(--il-merged); }
.il-now.il-n-closed { background: var(--green); } .il-now.il-n-canceled { background: var(--grey); }
@media (prefers-color-scheme: dark) { .il-now.il-n-nofix, .il-now.il-n-merging, .il-now.il-n-proves { color: #fff; } }
.il-track { position: absolute; left: 0; right: 0; top: 22px; height: 12px; }
.il-s { position: absolute; top: 0; height: 12px; overflow: hidden; font-size: 10.5px; line-height: 12px; font-weight: 700; white-space: nowrap; padding-left: 5px; color: #fff; }
.il-s.il-first { border-radius: 6px 0 0 6px; } .il-s.il-last { border-radius: 0 6px 6px 0; } .il-s.il-first.il-last { border-radius: 6px; }
.il-nofix { background: var(--il-nofix); color: #1d1f24; } .il-claude { background: var(--il-claude); }
.il-proves { background: repeating-linear-gradient(135deg, var(--il-proves) 0 4px, var(--il-proves2) 4px 7px); color: #1d1f24; }
.il-you { background: var(--il-you); color: #1d1f24; }
.il-merging { background: repeating-linear-gradient(135deg, var(--il-merging) 0 4px, var(--il-merging2) 4px 7px); color: #1d1f24; } .il-merged { background: var(--il-merged); }
@media (prefers-color-scheme: dark) { .il-s.il-proves, .il-s.il-merging { color: #fff; } }
.il-s.il-closed, .il-s.il-canceled { top: 5px; height: 2px; padding: 0; background: repeating-linear-gradient(90deg, var(--green) 0 4px, transparent 4px 8px); }
.il-end { position: absolute; top: -2px; width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 800; color: #fff; }
.il-end.il-closed { background: var(--green); } .il-end.il-canceled { background: var(--grey); }
.il-go { position: absolute; top: -1px; width: 0; height: 0; border: 7px solid transparent; border-left: 8px solid var(--ink2); }
.il-go.il-n-nofix { border-left-color: var(--il-nofix); } .il-go.il-n-claude { border-left-color: var(--il-claude); } .il-go.il-n-proves { border-left-color: var(--il-proves); }
.il-go.il-n-you { border-left-color: var(--il-you); } .il-go.il-n-merging { border-left-color: var(--il-merging); } .il-go.il-n-merged { border-left-color: var(--il-merged); }
.il-view.il-dim .il-bar { opacity: .25; } .il-view.il-dim .il-bar.il-on { opacity: 1; }
.il-bar.il-on .il-track { outline: 2px solid var(--ink); outline-offset: 3px; border-radius: 7px; }
.il-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 12px 0 0; font-size: 13.5px; color: var(--ink2); align-items: center; }
.il-legend > span { display: inline-flex; align-items: center; gap: 7px; }
.il-legend i { display: inline-block; width: 26px; height: 10px; border-radius: 3px; }
.il-legend i.il-closed { height: 2px; background: repeating-linear-gradient(90deg, var(--green) 0 4px, transparent 4px 8px); border-radius: 0; }
.il-legend .il-end { position: static; }
.il-say { color: var(--muted); font-size: 13.5px; margin: 8px 0 0; }
#il-dlg { width: min(1040px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 0; border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 20px 60px rgb(0 0 0 / .3); }
#il-dlg::backdrop { background: rgb(15 15 20 / .5); }
.il-dlgin { padding: 14px 18px 18px; }
.il-dlgtop { display: flex; justify-content: flex-end; position: sticky; top: 0; z-index: 2; margin-bottom: 10px; }
.il-dlgtop button { min-height: 44px; min-width: 44px; font-size: 22px; line-height: 1; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); }
#il-dlg .icard { margin: 0; }
`;

/** The pure parts: the states over time, the rows and the words. Tested in apps/admin/test/issueLine.test.ts. */
export const IL_LOGIC = String.raw`
const IL_H = 3600000;
/** Each state's words: the card's pill for the same state (pageIssues.ts issueWay), and the legend's order. */
const IL_SAID = { nofix: 'No fix yet', claude: 'Claude acts next', proves: 'Claude proves the cause', you: 'Waits on you',
  merging: 'Merges when checks pass', merged: 'Merged', closed: 'Closed', canceled: 'Canceled' };
/** Steps at one time in the order they happened: a merge, then Linear's state, then the close. */
const IL_ORDER = { merged: 1, state: 2, closed: 3 };
/** The state after one step; next is the step after it, when there is one. */
function ilAfter(cur, s, next) {
  const k = s.k;
  if (k === 'filed' || k === 'known') return cur || 'nofix';
  if (k === 'handed' || k === 'taken' || k === 'reopened') return 'claude';
  if (k === 'plan') return 'proves';
  if (k === 'fix') {
    if (s.dec === 'merge') return 'merging';
    if (s.dec === 'waits') return 'you';
    // A try that ended with nothing proven goes on with its plan, which the next step names; else a person decides.
    if (!s.ver || s.ver === 'unconfirmed') return next && next.k === 'plan' ? 'proves' : 'nofix';
    return 'you';
  }
  if (k === 'merged') return 'merged';
  if (k === 'state') {
    if (/^(deploying|verifying)$/i.test(String(s.st || ''))) return 'merged';
    if (/^(live|done)$/i.test(String(s.st || ''))) return 'closed';
    if (/^(cancell?ed|duplicate)$/i.test(String(s.st || ''))) return 'canceled';
    return cur || 'nofix';
  }
  if (k === 'closed') return cur === 'canceled' || /^(cancell?ed|duplicate)$/i.test(String(s.st || '')) ? 'canceled' : 'closed';
  return cur || 'nofix';
}
/**
 * The steps with each later record about a pull request that merged before it as what it is: no merge to wait for
 * (LAN-423, 2026-12-31: "Merges when checks pass" for 14 days, after pull request 1186 merged).
 */
function ilOver(list) {
  const merged = new Set();
  return list.map((s) => {
    if (s.k === 'merged' && s.pr) merged.add(s.pr);
    return s.k === 'fix' && s.pr && merged.has(s.pr) ? { ...s, dec: 'none', ver: s.ver || 'review' } : s;
  });
}
/** The state the card's pill says now (pageIssues.ts issueWay), or null when the pill says only that the issue is open. */
function ilWayState(way) {
  if (!way) return null;
  if (way.tab === 'closed') return /^(cancell?ed|duplicate)$/i.test(String(way.pill || '')) ? 'canceled' : 'closed';
  return { 'Waits on you': 'you', 'No fix yet': 'nofix', 'Claude proves the cause': 'proves', 'Claude acts next': 'claude',
    'Claude looks again': 'claude', 'Merges when checks pass': 'merging', 'Merges by itself': 'merging', 'Merged': 'merged', 'Merged by Claude': 'merged' }[way.pill] || null;
}
/**
 * One issue's bar: its parts [{ s, e, st }] (times in ms), when it starts, when it ends (null while open) and how
 * (closed or canceled). steps: the issue's steps from sources/issueLine.ts; r: its row on the User issues page
 * (firstAt, closedAt, state); way: where the card says it is now; notes: the instructions sent from its card
 * (pageSends.ts notesWithSends), so that the bar changes where the card changed: at the instruction, and at the start
 * of the merge or the merge itself (way.pr, sources/fixes.ts), which no step holds yet.
 */
function ilLife(steps, r, way, now, notes) {
  const list = ilOver((steps || []).map((s) => ({ ...s, t: Date.parse(s.at) })).filter((s) => Number.isFinite(s.t))
    .sort((a, b) => a.t - b.t || (IL_ORDER[a.k] || 0) - (IL_ORDER[b.k] || 0)));
  const segs = [];
  let cur = null, at = null;
  const first = Date.parse((r && r.firstAt) || '');
  if (!list.length || (Number.isFinite(first) && first < list[0].t - 60000)) { cur = 'nofix'; at = Number.isFinite(first) ? first : (list.length ? list[0].t : now); }
  list.forEach((s, i) => {
    const next = list[i + 1];
    const st = ilAfter(cur, s, next && next.t - s.t < 600000 ? next : null);
    if (cur === null) { cur = st; at = s.t; return; }
    if (st !== cur) { if (s.t > at) segs.push({ s: at, e: s.t, st: cur }); cur = st; at = s.t; }
  });
  const ended = (x) => x === 'closed' || x === 'canceled';
  const wayNow = ilWayState(way);
  // Closed in Linear with no close among the steps (an issue from before the steps were kept): it ends there.
  const closedAt = Date.parse((r && r.closedAt) || '');
  if (!ended(cur) && (ended(wayNow) || Number.isFinite(closedAt))) {
    const t = Math.max(Number.isFinite(closedAt) ? closedAt : at, at + 60000);
    segs.push({ s: at, e: t, st: cur });
    cur = wayNow === 'canceled' || /^(cancell?ed|duplicate)$/i.test(String((r && r.state) || '')) ? 'canceled' : 'closed'; at = t;
  }
  // Open again in Linear while the steps say closed: the card is right, and the bar goes on in its state.
  if (ended(cur) && wayNow && !ended(wayNow)) { segs.push({ s: at, e: Math.max(at, now), st: 'closed' }); cur = wayNow; at = Math.max(at, now); }
  if (!ended(cur)) {
    // The card says Claude acts next since an instruction it has not answered: the bar keeps its state up to it.
    const asked = (notes || []).filter((n) => n && (n.state === 'waiting' || n.state === 'working')).map((n) => Date.parse(n.at)).filter((t) => Number.isFinite(t) && t > at);
    if (wayNow === 'claude' && cur !== 'claude' && asked.length) { const t = Math.min(...asked, now); segs.push({ s: at, e: t, st: cur }); at = t; }
    const pr = (way && way.pr) || {}, turned = Date.parse((wayNow === 'merging' ? pr.mergeStartedAt : wayNow === 'merged' ? pr.mergedAt : '') || '');
    if (wayNow !== cur && turned > at && turned <= now) { segs.push({ s: at, e: turned, st: cur }); at = turned; }
    segs.push({ s: at, e: Math.max(now, at), st: wayNow || cur });
  }
  // Parts that touch in the same state are one part.
  const out = [];
  for (const g of segs) {
    if (g.e < g.s) continue;
    const last = out[out.length - 1];
    if (last && last.st === g.st && last.e === g.s) last.e = g.e; else out.push({ ...g });
  }
  return { segs: out, start: out.length ? out[0].s : at, end: ended(cur) ? at : null, endAs: ended(cur) ? cur : null, now: ended(cur) ? cur : (wayNow || cur) };
}
/**
 * The rows: the issues by start, each in the first row whose last issue closed at least gap before it starts;
 * an open issue keeps its row. Returns the count of rows; each item gets .row.
 */
function ilPack(items, gap) {
  const ends = [];
  for (const x of [...items].sort((a, b) => a.start - b.start || String(a.id).localeCompare(String(b.id)))) {
    let r = ends.findIndex((e) => e !== null && e + gap <= x.start);
    if (r < 0) { r = ends.length; ends.push(null); }
    x.row = r; ends[r] = x.end;
  }
  return ends.length;
}
/**
 * Whether an issue has every word typed in the find box, in any case: its LAN number, title and card text, as one
 * text. "LAN-378", "378" and "lan 378" all find LAN-378. No word finds every issue.
 */
function ilFound(typed, text) {
  const words = String(typed || '').toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean);
  const hay = String(text || '').toLowerCase();
  return words.every((w) => hay.includes(w));
}
/**
 * Who claimed an issue, as a choice of the Claimed by row: 'you', 'who:' and the developer's display name, or 'none'.
 * claims: pageMine.ts MINE.claims, by issue.
 */
function ilClaimOf(issue, claims) {
  const c = claims && Object.hasOwn(claims, issue) ? claims[issue] : null;
  return !c ? 'none' : c.mine ? 'you' : 'who:' + c.who;
}
/**
 * The choices of the Claimed by row, [key, words]: All, You, each other developer with a claim by name, and No one.
 * The one chosen stays when that developer released the last claim, so the row still says what the timeline shows.
 */
function ilClaimChoices(claims, chosen) {
  const others = new Set(Object.keys(claims || {}).map((issue) => ilClaimOf(issue, claims)).filter((k) => k.startsWith('who:')));
  if (String(chosen || '').startsWith('who:')) others.add(chosen);
  return [['', 'All'], ['you', 'You'], ...[...others].sort((a, b) => a.localeCompare(b)).map((k) => [k, k.slice(4)]), ['none', 'No one']];
}
/** A state's words on an open bar: a merge that waits for its time, not for its checks, says so, as the card's pill (pageIssues.ts issueWay). */
const ilStateSaid = (st, next) => (st === 'merging' && next && next.later ? 'Merges by itself' : IL_SAID[st] || '');
/** An issue's state now, for its pill, and the action when a person must act (a failed check of a fix that merges alone, too). next: pageFace.ts issueNext, or null. */
function ilNowSaid(st, next) {
  return ilStateSaid(st, next) + (next && next.short ? ': ' + next.short : '');
}
/** The note on an open bar's last part and on its name: the state and since when, then what to do, as the card says it. */
function ilTip(st, since, next, gone) {
  return (ilStateSaid(st, next) || st) + ' since ' + since + '.' + (next && next.todo ? '\nWhat to do: ' + next.todo : '') + (gone ? '\nThe dashboard does not show this problem now, but no fix is live yet.' : '');
}
/** What the line under the timeline says when issues show: how many wait on the admin, and where to act. */
function ilSaid(waiting) {
  return (waiting ? (waiting === 1 ? '1 issue here waits on you: its gold label says what to do. ' : waiting + ' issues here wait on you: each gold label says what to do. ') : 'No issue here waits on you. ') + 'Tap an issue to open its card.';
}
/** What the line under the timeline says when no issue shows. */
function ilNoneSaid(find, chosen) {
  const by = !chosen ? '' : chosen === 'none' ? 'that no one claimed' : 'that ' + (chosen === 'you' ? 'you' : chosen.slice(4)) + ' claimed';
  if (find) return by ? 'No issue ' + by + ' has these words.' : 'No issue on any tab has these words.';
  return by ? 'This tab has no issue ' + by + '.' : '';
}
/** How much time shows, in words, as on the Releases page. */
function ilSpanSaid(hours) {
  if (hours >= 36) return 'About ' + Math.round(hours / 24) + ' days on screen';
  return 'About ' + Math.max(1, Math.round(hours)) + ' hours on screen';
}
`;

/** Uses page.ts's $, esc, api, redraw, drawBody, groupOf, drawnHtml; pageIssues.ts foldSet, issueTab and onTab; pageMine.ts mineClaims. */
export const IL_SCRIPT = String.raw`
// ---- the User issues page's timeline (pageIssueLine.ts) ----
/**
 * Cards or Timeline, kept in this browser; the Timeline first. A new name for the kept choice, so a Cards chosen
 * while the cards were the first view does not hide the timeline.
 */
let ilMode = (() => { try { return localStorage.getItem('lq-issue-view2') === 'cards' ? 'cards' : 'line'; } catch { return 'line'; } })();
/** Every step of each issue (sources/issueLine.ts), when it was read, and the issues the page drew last. */
let ILD = null, ilReadAt = 0, ilBusy = false, ilFail = '', ilIssues = [], ilNotes = {};
// The tab the page shows: issueTab is null until a tap, and the page then opens on issueTabs' first tab with issues.
let ilTab = 'all';
/** The link that opened a card over the timeline (pageCards.ts markedAt): it opens once. */
let ilMarked = 0;
/** Hours on screen (null: all; the last week first), the time at the screen's middle (null: the newest), the issue whose card is open. */
let ilHours = 168, ilMid = null, ilSel = '';
/** The words in the find box over the timeline: while it holds a word, the timeline shows the issues that have them, on every tab. */
let ilFind = '';
/** The choice of the Claimed by row (ilClaimChoices): '' shows every issue. */
let ilClaim = '';
let ilT0 = 0, ilT1 = 0, ilPx = 1, ilNow = Date.now();
/** The items and rows of the last drawing, for the strip while the line scrolls. */
let ilLast = { items: [], rows: 0 };
const IL_ROW = 40, IL_AX = 30, IL_PRESETS = [['all', 'All'], ['336', '2 weeks'], ['168', '1 week'], ['72', '3 days'], ['24', '1 day']];

/** The switch beside the tabs. */
const ilSwitch = () => '<div class="il-seg" role="group" aria-label="Show issues as">' +
  [['cards', 'Cards'], ['line', 'Timeline']].map((x) => '<button type="button" data-ilview="' + x[0] + '" aria-pressed="' + (ilMode === x[0]) + '">' + x[1] + '</button>').join('') + '</div>';
/** The timeline's frame; ilDraw fills it after each drawing of the page. */
function ilFrame() {
  if (ilMode !== 'line') return '';
  const legend = ['nofix', 'claude', 'proves', 'you', 'merging', 'merged'].map((k) => '<span><i class="il-' + k + '"></i>' + esc(IL_SAID[k]) + '</span>').join('') +
    '<span><span class="il-end il-closed">✓</span>Closed: the row is free again</span><span><span class="il-end il-canceled">×</span>Canceled</span>' +
    '<span><i class="il-closed"></i>Closed, then open again</span>';
  return '<div class="il-box" id="il-box"><label class="il-find"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg>' +
    '<input id="il-find" type="search" autocomplete="off" placeholder="Find an issue: LAN-378, a title or a word" aria-label="Find an issue" value="' + esc(ilFind) + '"><span class="il-findn" id="il-findn" aria-live="polite"></span></label>' +
    '<div class="il-claims" id="il-claims" hidden><span class="il-zlab">Claimed by</span><div class="itabs" role="group" aria-label="Issues by who claimed them"></div></div>' +
    '<div class="il-zoom"><div class="il-seg" role="group" aria-label="Time on screen">' +
    IL_PRESETS.map((p) => '<button type="button" data-ilh="' + p[0] + '">' + p[1] + '</button>').join('') + '</div>' +
    '<button type="button" class="il-sq" data-ilzoom="out" aria-label="Show more time">−</button><button type="button" class="il-sq" data-ilzoom="in" aria-label="Show less time">+</button>' +
    '<span class="il-zlab" id="il-zlab"></span><span class="il-push"></span><div class="il-seg"><button type="button" data-ilzoom="newest">Newest</button></div></div>' +
    '<canvas class="il-mini" id="il-mini" aria-label="All the time on the line: tap to go there"></canvas><div class="il-miniax" id="il-miniax"></div>' +
    '<div class="il-view" id="il-view"><div class="il-can" id="il-can"></div></div>' +
    '<div class="il-legend">' + legend + '</div><p class="il-say" id="il-say">Tap an issue to open its card.</p></div>';
}
/** After the User issues page is drawn (page.ts drawBody): the timeline, and the open card. */
function ilAfterDraw() {
  if (!$('il-box')) { ilCardAgain(); return; }
  if (!ILD || Date.now() - ilReadAt > 300000) ilLoad(false);
  ilDraw();
  ilCardAgain();
}
/** With the page's load, and when the timeline opens: every step, only while the timeline shows. */
async function ilLoad(fresh) {
  if (ilMode !== 'line' || !$('il-box')) { if (fresh) ilReadAt = 0; return; }
  if (ilBusy) return;
  ilBusy = true;
  try {
    const s = await api('/ops/api/issueline' + (fresh ? '?fresh=1' : ''));
    if (s && s.state === 'ok' && s.data) { ILD = s.data; ilReadAt = Date.now(); ilFail = ''; }
    else ilFail = s && s.state === 'off' ? s.setup : (s && s.error) || 'No answer.';
  } catch (err) {
    if (err.message !== 'Signed out' && err.message !== 'Not an admin') ilFail = err.message;
  } finally { ilBusy = false; }
  ilDraw();
}
/** An element with a class and, optionally, its text. */
function ilEl(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
const ilPlace = (e, left, top, width, height) => { e.style.left = left + 'px'; if (top !== null) e.style.top = top + 'px'; if (width !== null) e.style.width = width + 'px'; if (height !== null) e.style.height = height + 'px'; return e; };
const ilX = (t) => (t - ilT0) / IL_H * ilPx;
/** The issues on the open tab, or on every tab the ones the find box finds; the Claimed by row then chooses among them. */
function ilListed() {
  // The find box looks in each card's words too: the card list under the timeline holds every card, hidden.
  const find = ilFind.trim(), cards = find ? new Map([...document.querySelectorAll('.icard[data-card]')].map((c) => [c.dataset.card, c.textContent])) : null;
  return ilIssues.filter((x) => x.r.issue && (find ? ilFound(find, x.r.issue + ' ' + (x.r.title || '') + ' ' + (cards.get(x.r.issue) || '')) : onTab(x.way, issueTab || ilTab)));
}
/** The issues the timeline shows, with their bars. */
function ilItems(listed) {
  ilNow = Date.now();
  const items = [], claims = mineClaims();
  for (const x of listed) {
    if (ilClaim && claims && ilClaimOf(x.r.issue, claims) !== ilClaim) continue;
    const life = ilLife(ILD && ILD.steps ? ILD.steps[x.r.issue] : null, x.r, x.way, ilNow, ilNotes[x.r.issue]);
    if (!life.segs.length) continue;
    items.push({ id: x.r.issue, title: x.r.title || x.r.issue, gone: !!x.r.gone, ...life });
  }
  return items;
}
/** The Claimed by row, once the claims are read: each choice with its count. The buttons stay while the choices do, so a tap keeps the focus. */
function ilClaimRow(listed) {
  const row = $('il-claims'), claims = mineClaims();
  if (!row) return;
  row.hidden = !claims;
  if (!claims) return;
  const box = row.querySelector('.itabs'), choices = ilClaimChoices(claims, ilClaim);
  if (JSON.stringify([...box.children].map((b) => b.dataset.ilclaim)) !== JSON.stringify(choices.map((c) => c[0]))) {
    box.textContent = '';
    for (const [key, words] of choices) {
      const b = ilEl('button', '', words);
      b.type = 'button'; b.dataset.ilclaim = key;
      b.appendChild(ilEl('span', 'count'));
      box.appendChild(b);
    }
  }
  for (const b of box.children) {
    const key = b.dataset.ilclaim;
    b.setAttribute('aria-pressed', String(key === ilClaim));
    b.querySelector('.count').textContent = String(listed.filter((x) => !key || ilClaimOf(x.r.issue, claims) === key).length);
  }
}
function ilDraw() {
  const view = $('il-view'), can = $('il-can');
  if (!view || !can) return;
  const listed = ilListed();
  ilClaimRow(listed);
  if (!ILD) { $('il-say').textContent = ilFail ? 'Could not read the issues\' steps: ' + ilFail : 'Reading every step of each issue…'; return; }
  const items = ilItems(listed);
  const find = ilFind.trim();
  $('il-say').textContent = ilFail ? 'The last read failed: ' + ilFail : !items.length && ilNoneSaid(find, ilClaim) ? ilNoneSaid(find, ilClaim) : ilSaid(items.filter((x) => x.now === 'you').length);
  const found = $('il-findn');
  if (found) found.textContent = find ? (items.length === 1 ? '1 issue' : items.length + ' issues') + ', all tabs' : '';
  const rows = ilPack(items, 8 * IL_H);
  ilLast = { items, rows };
  const starts = items.map((x) => x.start);
  ilT0 = (starts.length ? Math.min(...starts) : ilNow - 30 * 24 * IL_H) - 12 * IL_H; ilT1 = ilNow + 18 * IL_H;
  const w = view.clientWidth || 800, all = (ilT1 - ilT0) / IL_H;
  ilPx = w / Math.min(all, ilHours || all);
  const width = Math.max(w, all * ilPx), height = IL_AX + Math.max(rows, 4) * IL_ROW + 8;
  can.textContent = '';
  ilPlace(can, 0, null, width, height);
  // The ticks: days, and hours when they fit.
  const axis = ilEl('div', 'il-axis');
  const day = new Date(ilT0); day.setHours(0, 0, 0, 0);
  const step = ilPx * 3 >= 60 ? 3 : ilPx * 12 >= 60 ? 12 : 24;
  const every = ilPx * 24 >= 70 ? 1 : ilPx * 24 * 2 >= 70 ? 2 : 7;
  let n = 0;
  for (let t = day.getTime(); t < ilT1; t += step * IL_H) {
    const d = new Date(t), mid = d.getHours() === 0;
    if (mid) n++;
    if (t < ilT0) continue;
    // A date under the Now label is left out, so the two never overlap.
    if ((mid ? (n % every === 0) : true) && Math.abs(ilX(t) - ilX(ilNow)) > 70) axis.appendChild(ilPlace(ilEl('span', 'il-tick' + (mid ? ' il-day' : ''), mid ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleTimeString([], { hour: 'numeric' })), ilX(t), null, null, null));
    if (mid || step < 24) can.appendChild(ilPlace(ilEl('div', 'il-grid' + (mid ? ' il-gday' : '')), ilX(t), IL_AX, null, height - IL_AX));
  }
  axis.appendChild(ilPlace(ilEl('span', 'il-nowt', 'Now'), ilX(ilNow), null, null, null));
  can.appendChild(axis);
  for (let i = 1; i < Math.max(rows, 4); i += 2) can.appendChild(ilPlace(ilEl('div', 'il-zebra'), 0, IL_AX + i * IL_ROW, null, IL_ROW));
  can.appendChild(ilPlace(ilEl('div', 'il-nowl'), ilX(ilNow), IL_AX, null, height - IL_AX));
  // The bars, each a button that opens the issue's card.
  const byRow = new Map();
  for (const x of items) { const l = byRow.get(x.row) || []; l.push(x); byRow.set(x.row, l); }
  const ilWhen = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  for (const x of items) {
    // What the issue's card says to do (pageTrack.ts TRACKS, kept as the card is drawn).
    const kept = TRACKS.get(x.id), next = x.end === null && kept ? kept.next : null, now = ilNowSaid(x.now, next), last = x.segs[x.segs.length - 1];
    const tip = x.end === null ? ilTip(x.now, ilWhen(last.s) + ' (' + howLong(new Date(last.s).toISOString(), last.e) + ')', next, x.gone) : '';
    const L = ilX(x.start), R = ilX(x.end === null ? ilNow : x.end), bw = Math.max(R - L, 6);
    const nextStart = Math.min(...(byRow.get(x.row) || []).filter((y) => y.start > x.start).map((y) => y.start), Infinity);
    const room = Math.min(ilX(nextStart) - L - 10, bw + 220, width - L - 4);
    const b = ilPlace(ilEl('button', 'il-bar' + (x.id === ilSel ? ' il-on' : '')), L, IL_AX + x.row * IL_ROW + 2, Math.max(bw, Math.min(room, 160)), IL_ROW - 4);
    b.type = 'button'; b.dataset.ilbar = x.id;
    b.setAttribute('aria-label', x.id + ': ' + x.title + '. ' + now + (next && next.todo ? '. What to do: ' + next.todo : ''));
    if (tip) b.title = tip;
    const lab = ilPlace(ilEl('span', 'il-lab'), 0, null, Math.max(room, 0), null);
    lab.appendChild(ilEl('b', '', x.id));
    // The state the card's pill says now, before the title: it shows at any zoom, also when the newest part is thin.
    if (now) lab.appendChild(ilEl('span', 'il-now il-n-' + x.now, now));
    lab.appendChild(document.createTextNode(x.title));
    b.appendChild(lab);
    x.lab = lab; x.L = L; x.room = room;
    const track = ilPlace(ilEl('span', 'il-track'), 0, null, bw, null);
    x.segs.forEach((g, i) => {
      const sw = Math.max(ilX(g.e) - ilX(g.s), 2);
      const s = ilPlace(ilEl('span', 'il-s il-' + g.st + (i === 0 ? ' il-first' : '') + (i === x.segs.length - 1 && x.end === null ? ' il-last' : '')), ilX(g.s) - L, null, sw, null);
      s.title = g === last && tip ? tip : (IL_SAID[g.st] || g.st) + ' from ' + ilWhen(g.s) +
        (g.st === 'closed' || g.st === 'canceled' ? '' : ', for ' + howLong(new Date(g.s).toISOString(), g.e));
      if (sw > 120 && g.st !== 'closed' && g.st !== 'canceled') s.textContent = IL_SAID[g.st] || '';
      track.appendChild(s);
    });
    if (x.end !== null) track.appendChild(ilPlace(ilEl('span', 'il-end il-' + x.endAs, x.endAs === 'closed' ? '✓' : '×'), bw - 8, null, null, null));
    else track.appendChild(ilPlace(ilEl('span', 'il-go il-n-' + x.now), bw + 2, null, null, null));
    b.appendChild(track);
    can.appendChild(b);
  }
  view.classList.toggle('il-dim', !!ilSel);
  for (const p of document.querySelectorAll('[data-ilh]')) p.setAttribute('aria-pressed', String(p.dataset.ilh === (ilHours ? String(ilHours) : 'all')));
  // Back to the same time at the middle, or the newest at the right.
  view.scrollLeft = ilMid === null || !ilHours ? (ilHours ? width : 0) : ilX(ilMid) - w / 2;
  ilMini(items, rows);
  ilStick();
}
/** Each bar's name stays at the left of the screen while its bar goes on there, and shows only where it fits. */
function ilStick() {
  const view = $('il-view');
  if (!view) return;
  const left = view.scrollLeft + 6;
  for (const x of ilLast.items) {
    if (!x.lab) continue;
    const shift = Math.max(0, Math.min(left - x.L, x.room - 160));
    const fits = x.room - shift;
    x.lab.style.left = shift + 'px';
    x.lab.style.width = Math.max(fits, 0) + 'px';
    x.lab.hidden = fits < 56;
  }
}
/** The strip of all the time over the line: every bar, and the part on screen. */
function ilMini(items, rows) {
  const c = $('il-mini'), view = $('il-view');
  if (!c || !view) return;
  const w = c.clientWidth || 600, h = c.clientHeight || 50, dpr = window.devicePixelRatio || 1;
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);
  const css = getComputedStyle($('il-box'));
  const MX = (t) => (t - ilT0) / (ilT1 - ilT0) * w;
  const rh = Math.max(1, Math.min(3, (h - 6) / Math.max(rows, 1)));
  for (const x of items || []) for (const s of x.segs) {
    if (s.st === 'closed' || s.st === 'canceled') continue;
    g.fillStyle = css.getPropertyValue('--il-' + s.st).trim() || '#999';
    g.fillRect(MX(s.s), 3 + x.row * rh, Math.max(MX(s.e) - MX(s.s), 1), Math.max(rh - .5, 1));
  }
  const a = ilT0 + view.scrollLeft / ilPx * IL_H, b = a + view.clientWidth / ilPx * IL_H;
  g.strokeStyle = css.getPropertyValue('--primary').trim() || '#5A43D4'; g.lineWidth = 2;
  g.fillStyle = 'rgba(90, 67, 212, .1)';
  g.beginPath(); g.roundRect(MX(a) + 1, 1, Math.max(MX(b) - MX(a) - 2, 6), h - 2, 7); g.fill(); g.stroke();
  const ax = $('il-miniax');
  if (ax) {
    ax.textContent = '';
    const d = new Date(ilT0); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
    for (let t = d.getTime(); t < ilT1; t += 7 * 24 * IL_H) ax.appendChild(ilPlace(ilEl('span', '', new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })), MX(t), null, null, null));
  }
  $('il-zlab').textContent = ilSpanSaid(view.clientWidth / ilPx);
}
/** Zoom about the screen's middle. */
function ilZoom(hours) {
  const view = $('il-view');
  if (!view) return;
  // From All, the newest time comes to the right, as on the Releases page; else the time at the middle stays.
  ilMid = ilHours ? ilT0 + (view.scrollLeft + view.clientWidth / 2) / ilPx * IL_H : null;
  const all = (ilT1 - ilT0) / IL_H;
  ilHours = hours === null || hours >= all ? null : Math.max(6, hours);
  ilDraw();
}
// ---- the card over the timeline ----
/** The window for an issue's card: made once; a tap outside the card, or Escape, closes it. */
function ilDialog() {
  let d = $('il-dlg');
  if (d) return d;
  d = document.createElement('dialog'); d.id = 'il-dlg';
  d.setAttribute('aria-label', 'The issue\'s card');
  d.innerHTML = '<div class="il-dlgin"><div class="il-dlgtop"><button type="button" data-ilclose aria-label="Close the card">×</button></div><div id="il-dlgcard"></div></div>';
  document.body.appendChild(d);
  d.addEventListener('click', (e) => { if (e.target === d || (e.target.closest && e.target.closest('[data-ilclose]'))) d.close(); });
  d.addEventListener('close', () => {
    ilSel = '';
    // The card goes back to its list: the User issues page is drawn again, with it.
    $('il-dlgcard').textContent = '';
    const g = groupOf('userissues'), el = g && $('body-' + g.id);
    if (el) { drawnHtml.delete(el); drawBody(g); }
  });
  return d;
}
/** Opens an issue's own card, as the card list holds it, over the timeline. */
function ilOpen(id) {
  const card = [...document.querySelectorAll('.icards .icard[data-card]')].find((c) => c.dataset.card === id);
  if (!card) return;
  ilSel = id;
  const d = ilDialog(), box = $('il-dlgcard');
  box.textContent = '';
  card.hidden = false;
  box.appendChild(card);
  foldSet(card, true);
  for (const b of document.querySelectorAll('[data-ilbar]')) b.classList.toggle('il-on', b.dataset.ilbar === id);
  const view = $('il-view'); if (view) view.classList.add('il-dim');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
/**
 * The page was drawn again while a card is open: the new card takes the old one's place in the window, with the
 * words the admin typed in it, the place of the cursor, and each part they opened or scrolled (pageHold.ts keepOf).
 */
function ilCardAgain() {
  const d = $('il-dlg');
  if (!d || !d.open || !ilSel) return;
  const fresh = [...document.querySelectorAll('.icards .icard[data-card]')].find((c) => c.dataset.card === ilSel);
  const box = $('il-dlgcard'), old = box && box.querySelector('.icard');
  if (!fresh || !old || fresh === old) return;
  const typed = new Map([...old.querySelectorAll('textarea[id]')].map((t) => [t.id, t.value]));
  const focus = document.activeElement && old.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
  const sel = focus && typeof focus.selectionStart === 'number' ? [focus.selectionStart, focus.selectionEnd] : null;
  const top = d.scrollTop, kept = keepOf(old);
  old.remove();
  fresh.hidden = false;
  box.appendChild(fresh);
  foldSet(fresh, true);
  keepBack(fresh, kept);
  for (const t of fresh.querySelectorAll('textarea[id]')) if (typed.has(t.id) && !t.value) t.value = typed.get(t.id);
  if (focus) { const f = document.getElementById(focus.id); if (f) { f.focus({ preventScroll: true }); if (sel) try { f.setSelectionRange(sel[0], sel[1]); } catch {} } }
  d.scrollTop = top;
}
// Cards or Timeline: the page is drawn again in the other way.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-ilview]');
  if (!b) return;
  ilMode = b.dataset.ilview === 'line' ? 'line' : 'cards';
  try { localStorage.setItem('lq-issue-view2', ilMode); } catch {}
  const g = groupOf('userissues'), el = g && $('body-' + g.id);
  if (el) { drawnHtml.delete(el); drawBody(g); }
});
// A tab chosen: the timeline shows that tab's issues (pageIssues.ts sets issueTab first).
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-itab]') && $('il-box')) setTimeout(ilDraw, 0); });
document.addEventListener('click', (e) => {
  const z = e.target.closest && e.target.closest('[data-ilh], [data-ilzoom], [data-ilbar]');
  if (!z) return;
  if (z.dataset.ilbar) { ilOpen(z.dataset.ilbar); return; }
  if (z.dataset.ilh) { ilZoom(z.dataset.ilh === 'all' ? null : Number(z.dataset.ilh)); return; }
  const view = $('il-view');
  if (z.dataset.ilzoom === 'newest' && view) { view.scrollLeft = view.scrollWidth; return; }
  const now = ilHours || (ilT1 - ilT0) / IL_H;
  ilZoom(z.dataset.ilzoom === 'in' ? now / 1.6 : now * 1.6);
});
// The find box: the timeline shows the issues that have the words, and goes to the newest of them when none shows.
let ilFindTimer;
document.addEventListener('input', (e) => {
  if (!e.target || e.target.id !== 'il-find') return;
  clearTimeout(ilFindTimer);
  ilFindTimer = setTimeout(() => { ilFind = e.target.value; ilDraw(); ilFindShow(); }, 120);
});
// Enter with one issue found opens its card.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target || e.target.id !== 'il-find' || e.isComposing) return;
  e.preventDefault();
  clearTimeout(ilFindTimer);
  ilFind = e.target.value; ilDraw();
  if (ilFind.trim() && ilLast.items.length === 1) ilOpen(ilLast.items[0].id); else ilFindShow();
});
// Claimed by: the timeline shows only the issues of the one chosen, and goes to the newest of them when none shows.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-ilclaim]');
  if (!b) return;
  ilClaim = b.dataset.ilclaim;
  ilDraw(); ilFindShow();
});
/** When no issue found or chosen is on the screen, the line goes to the newest time of the newest one. */
function ilFindShow() {
  const view = $('il-view');
  if (!view || !(ilFind.trim() || ilClaim) || !ilLast.items.length) return;
  const a = view.scrollLeft, b = a + view.clientWidth;
  const ends = ilLast.items.map((x) => [ilX(x.start), ilX(x.end === null ? ilNow : x.end)]);
  if (ends.some(([l, r]) => r >= a && l <= b)) return;
  view.scrollLeft = Math.max(...ends.map((x) => x[1])) - view.clientWidth * 0.8;
}
// The strip over the line: a tap goes to that time.
document.addEventListener('click', (e) => {
  const c = e.target.closest && e.target.closest('#il-mini');
  const view = $('il-view');
  if (!c || !view) return;
  const r = c.getBoundingClientRect(), t = ilT0 + (e.clientX - r.left) / r.width * (ilT1 - ilT0);
  view.scrollLeft = ilX(t) - view.clientWidth / 2;
});
document.addEventListener('scroll', (e) => {
  if (e.target && e.target.id === 'il-view') { ilMid = ilT0 + (e.target.scrollLeft + e.target.clientWidth / 2) / ilPx * IL_H; ilMini(ilLast.items, ilLast.rows); ilStick(); }
}, true);
window.addEventListener('resize', () => { if ($('il-box')) ilDraw(); });
`;
