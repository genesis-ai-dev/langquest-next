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

import { WORK_LOGIC, WORK_SCRIPT } from './pageWork';

/** The look, inside page.ts's style element. The status itself has its look in pageWork.ts. */
export const LIVE_CSS = String.raw`
.said.you.wait { background: none; color: var(--ink); border: 1.5px dashed var(--primary); }
`;

/** Pure: apps/admin/test/live.test.ts runs these with new Function. */
export const LIVE_LOGIC = WORK_LOGIC + String.raw`
/**
 * The stages of the agent team's run on one issue, in words (sources/claudeRun.ts STAGE_KEYS). The manager's
 * stage gives way to the steps Claude chose for the message once it wrote them
 * (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md); the stages after it show only
 * when they work for the message: a question has no change to test, picture, read or open.
 */
const LIVE_STAGES = { watch: 'Claude gets your words', fix: 'Claude reads your words and chooses the steps', check: 'The tests run on the change',
  picture: 'Pictures of the screen, before and after', vet: 'A second Claude reads the change', open: 'The pull request opens' };
const LIVE_AFTER = ['check', 'picture', 'vet', 'open'];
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
  const plan = planIn(run);
  const fix = all.find((s) => s.key === 'fix');
  const stages = [];
  for (const s of all) {
    if (s.key === 'fix' && plan) {
      stages.push(...planStages(plan, fix));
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
  return { head: 'Claude got your words', kind: kindSaid(plan), now, stages, ended, failed: !!failed };
}
/** Claude's own steps, for the list of a run. When its job ended, a step it left open did not run on: it shows so, never as done. */
function planStages(plan, job) {
  const over = !!job && (job.state === 'done' || job.state === 'failed' || job.state === 'skipped');
  return plan.steps.map((p) => ({ key: 'claude', words: p.words, startedAt: null, endedAt: null, now: null,
    state: over && (p.state === 'running' || p.state === 'waiting') ? (job.state === 'failed' && p.state === 'running' ? 'failed' : 'left') : p.state }));
}
const planIn = (run) => (run && run.run && run.plan && Array.isArray(run.plan.steps) && run.plan.steps.length ? run.plan : null);
const kindSaid = (plan) => (plan && plan.kind ? 'Claude reads this as ' + plan.kind.replace(/[.!?]+$/, '') + '.' : '');
/** The steps of the run that answers a question, in words (sources/claudeRun.ts QUESTION_STEPS). The step that answers gives way to the steps Claude chose for the question. */
const ASK_STAGES = { machine: 'A GitHub machine gets ready', answer: 'Claude reads your question and chooses the steps', web: 'Claude looks on the web',
  words: 'Claude makes the words clear', send: 'The answer comes to this page' };
/** What the status of a question says (askLiveHtml). started: its run started at once; next: the clock time of the next run. */
function askLiveSaid(started, run, next) {
  const known = run && run.run;
  const steps = known ? run.stages : [{ key: 'machine', state: started ? 'running' : 'waiting' }, { key: 'answer', state: 'waiting' }];
  const plan = planIn(run);
  const stages = steps.filter((s) => s.key === 'machine' || s.key === 'answer' || s.state === 'running' || s.state === 'done' || s.state === 'failed')
    .flatMap((s) => (s.key === 'answer' && plan ? planStages(plan, s) : [{ ...s, now: null, words: ASK_STAGES[s.key] || s.key }]));
  const now = known && run.run.status === 'completed' ? 'The run ended. The answer shows here in a moment.'
    : known && ['queued', 'pending', 'waiting'].includes(run.run.status) ? 'Claude answers another question first, or GitHub looks for a free machine.'
    : !known && !started ? 'Claude starts on it at about ' + next + '.' : '';
  return { kind: kindSaid(plan), now, stages };
}
`;

/** The live part's state and drawing; uses the page's helpers (esc, api, reread, sendClock, watchSaid). */
export const LIVE_SCRIPT = WORK_SCRIPT + String.raw`
/** Each instruction's run as last read, by 'LAN-1@<time sent>': { run, readAt, error }. */
const RUNS = new Map();
const liveKey = (issue, n) => issue + '@' + Date.parse(n.at);
/** A message's run. A message sent from this page has the page's time; once the server holds it, its own: the same run either way. */
function liveGot(issue, n) {
  const at = Date.parse(n.at), near = [...RUNS.keys()].find((k) => k.slice(0, k.lastIndexOf('@')) === issue && Math.abs(Number(k.slice(k.lastIndexOf('@') + 1)) - at) < 600000);
  return RUNS.get(liveKey(issue, n)) || (near ? RUNS.get(near) : null);
}
/** While the Claude plan is used up, no run takes a message: it waits, and the status says until when (pageLimit.ts). */
function livePlan(run) {
  const full = !run && typeof claudeLimit === 'function' ? claudeLimit(results, Date.now()) : null;
  return full ? 'Our Claude plan is used up. Your message is kept, and Claude starts on it after the plan starts again, ' + limitWhen(full) + '.' : '';
}
/** The part of an instruction that waits for Claude: that Claude got it, then the run's stages live. No div inside it (pageFace.ts talkParts). */
function liveHtml(issue, n, started) {
  const got = liveGot(issue, n);
  const s = liveSaid(n, started, got ? got.run : null, watchSaid());
  return '<div class="ilive" data-live="' + esc(issue) + '" data-since="' + esc(n.at) + '"' + (runIdOf(n.runUrl) ? ' data-run="' + esc(runIdOf(n.runUrl)) + '"' : '') + (started || n.state === 'working' ? ' data-started="1"' : '') + ' role="status" aria-live="polite">' + liveInner(n, s, got) + '</div>';
}
function liveInner(n, s, got) {
  const run = got && got.run && got.run.run, plan = livePlan(run);
  return workGot(s.head, n.at) +
    (s.kind ? '<p class="lkind">' + esc(s.kind) + '</p>' : '') +
    '<p class="lnow">' + esc(plan || s.now) + '</p>' + workSteps(s.stages) +
    (plan ? '' : workWait(n.at, usualMs(Object.values((userIssuesData() || {}).notes || {}).flat()))) + liveFoot(run, got);
}
/**
 * A question on a card or a page (pageAsk.ts) that waits for its answer: the same status, from the steps of the run
 * that answers it (sources/claudeRun.ts questionStages).
 */
function askLiveHtml(card, q, started) {
  const got = liveGot('ask:' + card, q);
  return '<div class="ilive" data-live="' + esc('ask:' + card) + '" data-since="' + esc(q.at) + '"' + (runIdOf(q.runUrl) ? ' data-run="' + esc(runIdOf(q.runUrl)) + '"' : '') + (started || q.state === 'working' ? ' data-started="1"' : '') + ' role="status" aria-live="polite">' +
    askLiveInner(q, askLiveSaid(started || q.state === 'working', got ? got.run : null, askNext()), got) + '</div>';
}
function askLiveInner(q, s, got) {
  const run = got && got.run && got.run.run;
  const plan = livePlan(run), now = plan || s.now;
  return workGot('Sent', q.at) + (s.kind ? '<p class="lkind">' + esc(s.kind) + '</p>' : '') + (now ? '<p class="lnow">' + esc(now) + '</p>' : '') + workSteps(s.stages) + (plan ? '' : workWait(q.at, usualMs(Object.values(QUESTIONS || {}).flat()))) + liveFoot(run, got);
}
const liveFoot = (run, got) => '<p class="lfoot">' + (run ? outLink(run.url, 'Watch the run on GitHub') : '') +
  (got && got.error ? '<span class="bad">Could not read the run: ' + esc(got.error) + '</span>' : got && got.readAt ? '<span>Checked <span data-ago="' + esc(got.readAt) + '">just now</span></span>' : '') + '</p>';
/** Every part on the screen that follows a run. The map keeps its parts in a root of its own (map/index.ts). */
function liveParts() {
  const map = document.getElementById('stages-map');
  return [document, map && map.shadowRoot].flatMap((root) => (root ? [...root.querySelectorAll('.ilive[data-live]')] : []));
}
let liveBusy = false;
/** Reads the run of each instruction on the page that waits for Claude, and changes only its part of the card. */
async function liveRead() {
  if (liveBusy || document.visibilityState !== 'visible') return;
  const want = new Map();
  for (const el of liveParts()) {
    const key = liveKey(el.dataset.live, { at: el.dataset.since });
    if (liveDue(RUNS.get(key))) want.set(key, el);
  }
  if (!want.size) return;
  liveBusy = true;
  let ended = false;
  try {
    await Promise.all([...want].map(async ([key, el]) => {
      const was = RUNS.get(key);
      try {
        const run = await api('/ops/api/run?' + (el.dataset.live.startsWith('ask:') ? 'question=1&card=' + encodeURIComponent(el.dataset.live.slice(4)) : 'issue=' + encodeURIComponent(el.dataset.live)) + '&since=' + encodeURIComponent(el.dataset.since) + (el.dataset.run ? '&run=' + el.dataset.run : ''));
        RUNS.set(key, { run, readAt: new Date().toISOString(), error: '' });
        if (run.run && run.run.status === 'completed' && !(was && was.run && was.run.run && was.run.run.status === 'completed')) ended = true;
      } catch (err) { RUNS.set(key, { ...(was || {}), error: err.message }); }
    }));
    for (const el of liveParts()) {
      const key = liveKey(el.dataset.live, { at: el.dataset.since });
      if (!RUNS.has(key)) continue;
      const n = { at: el.dataset.since, state: 'working' }, got = RUNS.get(key);
      el.innerHTML = el.dataset.live.startsWith('ask:') ? askLiveInner(n, askLiveSaid(!!el.dataset.started, got.run, askNext()), got) : liveInner(n, liveSaid(n, !!el.dataset.started, got.run, watchSaid()), got);
    }
  } finally { liveBusy = false; }
  liveShow();
  // The run ended: Claude's answer is in the database now, or in a moment.
  if (ended && [...want.keys()].some((k) => k.startsWith('ask:'))) { await loadQuestions(); setTimeout(loadQuestions, 10000); }
  if (ended && [...want.keys()].some((k) => !k.startsWith('ask:'))) { await reread(['ops']); setTimeout(() => reread(['ops']), 20000); }
}
/** The first read soon after a send, then each 10 seconds; the clocks move each second (pageWork.ts). */
function liveSoon() { setTimeout(liveRead, 2500); }
if (typeof window !== 'undefined') setInterval(liveRead, 10000);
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
