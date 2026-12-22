/**
 * Claude's work on an admin's instruction, live on the card
 * (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md). At the top
 * of the opened card, under its dots (pageFace.ts talkParts): that Claude got
 * them and when, what Claude reads them as, then each step as it happens:
 * the steps Claude chose for the message (a question gets an answer, a change
 * gets a change), then those of the workflow that work for it (the tests, the
 * pictures, the second Claude, the pull request), the stage that runs with the step it is
 * at and a clock that counts, and a link to the run on GitHub. The page reads
 * the run's stages each 10 seconds while a card on the page waits for Claude
 * and its run has not ended (/ops/api/run, sources/claudeRun.ts), and changes only that part of the
 * card. When the run ends, the page reads the issues again, so Claude's
 * answer takes the place of the stages. Plain JavaScript inside page.ts's
 * script, joined to pageSends.ts's chunks; everything shown is escaped.
 */

/** The look, inside page.ts's style element. */
export const LIVE_CSS = String.raw`
.ilive { justify-self: stretch; max-width: min(560px, 100%); margin: 4px 0 2px; padding: 10px 14px 12px; border: 1px solid var(--line); border-radius: 16px; border-end-start-radius: 4px; background: var(--card); display: grid; gap: 8px; font-size: 13.5px; line-height: 1.4; }
.itrack + .ilive { max-width: none; margin: 0 0 16px; border-radius: 12px; }
.ilive .lgot { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 600; color: var(--ink); }
.ilive .lgot svg { width: 18px; height: 18px; flex: none; fill: none; stroke: var(--green); stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
.ilive .lgot.wait svg { stroke: var(--muted); }
.ilive .lnow { margin: 0; color: var(--ink2); }
.ilive ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.ilive li { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; gap: 0 8px; align-items: start; padding: 3px 0; color: var(--muted); }
.ilive li i { width: 12px; height: 12px; margin: 3px 4px 0; border-radius: 50%; border: 2px solid var(--line); box-sizing: border-box; }
.ilive li.done { color: var(--ink2); } .ilive li.done i { border-color: var(--green); background: var(--green); }
.ilive li.running { color: var(--ink); font-weight: 600; } .ilive li.running i { border-color: var(--primary); border-right-color: transparent; animation: busy .9s linear infinite; }
.ilive li.failed { color: var(--red); } .ilive li.failed i { border-color: var(--red); background: var(--red); }
.ilive li.skipped { text-decoration: line-through; text-decoration-color: var(--line); }
.ilive li.left i { border-style: dashed; }
.ilive .lkind { margin: 0; font-weight: 600; color: var(--ink); }
.ilive li small { grid-column: 2 / span 2; font-weight: 400; color: var(--ink2); font-size: 12.5px; }
.ilive li time { font-variant-numeric: tabular-nums; font-weight: 400; white-space: nowrap; font-size: 12.5px; }
.ilive .lfoot { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; font-size: 12px; color: var(--muted); }
.ilive .lfoot a { color: var(--primary); font-weight: 600; }
.said.you.wait { background: none; color: var(--ink); border: 1.5px dashed var(--primary); }
@media (prefers-reduced-motion: reduce) { .ilive li.running i { animation: none; } }
`;

/** Pure: apps/admin/test/live.test.ts runs these with new Function. */
export const LIVE_LOGIC = String.raw`
/**
 * The stages of the agent team's run on one issue, in words (sources/claudeRun.ts STAGE_KEYS). The manager's
 * stage gives way to the steps Claude chose for the message once it wrote them
 * (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md); the stages after it show only
 * when they work for the message: a question has no change to test, picture, read or open.
 */
const LIVE_STAGES = { watch: 'Claude gets your words', fix: 'Claude reads your words and chooses the steps', check: 'The tests run on the change',
  picture: 'Pictures of the screen, before and after', vet: 'A second Claude reads the change', open: 'The pull request opens' };
const LIVE_AFTER = ['check', 'picture', 'vet', 'open'];
/** A time span in minutes and seconds: "45 s", "3 min 05 s", "1 h 02 min". */
function spanSaid(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + ' s';
  if (s < 3600) return Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s';
  return Math.floor(s / 3600) + ' h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ' min';
}
/** The run's number in a run's address on GitHub, or null. */
function runIdOf(url) {
  const m = /\/actions\/runs\/([0-9]{1,15})/.exec(String(url || ''));
  return m ? m[1] : null;
}
/**
 * Whether the page follows an instruction live: it waits for Claude or Claude works on it, and it was sent
 * in the last 2 hours (a run ends within 70 minutes: the fix job's limit is 40).
 */
function liveWanted(n, now) {
  return !!n && (n.state === 'waiting' || n.state === 'working') && (now || Date.now()) - Date.parse(n.at) < 2 * 3600000;
}
/**
 * Whether the page reads an instruction's run from GitHub again: not once the page saw the run end, since an
 * ended run never changes. Each read costs two calls of the dashboard's GitHub allowance, 5,000 an hour. On
 * 2026-12-21, 13 cards in two tabs read their ended runs each 10 seconds for 2 hours. GitHub then refused
 * the dashboard's reads, and 6,741 of them failed (LAN-327).
 */
function liveDue(got) {
  return !(got && got.run && got.run.run && got.run.run.status === 'completed');
}
/**
 * What the card says about an instruction that waits for Claude's answer, from what the page knows:
 * the note (sent, waiting or working), whether the Worker started its run at once, and the run's stages
 * (sources/claudeRun.ts ClaudeRun) when the page read them. head: the first line; now: the line under it;
 * stages: the stages to list, each { key, words, state, startedAt, endedAt, now }; ended: the run ended and
 * the answer is on its way.
 */
function liveSaid(n, started, run, nextWatch) {
  const all = run && run.run ? run.stages : [];
  const plan = run && run.run && run.plan && Array.isArray(run.plan.steps) && run.plan.steps.length ? run.plan : null;
  const fix = all.find((s) => s.key === 'fix');
  const fixEnded = !!fix && (fix.state === 'done' || fix.state === 'failed' || fix.state === 'skipped');
  const stages = [];
  for (const s of all) {
    if (s.key === 'fix' && plan) {
      // Claude's own steps. When its job ended, a step it left open did not run on: it shows so, never as done.
      for (const p of plan.steps) {
        const open = p.state === 'running' || p.state === 'waiting';
        stages.push({ key: 'claude', words: p.words, state: fixEnded && open ? (fix.state === 'failed' && p.state === 'running' ? 'failed' : 'left') : p.state, startedAt: null, endedAt: null, now: null });
      }
      continue;
    }
    if (LIVE_AFTER.includes(s.key) && s.state !== 'running' && s.state !== 'done' && s.state !== 'failed') continue;
    stages.push({ ...s, words: LIVE_STAGES[s.key] || s.key });
  }
  const ran = stages.filter((s) => s.state !== 'waiting');
  const failed = stages.find((s) => s.state === 'failed');
  const ended = !!(run && run.run && run.run.status === 'completed');
  let now;
  if (!run || !run.run) now = started || n.state === 'working' ? 'Claude\'s run starts. This takes about a minute.' : 'Claude reads them at the next run of the watch, ' + nextWatch + '.';
  else if (failed) now = 'A step failed: ' + failed.words.toLowerCase() + '. Claude tries again at the next run of the watch, ' + nextWatch + '.';
  else if (ended) now = 'The run ended. Claude\'s answer shows here in a moment.';
  else if (!ran.length) now = 'Claude\'s run waits for a free machine on GitHub.';
  else now = 'Claude works on it now.';
  const kind = plan && plan.kind ? 'Claude reads this as ' + plan.kind.replace(/[.!?]+$/, '') + '.' : '';
  return { head: 'Claude got your words', kind, now, stages, ended, failed: !!failed };
}
`;

/** The live part's state and drawing; uses the page's helpers (esc, api, reread, sendClock, watchSaid). */
export const LIVE_SCRIPT = String.raw`
/** Each instruction's run as last read, by 'LAN-1@<time sent>': { run, readAt, error }. */
const RUNS = new Map();
const liveKey = (issue, n) => issue + '@' + Date.parse(n.at);
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
/** A clock that counts from a time, and stops at another one; the page moves it each second (liveClock). */
const ticking = (from, to) => '<time data-tick="' + esc(from) + '"' + (to ? ' data-tock="' + esc(to) + '"' : '') + '>' + esc(spanSaid((to ? Date.parse(to) : Date.now()) - Date.parse(from))) + '</time>';
/** The part of an instruction that waits for Claude: that Claude got it, then the run's stages live. No div inside it (pageFace.ts talkParts). */
function liveHtml(issue, n, started) {
  // A message sent from this page has the page's time; once the server holds it, its own: the same run either way.
  const at = Date.parse(n.at), near = [...RUNS.keys()].find((k) => k.split('@')[0] === issue && Math.abs(Number(k.split('@')[1]) - at) < 600000);
  const got = RUNS.get(liveKey(issue, n)) || (near ? RUNS.get(near) : null);
  const s = liveSaid(n, started, got ? got.run : null, watchSaid());
  return '<div class="ilive" data-live="' + esc(issue) + '" data-since="' + esc(n.at) + '"' + (runIdOf(n.runUrl) ? ' data-run="' + esc(runIdOf(n.runUrl)) + '"' : '') + (started || n.state === 'working' ? ' data-started="1"' : '') + ' role="status" aria-live="polite">' + liveInner(n, s, got) + '</div>';
}
function liveInner(n, s, got) {
  const run = got && got.run && got.run.run;
  const row = (x) => '<li class="' + esc(x.state) + '"><i aria-hidden="true"></i><span>' + esc(x.words) + (x.state === 'skipped' ? ' (not needed)' : '') + '</span>' +
    (x.startedAt && (x.state === 'done' || x.state === 'running' || x.state === 'failed') ? ticking(x.startedAt, x.endedAt) : '<time></time>') +
    (x.state === 'running' && x.now ? '<small>Now: ' + esc(x.now) + '</small>' : '') + '</li>';
  return '<p class="lgot">' + CHECK_SVG + '<span>' + esc(s.head) + ' · ' + esc(sendClock(Date.parse(n.at))) + '</span></p>' +
    (s.kind ? '<p class="lkind">' + esc(s.kind) + '</p>' : '') +
    '<p class="lnow">' + esc(s.now) + (run && !s.ended ? ' ' + ticking(run.createdAt) : '') + '</p>' +
    (s.stages.length ? '<ol aria-label="What Claude does">' + s.stages.map(row).join('') + '</ol>' : '') +
    '<p class="lfoot">' + (run ? outLink(run.url, 'Watch the run on GitHub') : '') +
    (got && got.error ? '<span class="bad">Could not read the run: ' + esc(got.error) + '</span>' : got && got.readAt ? '<span>Checked <span data-ago="' + esc(got.readAt) + '">just now</span></span>' : '') + '</p>';
}
/** Moves every clock on the page by a second, and says how long ago each run was read. */
function liveClock() {
  if (!document.querySelectorAll) return;
  for (const t of document.querySelectorAll('time[data-tick]')) t.textContent = spanSaid((t.dataset.tock ? Date.parse(t.dataset.tock) : Date.now()) - Date.parse(t.dataset.tick));
  for (const t of document.querySelectorAll('[data-ago]')) { const s = Math.round((Date.now() - Date.parse(t.dataset.ago)) / 1000); t.textContent = s < 5 ? 'just now' : s + ' s ago'; }
}
let liveBusy = false;
/** Reads the run of each instruction on the page that waits for Claude, and changes only its part of the card. */
async function liveRead() {
  if (liveBusy || document.visibilityState !== 'visible') return;
  const want = new Map();
  for (const el of document.querySelectorAll('.ilive[data-live]')) {
    const key = el.dataset.live + '@' + Date.parse(el.dataset.since);
    if (liveDue(RUNS.get(key))) want.set(key, el);
  }
  if (!want.size) return;
  liveBusy = true;
  let ended = false;
  try {
    await Promise.all([...want].map(async ([key, el]) => {
      const was = RUNS.get(key);
      try {
        const run = await api('/ops/api/run?issue=' + encodeURIComponent(el.dataset.live) + '&since=' + encodeURIComponent(el.dataset.since) + (el.dataset.run ? '&run=' + el.dataset.run : ''));
        RUNS.set(key, { run, readAt: new Date().toISOString(), error: '' });
        if (run.run && run.run.status === 'completed' && !(was && was.run && was.run.run && was.run.run.status === 'completed')) ended = true;
      } catch (err) { RUNS.set(key, { ...(was || {}), error: err.message }); }
    }));
    for (const el of document.querySelectorAll('.ilive[data-live]')) {
      const key = el.dataset.live + '@' + Date.parse(el.dataset.since);
      if (!RUNS.has(key)) continue;
      const n = { at: el.dataset.since, state: 'working' }, got = RUNS.get(key);
      el.innerHTML = liveInner(n, liveSaid(n, !!el.dataset.started, got.run, watchSaid()), got);
    }
  } finally { liveBusy = false; }
  liveShow();
  // The run ended: Claude's answer is in the database now, or in a moment.
  if (ended) { await reread(['ops']); setTimeout(() => reread(['ops']), 20000); }
}
/** The first read soon after a send, then each 10 seconds; the clocks each second. */
function liveSoon() { setTimeout(liveRead, 2500); }
if (typeof window !== 'undefined') { setInterval(liveRead, 10000); setInterval(liveClock, 1000); }
/**
 * After a send: Claude's work on the words, at the top of the card the box is in, comes into view,
 * as the tap's own move (pageHold.ts lets the page move for a second after a tap). For 30 seconds the part
 * stays in view as it grows (Claude got it, then the stages), until the admin scrolls.
 */
let liveFollow = null;
for (const t of ['wheel', 'touchmove']) document.addEventListener(t, () => { liveFollow = null; }, { passive: true });
document.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home|End| )/.test(e.key) && !(e.target.closest && e.target.closest('textarea, input'))) liveFollow = null; });
function liveShow(boxId) {
  if (boxId) liveFollow = { box: boxId, until: Date.now() + 30000 };
  const f = liveFollow;
  if (!f || Date.now() > f.until) { liveFollow = null; return; }
  const box = document.getElementById(f.box);
  const card = box && box.closest('.icard');
  const talk = card && card.querySelector('.talk');
  const last = (card && card.querySelector('.ilive')) || (talk && ([...talk.querySelectorAll('.said.you')].pop() || talk.lastElementChild));
  if (!last) return;
  const r = last.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= innerHeight) return;
  holdFree();
  last.scrollIntoView({ block: r.height > innerHeight * 0.8 ? 'start' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
`;
