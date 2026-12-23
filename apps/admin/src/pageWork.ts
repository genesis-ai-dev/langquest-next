/**
 * The status of a message to Claude, the same in every chat of the dashboard: a question on a card or a page
 * (pageAsk.ts), an instruction on an issue (pageLive.ts) or on a tutorial video (pageIssues.ts), and a question on the
 * map (map/chat.ts). It says that the message is sent, each step with its time, what Claude does now, how long the
 * person has waited, and how long an answer usually takes
 * (docs/decisions/2026-12-23-the-map-chat-uses-the-claude-plan.md). Plain JavaScript inside page.ts's script.
 */

/** The look, inside page.ts's style element and in the map's shadow root. */
export const WORK_CSS = String.raw`
.ilive { justify-self: stretch; max-width: min(560px, 100%); margin: 4px 0 2px; padding: 10px 14px 12px; border: 1px solid var(--line); border-radius: 16px; border-end-start-radius: 4px; background: var(--card); display: grid; gap: 8px; font-size: 13.5px; line-height: 1.4; }
.itrack + .ilive { max-width: none; margin: 0 0 16px; border-radius: 12px; }
.ilive p { margin: 0; }
.ilive .lgot { display: flex; gap: 8px; align-items: center; font-weight: 600; color: var(--ink); }
.ilive .lgot svg { width: 18px; height: 18px; flex: none; fill: none; stroke: var(--green); stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
.ilive .lnow { color: var(--ink2); }
.ilive ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.ilive li { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; gap: 0 8px; align-items: start; padding: 3px 0; color: var(--muted); }
.ilive li i { width: 12px; height: 12px; margin: 3px 4px 0; border-radius: 50%; border: 2px solid var(--line); box-sizing: border-box; }
.ilive li.done { color: var(--ink2); } .ilive li.done i { border-color: var(--green); background: var(--green); }
.ilive li.running { color: var(--ink); font-weight: 600; } .ilive li.running i { border-color: var(--primary, var(--violet)); border-right-color: transparent; animation: turn .9s linear infinite; }
.ilive li.failed { color: var(--red); } .ilive li.failed i { border-color: var(--red); background: var(--red); }
.ilive li.skipped { text-decoration: line-through; text-decoration-color: var(--line); }
.ilive li.left i { border-style: dashed; }
.ilive .lkind { font-weight: 600; color: var(--ink); }
.ilive li small { grid-column: 2 / span 2; font-weight: 400; color: var(--ink2); font-size: 12.5px; }
.ilive li time { font-variant-numeric: tabular-nums; font-weight: 400; white-space: nowrap; font-size: 12.5px; }
.ilive .lwait { display: grid; gap: 5px; color: var(--ink2); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.ilive progress { appearance: none; width: 100%; height: 6px; border: 0; border-radius: 3px; overflow: hidden; background: var(--soft); }
.ilive progress::-webkit-progress-bar { background: var(--soft); }
.ilive progress::-webkit-progress-value { background: var(--primary, var(--violet)); border-radius: 3px; transition: inline-size 1s linear; }
.ilive progress::-moz-progress-bar { background: var(--primary, var(--violet)); border-radius: 3px; }
.ilive .late progress::-webkit-progress-value { background: var(--amber); } .ilive .late progress::-moz-progress-bar { background: var(--amber); }
.ilive .lfoot { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--muted); }
.ilive .lfoot:empty { display: none; }
.ilive .lfoot a { color: var(--primary); font-weight: 600; }
@keyframes turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ilive li.running i { animation: none; } .ilive progress::-webkit-progress-value { transition: none; } }
`;

/** Pure: apps/admin/test/work.test.ts runs these with new Function. */
export const WORK_LOGIC = String.raw`
/** A time span in minutes and seconds: "45 s", "3 min 05 s", "1 h 02 min". */
function spanSaid(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + ' s';
  if (s < 3600) return Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s';
  return Math.floor(s / 3600) + ' h ' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ' min';
}
/** A usual time in round words: "40 s", "3 min", "2 h". */
function aboutSaid(ms) {
  if (ms < 85000) return Math.max(5, Math.round(ms / 5000) * 5) + ' s';
  if (ms < 85 * 60000) return Math.round(ms / 60000) + ' min';
  return Math.round(ms / 3600000) + ' h';
}
/**
 * How long an answer to a person usually takes, from the last ones: the middle of the newest 10. null with fewer than 3.
 * What Claude's nightly look asked for (claude) does not count: 10 at once wait in a line for hours.
 */
function usualMs(items) {
  const took = (items || []).filter((x) => x && x.at && x.answeredAt && !x.claude).sort((a, b) => Date.parse(b.answeredAt) - Date.parse(a.answeredAt)).slice(0, 10)
    .map((x) => Date.parse(x.answeredAt) - Date.parse(x.at)).filter((t) => t > 0).sort((a, b) => a - b);
  return took.length < 3 ? null : took[Math.floor(took.length / 2)];
}
/** How long the person has waited, and when to expect the answer. done: how much of the usual time is over, for the bar. */
function waitSaid(passed, usual) {
  if (!usual) return { text: spanSaid(passed) + ' so far.', done: null, late: false };
  const late = passed > usual * 1.15;
  return { text: late ? spanSaid(passed) + ' so far. This is longer than usual (about ' + aboutSaid(usual) + '). Claude still works on it.'
    : spanSaid(passed) + ' so far. Usually ready in about ' + aboutSaid(usual) + '.', done: Math.min(96, Math.round(100 * passed / usual)), late };
}
`;

/** Drawing; uses the page's esc and sendClock. */
export const WORK_SCRIPT = String.raw`
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
/** A clock that counts from a time, and stops at another one; the page moves it each second (workClock). */
const ticking = (from, to) => '<time data-tick="' + esc(from) + '"' + (to ? ' data-tock="' + esc(to) + '"' : '') + '>' + esc(spanSaid((to ? Date.parse(to) : Date.now()) - Date.parse(from))) + '</time>';
/** One step: its words, its state, its clock, and what happens in it now. */
function workStep(x) {
  return '<li class="' + esc(x.state) + '"><i aria-hidden="true"></i><span>' + esc(x.words) + (x.state === 'skipped' ? ' (not needed)' : '') + '</span>' +
    (x.startedAt && (x.state === 'done' || x.state === 'running' || x.state === 'failed') ? ticking(x.startedAt, x.endedAt) : '<time></time>') +
    (x.state === 'running' && x.now ? '<small>Now: ' + esc(x.now) + '</small>' : '') + '</li>';
}
const workGot = (words, at) => '<p class="lgot">' + CHECK_SVG + '<span>' + esc(words) + ' · ' + esc(sendClock(Date.parse(at))) + '</span></p>';
const workSteps = (steps) => steps.length ? '<ol aria-label="What happens with your message">' + steps.map(workStep).join('') + '</ol>' : '';
/** The time until now against the usual one, with its bar. */
function workWait(at, usual) {
  const w = waitSaid(Date.now() - Date.parse(at), usual);
  return '<p class="lwait' + (w.late ? ' late' : '') + '" data-wait="' + esc(at) + '"' + (usual ? ' data-usual="' + Math.round(usual) + '"' : '') + '>' +
    (w.done === null ? '' : '<progress max="100" value="' + w.done + '" aria-hidden="true"></progress>') + '<span>' + esc(w.text) + '</span></p>';
}
/** Moves every clock in root by a second, and says how long ago each run was read. */
function workClock(root) {
  if (!root.querySelectorAll) return;
  for (const t of root.querySelectorAll('time[data-tick]')) t.textContent = spanSaid((t.dataset.tock ? Date.parse(t.dataset.tock) : Date.now()) - Date.parse(t.dataset.tick));
  for (const t of root.querySelectorAll('[data-ago]')) { const s = Math.round((Date.now() - Date.parse(t.dataset.ago)) / 1000); t.textContent = s < 5 ? 'just now' : s + ' s ago'; }
  for (const el of root.querySelectorAll('[data-wait]')) {
    const w = waitSaid(Date.now() - Date.parse(el.dataset.wait), Number(el.dataset.usual) || null);
    el.lastElementChild.textContent = w.text;
    el.classList.toggle('late', w.late);
    if (w.done !== null) el.firstElementChild.value = w.done;
  }
}
if (typeof window !== 'undefined') setInterval(() => workClock(document), 1000);
`;
