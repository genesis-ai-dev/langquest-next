/**
 * Where an issue is now, as a row of dots at the top of its card
 * (docs/decisions/2026-12-22-every-issue-card-shows-where-it-is-now.md). Caleb Koster, 2026-12-22, after he tapped
 * "merge it" on the LAN-300 card: "it would be nice if the card then immediately, visually indicated what's happening
 * now (that it's waiting for an agent, or the merge is in progress, or that it's been merged and is awaiting tests, or
 * that the merge failed, or whatever) ... Just so the user/dev knows if they're supposed to do something with it right
 * now or not." That day the card said "Nothing. Claude works on your message now." while Claude's run had failed.
 *
 * One dot for each main event, in order: found, fix written, and once a pull request exists merge started, checks,
 * merged, live. An admin's message that waits for Claude's answer puts two dots after the last done one, the message
 * and Claude's work on it, and the row ends there, unless a merge has started: what comes next is Claude's to decide. The dot
 * of what happens now pulses; a dot that waits on a person is amber; a dot that failed is red. A word at the end says
 * who acts: nobody (it goes on by itself), the reader, or nobody because it failed and Claude tries again.
 *
 * Every dot comes from what is true now: the issue's way (pageIssues.ts issueWay), its pull request as GitHub says
 * (sources/fixes.ts: draft, conflict, auto-merge, checks), the messages, and Claude's run as the page reads it
 * (pageLive.ts RUNS). Never from a step the database kept alone: on 2026-12-22 the LAN-300 card said that pull request
 * 1312 merged on Dec 17, and it was open, because Linear was set to Live with it linked.
 * Plain JavaScript inside page.ts's script; everything shown is escaped.
 */

/** The look, inside page.ts's style (pageParts.ts). */
export const TRACK_CSS = String.raw`
.itrack { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; margin: 0 0 14px; padding: 12px 14px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--raised, var(--card)); }
.itrack ol { list-style: none; margin: 0; padding: 0; display: flex; flex: 1 1 560px; min-width: 0; }
.itrack li { flex: 1 1 0; min-width: 0; position: relative; display: grid; justify-items: center; align-content: start; gap: 3px; padding: 0 3px; text-align: center; font-size: 12.5px; line-height: 1.25; color: var(--muted); }
.itrack li::before { content: ''; position: absolute; top: 7px; right: 50%; width: 100%; height: 2px; background: var(--line); }
.itrack li:first-child::before { display: none; }
.itrack li.tdone::before, .itrack li.tnow::before, .itrack li.twait::before, .itrack li.tyou::before, .itrack li.tfailed::before { background: var(--green); }
.itrack li i { position: relative; width: 16px; height: 16px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--line); background: var(--card); }
.itrack li span { overflow-wrap: anywhere; }
.itrack li small { font-size: 11.5px; color: var(--muted); }
.itrack li small.tran { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--ink2); }
.itrack li.tdone { color: var(--ink2); } .itrack li.tdone i { border-color: var(--green); background: var(--green); }
.itrack li.tnow, .itrack li.twait, .itrack li.tyou, .itrack li.tfailed { color: var(--ink); font-weight: 600; }
.itrack li.tnow i { border-color: var(--primary); background: var(--primary); }
.itrack li.twait i { border-color: var(--primary); }
.itrack li.tnow i::after, .itrack li.twait i::after { content: ''; position: absolute; inset: -6px; border-radius: 50%; border: 2px solid var(--primary); animation: tping 1.4s ease-out infinite; }
.itrack li.tyou i { border-color: var(--amber); background: var(--amber); }
.itrack li.tfailed { color: var(--red); } .itrack li.tfailed i { border-color: var(--red); background: var(--red); }
.itrack li.tfailed i::after { content: '×'; position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-size: 12px; line-height: 1; font-weight: 700; }
.itrack .tchip { flex: none; margin: 0; padding: 5px 12px; border-radius: 999px; font-size: 13px; font-weight: 600; background: var(--soft, var(--line)); color: var(--ink2); }
.itrack .tchip.tyou { background: var(--amberbg); color: var(--ink); } .itrack .tchip.tfailed { background: var(--redbg); color: var(--red); } .itrack .tchip.tdone { background: var(--greenbg); color: var(--green); }
.tdot { display: inline-block; width: 8px; height: 8px; margin-right: 6px; vertical-align: 1px; border-radius: 50%; vertical-align: 1px; background: var(--primary); animation: tblink 1.2s ease-in-out infinite alternate; }
.tdot.tfailed { background: var(--red); animation: none; }
@keyframes tping { from { transform: scale(.5); opacity: .8; } to { transform: scale(1.15); opacity: 0; } }
@keyframes tblink { from { opacity: .35; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .itrack li i::after { animation: none; opacity: .5; } .tdot { animation: none; } }
@container (max-width: 560px) {
  .itrack ol { flex-direction: column; gap: 10px; }
  .itrack li { grid-template-columns: 16px minmax(0, 1fr); justify-items: start; text-align: left; column-gap: 10px; }
  .itrack li i { grid-row: span 3; }
  .itrack li::before { top: auto; bottom: 50%; right: auto; left: 10px; width: 2px; height: calc(100% + 10px); }
}
`;

/** Pure: apps/admin/test/track.test.ts runs these with new Function. Uses the page's esc and pageFace.ts quoteOf, dayOf. */
export const TRACK_LOGIC = String.raw`
/** A run of the watch ends within 70 minutes (the fix job's limit is 40): a message taken longer ago waits for the next one. */
const TRACK_RUN_MS = 70 * 60000;
/** What a dot's state means to the reader, for those who do not see colours. */
const TRACK_STATE_SAID = { done: 'done', now: 'happens now', wait: 'waits', you: 'waits for you', failed: 'failed', next: 'not yet' };
/**
 * The message that waits for Claude's answer: the newest of the card's messages, while it is being sent, waits, is
 * worked on, was not sent, or got no answer from two runs (stopped, for 3 days). Null when Claude answered it. One
 * that Claude's own look at the films wrote is no person's message: the rule says where that issue is.
 */
function trackNote(notes, now) {
  const n = (notes || []).filter((x) => !x.claude).pop();
  if (!n) return null;
  if (n.state === 'stopped') return (now || Date.now()) - Date.parse(n.at) < 3 * 86400000 ? n : null;
  return ['sending', 'refused', 'waiting', 'working'].includes(n.state) ? n : null;
}
/**
 * How long, in words a reader takes in at once: "less than 1 min", "12 min", "1 h 5 min", "2 days 3 h". '' for a time
 * that cannot be read. A time a little ahead of this clock (the server's clock is not the reader's) counts as now.
 */
function howLong(since, now) {
  const ms = (now || Date.now()) - Date.parse(since || '');
  if (!Number.isFinite(ms) || ms < -300000) return '';
  const min = Math.floor(Math.max(ms, 0) / 60000), h = Math.floor(min / 60), d = Math.floor(h / 24);
  const two = (a, b) => (b ? a + ' ' + b : a);
  if (min < 1) return 'less than 1 min';
  if (h < 1) return min + ' min';
  if (d < 1) return two(h + ' h', min % 60 ? (min % 60) + ' min' : '');
  return two(d + (d === 1 ? ' day' : ' days'), h % 24 ? (h % 24) + ' h' : '');
}
/** Under the dot of what happens now, how long it goes on (Caleb Koster, 2026-12-22); '' when nobody knows when it began. */
function trackRan(state, since, now) {
  const long = since && (state === 'now' || state === 'wait') ? howLong(since, now) : '';
  return long ? (state === 'now' ? 'running for ' : 'waiting for ') + long : '';
}
/** Whether the run that took a message failed: the run ended without success, or one of its stages failed. */
function runFailed(got) {
  const run = got && got.run;
  if (!run || !run.run) return false;
  if ((run.stages || []).some((s) => s.state === 'failed')) return true;
  return run.run.status === 'completed' && !!run.run.conclusion && run.run.conclusion !== 'success';
}
/**
 * The dots of one issue. o: { way, notes, got (the run of the waiting message, pageLive.ts RUNS), fix (the team's
 * record), firstAt, closedAt, state (Linear's), now, started (the message's run started at once), nextWatch }.
 * Returns { dots: [{ key, words, sub, state, ran, again }], who: 'you' | 'failed' | 'busy' | 'done' | '', chip }. ran: how
 * long a dot that goes on now has gone on (trackRan). again: a failed dot that Claude tries again without a person.
 */
function issueTrack(o) {
  const way = o.way || {}, now = o.now || Date.now();
  const pr = way.pr && way.pr.number ? way.pr : null;
  const merged = !!pr && pr.state === 'merged';
  const open = !!pr && pr.state === 'open';
  const dropped = /^(cancell?ed|duplicate)$/i.test(String(o.state || ''));
  const closed = way.tab === 'closed' || !!o.closedAt;
  const live = closed && !dropped && (merged || !pr);
  const fix = o.fix || null;
  const dots = [{ key: 'found', words: 'Found', sub: o.firstAt ? dayOf(o.firstAt) : '', state: 'done' }];
  // A closed issue that needed no fix: found, then closed.
  if (closed && !pr) {
    dots.push({ key: 'closed', words: dropped ? String(o.state) : 'Closed', sub: o.closedAt ? dayOf(o.closedAt) : '', state: 'done' });
    return trackEnd(dots, o.nextWatch);
  }
  // The fix.
  if (pr) dots.push({ key: 'fix', words: 'Fix written', sub: 'PR ' + pr.number, state: 'done' });
  else if (way.back) dots.push({ key: 'fix', words: 'Claude looks again', sub: 'next run of the watch', state: 'wait' });
  else if (way.why === 'writesAgain') dots.push({ key: 'fix', words: 'Fix', sub: 'Claude writes it again when its turn comes', state: 'wait' });
  else if (way.why === 'plan') dots.push({ key: 'fix', words: 'Claude proves the cause', sub: way.next ? 'next try ' + trackClock(way.next, now) : '', state: 'now',
    // Between two tries nothing runs: when the last one ended, not how long one runs.
    ran: fix && fix.plan && howLong(fix.plan.at, now) ? 'last try ' + howLong(fix.plan.at, now) + ' ago' : '' });
  else if (way.tab === 'you') dots.push({ key: 'fix', words: 'Fix', sub: way.why === 'video' ? 'the video needs your answer' : 'Claude needs your answer', state: 'you' });
  else if (way.why === 'working') dots.push({ key: 'fix', words: 'Fix', sub: 'Claude works on it', state: 'now' });
  else if (way.why === 'developer' || way.why === 'new' || way.tab === 'open') dots.push({ key: 'fix', words: 'Fix', sub: way.why === 'developer' ? 'a developer has it' : way.why === 'new' ? 'nobody took it yet' : '', state: 'next' });
  else dots.push({ key: 'fix', words: 'Fix', sub: 'Claude writes it when its turn comes', state: 'wait' });
  // With no open or merged pull request, nobody has decided that something will merge: the row ends at the dot it is at
  // (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
  if (open || merged) trackMerge(dots, o, { pr, way, merged, open, live, now });
  // A message that waits for Claude's answer: its two dots after the last done one. After them only a merge that has
  // started, which goes on by itself; otherwise Claude decides from the message what comes next (a merge, an answer, a close).
  const n = trackNote(o.notes, now);
  if (!n) return trackEnd(dots, o.nextWatch);
  const at = dots.reduce((k, d, i) => (d.state === 'done' ? i + 1 : k), 1);
  const msg = n.state === 'sending' ? { key: 'msg', words: 'Sending your message', sub: '', state: 'now' }
    : n.state === 'refused' ? { key: 'msg', words: 'Your message', sub: 'not sent', state: 'failed' }
    : { key: 'msg', words: 'You wrote "' + quoteOf(n.text, 4) + '"', sub: trackClock(n.at, now), state: 'done' };
  const seg = [msg];
  if (msg.state === 'done') {
    const took = n.state === 'working' || n.state === 'stopped';
    if (n.state === 'stopped') seg.push({ key: 'claude', words: 'Claude did not answer', sub: 'two runs failed', state: 'failed' });
    else if (runFailed(o.got)) seg.push({ key: 'claude', words: 'Claude\'s run failed', sub: 'tries again ' + (o.nextWatch || 'at the next run of the watch'), state: 'failed', again: true });
    else if (took && now - Date.parse(n.at) > TRACK_RUN_MS && !(o.got && o.got.run && o.got.run.run && o.got.run.run.status !== 'completed')) seg.push({ key: 'claude', words: 'Claude tries again', sub: o.nextWatch || 'at the next run of the watch', state: 'wait' });
    else if (took || o.started || (o.got && o.got.run && o.got.run.run)) seg.push({ key: 'claude', words: 'Claude works on it', sub: o.got && o.got.run && o.got.run.run ? 'since ' + trackClock(o.got.run.run.createdAt, now) : '', state: 'now',
      ran: o.got && o.got.run && o.got.run.run ? trackRan('now', o.got.run.run.createdAt, now) : '' });
    else seg.push({ key: 'claude', words: 'Waits for Claude', sub: o.nextWatch || 'at the next run of the watch', state: 'wait', ran: trackRan('wait', n.at, now) });
  }
  const after = merged || (open && pr.autoMerge && !pr.conflict && pr.checks !== 'failed') ? dots.slice(at).map((d) => ({ ...d, state: 'next', ran: '' })) : [];
  return trackEnd(dots.slice(0, at).concat(seg, after), o.nextWatch);
}
/** The dots of a fix that is a pull request: its merge, the checks, merged, live. */
function trackMerge(dots, o, { pr, way, merged, open, live, now }) {
  // The merge: started (auto-merge on), or waits on a developer, or cannot be done.
  // A conflict stops a merge that started too. Claude repairs a fix of its own that merges alone (the rule's repairs).
  if (open && pr.conflict) dots.push({ key: 'merge', words: 'Merge', sub: 'PR ' + pr.number + ' no longer fits the code', state: 'failed', again: way.why === 'repairs' });
  else if (merged || (open && pr.autoMerge)) dots.push({ key: 'merge', words: 'Merge started', sub: '', state: 'done' });
  // It merges by itself after a time: it waits for that time, never for a person.
  else if (open && way.why === 'day') { const at = way.later && mergesDay(way.later, now); dots.push({ key: 'merge', words: 'Merge', sub: at ? 'by itself, ' + at.join(', ') : 'at the next run of the watch', state: 'wait' }); }
  else if (open && way.tab !== 'you') dots.push({ key: 'merge', words: 'Merge', sub: way.why === 'again' ? 'Claude writes the fix again first' : way.why === 'told' ? '' : 'Claude starts it', state: 'wait' });
  else if (open) dots.push({ key: 'merge', words: 'Merge', sub: pr.draft ? 'draft waits for your yes' : 'waits for your yes', state: 'you' });
  // The checks, before the merge queue merges it.
  if (merged) dots.push({ key: 'checks', words: 'Checks passed', sub: '', state: 'done' });
  else if (open && pr.conflict) dots.push({ key: 'checks', words: 'Checks', sub: '', state: 'next' });
  else if (open && pr.checks === 'failed') dots.push({ key: 'checks', words: 'Checks failed', sub: 'PR ' + pr.number, state: 'failed', again: way.why === 'repairs' });
  else if (open && pr.autoMerge) dots.push({ key: 'checks', words: pr.checks === 'passed' ? 'In the merge queue' : 'Checks run', sub: 'on GitHub', state: 'now', ran: trackRan('now', pr.checksAt, now) });
  else dots.push({ key: 'checks', words: 'Checks', sub: '', state: 'next' });
  dots.push({ key: 'merged', words: 'Merged', sub: merged && pr.mergedAt ? dayOf(pr.mergedAt) : '', state: merged ? 'done' : 'next' });
  if (way.why === 'outage') { dots.push({ key: 'live', words: 'Live', sub: 'it did not go live', state: 'failed' }); return; }
  dots.push({ key: 'live', words: 'Live', sub: live && o.closedAt ? dayOf(o.closedAt) : merged && !live ? 'goes live by itself' : '', state: live ? 'done' : merged ? 'now' : 'next',
    ran: merged && !live ? trackRan('now', pr.mergedAt, now) : '' });
}
/** A time as the reader's clock says it: "5:16 PM" today, "Dec 17" before. */
function trackClock(iso, now) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toDateString() === new Date(now || Date.now()).toDateString() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : dayOf(iso);
}
/**
 * Who acts now, from the first dot that is not done: a person (amber), nobody because a step failed (red; Claude
 * tries again, or the reader tells Claude), nobody because it goes on (it pulses), or nobody because all is done.
 */
function trackEnd(dots, nextWatch) {
  const cur = dots.find((d) => d.state !== 'done');
  const failed = dots.find((d) => d.state === 'failed');
  let who = '', chip = '';
  if (!cur) { who = 'done'; chip = 'Done'; }
  else if (failed) { who = 'failed'; chip = failed.again ? 'Failed · Claude tries again' : 'Failed · tell Claude'; }
  else if (cur.state === 'you') { who = 'you'; chip = 'Your turn'; }
  else if (cur.state === 'now' || cur.state === 'wait') { who = 'busy'; chip = 'Nothing for you to do now'; }
  return { dots, who, chip };
}
/** The row of dots as HTML, for the card of issue id. */
function trackHtml(id, t) {
  const row = (d) => '<li class="t' + esc(d.state) + '"><i aria-hidden="true"></i><span>' + esc(d.words) + '</span>' + (d.sub ? '<small>' + esc(d.sub) + '</small>' : '') + (d.ran ? '<small class="tran">' + esc(d.ran) + '</small>' : '') +
    '<b class="vh">, ' + esc(TRACK_STATE_SAID[d.state] || d.state) + '</b></li>';
  return '<div class="itrack" data-track="' + esc(id) + '" data-who="' + esc(t.who) + '" role="group" aria-label="Where ' + esc(id) + ' is now">' +
    '<ol>' + t.dots.map(row).join('') + '</ol>' + (t.chip ? '<p class="tchip t' + esc(t.who) + '" role="status" aria-live="polite">' + esc(t.chip) + '</p>' : '') + '</div>';
}
/** The small dot in the card's pill: it pulses while something happens, red when a step failed. */
const trackDot = (t) => (t.who === 'busy' ? '<i class="tdot" aria-hidden="true"></i>' : t.who === 'failed' ? '<i class="tdot tfailed" aria-hidden="true"></i>' : '');
`;

/**
 * The live part: the page keeps what each card's dots were drawn from, and draws them again each 2 seconds from the
 * runs pageLive.ts reads (RUNS), so a failed run or a started one shows at once, with What to do beside it. While a
 * dot waits on GitHub (checks, the merge queue, the deploy), the page reads the pull requests again each 2 minutes.
 * Uses the page's helpers (api, show, results, fixData, watchSaid, startedFor).
 */
export const TRACK_SCRIPT = String.raw`
/** What each issue's dots were drawn from, by its id: the inputs of issueTrack and of issueTodo. */
const TRACKS = new Map();
/** The run the page read for a message (pageLive.ts liveHtml finds it the same way). */
function trackRun(issue, n) {
  if (!n || typeof RUNS === 'undefined') return null;
  const at = Date.parse(n.at);
  const key = [...RUNS.keys()].find((k) => k.split('@')[0] === issue && Math.abs(Number(k.split('@')[1]) - at) < 600000);
  return key ? RUNS.get(key) : null;
}
/** An issue's dots now, from what its card was drawn with and the runs read since. */
function trackOf(issue, o) {
  const n = trackNote(o.notes);
  return issueTrack({ ...o, got: trackRun(issue, n), started: !!n && typeof startedFor === 'function' && startedFor('issue:' + issue, n),
    nextWatch: typeof watchSaid === 'function' ? watchSaid() : '' });
}
/** The card's dots, kept for the live part. o: as issueTrack's, without got. */
function trackFor(issue, o) {
  if (!issue) return null;
  TRACKS.set(issue, o);
  return trackOf(issue, o);
}
/** Draws again each card's dots, its pill's dot and its What to do, when what the page read changed them. */
function trackRedraw() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  for (const el of document.querySelectorAll('.itrack[data-track]')) {
    const id = el.dataset.track, o = TRACKS.get(id);
    if (!o) continue;
    const t = trackOf(id, o), html = trackHtml(id, t);
    if (el.outerHTML === html) continue;
    const card = el.closest('.icard');
    el.outerHTML = html;
    if (!card) continue;
    // What to do and its button (pageFace.ts todoHtml), when the card still shows what the page wrote there.
    const dd = card.querySelector('dl.face dd.todo'), was = dd && dd.querySelector('.tsaid');
    if (was && o.todo && was.textContent === o.todoSaid) { const next = issueNext({ ...o.todo, track: t }); dd.innerHTML = todoHtml(id, next); o.todoSaid = next.todo; o.next = next; }
    const pill = card.querySelector('.ipill');
    if (pill) { const old = pill.querySelector('.tdot'); if (old) old.remove(); pill.insertAdjacentHTML('afterbegin', trackDot(t)); }
  }
}
let trackReadAt = 0;
/** While a dot waits on GitHub, the pull requests again each 2 minutes (a minute is what the server keeps them). */
async function trackPoll() {
  if (document.visibilityState !== 'visible' || Date.now() - trackReadAt < 120000) return;
  const waits = [...document.querySelectorAll('.itrack[data-who="busy"] li.tnow')].some((li) => /Checks run|merge queue|Live/.test(li.textContent));
  if (!waits) return;
  trackReadAt = Date.now();
  try {
    fixData = await api('/ops/api/fixes');
    if (results.userissues) show('userissues', results.userissues);
  } catch {}
}
if (typeof window !== 'undefined' && typeof setInterval === 'function') { setInterval(trackRedraw, 2000); setInterval(trackPoll, 30000); }
`;
