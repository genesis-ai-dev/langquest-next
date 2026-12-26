#!/usr/bin/env node
// Claude's nightly look at the tutorial videos' feedback, around Claude
// (.github/workflows/tutorial-review.yml, docs/tutorial-videos.md "Feedback",
// decisions.md 186). Plain Node, no packages, so the workflow needs no
// `npm ci`.
//
//   node scripts/tutorial-review.mjs fetch <dir>   what is open (state.json) and what main changed since the last look (changes.json)
//   node scripts/tutorial-review.mjs to-answer <dir>   the failed and held films this look must answer (to-answer.json),
//                                                  from <dir>/films and state.json, as many as the ops dashboard sets
//   node scripts/tutorial-review.mjs test-runs <dir>   the films in <dir>/films that came from a fix's test, a line each:
//                                                  the test's run, the language, the video (their pictures are in that run)
//   node scripts/tutorial-review.mjs check <dir>   review.json against what the Worker takes and what state.json holds:
//                                                  each problem a line in <dir>/problems.txt, for Claude to mend once
//   node scripts/tutorial-review.mjs send <dir>    review.json, as Claude wrote it, to the app's Worker, after the
//                                                  pictures it names (each sent once, by its bytes' hash)
//
// An accepted change to a video (a clear fix Claude accepted itself, a
// suggestion a person accepted, or an admin's instruction), written by Claude
// as a pull request that merges itself when its checks pass (decisions.md 186,
// amended 2026-11-13 and 2026-11-16), in the workflow's fix jobs:
//
//   node scripts/tutorial-review.mjs queue <dir>                 says which pull requests were merged, closed or failed (closing
//                                                                one whose checks failed or that waited a day), which changes
//                                                                that failed a pull request of their own fixed, and starts at
//                                                                most as many videos' changes as the ops dashboard sets
//                                                                (ops.tutorial_settings): <dir>/<id>.json each, with every
//                                                                accepted problem of the video (tutorial-review-group.mjs)
//   node scripts/tutorial-review.mjs fix-patch <dir>             after Claude: its change as a patch, and its fix.json, checked
//   node scripts/tutorial-review.mjs fix-paths <patch> <input>   refuses a patch that changes more than its fix may (fixScope:
//                                                                the video, or also the shared film code and one language's
//                                                                app words), or adds code that reaches outside the films' steps
//   node scripts/tutorial-review.mjs vet-out <dir>               after the second Claude: its verdict.json, checked
//   node scripts/tutorial-review.mjs fix-open <dir> <id>         pushes the patch to tutorial-fix/<id>, opens its pull request
//                                                                with LangQuest's GitHub App, starts its test film, and tells
//                                                                the Worker; or tells it why there is none. queue turns on
//                                                                auto-merge once that test film passed
//
// fetch, send, queue and fix-open sign in with the OpenID Connect token
// GitHub gives the job (`id-token: write`); the Worker lets in this workflow
// on main and nothing else (apps/web/worker/tutorialReview.ts). Run anywhere
// else, they stop. check, fix-patch and fix-paths need no token and send
// nothing.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// The workflow copies this file next to the script (docs/card-words.md): why Claude stopped, kept in the fix's note.
import { cardWordProblems, fixNote, peopleProblems } from './card-words.mjs';
// The phone's disguise (decisions.md 171), as server/tutorialFeedback.ts refuses it: no video shows or explains it.
import { DISGUISE, triesAgain } from './watch-model.mjs';
import { videoTries } from './flow-code.mjs';
import { FLOW, limit } from './flow.mjs';
import { oidcToken } from './gh.mjs';
import { checkFix, checkResults, checkVet, codeRefusal, cut, dispatchTestFilm, FIX_BOT, clearKind, fixBranch, fixedElsewhere, fixPull, fixRefusal, fixScope, github, ID, isObj, makes, oldPathsOf, OPEN_HOURS, openPull, openPullOf, openVerdict, pathsOf, prStateOf, refilm, REPO, TEST_WAIT_MINUTES, testVerdict, VIDEO, wordsRefusal, WORDS_FILE } from './tutorial-review-fix.mjs';

// What the tests and the watch import from here about an accepted change lives in tutorial-review-fix.mjs.
export { addedLines, clearKind, checkFix, checkResults, checkVet, CODE_REFUSED, codeRefusal, FILM_PIPELINE, FIX_LIMITS, FIXABLE, fixBranch, fixedElsewhereOf, fixPull, fixRefusal, fixScope, github, makes, namedFiles, oldPathsOf, OPEN_HOURS, openPull, openPullOf, openVerdict, pathsOf, pictureLabel, picturesMarkdown, prStateOf, refilmInputs, TEST_WAIT_MINUTES, testLanguages, testVerdict, wordsRefusal } from './tutorial-review-fix.mjs';

/** How often Claude tries one change, as the approved flow has it. */
const FIX_TRIES = videoTries(FLOW);

export const API = process.env.TUTORIAL_REVIEW_API ?? 'https://next.langquest.org/api/tutorial-review';
/** What the Worker expects the token to be for (apps/web/worker/tutorialReview.ts REVIEW_RULE). */
export const AUDIENCE = 'https://next.langquest.org/api/tutorial-review';
/** What a change must touch to change what a video shows or says. */
export const APP_PATHS = ['apps/mobile/src', 'apps/mobile/assets', 'packages/core/src', 'e2e/tutorials'];
/** Without a last look (the first night, or a last look on a commit main no longer has), this many days of changes. */
export const FIRST_DAYS = 7;
/** Most changes handed to Claude in a night, newest kept. */
export const CHANGES_MAX = 150;
/** Most files listed for one change. */
const FILES_MAX = 100;

/** A merged change's pull request, from GitHub's squash or merge subject: "Title (#272)" or "Merge pull request #272 from …". */
export function prOf(subject) {
  const m = /\(#(\d{1,7})\)\s*$/.exec(subject) ?? /^Merge pull request #(\d{1,7}) /.exec(subject);
  return m ? Number(m[1]) : null;
}

/** `git log` lines (sha, ISO time, subject, tab-separated), newest first, into changes; files come from `filesOf`. */
export function changesOf(log, filesOf) {
  return log.split('\n').filter(Boolean).slice(0, CHANGES_MAX).map((line) => {
    const [sha, at, ...rest] = line.split('\t');
    const subject = rest.join('\t');
    return { sha, at, subject, pr: prOf(subject), files: filesOf(sha).slice(0, FILES_MAX) };
  });
}

/** The run this is, as the Worker checks it against the token. */
export function runUrl(env) {
  const base = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  return env.GITHUB_RUN_ATTEMPT && env.GITHUB_RUN_ATTEMPT !== '1' ? `${base}/attempts/${env.GITHUB_RUN_ATTEMPT}` : base;
}

/** What Claude wrote, with the commit it looked up to and this run added. */
export function withRun(review, sha, env) {
  return { ...review, sha, runUrl: runUrl(env) };
}

// ---- the look, checked before it is sent ------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const shown = (v) => (v === undefined ? 'missing' : JSON.stringify(v).slice(0, 80));
const entries = (review, field) => (Array.isArray(review?.[field]) ? review[field] : []);

/**
 * What would make the Worker refuse the look, or lose part of it, each as a line Claude can act on:
 * what `parseReview` (server/tutorialFeedback.ts) says first, then every id that names no open input
 * and no `code` key (a change from changes.json named as if it were an input, most often), and every
 * new input left in no place. Empty when the look is fine. It never stops the look being sent: the
 * Worker decides.
 */
export async function problemsOf(review, state, changes, sha, env) {
  const { parseReview, ReviewError } = await import('../server/tutorialFeedback.ts');
  const problems = [];
  try {
    parseReview(withRun(review, sha, env));
  } catch (e) {
    if (!(e instanceof ReviewError)) throw e;
    problems.push(`The Worker would refuse the whole look: ${e.message}.`);
  }
  const ids = new Set((state.inputs ?? []).map((i) => i.id));
  const keys = new Set(entries(review, 'code').map((c) => c?.key).filter((k) => typeof k === 'string'));
  const waiting = new Set((state.suggestions ?? []).filter((s) => !s.decision).map((s) => s.id));
  const changeOf = (ref) => changes.find((c) => (typeof ref === 'string' && ref.length >= 7 && c.sha.startsWith(ref)) || (ref !== null && c.pr !== null && String(ref).replace(/^(pr-?|#)/i, '') === String(c.pr)));
  const refs = [
    ...entries(review, 'looked').map((l, n) => [`looked[${n}].input`, l?.input]),
    ...entries(review, 'suggestions').flatMap((s, n) => (Array.isArray(s?.inputs) ? s.inputs : []).map((r, k) => [`suggestions[${n}].inputs[${k}]`, r])),
    ...entries(review, 'attach').flatMap((a, n) => (Array.isArray(a?.inputs) ? a.inputs : []).map((r, k) => [`attach[${n}].inputs[${k}]`, r]))
  ];
  for (const [where, ref] of refs) {
    if (ids.has(ref) || keys.has(ref)) continue;
    const change = changeOf(ref);
    if (change) problems.push(`${where} is ${shown(ref)}: a change from changes.json (${change.sha.slice(0, 8)} "${change.subject.slice(0, 60)}"), not an input. A change that needs nothing goes nowhere, not in looked. One a video no longer fits goes in code with a key of your own, and its suggestion's inputs name that key.`);
    else if (ref === undefined && where.endsWith('.input')) problems.push(`${where} is missing: write each entry as { "input": "<an input's id>", "outcome": "<why nothing is suggested>" }.`);
    else if (typeof ref === 'string' && UUID.test(ref)) problems.push(`${where} is ${shown(ref)}, which is no input's id in state.json. Name an input by its "id" from state.json's "inputs".`);
    else problems.push(`${where} is ${shown(ref)}, which is no input's id in state.json and no key in code. Name an input by its "id" from state.json's "inputs", or a code change by its "key".`);
  }
  entries(review, 'attach').forEach((a, n) => {
    if (!waiting.has(a?.suggestion)) problems.push(`attach[${n}].suggestion is ${shown(a?.suggestion)}, which is no waiting suggestion's id in state.json.`);
  });
  // Only a waiting suggestion that the database would take as clear (decisions.md 186, amended 2026-12-14).
  const acceptable = new Map((state.suggestions ?? []).map((s) => [s.id, s]));
  entries(review, 'accept').forEach((a, n) => {
    const s = acceptable.get(a?.suggestion);
    if (s && a.app !== true && stoppedChange(s)) {
      if (!startsAgain(s)) problems.push(`accept[${n}].suggestion is ${shown(a.suggestion)}, which Claude tried ${FIX_TRIES} times: a developer looks at it now. Leave it out.`);
      else if (typeof a.how !== 'string' || !a.how.trim()) problems.push(`accept[${n}] starts a change again that stopped: say in "how" what the next try does another way, after you read why it stopped (its fix.note).`);
    } else if (!s || (s.decision && !(a.app === true && failedAlone(s)))) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, which is no waiting suggestion's id in state.json.`);
    else if (s.editedAt) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, which an admin edited: it waits for a person.`);
    else if (a.app === true && (!s.tutorial || !APP_KINDS.includes(s.kind))) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, a ${s.kind} suggestion: "app" is only for a fault that a film of one video shows on a screen of the app.`);
    else if (a.app === true && fromComment(s)) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, which a comment asked for: it waits for a person.`);
    else if (a.app === true) return;
    else if (!s.tutorial || !clearKind(s.kind, s.language ?? a?.language)) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, a ${s.kind} suggestion: only a change to one video's script, screens or voice is clear, or the app's words of one language other than English (then "language" names it). For a fault of the app itself, set "app": true.`);
    else if (fromComment(s)) problems.push(`accept[${n}].suggestion is ${shown(a?.suggestion)}, which a comment asked for: it waits for a person.`);
  });
  problems.push(...answerProblems(review, state));
  const placed = new Set(refs.map(([, ref]) => ref));
  for (const i of state.inputs ?? []) {
    if (!i.lookedAt && !placed.has(i.id)) problems.push(`Input ${i.id} (a ${i.kind}) is in no place: put it in a suggestion's inputs, in attach, or in looked with an outcome.`);
  }
  for (const key of keys) if (!placed.has(key)) problems.push(`code key ${shown(key)} is in no place: name it in the suggestion it is for.`);
  return [...problems, ...wordProblems(review)];
}

/** A "wait" that hands a person the search for a cause, not a choice. */
const FIND_WHY = /\b(find|check|see|look)( out| into)? why\b/i;
/** A "wait" that hands a person a change in the app that has one right answer, or asks only whether to make it. */
const APP_MUST = /\b(the app|the code|a screen of the app)( itself)? must change\b|\ba person must (fix|change|mend|correct)\b|\bchoose (if|whether) the app('s \w+)? (should change|must change|changes|needs)\b/i;
/** A "wait" that leaves a person nothing to choose: another change mended it, a film must come first, or nothing is wrong. */
const NO_CHOICE = /\b(no (new|newer) film|(wait for|until) (one|a (new|newer) film|the next film|a film)|already (mends?|mended|fixed)|(can|may|should) reject|reject this|nothing (to change|is wrong|to do))\b/i;
/** A new suggestion that says itself that nothing is left to change. */
const NOTHING_LEFT = /\b(already (mends?|mended|fixed)|(need|have) to (change|do) nothing|no change to make|nothing (is left )?to change)\b/i;
/** What a look may hand to the agent team as a fault of the app (server/tutorialFeedback.ts, ops_tutorial_reviewed). */
const APP_KINDS = ['script', 'screen', 'voice', 'code'];
/** A change Claude accepted itself whose fix failed: its cause may be in the app, and no person has it. */
const failedAlone = (s) => s.decision === 'accepted' && s.clear === true && s.fix?.state === 'failed' && !s.app && !s.fixedBy;
/**
 * An accepted change that stopped and that Claude does not take again by itself: until its last try the look reads it
 * again too (docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md); then a developer has it.
 */
const stoppedChange = (s) => s.decision === 'accepted' && s.kind !== 'instruction' && !!s.tutorial && makes(s) && s.fix?.state === 'failed' && !s.app && !s.fixedBy
  && !fromComment(s) && !triesAgain(s.fix, Date.now(), FIX_TRIES);
const startsAgain = (s) => stoppedChange(s) && (s.fix.tries ?? FIX_TRIES) < FIX_TRIES;
/** Whether a comment on YouTube asked for a suggestion: a person answers it, never Claude. */
const fromComment = (s) => (s?.inputs ?? []).some((i) => i?.kind === 'comment');
/** The problem a suggestion is of: its lead's id, and for the app's words also the language, whose words mend alone. */
const problemOf = (s) => `${s.problem ?? s.id}${s.kind === 'code' ? ` ${s.language ?? ''}` : ''}`;
/** A fix in the app is on its way (an admin's Fix it, or Claude's hand-over): it mends every language's film. */
const inAppNow = (s) => !!s.app && !s.app.refilmAt;
/** A change to a problem that Claude makes, or takes next: its repeats wait for it. */
const onItsWay = (s) => s.decision === 'accepted' && makes(s) && !s.app && (!s.fix || ['working', 'open'].includes(s.fix.state) || (!s.fixedBy && triesAgain(s.fix, Date.now(), FIX_TRIES)));

/**
 * Every waiting problem the look left with no answer, and every answer that does not fit, each as a line Claude can
 * act on (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md). An answer is `accept`, `gone` or
 * `waits`. One `accept` or `waits` answers for the problem's repeats too, and so does a change on its way; `gone`
 * answers only for the suggestion it names, since the fault can be gone in one language and not in another. A fix in
 * the app, on its way or asked for here (`accept` with `app`), answers for the problem in every language. A
 * suggestion that an admin edited, or that a comment asked for, needs no answer: a person has it.
 */
export function answerProblems(review, state) {
  const all = state.suggestions ?? [];
  const byId = new Map(all.map((s) => [s.id, s]));
  const problems = [];
  const named = (field) => entries(review, field).map((a) => a?.suggestion);
  const taken = new Map(all.filter(onItsWay).map((s) => [problemOf(s), s.id]));
  const lead = (s) => s.problem ?? s.id;
  const inApp = new Map(all.filter(inAppNow).map((s) => [lead(s), s.id]));
  entries(review, 'accept').forEach((a, n) => {
    const s = byId.get(a?.suggestion);
    if (!s || (s.decision && !(a.app === true ? failedAlone(s) : startsAgain(s)))) return;
    if (inApp.has(lead(s))) {
      problems.push(`accept[${n}].suggestion is ${shown(a.suggestion)}, but ${inApp.get(lead(s))} is the same problem and the agent team fixes the app for it: leave this one out.`);
      return;
    }
    if (a.app === true) {
      const moving = all.find((o) => lead(o) === lead(s) && ['working', 'open'].includes(o.fix?.state));
      if (moving) problems.push(`accept[${n}].suggestion is ${shown(a.suggestion)}, but Claude makes a change to the video for ${moving.id}, the same problem: leave this one out until that change ends.`);
      else inApp.set(lead(s), s.id);
      return;
    }
    const key = problemOf({ ...s, language: s.language ?? a.language ?? null });
    if (taken.has(key)) problems.push(`accept[${n}].suggestion is ${shown(a.suggestion)}, but ${taken.get(key)} is the same problem and Claude makes that change: accept one of them.`);
    else taken.set(key, s.id);
  });
  for (const field of ['gone', 'waits']) {
    named(field).forEach((id, n) => {
      const s = byId.get(id);
      const open = s && (!s.decision || (field === 'gone' ? s.decision === 'accepted' && s.fix?.state === 'failed' : startsAgain(s)));
      if (!open) problems.push(`${field}[${n}].suggestion is ${shown(id)}, which is no waiting suggestion's id in state.json.`);
      else if (field === 'gone' && fromComment(s)) problems.push(`gone[${n}].suggestion is ${shown(id)}, which a comment asked for: it waits for a person.`);
    });
  }
  // Why a video's step does what it does is Claude's to find out, with the script, the pictures and main: no choice of a person.
  entries(review, 'waits').forEach((w, n) => {
    const s = byId.get(w?.suggestion);
    if (['script', 'screen', 'voice'].includes(s?.kind) && FIND_WHY.test(w?.why ?? '')) problems.push(`waits[${n}].why asks a person to find a cause. That is your work: read the video's script, its pictures and the app on main, then put ${shown(w.suggestion)} in accept, or say what the person must choose between.`);
  });
  // A fault of the app with one right answer is no choice either: the agent team mends it, and waits where a choice is left.
  entries(review, 'waits').forEach((w, n) => {
    const s = byId.get(w?.suggestion);
    const why = w?.why ?? '';
    if (s && !fromComment(s) && (APP_MUST.test(why) || (s.kind === 'code' && FIND_WHY.test(why)))) problems.push(`waits[${n}].why hands a person a fault of the app. That is the agent team's work: put ${shown(w.suggestion)} in accept with "app": true, or say what the person must choose between.`);
  });
  entries(review, 'waits').forEach((w, n) => {
    if (NO_CHOICE.test(w?.why ?? '')) problems.push(`waits[${n}].why leaves a person nothing to choose. When a change on main mended ${shown(w.suggestion)} and no film shows it yet, put it in mended with its "sha"; when a film shows it, or when the app does this on purpose, in gone (with "sha", or with the "lines" that show it).`);
  });
  entries(review, 'suggestions').forEach((s, n) => {
    if (NOTHING_LEFT.test(`${s?.title ?? ''}\n${String(s?.detail ?? '').split(/^For the fix:/m)[0]}`)) problems.push(`suggestions[${n}] asks for no change: ${shown(s.title)}. Leave it out. Put its films in mended, { "tutorial": ${JSON.stringify(s.tutorial ?? null)}, "sha": "<the change on main that mended it>" }.`);
  });
  const places = [...named('accept'), ...named('gone'), ...named('waits'), ...named('mended').filter(Boolean)];
  for (const id of new Set(places.filter((x, i) => x && places.indexOf(x) !== i))) problems.push(`${id} has more than one answer: name it once, in accept, gone, mended or waits.`);
  const waits = new Set([...named('waits'), ...named('mended')].map((id) => byId.get(id)).filter(Boolean).map(problemOf));
  const answered = new Set(places);
  for (const s of all) {
    const stopped = startsAgain(s);
    if (!stopped && (s.decision || s.editedAt || !s.tutorial || !['script', 'screen', 'voice', 'code'].includes(s.kind) || fromComment(s))) continue;
    if (answered.has(s.id) || inApp.has(lead(s)) || taken.has(problemOf(s)) || waits.has(problemOf(s))) continue;
    problems.push(`Suggestion ${s.id} (${s.tutorial}, ${s.language ?? 'en'}: ${shown(s.title)}) ${stopped ? 'is an accepted change that stopped, with no answer: put it in accept with "how"' : 'waits with no answer: put it in accept'}, gone, mended or waits.`);
  }
  return problems;
}

/**
 * The failed and held films of the last film run that no suggestion answers, as many as one look takes
 * (server/tutorialStages.ts; the number is a setting on the ops dashboard), and how many there are.
 */
export async function toAnswer(state, films) {
  const { filmsToAnswer, settingsOf } = await import('../server/tutorialStages.ts');
  const files = existsSync(films) ? readdirSync(films).filter((f) => /^status-[A-Za-z-]{2,12}\.json$/.test(f)).sort().flatMap((f) => {
    try {
      const s = JSON.parse(readFileSync(join(films, f), 'utf8'));
      return typeof s?.language === 'string' && typeof s.at === 'string' && Array.isArray(s.videos) ? [s] : [];
    } catch { return []; }
  }) : [];
  const all = filmsToAnswer(files, state.suggestions ?? [], Array.isArray(state.notUp) ? state.notUp : []);
  return { films: all.slice(0, settingsOf(state.settings).lookFilms), waiting: all.length };
}

/** The films that came in from a fix's test (e2e/tutorials/take-test-films.ts), whose pictures are in that test's run. */
function testRuns(dir) {
  const films = join(dir, 'films');
  for (const f of existsSync(films) ? readdirSync(films).filter((x) => /^status-[A-Za-z-]{2,12}\.json$/.test(x)) : []) {
    let status;
    try { status = readJson(join(films, f)); } catch { continue; }
    if (f !== `status-${status?.language}.json`) continue;
    for (const v of Array.isArray(status.videos) ? status.videos : []) if (Number.isInteger(v?.testFilm?.run) && VIDEO.test(v.tutorial ?? '')) console.log(`${v.testFilm.run} ${status.language} ${v.tutorial}`);
  }
}

/**
 * Each of those films the look says nothing about, as a line Claude can act on. A film that older suggestions may be
 * about (`waiting`) is answered by a new suggestion, or by `sameFault`, which names the one whose fault it shows.
 * `mended`: the films whose fault a change on main mended since (tutorial-review-gone.mjs mendedNow); they need no more.
 */
export function filmProblems(review, films, mended = []) {
  const said = entries(review, 'suggestions'), same = entries(review, 'sameFault');
  return films.filter((f) => !said.some((s) => s?.tutorial === f.tutorial && (!s.language || s.language === f.language))
    && !mended.some((m) => m.tutorial === f.tutorial && m.language === f.language)
    && !same.some((s) => s?.tutorial === f.tutorial && s.language === f.language && f.waiting?.includes(s.suggestion)))
    .map((f) => f.waiting ? `The ${f.language} film of ${f.tutorial} ${f.tonight === 'held' ? 'was held' : 'failed'} after ${f.waiting.join(', ')} ${f.waiting.length === 1 ? 'was' : 'were'} written. Look at what stopped this film: the same fault goes in "sameFault" as { "tutorial": ${JSON.stringify(f.tutorial)}, "language": ${JSON.stringify(f.language)}, "suggestion": "<that one's id>" }; another fault is a new suggestion.` : `The ${f.language} film of ${f.tutorial} ${f.tonight === 'held' ? 'was held' : 'failed'} and no suggestion is about it: find the cause and add one, with "language": ${JSON.stringify(f.language)}, or with no language when the same change mends it in every language.`);
}

/** Writes to-answer.json for Claude: the films this look must answer. */
async function writeToAnswer(dir) {
  const { films, waiting } = await toAnswer(readJson(join(dir, 'state.json')), join(dir, 'films'));
  writeFileSync(join(dir, 'to-answer.json'), JSON.stringify(films, null, 2));
  console.log(`${waiting} failed or held films have no answer; this look takes ${films.length}`);
}

/** Each `gone` entry whose fault really is gone, and a line for each one that is not proven (tutorial-review-gone.mjs). */
async function goneChecked(review, state, films) {
  if (!entries(review, 'gone').length) return { gone: [], problems: [], unsaid: [] };
  const { provenGone } = await import('./tutorial-review-gone.mjs');
  return provenGone(entries(review, 'gone'), state.suggestions ?? [], films, { git, isAncestor });
}

/** The `mended` entries that hold, and a line for each that does not (tutorial-review-gone.mjs). */
async function mendedChecked(review, state, films) {
  if (!entries(review, 'mended').length) return { mended: [], films: [], problems: [] };
  const { mendedNow } = await import('./tutorial-review-gone.mjs');
  const statusOf = (language) => { try { return readJson(join(films, `status-${language}.json`)); } catch { return null; } };
  return mendedNow(entries(review, 'mended'), state.suggestions ?? [], (await toAnswer(state, films)).films, statusOf, {
    mergedAt: (sha) => (isAncestor(sha) ? git('show', '-s', '--format=%cI', sha).trim() : null),
    filesOf: (sha) => git('show', '-m', '--first-parent', '--name-only', '--format=', sha).split('\n').filter(Boolean)
  });
}

/**
 * The words an admin reads on a card that break the standard (docs/card-words.md): a suggestion's title, the part of
 * its detail before "For the fix:", and each picture's caption, new or written again. Claude mends them with the rest.
 * The detail also starts from the people (docs/card-words.md, "Start from the people"; Caleb Koster, 2026-12-15: the
 * rules of the fix team reach every agent): its first sentence names who watches or uses it, a translator, an admin,
 * a viewer, and the first two what that person does or sees.
 */
export function wordProblems(review) {
  const plainPart = (d) => String(d ?? '').split(/^For the fix:/m)[0];
  const words = (where, text, max) => [...cardWordProblems(text, max ? { max } : {}),
    ...(/\.detail/.test(where) ? peopleProblems(text) : [])].map((p) => `${where}: ${p}`);
  const pics = (where, list) => (Array.isArray(list) ? list : []).flatMap((x, k) => words(`${where}.pictures[${k}].caption`, x?.caption, 50));
  return [
    ...entries(review, 'suggestions').flatMap((x, n) => [...words(`suggestions[${n}].title`, x?.title, 20), ...words(`suggestions[${n}].detail (the part before "For the fix:")`, plainPart(x?.detail)), ...pics(`suggestions[${n}]`, x?.pictures)]),
    ...entries(review, 'waits').flatMap((x, n) => words(`waits[${n}].why`, x?.why)),
    ...entries(review, 'pictures').flatMap((x, n) => [...(x?.title ? words(`pictures[${n}].title`, x.title, 20) : []), ...(x?.detail ? words(`pictures[${n}].detail`, plainPart(x.detail)) : []), ...pics(`pictures[${n}]`, x?.pictures)])
  ];
}

// ---- the pictures a look names (decisions.md 186, amended 2026-11-17) --------------------------------

/** A picture's size at most (server/tutorialFeedback.ts PICTURE_MAX.bytes), its caption's length, and how many a suggestion has. */
export const PICTURE_LIMITS = { bytes: 3 * 1024 * 1024, caption: 300, pictures: 6 };
/**
 * Where a picture is in the last film run's folder (.tutorial-review/films/, the tutorials-<language> artifact):
 * a step's screen (steps/NN.png), a still the frame check found wrong (check/NN.jpg) or the screen where a film
 * stopped (failed-step-N.png). Nothing else is a picture.
 */
const PICTURE_PATH = /^([a-z]{2,3}(?:-[A-Z][a-z]{3})?)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(?:steps\/(\d{1,3})\.png|check\/(\d{1,3})\.jpg|failed-step-(\d{1,3})\.png)$/;

/** What a picture's path says: its language, video, kind and number; null when it is no picture of a film run. */
export function pictureOf(file) {
  const path = String(file ?? '').trim().replace(/^(?:\.\/)?(?:\.tutorial-review\/)?(?:films\/)?/, '');
  const m = PICTURE_PATH.exec(path);
  if (!m) return null;
  const [, language, tutorial, step, still, stopped] = m;
  return { path, language, tutorial, kind: step ? 'step' : still ? 'still' : 'stopped', n: Number(step ?? still ?? stopped), ext: still ? 'jpg' : 'png' };
}

/** A PNG's or a JPEG's first bytes. */
const isImage = (bytes, ext) => ext === 'png'
  ? bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  : bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

const isRing = (r) => Array.isArray(r) && r.length === 4 && r.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1)
  && r[2] > 0 && r[3] > 0 && r[0] + r[2] <= 1.001 && r[1] + r[3] <= 1.001;

/**
 * The look with each picture named by its bytes' hash, as the Worker takes it, and the files to send. Claude names
 * a picture by its path in the film run's folder (`file`); this reads it, checks it is a PNG or JPEG the film run
 * made (`known`: the hashes listed before Claude ran, when given), and adds its language, video, kind, number and,
 * for a still, its time in the film (check.json). A picture that cannot be used is left out, with a line saying
 * why, so it never stops the look.
 */
export function withPictures(review, films, known = null) {
  const files = new Map();
  const problems = [];
  const stillTimes = new Map();
  const stillAt = (language, tutorial, n) => {
    const key = `${language}/${tutorial}`;
    if (!stillTimes.has(key)) {
      try {
        stillTimes.set(key, JSON.parse(readFileSync(join(films, language, tutorial, 'check.json'), 'utf8')).stills ?? []);
      } catch {
        stillTimes.set(key, []);
      }
    }
    const t = stillTimes.get(key)[n - 1]?.t;
    return typeof t === 'number' && Number.isFinite(t) && t >= 0 ? t : undefined;
  };
  const convert = (list, where) => (Array.isArray(list) ? list : []).flatMap((p, k) => {
    const at = `${where}.pictures[${k}]`;
    const of = pictureOf(p?.file);
    if (!of) {
      problems.push(`${at}.file is ${shown(p?.file)}: name a picture in .tutorial-review/films/ as <language>/<video>/steps/NN.png, <language>/<video>/check/NN.jpg or <language>/<video>/failed-step-N.png.`);
      return [];
    }
    const caption = typeof p.caption === 'string' ? p.caption.trim() : '';
    if (!caption || caption.length > PICTURE_LIMITS.caption) {
      problems.push(`${at}.caption: say in at most ${PICTURE_LIMITS.caption} characters what to look at in ${of.path}.`);
      return [];
    }
    let bytes;
    try {
      bytes = readFileSync(join(films, of.path));
    } catch {
      problems.push(`${at}.file ${of.path} is not in .tutorial-review/films/: the last film run has no such picture. Pick one that is there.`);
      return [];
    }
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length > PICTURE_LIMITS.bytes || !isImage(bytes, of.ext) || (known && !known.has(sha))) {
      problems.push(`${at}.file ${of.path} is not a picture the film run made.`);
      return [];
    }
    const name = `${sha}.${of.ext}`;
    files.set(name, join(films, of.path));
    const ring = p.ring === undefined || p.ring === null ? undefined : isRing(p.ring) ? p.ring : null;
    if (ring === null) problems.push(`${at}.ring is ${shown(p.ring)}: give [x, y, width, height], each a part of the picture from 0 to 1, from its top left, inside it; or leave the ring out.`);
    const seconds = of.kind === 'still' ? stillAt(of.language, of.tutorial, of.n) : undefined;
    return [{ picture: name, language: of.language, tutorial: of.tutorial, kind: of.kind, n: of.n, ...(seconds === undefined ? {} : { at: seconds }), caption, ...(ring ? { ring } : {}) }];
  });
  const many = (list, where) => {
    const out = convert(list, where);
    if (out.length > PICTURE_LIMITS.pictures) problems.push(`${where}.pictures: at most ${PICTURE_LIMITS.pictures}; the first ${PICTURE_LIMITS.pictures} are kept.`);
    return out.slice(0, PICTURE_LIMITS.pictures);
  };
  const suggestions = entries(review, 'suggestions').map((s, n) => (isObj(s) && s.pictures !== undefined ? { ...s, pictures: many(s.pictures, `suggestions[${n}]`) } : s));
  const pictures = entries(review, 'pictures').flatMap((e, n) => {
    if (!isObj(e)) return [e];
    const shown2 = many(e.pictures, `pictures[${n}]`);
    return shown2.length || hasWords(e) ? [{ ...e, pictures: shown2 }] : [];
  });
  return { review: { ...review, suggestions, ...(review?.pictures !== undefined ? { pictures } : {}) }, files, problems };
}

/** A `pictures` entry that also says a waiting suggestion's words again. */
const hasWords = (e) => isObj(e) && (e.title !== undefined || e.detail !== undefined);

/**
 * Pictures for a suggestion made before, each as a line Claude can act on when the database would skip it: `now`
 * for a suggestion that has no pictures or still waits for a person, `after` only for one whose fix was merged.
 * New words (`title`, `detail`) only for one that waits for a person and that no admin edited.
 */
export function picturePlaces(review, state) {
  const byId = new Map((state.suggestions ?? []).map((s) => [s.id, s]));
  return entries(review, 'pictures').flatMap((e, n) => {
    const s = byId.get(e?.suggestion);
    if (!s) return [`pictures[${n}].suggestion is ${shown(e?.suggestion)}, which is no suggestion's id in state.json.`];
    if ((e.when ?? 'now') === 'after' && s.fix?.state !== 'merged') return [`pictures[${n}]: "after" pictures are only for a suggestion whose fix was merged; ${s.id} has ${s.fix ? `a fix that is ${s.fix.state}` : 'no fix'}.`];
    if ((e.when ?? 'now') === 'now' && s.decision && (s.pictures ?? []).length) return [`pictures[${n}]: ${s.id} has its pictures already and was answered; leave it.`];
    if (hasWords(e) && (s.decision || s.editedAt)) return [`pictures[${n}]: new words only for a suggestion that waits for a person and that no admin edited; ${s.id} was ${s.decision ? 'answered' : 'edited by an admin'}. Leave out title and detail.`];
    return [];
  });
}

/** The hashes of the pictures the film run made, listed before Claude ran (one `sha256sum` line each), or null. */
export function knownPictures(file) {
  if (!file || !existsSync(file)) return null;
  return new Set(readFileSync(file, 'utf8').split('\n').map((l) => /^([0-9a-f]{64})\s/.exec(l)?.[1]).filter(Boolean));
}

async function check(dir) {
  const file = join(dir, 'problems.txt');
  rmSync(file, { force: true });
  let problems;
  try {
    const written = JSON.parse(readFileSync(join(dir, 'review.json'), 'utf8'));
    const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    const changes = JSON.parse(readFileSync(join(dir, 'changes.json'), 'utf8'));
    const { review, problems: pictureProblems } = withPictures(written, join(dir, 'films'), knownPictures(process.env.PICTURES_KNOWN));
    const mended = await mendedChecked(review, state, join(dir, 'films'));
    problems = [...await problemsOf(review, state, changes, git('rev-parse', 'HEAD').trim(), process.env), ...pictureProblems, ...picturePlaces(review, state), ...mended.problems, ...filmProblems(review, (await toAnswer(state, join(dir, 'films'))).films, mended.films), ...(await goneChecked(review, state, join(dir, 'films'))).problems];
  } catch (e) {
    problems = [`review.json could not be read: ${e instanceof Error ? e.message.slice(0, 200) : e}. Write it as one JSON object, as the skill says.`];
  }
  if (problems.length) writeFileSync(file, problems.join('\n') + '\n');
  for (const p of problems) console.log(`::warning title=Tutorial review::${p.replace(/[\r\n%]/g, ' ')}`);
  console.log(problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'} in the look, in ${file}` : 'the look is fine');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `problems=${problems.length ? 'yes' : 'no'}\n`);
}

// A token lasts some minutes: one serves a look's pictures and the look.
const token = () => oidcToken(AUDIENCE, { workflow: 'tutorial-review.yml', keepMs: 120_000 });

async function call(method, body, path = '') {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${API}${path}: HTTP ${res.status} ${text.slice(0, 500)}`);
  return JSON.parse(text);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const isAncestor = (sha) => {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

async function fetchState(dir) {
  mkdirSync(dir, { recursive: true });
  const state = await call('GET');
  const last = state.last?.sha;
  const range = last && isAncestor(last) ? [`${last}..HEAD`] : [`--since=${FIRST_DAYS}.days`, 'HEAD'];
  const log = git('log', '--first-parent', '--format=%H%x09%cI%x09%s', ...range, '--', ...APP_PATHS);
  const changes = changesOf(log, (sha) => git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean));
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state, null, 2));
  writeFileSync(join(dir, 'changes.json'), JSON.stringify(changes, null, 2));
  const open = state.inputs.filter((i) => !i.lookedAt).length;
  console.log(`open: ${state.inputs.length} inputs (${open} not looked at yet), ${state.suggestions.filter((s) => !s.decision).length} suggestions waiting; ${changes.length} changes since ${last ? last.slice(0, 8) : `${FIRST_DAYS} days ago`}`);
}

/** Sends a picture to the Worker, which keeps it by its hash; true when it is there. */
async function sendPicture(name, path) {
  const bytes = readFileSync(path);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`${API}/pictures/${name}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${await token()}`, 'content-type': name.endsWith('.png') ? 'image/png' : 'image/jpeg', 'content-length': String(bytes.length) },
      body: bytes
    }).catch(() => null);
    if (res?.ok) return true;
    if (res && res.status < 500) {
      console.log(`::warning::picture ${name}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      return false;
    }
  }
  console.log(`::warning::picture ${name}: the Worker did not answer`);
  return false;
}

async function send(dir) {
  const written = JSON.parse(readFileSync(join(dir, 'review.json'), 'utf8'));
  const { review: named, files, problems } = withPictures(written, join(dir, 'films'), knownPictures(process.env.PICTURES_KNOWN));
  for (const p of problems) console.log(`::warning title=Tutorial review picture::${p.replace(/[\r\n%]/g, ' ')}`);
  const sent = new Set();
  for (const [name, path] of files) if (await sendPicture(name, path)) sent.add(name);
  // A picture the Worker did not keep is left out: a card never shows a picture that is not there.
  const keep = (list) => (Array.isArray(list) ? list.filter((p) => sent.has(p.picture)) : list);
  const review = {
    ...named,
    suggestions: entries(named, 'suggestions').map((s) => (isObj(s) && Array.isArray(s.pictures) ? { ...s, pictures: keep(s.pictures) } : s)),
    ...(named.pictures !== undefined ? { pictures: entries(named, 'pictures').map((e) => ({ ...e, pictures: keep(e.pictures) })).filter((e) => e.pictures.length || hasWords(e)) } : {})
  };
  if (files.size) console.log(`pictures: ${sent.size} of ${files.size} sent`);
  // Only what a named change or a film that no longer stops bears out ends a problem, and only when a second Claude agrees.
  if (named.gone !== undefined) {
    const { gone, problems: refused, unsaid } = await goneChecked(named, readJson(join(dir, 'state.json')), join(dir, 'films'));
    review.gone = gone;
    for (const p of [...refused, ...unsaid]) console.log(`::warning title=Tutorial review::${p.replace(/[\r\n%]/g, ' ')}`);
  }
  if (named.mended !== undefined) {
    const { mended, problems: refused } = await mendedChecked(named, readJson(join(dir, 'state.json')), join(dir, 'films'));
    review.mended = mended;
    for (const p of refused) console.log(`::warning title=Tutorial review::${p.replace(/[\r\n%]/g, ' ')}`);
  }
  const done = await call('POST', withRun(review, git('rev-parse', 'HEAD').trim(), process.env));
  console.log(`sent: ${done.code} code changes, ${done.looked} looked at, ${done.suggested} suggestions${done.pictured ? `, pictures for ${done.pictured} more` : ''}${done.accepted ? `, ${done.accepted} waiting suggestions accepted as clear` : ''}${done.gone ? `, ${done.gone} problems gone` : ''}${done.mended ? `, ${done.mended} mended by another change` : ''}${done.waits ? `, ${done.waits} wait for a person` : ''}${done.skipped ? `, ${done.skipped} ids the database did not know` : ''}`);
  if (done.skipped) console.log(`::warning::${done.skipped} inputs or suggestions named in review.json were not found`);
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const output = (values) => {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
};

/**
 * Which pull requests were merged or closed since, which are closed now because their checks failed or
 * they waited a day (their fix failed), and the accepted changes of a few videos started (only with a Claude
 * token: without one the look says so): each video's as <dir>/<id>.json, and their ids as the step's `fixes`
 * output. `merged` is yes when one merged since: its test film is then the video's new film (the job `films`).
 * Prints ids and videos only: the logs are public.
 */
async function queue(dir) {
  mkdirSync(dir, { recursive: true });
  const waiting = await call('GET', undefined, '/fixes');
  const updates = [];
  // Fixes whose test film passed: auto-merge is turned on below, with LangQuest's GitHub App.
  const ready = [];
  const { alreadyPassed, askClaude, passedNote, readTestFilm } = await import('./tutorial-review-test.mjs');
  const { afterMerge, groupsOf, takeOf, withoutFixes } = await import('./tutorial-review-group.mjs');
  // One pull request can be for several problems of its video.
  const byPr = new Map();
  for (const o of waiting.open ?? []) byPr.set(o.pr, [...(byPr.get(o.pr) ?? []), o]);
  for (const [pr, problems] of byPr) {
    const { at, tutorial } = problems[0];
    const ids = problems.map((p) => p.id);
    const got = await github('GET', `/pulls/${pr}`);
    if (got.status !== 200) {
      console.log(`::warning::PR ${pr}: GitHub answered ${got.status}`);
      continue;
    }
    const state = prStateOf(got.json);
    if (state) {
      updates.push(...(state === 'merged' ? afterMerge(ids, got.json.body) : ids.map((id) => ({ id, state, note: null }))).map((u) => ({ ...u, pr })));
      if (state === 'merged') output({ merged: 'yes' });
      continue;
    }
    const runs = await github('GET', `/commits/${got.json.head?.sha}/check-runs?check_name=gate&per_page=20`);
    let why = openVerdict(runs.status === 200 ? runs.json.check_runs : [], at);
    let note = why ? fixNote(/did not merge/.test(why) ? 'tooSlow' : 'checksFailed', '', why) : null;
    // A fix opened since 2026-12-14 waits for its test film before auto-merge (decisions.md 186, amended then).
    const branch = ids.map(fixBranch).find((b) => b === got.json.head?.ref);
    if (!why && !got.json.auto_merge && branch) {
      const films = await github('GET', `/actions/workflows/tutorials.yml/runs?branch=${encodeURIComponent(branch)}&event=workflow_dispatch&per_page=10`);
      // Only this pull request's own test: a closed try used the same branch.
      const list = films.status === 200 ? (films.json.workflow_runs ?? []).filter((r) => r.head_sha === got.json.head.sha) : [];
      const verdict = testVerdict(list);
      if (verdict?.passed || (verdict && alreadyPassed(got.json.body, verdict.url))) ready.push({ pr });
      else if (verdict) {
        // Not green: another fault in the video, or in another language, can be the reason. The change passes when a
        // fault it is for is gone and it made no new one (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).
        const film = await readTestFilm(problems, pr, verdict.run);
        if (!film) console.log(`::warning::PR ${pr}: nobody could say yet whether its fault is gone in the test film; the next fix run asks again`);
        else if (film.passed) {
          const others = (film.others ?? []).filter((o) => !DISGUISE.test(o));
          const left = (film.left ?? []).map((l) => {
            const title = problems.find((p) => p.id === l.id)?.title ?? '';
            return DISGUISE.test(`${title} ${l.why}`) ? { id: l.id, why: 'Not said here: read it on the ops dashboard.' } : { ...l, title };
          });
          // The merge closes the issues that the body says it fixes: not those of the faults still there.
          const issues = left.length ? await issuesOf(left.map((l) => l.id)) : [];
          const patched = await github('PATCH', `/pulls/${pr}`, { body: `${withoutFixes(got.json.body, issues)}\n\n${passedNote({ ...film, others, left }, verdict.url)}` });
          if (patched.status === 200 || !left.length) ready.push({ pr });
          else console.log(`::warning::PR ${pr}: GitHub answered ${patched.status} to noting its test film; the next fix run asks again`);
        } else {
          why = `${cut(film.why, 700)}${verdict.url ? ` (${verdict.url})` : ''} The pull request is closed.`;
          note = fixNote(film.broke ? 'broke' : 'filmHeld', '', why);
        }
      } else if (!list.length && films.status === 200 && Date.now() - Date.parse(at ?? '') > TEST_WAIT_MINUTES * 60_000 && VIDEO.test(tutorial ?? '')) {
        const files = await github('GET', `/pulls/${pr}/files?per_page=100`);
        if (files.status === 200) await dispatchTestFilm(branch, tutorial, files.json.map((f) => f.filename));
      }
    }
    if (!why) continue;
    const closed = await github('PATCH', `/pulls/${pr}`, { state: 'closed' });
    if (closed.status !== 200) {
      console.log(`::warning::PR ${pr}: GitHub answered ${closed.status} to closing it`);
      continue;
    }
    updates.push(...ids.map((id) => ({ id, state: 'failed', pr, note })));
  }
  for (const { pr } of ready) {
    if (!process.env.PR_TOKEN) {
      console.log(`::warning::PR ${pr}: its test film passed, but no token from LangQuest's GitHub App turns on auto-merge.`);
      continue;
    }
    try {
      execFileSync('gh', ['pr', 'merge', String(pr), '--auto', '-R', REPO], { env: { ...process.env, GH_TOKEN: process.env.PR_TOKEN }, stdio: 'inherit' });
      console.log(`PR ${pr}: its test film passed; auto-merge is on`);
    } catch {
      console.log(`::warning::PR ${pr}: its test film passed, but auto-merge was not turned on; the next fix run tries again.`);
    }
  }
  const refilmed = await refilm(waiting.refilm ?? []);
  const elsewhere = await fixedElsewhere(waiting.failed ?? []);
  const claude = process.env.HAS_CLAUDE_TOKEN === 'true';
  // One change for each video, with every accepted problem of it that waits, so that one new film shows them all mended.
  const fixable = claude && waiting.toFix?.length ? groupsOf(waiting.toFix, await suggestionsNow(), waiting.open ?? []) : [];
  // While the Claude plan is full no change is started, so none fails on a Claude that cannot start: each waits
  // for the plan (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md). Asked only when one waits.
  const full = fixable.length ? await planFull() : null;
  if (full) console.log(`::notice title=Claude plan full::The Claude plan is used up${full.until ? ` until ${full.until}` : ''}: the accepted changes of ${fixable.length} video${fixable.length === 1 ? ' wait' : 's wait'} for it.`);
  // The Worker's own number of videos at a time (ops.tutorial_settings); an older Worker gives only as many changes.
  const take = full ? [] : takeOf(fixable, waiting.fixChanges ?? 3, updates.length);
  const moved = updates.length;
  updates.push(...take.flat().map((s) => ({ id: s.id, state: 'working', pr: null })));
  const sending = updates.length || refilmed.length || elsewhere.length;
  const { results = [], refilmed: filmed = [], fixedElsewhere: known = [] } = sending ? await call('POST', { runUrl: runUrl(process.env), updates, refilmed, fixedElsewhere: elsewhere }, '/fixes') : {};
  refilmed.forEach((r, n) => console.log(`${r.id.slice(0, 8)}: PR ${r.pr} merged, the video is filmed again${filmed[n] === 'ok' ? '' : ` (${filmed[n]})`}`));
  elsewhere.forEach((r, n) => console.log(`${r.id.slice(0, 8)}: its change failed; PR ${r.pr} fixed it${r.file ? ` (${r.file})` : ''} and the video was filmed again${known[n] === 'ok' ? '' : ` (${known[n] ?? 'not sent'})`}`));
  updates.slice(0, moved).forEach((u, n) => console.log(`PR ${u.pr}: ${u.state}${u.note ? `: ${u.note}` : ''}${results[n] === 'ok' ? '' : ` (${results[n]})`}`));
  const ok = new Set(take.flat().filter((_, n) => results[moved + n] === 'ok').map((s) => s.id));
  const started = take.map((g) => g.filter((s) => ok.has(s.id))).filter((g) => g.length).map(([first, ...also]) => ({ ...first, scope: fixScope(first), ...(also.length ? { also } : {}) }));
  const plans = await sendPlans(started.flatMap((s) => [s, ...(s.also ?? [])]), askClaude);
  for (const s of started) for (const one of [s, ...(s.also ?? [])]) if (plans.has(one.id)) one.plan = plans.get(one.id);
  for (const s of started) writeFileSync(join(dir, `${s.id}.json`), JSON.stringify(s, null, 2));
  console.log(started.length ? `started: ${started.map((s) => `${s.id.slice(0, 8)} (${s.tutorial}${s.also ? `, ${s.also.length + 1} problems` : ''})`).join(', ')}` : full ? 'the Claude plan is full: no change started' : claude ? 'no accepted change waits' : 'no Claude token: no change started');
  output({ fixes: JSON.stringify(started.map((s) => s.id)), minutes: limit('change', 'limit') });
}

/**
 * What Claude reads each admin's instruction as, and the steps it chose for it, by id: sent to the instruction's card
 * before the change begins, and kept for the Claude that makes it (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
 * It is asked here because the job that makes the change holds no key to send them with. No failure here stops a change.
 */
async function sendPlans(suggestions, ask) {
  const { planChanges } = await import('./chosen-steps.mjs');
  const plans = await planChanges(suggestions, ask);
  if (!plans.length) return new Map();
  try {
    const { plans: kept = [] } = await call('POST', { runUrl: runUrl(process.env), updates: [], plans }, '/fixes');
    console.log(`Claude chose the steps for ${plans.length} instruction${plans.length === 1 ? '' : 's'}: ${kept.join(', ')}`);
  } catch (e) {
    console.log(`::warning::the steps did not go to the cards: ${e instanceof Error ? e.message : e}`);
  }
  return new Map(plans.map(({ id, kind, steps }) => [id, { kind, steps: steps.map((s) => s.words) }]));
}

/** Every suggestion the Worker knows, or none when it did not answer: a change then has only the problems that /fixes named. */
async function suggestionsNow() {
  const state = await call('GET').catch((e) => console.log(`::warning::the video's other problems: ${e instanceof Error ? e.message : e}`));
  return Array.isArray(state?.suggestions) ? state.suggestions : [];
}
const issuesOf = async (ids) => (await suggestionsNow()).filter((s) => ids.includes(s.id)).map((s) => s.issue);

/** The file a fix job leaves when the Claude plan refused its session before it did any work. */
const NO_START = 'no-start.json';
/**
 * Whether the team's Claude plan is full now (scripts/claude-plan.mjs): { until } or null. No reading, and no token
 * to ask with, is not a full plan. The plan's script is read only here, so the copies of this script need it only
 * where they queue or save a fix.
 */
async function planFull() {
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) return null;
  const { fullOf, readPlan } = await import('./claude-plan.mjs');
  const { reading } = await readPlan().catch(() => ({ reading: null }));
  return fullOf(reading);
}
/** Whether the session in this file was refused by the Claude plan before it did any work (scripts/claude-usage.mjs refusedOf). */
async function noStart(executionPath) {
  if (!executionPath || !existsSync(executionPath)) return false;
  try {
    const { messagesOf, refusedOf } = await import('./claude-usage.mjs');
    return refusedOf(messagesOf(readFileSync(executionPath, 'utf8'))) !== null;
  } catch {
    return false;
  }
}

/**
 * After Claude: what it changed, as a patch, and its fix.json, checked, in FIX_OUT. Runs nothing of the
 * change. The workflow runs it from a copy made before Claude, with GIT_DIR a copy of the repository
 * made then too, so nothing Claude wrote in the checkout (its .git included) runs here.
 */
async function fixPatch(dir) {
  const out = process.env.FIX_OUT || join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const path = join(dir, 'fix.json');
  // The Claude plan refused the session before it did any work (it filled after the queue's gate): the change did
  // not fail. The job `open` then tells the Worker nothing, and a later fix run takes the change again.
  if (!existsSync(path) && (await noStart(process.env.FIX_EXECUTION))) {
    writeFileSync(join(out, NO_START), '{}');
    console.log('the Claude plan refused Claude before it did any work: the change waits for the plan');
  }
  let raw = { noFix: 'Claude wrote no fix.json.', why: 'broke' };
  if (existsSync(path) && readFileSync(path).length < 100_000) {
    try {
      raw = readJson(path);
    } catch {
      raw = { noFix: 'fix.json is not JSON.', why: 'broke' };
    }
  }
  const fix = checkFix(raw);
  git('add', '-A', '--', '.', `:(exclude)${dir}`);
  const patch = git('diff', '--cached', '--binary');
  if (fix.already && patch) Object.assign(fix, { already: '', noFix: 'Claude said the video already does it, and changed it too.', why: 'broke', plain: '' });
  if (!fix.noFix && !fix.already && !patch) Object.assign(fix, { noFix: 'Claude changed no file.', why: 'broke', plain: '' });
  if (!fix.noFix && !fix.already && DISGUISE.test(`${patch}\n${fix.summary}`)) Object.assign(fix, { noFix: 'The change names the phone\'s disguise (decisions.md 171), which no video shows; a person makes it.', why: 'safety', plain: '' });
  writeFileSync(join(out, 'fix.json'), JSON.stringify(fix, null, 2));
  if (!fix.noFix && !fix.already) writeFileSync(join(out, 'fix.patch'), patch);
  console.log(fix.already ? 'no change needed' : fix.noFix ? 'no fix' : `a fix: ${patch.length} bytes`);
}

/**
 * Refuses a patch that changes more than a fix may (fixRefusal, with the suggestion's fixScope), adds code that
 * reaches outside the videos' steps (codeRefusal), or changes one language's app words other than by mending
 * texts that are there (wordsRefusal): the paths as git reads them, before it is applied. `suggestion` is the
 * suggestion's file, or the video's id (scope `video`).
 */
async function fixPaths(patchPath, suggestion) {
  const s = existsSync(suggestion ?? '') ? readJson(suggestion) : { tutorial: suggestion, clear: true, inputs: [{ kind: 'comment' }] };
  const video = s.tutorial;
  const scope = fixScope(s);
  const patch = readFileSync(patchPath);
  const paths = [...new Set([...pathsOf(git('apply', '--numstat', '-z', patchPath)), ...oldPathsOf(patch.toString('utf8'))])];
  const reason = fixRefusal(paths, patch.length, video, scope, s.language) ?? codeRefusal(patch.toString('utf8'), video) ?? wordsOf(patchPath, paths);
  if (reason) throw new Error(`refused the fix: ${reason}`);
  git('apply', '--check', patchPath);
  console.log(`the fix changes only what a fix may (${scope === 'words' ? `the words of ${s.language}` : scope === 'film' ? 'the video, the film code the videos share, other languages\' lines and one language\'s app words' : `${video} and its lines`}), and adds no code that reaches outside them`);
}

/** wordsRefusal for each app words file the patch changes: the file before, and after the patch, in an index of its own. */
function wordsOf(patchPath, paths) {
  const words = paths.filter((p) => WORDS_FILE.test(p));
  if (!words.length) return null;
  const index = join(process.env.RUNNER_TEMP ?? '/tmp', `tutorial-fix-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    execFileSync('git', ['read-tree', 'HEAD'], { env });
    execFileSync('git', ['apply', '--cached', patchPath], { env });
    for (const p of words) {
      const before = execFileSync('git', ['show', `HEAD:${p}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const after = execFileSync('git', ['show', `:${p}`], { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const why = wordsRefusal(before, after);
      if (why) return `${p}: ${why}`;
    }
    return null;
  } finally {
    rmSync(index, { force: true });
  }
}

/** After the second Claude: its verdict, checked, in VET_OUT. Runs nothing of the patch. */
function vetOut(dir) {
  const out = process.env.VET_OUT || join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const path = join(dir, 'verdict.json');
  let raw = {};
  if (existsSync(path) && readFileSync(path).length < 100_000) {
    try {
      raw = readJson(path);
    } catch {
      raw = {};
    }
  }
  const vet = checkVet(raw);
  writeFileSync(join(out, 'verdict.json'), JSON.stringify(vet, null, 2));
  console.log(vet.ok ? 'the second check passed the change' : 'the second check stopped the change');
}

/**
 * The fix, from the job that runs nothing of it: on its own branch, as a draft pull request, and the
 * Worker told; or the Worker told why there is none. Never runs npm or the patch's code, and git runs
 * no hook here (no npm install set one).
 */
async function fixOpen(dir, id) {
  if (!ID.test(id ?? '')) throw new Error(`not a suggestion: ${id}`);
  const { leftOut, problemsIn } = await import('./tutorial-review-group.mjs');
  const run = runUrl(process.env);
  const tellAll = async (updates) => {
    const { results } = await call('POST', { runUrl: run, updates: updates.map((u) => ({ pr: null, ...u })) }, '/fixes');
    updates.forEach((u, n) => console.log(`${u.id.slice(0, 8)}: ${u.state}${u.pr ? ` (PR ${u.pr})` : ''}${u.app ? ', the cause is in the app' : ''}${results?.[n] === 'ok' ? '' : `, which the Worker answered ${results?.[n]}`}`));
  };
  // The Claude plan refused the session before it did any work (fixPatch): nothing is told, so the change stays
  // "working" and a fix run takes it again after 3 hours, when the plan may have room.
  if (existsSync(join(dir, 'fix', NO_START))) return console.log(`${id.slice(0, 8)}: Claude could not start, its plan is used up; the change waits and is taken again`);
  const suggestion = readJson(join(dir, 'input', `${id}.json`));
  const fixPath = join(dir, 'fix', 'fix.json');
  const fix = existsSync(fixPath) ? checkFix(readJson(fixPath)) : { summary: '', noFix: 'The job that writes it failed.', already: '', why: 'broke', plain: '' };
  // Each problem of the video this change has no part in, with its own reason; the others go on together.
  const problems = problemsIn(suggestion);
  const out = leftOut(problems.map((p) => p.id), fix);
  if (out.length) await tellAll(out);
  const inIt = problems.filter((p) => !out.some((o) => o.id === p.id));
  if (!inIt.length) return;
  const tell = (state, pr, note) => tellAll(inIt.map((p) => ({ id: p.id, state, pr, note })));
  const patchPath = join(dir, 'fix', 'fix.patch');
  const checkPath = join(dir, 'check', 'check.json');
  const checks = checkResults(existsSync(checkPath) ? readJson(checkPath) : {});
  const vetPath = join(dir, 'vet', 'verdict.json');
  const vet = checkVet(existsSync(vetPath) ? readJson(vetPath) : {});
  // Why there is no fix, when it is the workflow that stopped it (docs/card-words.md).
  let why = 'broke';
  let reason = existsSync(patchPath) ? null : 'Its patch is missing.';
  if (!reason) {
    try {
      await fixPaths(patchPath, join(dir, 'input', `${id}.json`));
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
      why = 'safety';
    }
  }
  if (!reason && !vet.ok) [reason, why] = [`The second check stopped it: ${vet.why}`, 'safety'];
  if (!reason && !process.env.PR_TOKEN) [reason, why] = ['No token from LangQuest\'s GitHub App (secrets RELEASE_APP_ID and RELEASE_APP_PRIVATE_KEY), which opens the pull request.', 'noAccess'];
  const pull = reason ? null : fixPull({ ...inIt[0], ...(inIt.length > 1 ? { also: inIt.slice(1) } : {}) }, fix, checks, run, vet);
  if (pull && DISGUISE.test(`${pull.title}\n${pull.body}`)) [reason, why] = ['The pull request would name the phone\'s disguise (decisions.md 171); a person makes this change.', 'safety'];
  if (reason) return tell('failed', null, fixNote(why, '', cut(reason, 900)));
  const branch = fixBranch(id);
  if (git('ls-remote', '--heads', 'origin', branch).trim()) {
    // An earlier try left its branch. Its pull request is open: that one goes on. It is closed, or was never opened
    // (GitHub did not answer): the branch goes, and this try takes its place.
    const there = await openPullOf(branch);
    if (there.json) return tell('open', there.json.number, null);
    if (there.status !== 200) return tell('failed', null, fixNote('broke', '', `GitHub did not say whether the branch ${branch} of an earlier try has an open pull request (${there.status}).`));
    git('push', '-q', 'origin', '--delete', `refs/heads/${branch}`);
    console.log(`${id.slice(0, 8)}: took out ${branch}, which an earlier try left with no open pull request`);
  }
  git('checkout', '-q', '-b', branch);
  git('apply', '--index', patchPath);
  execFileSync('git', ['-c', `user.name=${FIX_BOT.name}`, '-c', `user.email=${FIX_BOT.email}`, 'commit', '--no-verify', '-q', '-F', '-'], {
    input: `${pull.title}\n\n${fix.summary}\n\nClaude's change for ${inIt.length > 1 ? `${inIt.length} accepted suggestions` : 'an accepted suggestion'}: ${run}\n`
  });
  git('push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
  // LangQuest's GitHub App opens it, so its checks start (a pull request the built-in token opens starts none).
  const made = await openPull(pull, branch, process.env.PR_TOKEN);
  // GitHub did not answer, four times: no fault of the change, so a later fix run tries it again.
  if (made.status === 0 || made.status >= 500) return tell('failed', null, fixNote('broke', '', `GitHub did not answer when the App opened the pull request (${made.status}, four tries).`));
  if (made.status !== 201) {
    console.log(`::error title=Needs you%3A tutorial fix pull request::GitHub answered ${made.status} (${String(made.json.message ?? '').slice(0, 200)}) to the App opening the fix for ${id}; the branch ${branch} is pushed. The App needs Pull requests write on this repository.`);
    return tell('failed', null, fixNote('noAccess', '', `GitHub did not let the App open the pull request (${made.status}); the branch ${branch} is pushed.`));
  }
  // The video is filmed from the branch as a test that puts nothing on YouTube; a later queue turns on auto-merge
  // once that film passed, or closes it (decisions.md 186, amended 2026-12-14). Merged, it is the video's new film.
  const paths = pathsOf(git('apply', '--numstat', '-z', patchPath));
  if (!(await dispatchTestFilm(branch, suggestion.tutorial, paths))) console.log(`::warning::PR ${made.json.number}: the test film did not start; a fix run asks for it again in ${TEST_WAIT_MINUTES} minutes.`);
  return tell('open', made.json.number, null);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir, arg] = process.argv.slice(2);
  const commands = { fetch: fetchState, 'to-answer': writeToAnswer, 'test-runs': testRuns, check, send, queue, 'fix-patch': fixPatch, 'fix-paths': fixPaths, 'vet-out': vetOut, 'fix-open': fixOpen };
  if (!dir || !Object.hasOwn(commands, command)) {
    console.error(`usage: node scripts/tutorial-review.mjs <${Object.keys(commands).join('|')}> <dir or patch> [suggestion or video]`);
    process.exit(2);
  }
  try {
    await commands[command](dir, arg);
  } catch (e) {
    console.error(`::error::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
