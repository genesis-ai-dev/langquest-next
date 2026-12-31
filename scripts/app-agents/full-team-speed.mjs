// The speed of group 2 (docs/app-agents.md, "A full team"): the same short walk through the app each week, done by code
// and not by Claude, on the same untouched made-up world, so that weeks can be compared. The walk is a translator's:
// open the app, the map, a book and a passage, go back to the work, and start the next one. The phone tool measures how long the
// screen takes to settle after each touch. A test machine is slow and uneven, so one slow run proves nothing: a finding
// needs the same step slower three runs in a row, or twice as slow and confirmed by a second walk.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { median } from './people-session.mjs';

/** Slower that lasts: this many times the usual, and this many ms more, in each of this many runs in a row. */
export const SLOWER = { times: 1.25, ms: 300, runs: 3 };
/** Slower at once: this many times the usual. */
export const MUCH_SLOWER = 2;
/** With fewer earlier runs than this there is no "usual" yet. */
export const EARLIER_AT_LEAST = 3;

/** The walk: `find` picks what to touch by its words, `back` goes back until it shows. */
export const WALK = [
  { step: 'open the app', find: /^LangQuest$/, fresh: true },
  { step: 'open the map', find: /^Map$/ },
  { step: 'open a book', find: /^Luke\b/ },
  { step: 'open a passage', find: /^Luke 1:1[-–—]4\b/ },
  { step: 'go back to the work', find: /^Work$/, back: true },
  { step: 'start the next work', find: /^Start$/ },
  { step: 'open their own page', find: /^Me$/, back: true }
];

/** What the tool's answer lists: [{ n, words }], "kind" being a button, a tab, a title, words and so on. */
export function itemsOf(answer) {
  return String(answer).split('\n').map((l) => l.match(/^(\d+)\.\s+(.*)$/)).filter(Boolean).map((m) => ({ n: Number(m[1]), kind: m[2].split(' ')[0], words: m[2].match(/"([^"]*)"/)?.[1] ?? '' }));
}

/** One command on a phone, as an agent would give it. The answer's text; a command that did not work rejects. */
export function phoneDo(phones, id, ...args) {
  return execFileSync(process.execPath, [phones.cli, ...args.map(String)], { encoding: 'utf8', env: { ...process.env, PHONE_URL: phones.url, PHONE_KEY: phones.people[id].key }, timeout: 160_000, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** One walk with the phone `id`: { [step]: ms }. A step whose thing is not there is left out, and so are those after it. */
export async function walkOnce(phones, id, act = phoneDo) {
  const took = {};
  let answer = '';
  for (const { step, find, fresh, back } of WALK) {
    // From the phone's own first screen, as a person who opens the app.
    if (fresh) { await phones.control(id, 'close-app'); answer = act(phones, id, 'look'); }
    const where = () => itemsOf(answer).find((i) => i.kind !== 'title' && i.kind !== 'words' && find.test(i.words));
    for (let i = 0; back && i < 5 && !where(); i++) answer = act(phones, id, 'back');
    const at = where();
    if (!at) break;
    answer = act(phones, id, 'tap', at.n);
    const s = (await phones.trail(id)).at(-1);
    if (Number.isFinite(s?.settleMs)) took[step] = s.settleMs;
  }
  return took;
}

/** The middle time of each step, of several walks. */
export function mediansOf(walks) {
  const steps = WALK.map((w) => w.step).filter((s) => walks.some((w) => Number.isFinite(w[s])));
  return Object.fromEntries(steps.map((s) => [s, median(walks.map((w) => w[s]))]));
}

/** Walks `times` times. Resolves { at, walks, steps } for speed.json. The first look only wakes the phone up. */
export async function measure(phones, id, times, act = phoneDo) {
  const walks = [];
  act(phones, id, 'look');
  for (let i = 0; i < times; i++) walks.push(await walkOnce(phones, id, act));
  return { at: new Date().toISOString(), walks, steps: mediansOf(walks) };
}

/** The speed.json of the earlier runs, the oldest first. A small run, and one that measured nothing, does not count. */
export function earlierRuns(folder) {
  if (!folder) return [];
  try {
    return readdirSync(folder, { recursive: true }).map(String).filter((f) => /(^|[\\/])speed\.json$/.test(f))
      .map((f) => { try { return JSON.parse(readFileSync(join(folder, f), 'utf8')); } catch { return null; } })
      .filter((r) => r?.steps && !r.small && Object.keys(r.steps).length && r.at).sort((a, b) => (a.at < b.at ? -1 : 1));
  } catch { return []; }
}

const slower = (ms, usual, times) => Number.isFinite(ms) && Number.isFinite(usual) && ms >= usual * times && ms - usual >= SLOWER.ms;

/**
 * Steps that became slower: [{ step, ms, usual, kind, runs }]. `now` and `earlier` are { steps }. `again` is a second
 * measure of now: without it a step that is suddenly twice as slow comes back as kind 'check', to be measured again.
 */
export function slowerSteps(now, earlier, again = null) {
  const found = [];
  for (const [step, ms] of Object.entries(now.steps)) {
    const before = earlier.map((r) => r.steps[step]).filter(Number.isFinite);
    // Steady: this run and the ones just before it, against the usual of the runs before those.
    const lately = [...before.slice(-(SLOWER.runs - 1)), ms], old = before.slice(0, -(SLOWER.runs - 1));
    if (lately.length === SLOWER.runs && old.length >= EARLIER_AT_LEAST && lately.every((t) => slower(t, median(old), SLOWER.times))) {
      found.push({ step, ms, usual: median(old), kind: 'steady', runs: old.length });
    } else if (before.length >= EARLIER_AT_LEAST && slower(ms, median(before), MUCH_SLOWER)) {
      if (!again) found.push({ step, ms, usual: median(before), kind: 'check', runs: before.length });
      else if (slower(again.steps[step], median(before), MUCH_SLOWER)) found.push({ step, ms: Math.min(ms, again.steps[step]), usual: median(before), kind: 'jump', runs: before.length });
    }
  }
  return found;
}

const seconds = (ms) => (ms / 1000).toFixed(1);

/** One finding for all the steps that became slower: one cause is likely, and a developer looks once. */
export function slowFinding(slow) {
  if (!slow.length) return null;
  const worst = [...slow].sort((a, b) => b.ms / b.usual - a.ms / a.usual)[0];
  return {
    title: `Translators wait longer now to ${worst.step}`,
    problem: `A translator who starts to work now waits ${seconds(worst.ms)} seconds to ${worst.step}. Before, the same step took ${seconds(worst.usual)} seconds. Our weekly walk through the app measured this on the same machine and with the same made-up team.`,
    shows: `${slow.map((s) => `${s.step}: ${s.usual} ms in the ${s.runs} runs before, ${s.ms} ms now (${s.kind === 'steady' ? `slower in each of the last ${SLOWER.runs} runs` : 'twice as slow or more, in two measures of this run'})`).join('; ')}. The numbers of each run are in its speed.json.`,
    change: 'Find the change since the last fast run that made this step slower, and take the slow part out. Look at the numbers of the runs in between first.',
    priority: 3, seen: 1,
    steps: ['Open the app as a translator with the made-up team of the user interface tests.', ...WALK.slice(1).map((w) => `Then ${w.step}.`)],
    pictures: [], proof: { kind: 'timing', file: 'speed.json', command: null }
  };
}
