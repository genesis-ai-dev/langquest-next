// Tutorial videos: an accepted change, as Claude writes it and a pull request that merges itself (scripts/tutorial-review.mjs
// queue, fix-patch, fix-paths, vet-out and fix-open run it). Plain Node with no packages, as every file the workflow copies
// before Claude runs.
import { CLAUDE_WHY } from './card-words.mjs';
import { limit } from './flow.mjs';
import { DISGUISE } from './watch-model.mjs';

// ---- an accepted change, written by Claude as a pull request that merges itself ----------------------

// The nightly look found a clear fix to a video and accepted it itself, a person accepted a suggestion
// to change a video's script, screens or voice on the ops dashboard, or an admin wrote there what
// Claude must do with a video (an instruction, accepted as written). Every 30 minutes `queue` asks
// the Worker for those that wait and starts a few; `fix` has Claude change the video in a
// checkout with no key and no shell; `check` applies the patch and runs typecheck and the videos'
// tests with no key at all; `vet` has a second Claude read only the patch, never what was asked;
// `open` runs nothing of the patch, pushes it, opens its pull request with LangQuest's GitHub App
// (whose pull requests start the checks) and films the changed video from its branch, as a test that
// puts nothing on YouTube. A later `queue` turns on auto-merge once that film shows the fault gone (or
// closes it, and the fix is tried again, as often as scripts/flow.json says: decisions.md 186, amended 2026-12-14): no person
// reads it, and the merge queue merges it when guardrails pass. The test film is then the video's new film
// (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). One change mends all the accepted problems of a
// video that wait (tutorial-review-group.mjs). A
// pull request whose checks fail, or that has not merged in the flow's hours, is closed by a later `queue`.

/** The changes Claude makes; a code change becomes an issue and a new video is made by a person (server/tutorialFeedback.ts FIXABLE_KINDS). */
export const FIXABLE = ['script', 'screen', 'voice', 'instruction'];
/**
 * Whether Claude may accept a suggestion itself: a change to a video, or the app's words of one language other than
 * English (server/tutorialFeedback.ts clearKind says the same).
 */
export const clearKind = (kind, language) => ['script', 'screen', 'voice'].includes(kind) || (kind === 'code' && !!language && language !== 'en');
/** Whether the fix run makes this accepted suggestion: one of FIXABLE, or the app's words Claude found clear. */
export const makes = (s) => FIXABLE.includes(s?.kind) || (s?.kind === 'code' && s.clear === true && clearKind(s.kind, s.language));
export const FIX_LIMITS = { files: 20, bytes: 200_000, summary: 3000, noFix: 1000, already: 1000, why: 1000, plain: 300 };
/** A fix's pull request that has not merged in this long is closed, and its fix failed: the approved flow's number. */
export const OPEN_HOURS = limit('vmerge', 'limit');
export const VIDEO = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?$/;
export const REPO = 'genesis-ai-dev/langquest-next';
export const FIX_BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };
export const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const said = (v) => (typeof v === 'string' ? v.trim() : '');
export const cut = (t, max) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

/** The paths `git apply --numstat -z` lists: one per change, both sides of a rename. */
export function pathsOf(numstatZ) {
  const parts = String(numstatZ).split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const m = /^(?:-|\d+)\t(?:-|\d+)\t(.*)$/s.exec(parts[i]);
    if (!m) continue;
    if (m[1]) out.push(m[1]);
    else {
      out.push(parts[i + 1], parts[i + 2]);
      i += 2;
    }
  }
  return out.filter(Boolean);
}

/**
 * The paths a patch takes away from: renamed or copied from, and changed or deleted (git apply
 * lists only where a rename goes). Quoted paths stay quoted, and fixRefusal refuses them.
 */
export function oldPathsOf(patch) {
  const out = [];
  for (const m of String(patch).matchAll(/^(?:(?:rename|copy) from |--- a\/)(.+)$/gm)) out.push(m[1]);
  for (const m of String(patch).matchAll(/^--- (".+)$/gm)) out.push(m[1]);
  return out;
}

/** The branch a fix goes on. */
export const fixBranch = (id) => `tutorial-fix/${String(id).slice(0, 8)}`;

/** Where a fix's pull request is now, as GitHub gives it: merged, closed, or still open (null). */
export function prStateOf(pull) {
  if (pull?.merged || pull?.merged_at) return 'merged';
  return pull?.state === 'closed' ? 'closed' : null;
}

/**
 * What to do with a fix's pull request that is still open: nothing yet (null), or close it and fail the
 * fix, with why. Its checks failed: the newest `gate` check run on its head has finished and did not pass.
 * It has waited more than OPEN_HOURS since it was opened (`at`, from the Worker): the merge queue or
 * auto-merge let it go (a conflict with main, most often).
 */
export function openVerdict(gateRuns, at, now = Date.now()) {
  const newest = [...(gateRuns ?? [])].sort((a, b) => String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')))[0];
  if (newest?.status === 'completed' && !['success', 'neutral', 'skipped'].includes(newest.conclusion)) {
    return `Its checks failed (gate: ${newest.conclusion}), so the pull request is closed.`;
  }
  const opened = Date.parse(at ?? '');
  if (Number.isFinite(opened) && now - opened > OPEN_HOURS * 3600_000) return `It did not merge within ${OPEN_HOURS} hours, so the pull request is closed.`;
  return null;
}

/**
 * What a fix may change (decisions.md 186, amended 2026-12-14). `video`: only the video's own file
 * (e2e/tutorials/<video>.ts) and what other languages say (e2e/tutorials/lines/<language>.json). `film`: also
 * the film code the videos share and its tests (e2e/tutorials/<name>.ts, never FILM_PIPELINE), and the app's
 * words in one language other than English (apps/mobile/src/i18n/<language>.json, values only: wordsRefusal).
 * A change that a stranger's comment shaped, and no person accepted, stays `video`. `words`: a clear `code`
 * suggestion, the app's words of its one language and what the videos say in that language, nothing else
 * (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).
 */
export function fixScope(suggestion) {
  if (suggestion?.kind === 'code') return 'words';
  const fromComment = (Array.isArray(suggestion?.inputs) ? suggestion.inputs : []).some((i) => i?.kind === 'comment');
  return fromComment && suggestion?.clear === true ? 'video' : 'film';
}

/**
 * The film code no fix changes: what decides which videos are filmed, the frame check that passes them, what goes
 * up and how, and what a person chooses (which videos there are, the voices, the tune, the readings, YouTube's
 * words). A fix that needs one of these needs a person.
 */
export const FILM_PIPELINE = ['affected', 'all', 'compose', 'frame-check', 'look', 'make-readings', 'make-videos', 'nightly', 'playlists', 'put-in-release',
  'readings', 'said', 'screen-videos', 'screens', 'take-test-films', 'test-films', 'translate-lines', 'tune', 'tutorial', 'voices', 'why'];
const FILM_FILE = /^e2e\/tutorials\/([a-z0-9]+(?:-[a-z0-9]+)*)(\.test)?\.ts$/;
/** An app language's words, other than English (the app's own words are written in English first). */
export const WORDS_FILE = /^apps\/mobile\/src\/i18n\/([a-z]{2,3}(?:-[A-Z][a-z]{3})?)\.json$/;

/**
 * The languages a fix's test film is made in, as tutorials.yml's `languages` input: empty, for the languages filmed
 * each night, when the change touches code (a .ts file says the same in every language); else the languages whose
 * lines or app words it changed.
 */
export function testLanguages(paths) {
  if (paths.some((p) => p.endsWith('.ts'))) return '';
  const out = new Set();
  for (const p of paths) {
    const m = /^e2e\/tutorials\/lines\/([A-Za-z-]{2,12})\.json$/.exec(p) ?? WORDS_FILE.exec(p);
    if (m && LANGUAGE.test(m[1])) out.add(m[1]);
  }
  return [...out].sort().join(',');
}

/** A test film that started no run in this long is asked for again. */
export const TEST_WAIT_MINUTES = 30;

/**
 * Where a fix's test film is (decisions.md 186, amended 2026-12-14), from tutorials.yml's runs of the pull request's
 * own commit (a closed try's run on the same branch says nothing of this one): null while none has finished (or none
 * started), `passed` when the newest finished green (every video named filmed, and the frame check found nothing
 * wrong), else not, with its run: tutorial-review-test.mjs then says whether the fault the fix is for is gone.
 */
export function testVerdict(runs) {
  const newest = [...(runs ?? [])].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
  if (!newest || newest.status !== 'completed') return null;
  if (newest.conclusion === 'success') return { passed: true, run: newest.id ?? null, url: newest.html_url ?? null };
  return { passed: false, run: newest.id ?? null, url: newest.html_url ?? null, conclusion: newest.conclusion ?? 'unknown' };
}

/** The test film of a fix: tutorials.yml on its branch, for its video, in test mode (nothing goes up). */
export async function dispatchTestFilm(branch, video, paths, token = process.env.GITHUB_TOKEN) {
  const inputs = { videos: video, languages: testLanguages(paths), test: 'true' };
  const sent = await github('POST', '/actions/workflows/tutorials.yml/dispatches', { ref: branch, inputs }, token);
  if (sent.status !== 204) console.log(`::warning::GitHub answered ${sent.status} to the test film of ${video} on ${branch} (${String(sent.json.message ?? '').slice(0, 200)})`);
  else console.log(`test film: ${video} on ${branch} (${inputs.languages || 'the nightly languages'})`);
  return sent.status === 204;
}

/**
 * Why a fix may not go on, or null. With scope `video` it changes only the video's own file and what other
 * languages say; with `film` also the shared film code and one language's app words (fixScope); with `words` only
 * the app's words and the videos' lines of `language`. Never the filming's pipeline, the app's code, English, a workflow or a script.
 */
export function fixRefusal(paths, bytes, video, scope = 'video', language = null) {
  if (!VIDEO.test(video ?? '')) return 'it names no video';
  if (!paths.length) return 'it changes nothing';
  if (scope === 'words') {
    if (!LANGUAGE.test(language ?? '') || language === 'en') return 'it names no language other than English';
    const own = [`apps/mobile/src/i18n/${language}.json`, `e2e/tutorials/lines/${language}.json`];
    const other = paths.find((p) => !own.includes(p));
    if (other !== undefined) return `it changes ${other}; a fix of one language's words changes only ${own.join(' and ')}`;
    if (bytes > FIX_LIMITS.bytes) return `it is ${Math.round(bytes / 1000)} KB, more than ${FIX_LIMITS.bytes / 1000}`;
    return null;
  }
  const lines = (p) => /^e2e\/tutorials\/lines\/[A-Za-z-]{2,12}\.json$/.test(p);
  const film = (p) => {
    const m = FILM_FILE.exec(p);
    return !!m && !FILM_PIPELINE.includes(m[1]);
  };
  const words = (p) => { const m = WORDS_FILE.exec(p); return !!m && m[1] !== 'en'; };
  const allowed = scope === 'film' ? (p) => p === `e2e/tutorials/${video}.ts` || lines(p) || film(p) || words(p) : (p) => p === `e2e/tutorials/${video}.ts` || lines(p);
  const bad = paths.find((p) => !allowed(p));
  if (bad !== undefined) {
    return scope === 'film'
      ? `it changes ${bad}; a fix changes only the film code the videos share (not the filming's pipeline), what other languages say, and one language's app words`
      : `it changes ${bad}; a fix changes only e2e/tutorials/${video}.ts and e2e/tutorials/lines/`;
  }
  if (paths.filter(words).length > 1) return 'it changes the app\'s words in more than one language';
  if (paths.length > FIX_LIMITS.files) return `it changes ${paths.length} files, more than ${FIX_LIMITS.files}`;
  if (bytes > FIX_LIMITS.bytes) return `it is ${Math.round(bytes / 1000)} KB, more than ${FIX_LIMITS.bytes / 1000}`;
  return null;
}

/** Every key of a words file, flattened ("common.done"), with its text. */
function flatWords(o, at = '', out = new Map()) {
  for (const [k, v] of Object.entries(o)) {
    if (isObj(v)) flatWords(v, `${at}${k}.`, out);
    else out.set(`${at}${k}`, v);
  }
  return out;
}
/** What the app fills in or marks up in a text: {{name}}, $t(key), <0>, <strong>. */
const holes = (t) => [...String(t).matchAll(/\{\{[^}]*\}\}|\$t\([^)]*\)|<\/?[A-Za-z0-9]+\s*\/?>/g)].map((m) => m[0]).sort().join('\u0000');

/**
 * Why a change to one language's app words may not go on, or null: it may only mend the text of keys that are
 * there, keeping what the app fills in ({{count}}, $t(...), <0>), with no new key, no key taken out, and no web
 * address. `before` and `after` are the file's text.
 */
export function wordsRefusal(before, after) {
  let a, b;
  try {
    a = flatWords(JSON.parse(before));
    b = flatWords(JSON.parse(after));
  } catch {
    return 'the words file is not JSON after the change';
  }
  const changed = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (!a.has(k)) return `it adds the key ${k}; a fix only mends words that are there`;
    if (!b.has(k)) return `it takes out the key ${k}`;
    if (a.get(k) === b.get(k)) continue;
    if (typeof a.get(k) !== 'string' || typeof b.get(k) !== 'string') return `it changes ${k}, which is not words`;
    if (holes(a.get(k)) !== holes(b.get(k))) return `it changes what the app fills in for ${k}`;
    if (/https?:\/\/|www\./i.test(b.get(k))) return `it puts a web address in ${k}`;
    changed.push(k);
  }
  if (changed.length > 20) return `it changes ${changed.length} texts, more than 20`;
  return null;
}

/**
 * What a video's code may not gain, since no person reads a fix before it merges (decisions.md 186, amended
 * 2026-11-16): a video says, lights, taps, types and waits through the helpers next to it; it never reaches
 * the network, files, the environment, other programs, the database or code run in the page. A narration
 * line that only says one of these words is fine: the patterns look for code.
 */
export const CODE_REFUSED = [
  [/\brequire\s*\(|\bimport\s*\((?!\s*'playwright'\s*\))|\bimport\.meta\b/, 'loads code'],
  [/\bprocess\s*[.[]|\bglobalThis\b|\bglobal\s*[.[]|\b__dirname\b|\b__filename\b/, 'reads the process or the environment'],
  [/\beval\s*\(|\bFunction\s*\(|\bnew\s+Function\b|\bsetTimeout\s*\(\s*['"`]/, 'runs code from text'],
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bsendBeacon\b/, 'reaches the network'],
  [/\bchild_process\b|\bexecFile(Sync)?\s*\(|\bexecSync\s*\(|\bspawn(Sync)?\s*\(|['"]node:/, 'runs another program'],
  [/\b(read|write|append)File(Sync)?\s*\(|\b(rm|unlink|mkdir|rename|copyFile)(Sync)?\s*\(|\bcreate(Read|Write)Stream\b/, 'reads or writes files'],
  [/\.(evaluate|evaluateHandle|addInitScript|exposeFunction|exposeBinding|route|routeFromHAR|setExtraHTTPHeaders|addCookies)\s*\(/, 'runs code in the page or changes its traffic'],
  [/\bserviceClient\b|\bsupabase\b|SERVICE_ROLE|\bsecrets?\./i, 'reaches the database or a key'],
  [/https?:\/\/(?!next\.langquest\.org\b)/, 'names a web address other than next.langquest.org']
];

/** The lines a patch adds to one file: `diff --git a/<path> b/<path>` sections, `+` lines (not `+++`). */
export function addedLines(patch, path) {
  const out = [];
  let inFile = false;
  for (const line of String(patch).split('\n')) {
    if (line.startsWith('diff --git ')) inFile = line === `diff --git a/${path} b/${path}` || line.endsWith(` b/${path}`);
    else if (inFile && line.startsWith('+') && !line.startsWith('+++')) out.push(line.slice(1));
  }
  return out;
}

/**
 * Why a fix's code may not go on, or null: a line it adds to the video's own file, or to any film code the videos
 * share (fixRefusal with scope `film`), that matches CODE_REFUSED, or that imports anything but a helper next to
 * the video (`./<name>`), the app's pure core or a type from Playwright: a fix never brings in the test fixtures,
 * which hold the database's keys. The lines files (`lines/<language>.json`) and the app's words are words, only
 * parsed (wordsRefusal).
 */
export function codeRefusal(patch, video) {
  const files = [...new Set([...String(patch).matchAll(/^diff --git a\/\S+ b\/(e2e\/tutorials\/[^\s/]+\.ts)$/gm)].map((m) => m[1]))];
  for (const file of new Set([`e2e/tutorials/${video}.ts`, ...files])) {
    for (const line of addedLines(patch, file)) {
      if (/^\s*(import|export)\b[^;]*\bfrom\b|^\s*import\s+['"]/.test(line) && !/^\s*import\s+(type\s+)?[\w{}\s,*]+\s+from\s+'(\.\/[a-z0-9-]+|@langquest-next\/core)'\s*;?\s*$|^\s*import\s+type\s+[\w{}\s,*]+\s+from\s+'playwright'\s*;?\s*$/.test(line)) {
        return `it adds an import that is not a helper next to the video: ${cut(line.trim(), 120)}`;
      }
      for (const [pattern, what] of CODE_REFUSED) if (pattern.test(line)) return `it adds code that ${what}: ${cut(line.trim(), 120)}`;
    }
  }
  return null;
}

/**
 * fix.json as Claude wrote it: what the change does, why there is none, or how the video already does what
 * was asked (`already`: no change needed, decisions.md 186 amended 2026-11-16). One of the three, in that
 * order of weight: `already`, then `noFix`, then `summary`.
 */
export function checkFix(raw) {
  const o = isObj(raw) ? raw : {};
  // The problems of the video that this change does not mend, each with its own `noFix` or `already`.
  const problems = (Array.isArray(o.problems) ? o.problems : []).filter((p) => isObj(p) && ID.test(p.suggestion ?? '') && (said(p.noFix) || said(p.already)))
    .slice(0, 20).map((p) => ({ suggestion: p.suggestion, ...oneFix(p) }));
  return { ...oneFix(o), ...(problems.length ? { problems } : {}) };
}
function oneFix(o) {
  const already = cut(said(o.already), FIX_LIMITS.already);
  if (already) return { summary: '', noFix: '', already };
  const summary = cut(said(o.summary), FIX_LIMITS.summary);
  const noFix = cut(said(o.noFix), FIX_LIMITS.noFix);
  // `app`: with noFix, the cause is in the app (its code, its words or the library), not the video. A change a
  // person accepted then goes to the agent team (docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md).
  const fix = { summary, noFix: noFix || (summary ? '' : 'Claude wrote no summary of a change.'), already: '' };
  if (!fix.noFix) return fix;
  // Why there is no change, for the card (docs/card-words.md): one of Claude's reasons, and Claude's plain words for
  // an admin. A noFix the workflow wrote, not Claude, is a job that broke.
  const app = o.app === true && !!noFix;
  const why = app ? 'needsApp' : !noFix || o.why === 'broke' ? 'broke' : CLAUDE_WHY.includes(o.why) ? o.why : 'unknown';
  return { ...fix, why, plain: noFix ? cut(said(o.plain), FIX_LIMITS.plain) : '', ...(app ? { app: true } : {}) };
}

/**
 * The second Claude's verdict.json: only `ok: true` lets the fix open; `why` says what it found, in a line. `looks`: the
 * change is right, and what people see or do is different after it, so a person chooses (the agent team's rule `looks`).
 */
export function checkVet(raw) {
  const o = isObj(raw) ? raw : {};
  const why = cut(said(o.why), FIX_LIMITS.why);
  return { ok: o.ok === true && !!why, why: why || 'The second check wrote no verdict.', ...(o.looks === true && why ? { looks: true } : {}) };
}

/** check.json from the job with no key: only its fixed words, since the patch's own code ran there. */
export function checkResults(raw) {
  const one = (v) => (['passed', 'failed', 'none'].includes(v) ? v : 'not run');
  return { typecheck: one(raw?.typecheck), tests: one(raw?.tests) };
}

const result = (r, what) => ({ passed: `${what} passed`, failed: `${what} **failed**`, none: `no ${what}`, 'not run': `${what} did not run` })[r];

/** Where an input is, by link; never what a commenter wrote, nor who. */
function inputLine(i) {
  const day = String(i.at ?? '').slice(0, 10);
  if (i.kind === 'comment') return `A comment on the YouTube channel in \`${i.language ?? '?'}\`, ${day}${i.youtubeId && i.ref ? ` ([on YouTube](https://www.youtube.com/watch?v=${i.youtubeId}&lc=${i.ref}))` : ''}`;
  if (i.kind === 'code') return `A change merged into main, ${day}${i.pr ? ` (#${i.pr})` : i.ref ? ` (${String(i.ref).slice(0, 8)})` : ''}`;
  return `A note on the ops dashboard, ${day}`;
}

/** A picture's place in words: its language, and its step, or its time in the film. */
export function pictureLabel(p) {
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const where = p.kind === 'step' ? `step ${p.n}` : p.kind === 'stopped' ? `step ${p.n}, where the film stopped` : typeof p.at === 'number' ? `${clock(p.at)} into the film` : `still ${p.n}`;
  return `${p.language} · ${where}`;
}

/** What the suggestion is about, as pictures in the pull request: each served by the app's Worker, which anyone may read. */
export function picturesMarkdown(pictures) {
  const list = (Array.isArray(pictures) ? pictures : []).filter((p) => /^[0-9a-f]{64}\.(png|jpg)$/.test(p?.picture ?? ''));
  if (!list.length) return [];
  const one = (p) => String(p.caption ?? '').replace(/[\r\n[\]]+/g, ' ').trim();
  return ['', '**What it is about** (pictures from the last film run, picked by Claude):', '',
    ...list.flatMap((p, n) => [`${n + 1}. ${pictureLabel(p)}: ${one(p)}`, '', `   <img src="${PICTURE_ORIGIN}/api/tutorial-pictures/${p.picture}" width="360" alt="Picture ${n + 1}">`, ''])];
}
/** Where the pictures are served, as the PR body links them. */
const PICTURE_ORIGIN = 'https://next.langquest.org';

/** One problem as its pull request says it: what was asked, what it answers, and its pictures. */
function askedLines(s) {
  const inputs = Array.isArray(s.inputs) ? s.inputs : [];
  const instruction = s.kind === 'instruction';
  const detail = String(s.detail ?? '');
  return [
    instruction ? `**The problem**${s.language ? ` (${s.language})` : ''}: ${s.title}` : `**The suggestion** (${s.kind}): ${s.title}`,
    '',
    ...(instruction ? ['**The instruction:**', ''] : []),
    // The phone's disguise is never written where the public reads (decisions.md 171).
    ...(DISGUISE.test(detail) ? ['> (Not quoted here: read it on the ops dashboard.)'] : detail.split('\n').map((l) => `> ${l}`)),
    ...(inputs.length ? ['', '**What it answers:**', '', ...inputs.map((i) => `- ${inputLine(i)}`)] : []),
    ...picturesMarkdown(s.pictures)
  ];
}

/**
 * The pull request's title and body: the suggestion as accepted (by Claude as a clear fix, by a person, or an
 * admin's instruction), what it answers, Claude's change, its checks and the second check's verdict.
 */
export function fixPull(suggestion, fix, checks, run, vet) {
  // The video's other problems that this change mends too (tutorial-review-group.mjs).
  const others = Array.isArray(suggestion.also) ? suggestion.also : [];
  const all = [suggestion, ...others];
  const more = others.length ? ` (and ${others.length} more)` : '';
  const title = `${`Tutorial video ${suggestion.tutorial}: ${suggestion.title}`.slice(0, 200 - more.length)}${more}`;
  const instruction = suggestion.kind === 'instruction';
  const from = others.length ? `for ${all.length} known problems of the video, which Claude's nightly look or a person accepted`
    : instruction ? 'from an instruction an admin wrote on the ops dashboard'
    : suggestion.clear ? "from a clear fix Claude found in its nightly look and accepted itself, with no person's yes"
    : 'from a suggestion a person accepted on the ops dashboard';
  const body = [
    `Claude's change to the tutorial video \`${suggestion.tutorial}\`, ${from} (docs/tutorial-videos.md "Feedback", decisions.md 186).`,
    '',
    ...all.flatMap((s) => [...askedLines(s), '']),
    `**The change:** ${fix.summary}`,
    '',
    `**In the workflow:** ${result(checks.typecheck, 'typecheck')}; ${result(checks.tests, "the videos' tests")} ([run](${run})).`,
    '',
    `**The second check** (a Claude that read only this change, never what was asked): ${vet?.why ?? 'not run'}`,
    '',
    'First the video is filmed from this branch, as a test that puts nothing on YouTube. When the fault is gone in that film and the change made no new one, this pull request merges itself once its checks pass: no person needs to read or merge it (decisions.md 186, amended 2026-11-16, 2026-12-14 and 2026-12-22). When the test film does not pass, the pull request is closed and Claude tries again, up to 3 times. When it is merged into main, the test film becomes the video\'s new film (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). To stop it, close it.',
    '',
    // Each problem's own issue (migration 20261216011500_tutorial_problems.sql): the pipeline moves it when this merges.
    ...[...new Set(all.map((s) => s.issue))].filter((i) => typeof i === 'string' && /^LAN-\d{1,6}$/.test(i)).flatMap((i) => [`Fixes ${i}`, '']),
    ...all.map((s) => `Suggestion ${s.id}`)
  ].join('\n');
  return { title, body };
}

/** How long a call waits before it asks GitHub again: about 40 seconds over four tries (a test makes it 0). */
const RETRY = { tries: 4, waitMs: 3000 };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * One call to GitHub. A read that GitHub could not answer (a network error, a 5xx) is asked again; a write is not,
 * since it may have been done (openPull asks what is there first). A call with no answer at all has status 0.
 */
export async function github(method, path, body, token = process.env.GITHUB_TOKEN, retry = RETRY) {
  if (!token) throw new Error('No GITHUB_TOKEN: this job needs it.');
  let last;
  for (let n = 1; n <= (method === 'GET' ? retry.tries : 1); n += 1) {
    if (n > 1) await pause(retry.waitMs * 2 ** (n - 1));
    last = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${REPO}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    }).then(async (res) => ({ status: res.status, json: await res.json().catch(() => ({})) }), (e) => ({ status: 0, json: { message: e instanceof Error ? e.message : String(e) } }));
    if (last.status !== 0 && last.status < 500) break;
  }
  return last;
}

/** The open pull request of a branch, or null: { status, json } as github() gives it, its json the pull request. */
export async function openPullOf(branch, token = process.env.GITHUB_TOKEN, retry = RETRY) {
  const got = await github('GET', `/pulls?state=open&base=main&head=${encodeURIComponent(`${REPO.split('/')[0]}:${branch}`)}&per_page=5`, undefined, token, retry);
  if (got.status !== 200 || !Array.isArray(got.json)) return { status: got.status, json: null };
  return { status: 200, json: got.json.find((p) => p.head?.ref === branch) ?? null };
}

/**
 * Opens a fix's pull request. When GitHub does not answer, or answers with a 5xx, it looks whether the pull request
 * is there all the same, and asks again when it is not: one short GitHub error no longer ends a fix.
 */
export async function openPull(pull, branch, token = process.env.PR_TOKEN, retry = RETRY) {
  let made;
  for (let n = 1; n <= retry.tries; n += 1) {
    if (n > 1) {
      await pause(retry.waitMs * 2 ** (n - 1));
      const there = await openPullOf(branch, token, retry);
      if (there.json) return { status: 201, json: there.json };
    }
    made = await github('POST', '/pulls', { title: pull.title, head: branch, base: 'main', body: pull.body, draft: false }, token, retry);
    if (made.status !== 0 && made.status < 500) break;
  }
  return made;
}

/**
 * The fixes in the app whose pull request merged: their videos filmed again now, in one run of tutorials.yml
 * (only those videos, in their languages; a suggestion for every language films the nightly list). Not while
 * a film run is going or waits: a second run waiting in its group would cancel the first. Then the next fix
 * run, 30 minutes later, tries again. Returns what was sent, for the Worker.
 */
export function refilmInputs(list) {
  const videos = [...new Set(list.map((r) => r.tutorial))].filter((v) => VIDEO.test(v ?? ''));
  const languages = list.some((r) => !r.language) ? '' : [...new Set(list.map((r) => r.language))].filter((l) => LANGUAGE.test(l ?? '')).join(',');
  return { languages, videos: videos.join(' ') };
}

/**
 * The pull request that landed a fix in the place of `closed`, the agent team's own: merged into main after it was
 * opened, and naming its issue. A thread that repairs a fix lands it so, since the team's branch is not its own.
 */
export function landedInstead(closed, pulls) {
  const issue = /^user-issue\/(lan-\d{1,6})$/.exec(closed?.head?.ref ?? '')?.[1];
  if (!issue) return null;
  const named = new RegExp(`\\b${issue}\\b`, 'i');
  return pulls.filter((p) => p.merged_at && p.number !== closed.number && Date.parse(p.merged_at) > Date.parse(closed.created_at) && named.test(`${p.title} ${p.body ?? ''}`))
    .sort((a, b) => Date.parse(a.merged_at) - Date.parse(b.merged_at))[0]?.number ?? null;
}

export async function refilm(list) {
  const merged = [];
  let closed;
  for (const r of list.filter((x) => isObj(x) && ID.test(x.id ?? '') && Number.isInteger(x.pr) && VIDEO.test(x.tutorial ?? ''))) {
    const got = await github('GET', `/pulls/${r.pr}`);
    if (got.status !== 200) {
      console.log(`::warning::PR ${r.pr}: GitHub answered ${got.status}`);
      continue;
    }
    if (got.json.merged_at) {
      merged.push(r);
      continue;
    }
    if (got.json.state !== 'closed') continue;
    closed ??= await github('GET', '/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100');
    const pr = closed.status === 200 && Array.isArray(closed.json) ? landedInstead(got.json, closed.json) : null;
    if (pr) merged.push({ ...r, pr });
  }
  if (!merged.length) return [];
  for (const status of ['in_progress', 'queued', 'waiting', 'pending']) {
    const runs = await github('GET', `/actions/workflows/tutorials.yml/runs?branch=main&status=${status}&per_page=1`);
    if (runs.status === 200 && runs.json.total_count > 0) {
      console.log(`${merged.length} merged fix${merged.length === 1 ? '' : 'es'} in the app: a film run is ${status.replace('_', ' ')}; the next fix run films them`);
      return [];
    }
  }
  const inputs = refilmInputs(merged);
  const sent = await github('POST', '/actions/workflows/tutorials.yml/dispatches', { ref: 'main', inputs });
  if (sent.status !== 204) {
    console.log(`::warning::GitHub answered ${sent.status} to filming ${inputs.videos} again (${String(sent.json.message ?? '').slice(0, 200)})`);
    return [];
  }
  console.log(`filming again: ${inputs.videos} (${inputs.languages || 'the nightly languages'})`);
  return merged.map((r) => ({ id: r.id, pr: r.pr }));
}

/** The files Claude named in why a change failed ("common.justNow in apps/mobile/src/i18n/fr.json", "film.ts"). */
export function namedFiles(note) {
  const found = String(note ?? '').match(/[A-Za-z0-9_][A-Za-z0-9_./-]*\.(?:tsx|ts|mts|mjs|js|json|sql|yml)\b/g) ?? [];
  return [...new Set(found.map((f) => f.replace(/^\.\//, '')))];
}

/** A file a pull request changed is one Claude named: the same path, or a path that ends with the name Claude gave. */
const isNamed = (file, name) => file === name || file.endsWith(`/${name}`);

/**
 * Each change whose fix failed (ops_tutorial_fixes `failed`) that a pull request of its own fixed: merged into main
 * after the failure and before the video's newest film (a film in the release passed the frame check), and either
 * naming the suggestion (its first 8 characters) or changing a file Claude named as the cause. The video fix run's
 * own pull requests (tutorial-fix/...) do not count: their fix has its own state. The first such pull request wins;
 * one that names the suggestion before one that only changed a file. `pulls`: { number, mergedAt, head, text, files }.
 */
export function fixedElsewhereOf(failed, pulls) {
  const found = [];
  for (const f of failed) {
    if (!isObj(f) || !ID.test(f.id ?? '') || !f.fixAt || !f.filmedAt) continue;
    const from = Date.parse(f.fixAt);
    const to = Date.parse(f.filmedAt);
    const names = namedFiles(f.note);
    const inTime = pulls
      .filter((p) => Number.isInteger(p.number) && !String(p.head ?? '').startsWith('tutorial-fix/'))
      .filter((p) => Date.parse(p.mergedAt) > from && Date.parse(p.mergedAt) < to)
      .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
    const short = f.id.slice(0, 8);
    const named = inTime.find((p) => String(p.text ?? '').includes(short));
    if (named) {
      found.push({ id: f.id, pr: named.number, mergedAt: named.mergedAt, file: null });
      continue;
    }
    for (const p of inTime) {
      const file = (p.files ?? []).find((x) => names.some((n) => isNamed(x, n)));
      if (file) {
        found.push({ id: f.id, pr: p.number, mergedAt: p.mergedAt, file });
        break;
      }
    }
  }
  return found;
}

/** At most this many pull requests' files are read in one run. */
const FILES_READ_MAX = 40;

/** The pull requests merged into main since the oldest failure: their words, and their files only where a file can decide. */
export async function fixedElsewhere(failed) {
  const list = failed.filter((f) => isObj(f) && ID.test(f.id ?? '') && f.fixAt && f.filmedAt);
  if (!list.length) return [];
  const since = Math.min(...list.map((f) => Date.parse(f.fixAt)));
  // Newest change first, page by page, until a page reaches before the oldest failure (a merged pull request
  // changed then too). At most five pages.
  const closed = [];
  for (let page = 1; page <= 5; page++) {
    const got = await github('GET', `/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page=${page}`);
    if (got.status !== 200 || !Array.isArray(got.json)) {
      console.log(`::warning::the merged pull requests: GitHub answered ${got.status}`);
      return [];
    }
    closed.push(...got.json);
    if (got.json.length < 100 || Date.parse(got.json.at(-1)?.updated_at) < since) break;
  }
  const pulls = closed.filter((p) => p.merged_at && Date.parse(p.merged_at) > since)
    .map((p) => ({ number: p.number, mergedAt: p.merged_at, head: p.head?.ref ?? '', text: `${p.title ?? ''}\n${p.body ?? ''}`, files: [] }));
  // Files only of a pull request that merged inside the time of a failure whose note names a file.
  const windows = list.filter((f) => namedFiles(f.note).length).map((f) => [Date.parse(f.fixAt), Date.parse(f.filmedAt)]);
  const mayDecide = (p) => !p.head.startsWith('tutorial-fix/') && windows.some(([a, b]) => Date.parse(p.mergedAt) > a && Date.parse(p.mergedAt) < b);
  for (const p of pulls.filter(mayDecide).slice(0, FILES_READ_MAX)) {
    const files = await github('GET', `/pulls/${p.number}/files?per_page=100`);
    if (files.status === 200 && Array.isArray(files.json)) p.files = files.json.map((x) => x.filename).filter((x) => typeof x === 'string');
  }
  return fixedElsewhereOf(list, pulls);
}
