// One change mends every known problem of a video, and its test film is then the video's new film
// (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). Which accepted changes go together, and where each
// of them is after the fix's jobs (scripts/tutorial-review.mjs queue and fix-open run it). Plain Node with no packages.
import { cut, fixScope, ID, makes, VIDEO } from './tutorial-review-fix.mjs';
import { fixNote } from './card-words.mjs';

/** The most problems one change mends: more would make a change a second Claude cannot read well. */
export const PROBLEMS_MAX = 6;
/** The Worker takes this many updates in one call (server/tutorialFeedback.ts FIX_UPDATES_MAX). */
const UPDATES_MAX = 50;
/** A change marked `working` for longer was lost with its job, and starts again (ops_tutorial_fixes). */
const WORKING_HOURS = 3;

const fromComment = (s) => (Array.isArray(s.inputs) ? s.inputs : []).some((i) => i?.kind === 'comment');
/** Whether an accepted change waits, and has not started: one ops_tutorial_fixes did not name, past the number it gives. */
const waits = (s) => s?.decision === 'accepted' && ID.test(s.id ?? '') && makes(s) && !s.fix && !s.gone && !s.app;

/**
 * The accepted changes that wait, as one change for each video: [[first, ...others], ...]. `toFix` is what the Worker
 * says may start, in its order; `all` is every suggestion it knows, so a video's problems past that number come too.
 * A video whose change is being made or is open waits for it (`open`): its next film must have that change in it.
 *
 * One language's app words go with a change to the video, or with that language's other words. What a stranger's
 * comment shaped, and no person accepted, goes alone: it may change less than the others (fixScope).
 */
export function groupsOf(toFix, all, open, now = Date.now()) {
  const working = (s) => s?.fix?.state === 'working' && now - Date.parse(s.fix.at ?? '') < WORKING_HOURS * 3600_000;
  const busy = new Set([...open.map((o) => o.tutorial), ...all.filter(working).map((s) => s.tutorial)]);
  const ready = toFix.filter((s) => ID.test(s?.id ?? '') && makes(s) && VIDEO.test(s.tutorial ?? ''));
  const groups = [];
  for (const s of ready) {
    if (busy.has(s.tutorial)) continue;
    busy.add(s.tutorial);
    const same = [...ready, ...all.filter(waits)].filter((x, n, list) => x.tutorial === s.tutorial && list.findIndex((y) => y.id === x.id) === n);
    if (fixScope(s) === 'video') {
      groups.push([s]);
      continue;
    }
    const films = same.filter((x) => fixScope(x) === 'film');
    const words = same.filter((x) => fixScope(x) === 'words' && (!films.length || !fromComment(x)));
    const language = (fixScope(s) === 'words' ? s : words[0])?.language;
    groups.push([...films, ...words.filter((x) => x.language === language)].slice(0, PROBLEMS_MAX));
  }
  return groups;
}

/** The first of the groups: at most `most` videos, and no more problems than one call to the Worker takes beside `sent` others. */
export function takeOf(groups, most, sent) {
  let room = UPDATES_MAX - sent;
  return groups.slice(0, most).filter((g) => (room -= g.length) >= 0);
}

/** Every problem a fix's input file has (<id>.json): the first, whose id names the change, and the others. */
export const problemsIn = (input) => [{ ...input, also: undefined }, ...(Array.isArray(input.also) ? input.also : [])];

/**
 * Where each problem of a change is that has no part in it: { id, state, note, app }. `fix` is fix.json, checked:
 * its `problems` say it one by one, and with no change at all (`noFix`, `already`) the rest have the same reason.
 */
export function leftOut(ids, fix) {
  const said = new Map((fix.problems ?? []).filter((p) => ids.includes(p.suggestion)).map((p) => [p.suggestion, p]));
  return ids.flatMap((id) => {
    const why = said.get(id) ?? (fix.already || fix.noFix ? fix : null);
    if (!why) return [];
    if (why.already) return [{ id, state: 'unneeded', note: why.already }];
    // The cause is in the app: the agent team fixes it, and the video is filmed again after its merge.
    if (why.app) return [{ id, state: 'failed', note: why.noFix, app: true }];
    return [{ id, state: 'failed', note: fixNote(why.why ?? 'unknown', why.plain, cut(why.noFix, 900)) }];
  });
}

// ---- a test film that shows some of the faults still ------------------------------------------------

/** The line of a pull request that names, for the merge, the problems its test film showed still. */
const LEFT = /^<!-- still there after ([^\s<>]+): ([0-9a-f, -]+) -->$/m;
export const leftLine = (left, url) => (left.length ? `<!-- still there after ${url ?? 'its-test-film'}: ${left.map((l) => l.id).join(', ')} -->` : '');

/** The same body without "Fixes LAN-n" for the problems that are there still: the merge must not close their issues. */
export const withoutFixes = (body, issues) => String(body ?? '').split('\n').filter((l) => !issues.some((i) => i && l.trim() === `Fixes ${i}`)).join('\n');

/**
 * Where each problem is once the pull request that names it merged: mended, or tried again for one its test film
 * showed still. The note has the test's run, so the next try gets that film's pictures.
 */
export function afterMerge(ids, body) {
  const m = LEFT.exec(String(body ?? ''));
  const left = new Set((m?.[2] ?? '').split(',').map((x) => x.trim()).filter((x) => ID.test(x)));
  return ids.map((id) => (left.has(id)
    ? { id, state: 'failed', note: fixNote('filmHeld', '', `The change mended other faults of the video and merged. This one is still in its test film (${m[1]}).`) }
    : { id, state: 'merged', note: null }));
}
