// The rules of the problem makers (scripts/app-agents/problem-makers.mjs), with no file, process or clock of their own:
// which areas a week looks at, what a situation and a test must have, when a failing test is proof that work is lost,
// and which findings go out. Tests: scripts/appAgentsProblems.test.ts.
import { cardWordProblems, foundFixProblems } from '../card-words.mjs';
import { MAX_FINDINGS, PRIORITIES } from './groups.mjs';

/** How many areas a week looks at, and how many situations the planner makes of them. */
export const AREAS_A_WEEK = 4;
export const SITUATIONS = 6;

/**
 * What goes wrong for people in the field, and where the code meets it. Four a week in this order, so that all of them
 * come by every six weeks and one week's four are unlike each other. `see`: where a session starts to read. Caleb
 * Koster, 2026-12-31: the agents use all the features of the app, in creative ways, within one or two organizations,
 * and only in ways that are at least somewhat possible for a real team.
 */
export const AREAS = [
  { key: 'full-phone', is: 'The phone has no room left while the app saves a recording, a note, a copy or its own list of work.', see: 'apps/mobile/src/recording, apps/mobile/src/sync/blobs.ts, apps/mobile/src/storage' },
  { key: 'wrong-date', is: 'The date of the phone is wrong by days or years, or someone corrects it between two pieces of work.', see: 'packages/core (the clock), packages/sync/src/syncClient.ts, scripts/fleet/scenarios/wrongDate.ts' },
  { key: 'two-phones', is: 'One person uses one account on two phones that are both offline, and works on the same passage.', see: 'packages/sync/src, packages/core/src/reducer.ts, packages/sync/test/fleet.test.ts' },
  { key: 'key-words', is: 'People work on key words, their recorded examples and word lists while others change the same words, offline or not.', see: 'apps/mobile/src/keyTerms, packages/core/src (key terms), packages/sync/src' },
  { key: 'free-space', is: 'The app or the person frees up room: files leave the phone, and later someone needs them.', see: 'packages/sync/src/fileLedger.ts, unsentFiles.ts, keptSweep.ts, apps/mobile/src/sync/lostFiles.tsx' },
  { key: 'closed-while-recording', is: 'The person or the phone closes the app during a recording, or between the steps of its save.', see: 'apps/mobile/src/recording/recordingJournal.ts, useTakeDelivery.ts, apps/mobile/src/sync/recoverRecordings.ts' },
  { key: 'days-offline', is: 'A team works for weeks with no network, then has a slow network for a short time.', see: 'packages/sync/src/durableOutbox.ts, transferWorker.ts, syncScheduler.ts, scripts/fleet/scenarios' },
  { key: 'backup-restore', is: 'A person restores a backup on a phone that has newer work, other work or another account.', see: 'packages/sync/src/backup*.ts, apps/mobile/src/backup' },
  { key: 'review-drafts', is: 'A reviewer or translator has a note, an answer or a voice note that is not sent yet, and something closes or changes the page.', see: 'apps/mobile/src/drafts, apps/mobile/src/reviewing, apps/mobile/src/checks' },
  { key: 'map-changes', is: 'An admin moves, splits, removes or numbers passages again, or changes the steps, while others have work on them that is not sent.', see: 'apps/mobile/src/map, apps/mobile/src/moves, apps/mobile/src/templates, packages/core/src/reducer.ts, packages/core/src/passage.ts' },
  { key: 'phone-call', is: 'A phone call, an alarm, a headset or another app takes the microphone during a recording.', see: 'apps/mobile/src/recording/useRecorder.ts, useHeldTake.ts, useSessionParts.ts, apps/mobile/src/audio/audioSession.ts' },
  { key: 'lost-answer', is: 'The server took the work, but its answer never reached the phone; or an upload stopped in the middle.', see: 'packages/sync/src/syncClient.ts, transferWorker.ts, sentLog.ts, apps/mobile/src/sync/serverTransport.ts' },
  { key: 'old-version', is: 'An old app version works beside a new one, or the app updates itself while work waits to be sent.', see: 'packages/sync/src/checkpoints.ts, serverCut.ts, apps/mobile/src/storage/savesBeforeRestart.ts, apps/mobile/src/appVersion' },
  { key: 'back-translation', is: 'Back translations, questions and answers in stages: a new version of the recording arrives while someone records or checks the back translation.', see: 'apps/mobile/src/recording/useBackTranslation*.ts, backTranslationParts.ts, apps/mobile/src/checks, packages/core/src/passage.ts' },
  { key: 'words-of-safety', is: 'The app says that work is saved, sent, backed up or safe to delete. Is that true at each moment it says so?', see: 'apps/mobile/src/sync/syncScreenModel.ts, uploadsModel.ts, savedHere.ts, packages/sync/src/waitingWork.ts, apps/mobile/src/backup/backupSignOut.ts' },
  { key: 'battery-dies', is: 'The battery dies in the middle of a save: some of the writes reached the phone\'s storage, and the last ones did not.', see: 'packages/sync/src/sqliteStore.ts, writeQueue.ts, apps/mobile/src/storage/phoneDriver.ts, apps/mobile/src/recording/recordingJournal.ts' },
  { key: 'language-switch', is: 'A person opens another passage, language or organization while a recording is being saved or sent.', see: 'apps/mobile/src/sync/openLanguage.ts, useLanguage.ts, languageWriter.ts, apps/mobile/src/recording/useTakeDelivery.ts' },
  { key: 'share-nearby', is: 'Two phones share work with no network, and the sharing stops in the middle; later both phones go online.', see: 'packages/sync/src/nearby*.ts, packages/sync/test/nearby*.test.ts' },
  { key: 'join-and-leave', is: 'A person joins, leaves, or works in two organizations, or a request to join waits, while work waits to be sent.', see: 'apps/mobile/src/invites, apps/mobile/src/org, apps/mobile/src/session, packages/sync/src/orgSession.ts, packages/core/src/membership*' },
  { key: 'other-person', is: 'A person signs out, is signed out, or gives the phone to someone else, while work waits to be sent.', see: 'apps/mobile/src/account, apps/mobile/src/auth, apps/mobile/src/backup/backupSignOut.ts, apps/mobile/src/sync/recoverRecordings.ts' },
  { key: 'edit-recording', is: 'A person cuts, joins, moves, cleans up or records again parts of a recording, and something stops that in the middle.', see: 'apps/mobile/src/recording (useCleanUp.ts, useWorkspace.ts, workspaceModel.ts, splitModel.ts), apps/mobile/src/audio/wavCut' },
  { key: 'removed-from-team', is: 'An admin removes a person or a language, or changes a role, while that person has work that is not sent.', see: 'packages/core/src/membership*, packages/sync/src/syncClient.ts, apps/mobile/src/sync/syncStanding.ts, apps/mobile/src/moves' },
  { key: 'microphone-taken-away', is: 'The phone refuses the microphone, or gives silence or an empty file, and the person does not see it.', see: 'apps/mobile/src/recording/askForMicrophone.ts, useMicrophoneUpkeep.ts, apps/mobile/src/diagnostics/recorderFaultModel.ts' },
  { key: 'quick-hands', is: 'A slow phone and a quick person: two taps, back before the save ends, record again at once, the app goes to the background.', see: 'apps/mobile/src/recording, apps/mobile/src/ui/repeatTap*, packages/sync/src/writeQueue.ts' }
];

/** The week a day is in, counted without a break over the years; it starts on Monday, as an ISO week does. */
export const weekOf = (date) => Math.floor((Math.floor(date.getTime() / 86_400_000) - 4) / 7);

/** The areas of a week: the next AREAS_A_WEEK of the list each week, around and around. */
export function areasOf(date, { areas = AREAS, each = AREAS_A_WEEK } = {}) {
  const from = weekOf(date) * each;
  return Array.from({ length: Math.min(each, areas.length) }, (_, i) => areas[(((from + i) % areas.length) + areas.length) % areas.length]);
}

/**
 * The last JSON object of a session's answer: the last ```json block, or else the last object that parses. Null when
 * there is none.
 */
export function jsonOf(text) {
  const s = String(text ?? '');
  const tryIt = (t) => { try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
  for (const block of [...s.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)].reverse()) {
    const v = tryIt(block[1]);
    if (v) return v;
  }
  const end = s.lastIndexOf('}');
  for (let i = s.indexOf('{'); i >= 0 && i < end; i = s.indexOf('{', i + 1)) {
    const v = tryIt(s.slice(i, end + 1));
    if (v) return v;
  }
  return null;
}

/**
 * The app has a second look that hides it. This repository, its logs and its artifacts are public, and that look
 * protects people: a situation, a test or a finding that touches it goes no further.
 */
const HIDDEN = /disguise|calculator|notepad/i;
export const touchesHidden = (v) => HIDDEN.test(typeof v === 'string' ? v : JSON.stringify(v ?? ''));

/** Where a maker's test goes: one file name for each level, chosen here and never by Claude. */
export const LEVELS = {
  sync: { dir: 'packages/sync/test', end: '.test.ts', does: 'the sync engine, also many phones on simulated time (vitest)' },
  app: { dir: 'apps/mobile/test', end: '.test.ts', does: 'the app\'s own code with the phone\'s native parts faked (vitest)' },
  ui: { dir: 'e2e/ui', end: '.spec.ts', does: 'the web app in a browser on the local server (Playwright)' }
};
export const testPath = (level, n) => `${LEVELS[level].dir}/problem${n}${LEVELS[level].end}`;
/** The level of a maker's file, or null when it is no maker's file. */
export const levelOfFile = (file) => Object.keys(LEVELS).find((k) => {
  const { dir, end } = LEVELS[k];
  return String(file).startsWith(`${dir}/problem`) && String(file).endsWith(end) && /^\d+$/.test(String(file).slice(`${dir}/problem`.length, -end.length));
}) ?? null;

const words = (v, max = 1200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const list = (v, max, each = 300) => (Array.isArray(v) ? v.map((x) => words(x, each)).filter(Boolean).slice(0, max) : []);

/** The situations in the planner's answer that have all their parts, each with a number and a name for its files. */
export function situationsOf(answer, { max = SITUATIONS, ui = false } = {}) {
  const all = Array.isArray(answer?.situations) ? answer.situations : [];
  const out = [];
  for (const s of all) {
    const it = {
      name: words(s?.name, 80), area: words(s?.area, 40) ?? '', who: words(s?.who, 120), goal: words(s?.goal, 160) ?? words(s?.name, 80), does: words(s?.does), wrong: words(s?.wrong),
      mustStayTrue: words(s?.mustStayTrue), possible: words(s?.possible, 400), suspect: words(s?.suspect) ?? '', where: list(s?.where, 8), startFrom: list(s?.startFrom, 4),
      level: Object.hasOwn(LEVELS, String(s?.level)) && (ui || s.level !== 'ui') ? s.level : 'app'
    };
    if (!it.name || !it.who || !it.does || !it.wrong || !it.mustStayTrue || !it.possible || touchesHidden(it)) continue;
    out.push({ n: out.length + 1, slug: slugOf(it.name, out.length + 1), ...it });
    if (out.length === max) break;
  }
  return out;
}

/** The week's theme, for the record on the ops dashboard: one to three sentences of the planner, or null. */
export const themeOf = (answer) => { const t = words(answer?.theme, 600); return t && !touchesHidden(t) ? t : null; };

/** A name for a situation's files: its number and its first words, at most 50 letters, never cut inside a word. */
export function slugOf(name, n) {
  const all = String(name).toLowerCase().replace(/[\u2019']/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  let s = '';
  for (const w of all) { if (`${s}-${w}`.length > 51) break; s = s ? `${s}-${w}` : w; }
  return `${n}-${s || 'situation'}`;
}

/** The words a decisive check starts with, so that code can tell it from a check of the set-up. */
export const DECISIVE = ['WORK LOST', 'UNTRUE WORDS'];
/** The issue carries the test's text (scripts/app-agents/findings.mjs MAX_TEST_CHARS), so it stays short. */
export const FILE_LIMIT = 24_000;

/** What a maker's test file lacks, before anything runs it. Empty when it keeps the form. */
export function testFileProblems(text) {
  const t = String(text ?? '');
  const out = [];
  if (!t.trim()) return ['The test file is empty or missing.'];
  if (t.length > FILE_LIMIT) out.push(`The test file has ${t.length} characters. Use ${FILE_LIMIT} or fewer.`);
  if (touchesHidden(t)) out.push('The test names a part of the app that this work leaves alone. Take it out.');
  if (!/\b(?:it|test)\(\s*['"`]CONTROL: /.test(t)) out.push('There is no test whose title starts with "CONTROL: ".');
  if ((t.match(/\b(?:it|test)\(\s*['"`]SITUATION: /g) ?? []).length !== 1) out.push('There must be exactly one test whose title starts with "SITUATION: ".');
  if (!DECISIVE.some((d) => t.includes(`${d}: `))) out.push('No check has a message that starts with "WORK LOST: " or "UNTRUE WORDS: ".');
  if (/\b(?:it|test|describe)\.(?:skip|only|todo|fails|fixme|fail|skipIf|runIf)\b/.test(t)) out.push('A test is marked skip, only, todo or fails. Take the mark out.');
  if (/\bretr(?:y|ies)\s*:/.test(t)) out.push('A test runs again when it fails. Take the retry out.');
  return out;
}

const plain = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
/** A message with what differs from run to run (ids, hashes, times) taken out. */
const steady = (s) => s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>').replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi, '<id>').replace(/\d{5,}/g, '<n>');

const roleOf = (title) => (/^CONTROL: /.test(title) ? 'control' : /^SITUATION: /.test(title) ? 'situation' : 'other');

function failureOf(message, file) {
  const text = plain(message);
  const first = text.split('\n').find((l) => l.trim()) ?? '';
  const place = new RegExp(`${file.split('/').at(-1).replace(/\./g, '\\.')}:(\\d+):\\d+`).exec(text)?.[1] ?? null;
  return { first: first.trim().slice(0, 600), line: place ? Number(place) : null, text: text.slice(0, 4000) };
}

/** The tests of a vitest or Playwright report (their JSON), each { title, role, ok, failures, picture }. */
export function testsOf(report, file) {
  const out = [];
  for (const r of report?.testResults ?? []) {
    for (const a of r.assertionResults ?? []) {
      out.push({ title: a.title, role: roleOf(a.title), ok: a.status === 'passed', failures: (a.failureMessages ?? []).map((m) => failureOf(m, file)), picture: null });
    }
  }
  const walk = (suite) => {
    for (const s of suite.specs ?? []) {
      const results = (s.tests ?? []).flatMap((t) => t.results ?? []);
      const errors = results.flatMap((r) => r.errors ?? []);
      const shot = results.flatMap((r) => r.attachments ?? []).find((a) => a.contentType === 'image/png' && a.path)?.path ?? null;
      out.push({ title: s.title, role: roleOf(s.title), ok: s.ok === true && results.length > 0 && results.every((r) => r.status === 'passed'), picture: shot,
        failures: errors.map((e) => { const f = failureOf(e.message, file); return { ...f, line: e.location?.line ?? f.line }; }) });
    }
    for (const c of suite.suites ?? []) walk(c);
  };
  for (const s of report?.suites ?? []) walk(s);
  return out;
}

/** What the runner said of a file it could not load at all: no test of it ran. */
const loadErrorOf = (report) => plain([...(report?.testResults ?? []).filter((r) => !(r.assertionResults ?? []).length).map((r) => r.message), ...(report?.errors ?? []).map((e) => e.message)]
  .filter(Boolean).join('\n')).trim().slice(0, 1500);

/** A failure that is one of the test's own checks about work or words: never a crash, a time that ran out or a fake with a part missing. */
function decisive(f, ui) {
  const said = DECISIVE.join('|');
  return ui ? new RegExp(`^(?:Error: )?(?:${said}): `).test(f.first) && /\bexpect\b/.test(f.text) : new RegExp(`^AssertionError: (?:${said}): `).test(f.first);
}

/** What a run printed that means its fakes or its set-up broke, although the test went on. */
const BROKEN_SETUP = [/\[vitest\] No "[^"]+" export is defined on the/, /Cannot find (?:module|package) '/, /Failed to resolve import/, /ERR_MODULE_NOT_FOUND/, /JavaScript heap out of memory/];

/**
 * What one run shows: 'fails' (the control holds and the situation fails on its own check), 'holds' (all pass), or null
 * with why it shows neither. `run` is { report, output, timedOut }.
 */
export function runShows(run, file) {
  if (run.timedOut) return { shows: null, why: 'The test did not end in time.', tests: [] };
  if (!run.report) return { shows: null, why: 'The test did not start.', tests: [] };
  const tests = testsOf(run.report, file);
  const say = (shows, why, more = {}) => ({ shows, why, tests, ...more });
  if (!tests.length) return say(null, `No test ran. ${loadErrorOf(run.report)}`.trim());
  const all = [plain(run.output), ...tests.flatMap((t) => t.failures.map((f) => f.text))].join('\n');
  const broken = BROKEN_SETUP.map((re) => re.exec(all)?.[0]).find(Boolean);
  if (broken) return say(null, `A part of the set-up is missing: ${broken}`);
  const controls = tests.filter((t) => t.role === 'control'), situations = tests.filter((t) => t.role === 'situation');
  if (!controls.length || situations.length !== 1) return say(null, 'The run has no control, or not exactly one situation.');
  if (!controls.every((t) => t.ok)) return say(null, 'The control fails, so the set-up is wrong or the check asks too much.');
  if (tests.some((t) => t.role === 'other' && !t.ok)) return say(null, 'A test that is neither the control nor the situation fails.');
  const s = situations[0];
  if (s.ok) return say('holds', '');
  const ui = levelOfFile(file) === 'ui';
  if (!s.failures.length || !s.failures.every((f) => decisive(f, ui))) return say(null, `The situation fails on something else than its check about work or words: ${s.failures[0]?.first ?? 'no message'}`);
  return say('fails', '', { failure: { ...s.failures[0], title: s.title }, picture: s.picture });
}

/** Whether two runs fail the same way: the same test, the same check on the same line, the same words. */
export function sameFailure(a, b) {
  return !!a && !!b && a.title === b.title && a.line !== null && a.line === b.line && steady(a.first) === steady(b.first);
}

/** The proof of a test that should fail: two runs in clean copies. { proven, why, failure, picture }. */
export function proofOf(runs, file) {
  const shown = runs.map((r) => runShows(r, file));
  const bad = shown.find((s) => s.shows !== 'fails');
  if (shown.length < 2 || bad) return { proven: false, why: bad ? (bad.shows === 'holds' ? 'The test passes in a clean copy.' : bad.why) : 'It did not run twice.' };
  if (!sameFailure(shown[0].failure, shown[1].failure)) return { proven: false, why: 'The two runs fail in different ways.' };
  return { proven: true, why: '', failure: shown[0].failure, picture: shown[1].picture ?? null };
}

/** What a maker sees of a run: each test, the first lines of its failure, what code says of it, and the end of the output. */
export function tellMaker(run, file, limit = 9000) {
  const r = runShows(run, file);
  const lines = r.tests.map((t) => `${t.ok ? 'PASS' : 'FAIL'}  ${t.title}${t.failures.map((f) => `\n${f.text.split('\n').filter((l) => !/node_modules\/|<anonymous>/.test(l)).slice(0, 24).map((l) => `      ${l}`).join('\n')}`).join('')}`);
  const verdict = r.shows === 'fails' ? 'The control holds and the situation fails on its own check: this counts as "breaks".'
    : r.shows === 'holds' ? 'All tests pass: this counts as "holds".' : `This run proves nothing yet: ${r.why}`;
  const head = `${verdict}\n\n${lines.join('\n')}`.slice(0, limit);
  return `${head}\n\nThe end of what the run printed:\n${plain(run.output).trim().slice(-Math.max(1500, limit - head.length))}`;
}

/** A priority from Claude's answer: a whole number from the list, or High. */
const priorityOf = (v) => (PRIORITIES.includes(Number(v)) ? Number(v) : 2);

/** The boxes of a finding's picture: 2 to 6, each with few words, with at least one broken step. Null when there are too few. */
export function boxesOf(v) {
  const boxes = (Array.isArray(v) ? v : []).map((b) => ({ text: words(b?.text, 90), broken: b?.broken === true })).filter((b) => b.text).slice(0, 6);
  if (boxes.length < 2) return null;
  if (!boxes.some((b) => b.broken)) boxes.at(-1).broken = true;
  return boxes;
}

/** What the words of a finding break in the card standard, its picture's boxes too. Each line names its field. */
export function wordProblems(f) {
  return [...foundFixProblems({ title: f.title, problem: f.problem }), ...cardWordProblems(f.change).map((p) => `change: ${p}`),
    ...(f.boxes ?? []).flatMap((b, i) => cardWordProblems(b.text, { max: 14 }).map((p) => `boxes[${i}].text: ${p}`))];
}

/** The judge's answer as a finding, or null with why not. */
export function judged(answer) {
  if (!answer || typeof answer.real !== 'boolean') return { finding: null, why: 'The judge gave no answer.' };
  const why = words(answer.why, 4000) ?? '';
  if (!answer.real) return { finding: null, why: why || 'The judge says that it is not real.' };
  const f = {
    title: words(answer.title, 120), problem: words(answer.problem, 900), shows: words(answer.shows, 1000), change: words(answer.change, 600),
    priority: priorityOf(answer.priority), perYear: Number(answer.perYear) > 0 ? Math.round(Number(answer.perYear)) : null, steps: list(answer.steps, 12), boxes: boxesOf(answer.boxes), cause: words(answer.cause, 200) ?? ''
  };
  if (!f.title || !f.problem || !f.shows || !f.change || !f.steps.length) return { finding: null, why: 'The judge says that it is real, but its answer lacks a part.' };
  if (touchesHidden(f)) return { finding: null, why: 'It touches a part of the app that this work leaves alone.' };
  return { finding: f, why };
}

/**
 * The findings that go out: the worst first, lost work before untrue words, then what the judge thinks happens most, one
 * for each cause (the file and function the judge names), at most `max`.
 */
export function chosen(findings, max = MAX_FINDINGS) {
  const rank = (f) => f.priority * 2 + (f.lost ? 0 : 1);
  const seen = new Set();
  return [...findings].sort((a, b) => rank(a) - rank(b) || (b.perYear ?? 0) - (a.perYear ?? 0)).filter((f) => {
    const key = f.cause.toLowerCase().replace(/\s+/g, '');
    if (key && seen.has(key)) return false;
    if (key) seen.add(key);
    return true;
  }).slice(0, max);
}

/** How a try ended, for its record: the work was safe, the work was lost or the app said something untrue, or the session gave no clear answer. */
const ENDED = { holds: 'done', 'breaks, but not real': 'done', found: 'stopped', breaks: 'stopped' };
const DID = { done: 'The agent played this in a test. The app kept the work.', stopped: 'The agent played this in a test. The work was lost, or the app said something that is not true.', failed: 'The agent did not get a clear answer.' };

/**
 * The record of one maker's session on the ops dashboard: who and what the situation was about, how it ended, and in one
 * or two sentences what was tried. The maker's own words count only when code agrees with how it ended and the words
 * keep the card standard. `finding` is the number of the finding it led to, `picture` that finding's picture.
 */
export function recordOfTry(t, finding = null, picture = null) {
  const ended = ENDED[t.end] ?? 'failed', own = words(t.answer?.did, 300);
  const did = t.end === 'breaks, but not real' ? 'The agent\'s test failed. A second look at the code showed that the app keeps the work.'
    : own && ended !== 'failed' && !/\bI\b/.test(own) && !touchesHidden(own) && !cardWordProblems(own).length ? own : DID[ended];
  return { who: t.s.who, goal: t.s.goal, ended, steps: t.turns, minutes: t.minutes, did, finding, ...(picture ? { picture } : {}) };
}

const escaped = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** How a finding's boxes stand: rows of two or three, so that the words stay large on a phone. */
export function rowsOf(boxes) {
  const each = boxes.length === 4 ? 2 : 3;
  return Array.from({ length: Math.ceil(boxes.length / each) }, (_, i) => boxes.slice(i * each, (i + 1) * each));
}

/** The page of a finding's picture: its title and its steps from left to right, the broken one in red. */
export function pictureHtml(title, boxes) {
  let n = 0;
  const box = (b) => { n += 1; return `<div class="box${b.broken ? ' broken' : ''}"><b>${n}${b.broken ? ' &#10005;' : ''}</b>${escaped(b.text)}</div>`; };
  const rows = rowsOf(boxes).map((row) => `<div class="row">${row.map(box).join('<div class="arrow">&#8594;</div>')}</div>`).join('<div class="down">&#8595;</div>');
  return `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:780px;padding:28px 24px;background:#fff;color:#1b1f24;font:26px/1.3 system-ui,"DejaVu Sans",Arial,sans-serif}
h1{font-size:30px;line-height:1.25;margin:0 0 24px}.row{display:flex;align-items:stretch}.arrow{flex:0 0 40px;align-self:center;text-align:center;font-size:30px;color:#57606a}
.down{text-align:center;font-size:30px;color:#57606a;padding:6px 0}.box{flex:1 1 0;min-width:0;overflow-wrap:break-word;border:3px solid #8c959f;border-radius:14px;padding:14px 14px 18px;background:#f6f8fa}
.box b{display:block;font-size:22px;color:#57606a;margin-bottom:6px}.broken{border-color:#cf222e;background:#ffebe9;color:#82071e}.broken b{color:#cf222e}
</style><h1>${escaped(title)}</h1>${rows}`;
}
