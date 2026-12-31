// The nightly filming of one app language (docs/tutorial-videos.md,
// .github/workflows/tutorials.yml): every video is tried first without voice
// or film (--dry), its screens' words are compared with those of the film
// the release keeps (look.ts), and only the videos that look different, or
// have no film yet, are filmed again, as is every film framed or described
// as films no longer are (playlists.ts FRAME). What the release should hold
// afterwards goes into <out>: each new film under its release name, and the
// language's manifest (server/tutorialIntakeModel.ts), which keeps the films
// that did not change. The intake job brings the new ones into R2 for Publish.
// Each new film is first looked at as someone who pauses it would
// (frame-check.ts): one with something wrong keeps its last film, and what is
// wrong goes on the run's summary.
// A video is filmed again too when its script changed (what it says, does or
// lights), and each film keeps why it was made and the commit it was filmed
// from (why.ts); the changes merged since then that touched a screen it shows
// slot it, and the night says whether its words changed. Every video's state
// goes into <out>/status-<language>.json, for the release and the chart.
// The changes to a video's screens collect, and it is filmed one time for all of them (collect.ts).
// The channel's trailer (trailer/README.md) goes the same way: its screens
// captured, and the film made again when its look changed.
//
// A tutorial fix's test film (--test, on the fix's branch) is filmed the same way, and what the release would say of
// it goes into <out>/made-<language>.json: once the fix is merged, take-test-films.ts puts that film in the release,
// so the video is not filmed again. A test film the frame check held stays as it is too, while its video reads the
// same (test-films.ts `staysHeld`).
//
// --open <file> holds the problems of the videos that wait for an answer, and the videos Claude changes now
// (films-in.mjs --open, server/tutorialRefilm.ts). Each new film is looked at for the problems of its video, and the
// status file keeps what it shows of each. A video that Claude changes now keeps the film it has: the test film of
// that change is its new film, with the correction in it.
//
//   npx tsx e2e/tutorials/nightly.ts --language fr --release <dir> --out <dir> [--open <file>] [--test] [video ...]
//
// Videos named are filmed whatever their look ("trailer" for the trailer;
// naming only others leaves it as it was). <dir> holds the release's
// manifest-fr.json and status-fr.json when there are. Needs what make-videos.ts needs. Exits
// 1 when a video could not be tried, filmed or passed by the frame check; the
// rest still go out, and a video that failed keeps its last film.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { filmName, heldFilmName, heldStillName, manifestName, readManifest, type Film, type HeldFilm, type StoppedFilm } from '../../server/tutorialIntakeModel';
import { isAbout, readOpenItems, type FilmAnswer } from '../../server/tutorialRefilm';
import { TRAILER, type ChannelLanguage } from '../../server/youtube';
import { GROUPS, TUTORIALS } from './all';
import { videosNamed } from './tutorial';
import { collect, COLLECT_DAYS, PLAYS } from './collect';
import { checkFilm, problemLines, type Checked } from './frame-check';
import { lookOf, stepLooks, tryAgain } from './look';
import { firstSentence, FRAME, PLAYLISTS, TRAILER_FRAME, youtubeText } from './playlists';
import { TUNE } from './tune';
import { importsOf, screenCode, stepScreens, type ScreenCode } from './screens';
import { linesMadeHere, linesName, sayIn, scriptNow, scriptSource } from './said';
import { asBefore, madeName, staysHeld, stopOf, type Status, type StatusEntry } from './test-films';
import { TRAILER_DIR, trailerLook, trailerText } from './trailer/trailer';
import { causeLine, readLog, slotsOf, whyFilm, type Cause, type Change, type Slot } from './why';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const language = flag('--language') as ChannelLanguage | undefined;
const releaseDir = flag('--release');
const outDir = flag('--out');
const openFile = flag('--open');
const testAt = args.indexOf('--test');
const test = testAt >= 0 && args.splice(testAt, 1).length > 0;
if (!language || !releaseDir || !outDir || !PLAYLISTS[language]) {
  console.error('usage: npx tsx e2e/tutorials/nightly.ts --language <app language> --release <dir> --out <dir> [--open <file>] [--test] [video ...]');
  process.exit(2);
}
// Videos named by hand are filmed whether or not they look changed: what the look cannot see (a sound, a colour).
const named = args.length > 0;
const trailerNamed = args.includes(TRAILER);
// The public's videos only: one for LangQuest staff is filmed by hand (make-videos.ts), never for YouTube.
const ids = (named ? args.filter((id) => id !== TRAILER) : Object.keys(TUTORIALS)).filter((id) => !TUTORIALS[id]?.staff && !TUTORIALS[id]?.notIn?.includes(language));
for (const id of ids) if (!TUTORIALS[id]) throw new Error(`No tutorial called ${id}`);
const results = path.join('e2e', 'results', 'tutorials');
mkdirSync(outDir, { recursive: true });
const say = sayIn(language);

// What each video is filmed from tonight: the commit, its script, and the code that draws its screens (why.ts).
const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
let head: string | undefined;
try {
  head = git('rev-parse', 'HEAD').trim();
} catch {
  console.log(`${language}: not in a git checkout; films keep no commit and nothing is slotted`);
}
const logs = new Map<string, Change[] | null>();
/** The changes merged into main since a commit, newest first; null when this history does not have it. */
function changesSince(commit: string | undefined): Change[] | null {
  if (!head || !commit || !/^[0-9a-f]{40}$/.test(commit)) return null;
  if (commit === head) return [];
  if (!logs.has(commit)) {
    const known = spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD']).status === 0;
    logs.set(commit, known ? readLog(git('log', '--first-parent', '--diff-merges=first-parent', '--name-only', '--format=%x00%H%x09%s', `${commit}..HEAD`)) : null);
  }
  return logs.get(commit)!;
}
let code: ScreenCode = { own: new Map(), shared: new Set() };
try {
  code = screenCode({ read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null) });
} catch (error) {
  console.log(`${language}: the screens' code could not be read (${String(error)}); nothing is slotted`);
}
/** Its own files, and the helpers in this folder it imports: where a change to its script is found. */
const scriptFiles = (id: string) => new Set([
  `e2e/tutorials/${id}.ts`, `e2e/tutorials/lines/${language}.json`,
  ...importsOf(scriptSource(id)).filter((i) => /^\.\/[\w-]+$/.test(i) && i !== './tutorial').map((i) => `e2e/tutorials/${i.slice(2)}.ts`)
]);

const manifestFile = path.join(releaseDir, manifestName(language));
// A video taken out of all.ts, out of this language, or for staff leaves the manifest; the trailer stays.
const kept = new Map<string, Film>(
  (existsSync(manifestFile) ? readManifest(language, JSON.parse(readFileSync(manifestFile, 'utf8'))).films : [])
    .filter((f) => f.tutorial === TRAILER || (TUTORIALS[f.tutorial] && !TUTORIALS[f.tutorial]!.staff && !TUTORIALS[f.tutorial]!.notIn?.includes(language)))
    .map((f) => [f.tutorial, f])
);

// What the release's last status says of each video: a test film the frame check held is not filmed again as it is.
const statusFile = path.join(releaseDir, `status-${language}.json`);
const statusBefore = existsSync(statusFile) ? JSON.parse(readFileSync(statusFile, 'utf8')) as Status : null;
const before = new Map<string, StatusEntry>((statusBefore?.videos ?? []).map((v) => [v.tutorial, v]));

// The problems of each video that wait for an answer, and the videos Claude changes now; none when nobody said.
const open = readOpenItems(openFile && existsSync(openFile) ? JSON.parse(readFileSync(openFile, 'utf8')) : null);

// The commit each video was last checked or filmed at: the changes merged since then slot it (why.ts).
const lastCheck = new Map([...kept].map(([id, f]) => [id, f.checked?.commit ?? f.commit]));

/** make-videos.ts for these videos; which ended well. `alone`: one video at a time. */
function makeVideos(videos: string[], dry: boolean, alone = dry): Set<string> {
  const report = path.join(results, `nightly-${language}-${dry ? 'dry' : 'film'}.jsonl`);
  rmSync(report, { force: true });
  spawnSync('npx', ['tsx', path.join('e2e', 'tutorials', 'make-videos.ts'), ...(dry ? ['--dry'] : []), '--language', language!, ...videos], {
    stdio: 'inherit',
    // A dry run one video at a time: two films at once share the database, and each would see the other's work.
    env: { ...process.env, TUTORIAL_REPORT: report, TUTORIAL_AT_ONCE: alone ? '1' : process.env['TUTORIAL_AT_ONCE'] ?? '2' }
  });
  const lines = existsSync(report) ? readFileSync(report, 'utf8').split('\n').filter(Boolean) : [];
  return new Set(lines.map((l) => JSON.parse(l) as { id: string; ok: boolean }).filter((r) => r.ok).map((r) => r.id));
}

const stepsOf = (id: string) => {
  const dir = path.join(results, 'films', language, id, 'steps');
  return readdirSync(dir).filter((f) => f.endsWith('.txt')).sort().map((f) => readFileSync(path.join(dir, f), 'utf8'));
};

// make-videos.ts with no video named makes them all: when only the trailer is named, none is tried.
const tried = ids.length ? makeVideos(ids, true) : new Set<string>();
// A dry run that failed is tried once more, as a film is below: the local stack now and then answers
// a call with an error under load (save_profile: "An invalid response was received from the upstream server").
const untried = ids.filter((id) => !tried.has(id));
if (untried.length) {
  console.log(`${language}: ${untried.length} failed, tried once more: ${untried.join(' ')}`);
  for (const id of makeVideos(untried, true)) tried.add(id);
}
const looks = new Map([...tried].map((id) => [id, lookOf(stepsOf(id), language)]));
const scripts = new Map(ids.map((id) => [id, scriptNow(id, say)]));
// A film framed as films no longer are (FRAME) is made again whatever its look: no need to try it twice.
const stale = (id: string) => kept.has(id) && kept.get(id)!.frame !== FRAME;
// A video that looks changed is tried again, at most twice (look.ts tryAgain).
const seen = new Map([...looks].map(([id, look]) => [id, [look]]));
const unsure = () => (named ? [] : [...seen].filter(([id, tries]) => !stale(id) && tryAgain(tries, kept.get(id)?.look)).map(([id]) => id));
let triedAgain = 0;
for (let again = unsure(); again.length; again = unsure()) {
  triedAgain += again.length;
  const ok = makeVideos(again, true);
  for (const id of again) {
    if (ok.has(id)) seen.get(id)!.push(lookOf(stepsOf(id), language));
    else seen.delete(id);
  }
}
for (const [id, tries] of seen) looks.set(id, tries[tries.length - 1]!);
// Each step's look, from the last try (the one its look is from).
const steps = new Map([...looks.keys()].map((id) => [id, stepLooks(stepsOf(id), language)]));
// Why each video is filmed (why.ts): no film, named, framed as films no longer are, its script, its words on a screen.
const why = new Map<string, Cause[]>();
// The test films the frame check held whose video reads as it did in them: they wait for their next change.
const stay = new Map<string, StatusEntry>();
// The videos Claude changes now, which would be filmed tonight: the test film of that change is their new film.
const coming: string[] = [];
// The videos whose changes collect: when each is filmed for all of them, and what changed until now (collect.ts).
const waits = new Map<string, { until: string; why: Cause[] }>();
for (const id of ids) {
  if (!looks.has(id)) continue;
  const film = kept.get(id);
  const last = before.get(id);
  if (!named && last && staysHeld(last, { look: looks.get(id)!, script: scripts.get(id)!, frame: FRAME }, Date.now(), COLLECT_DAYS)) {
    stay.set(id, last);
    continue;
  }
  const causes = whyFilm({
    ...(film ? { film } : {}), named: named && !test, frame: FRAME, tried: { look: looks.get(id)!, steps: steps.get(id)! }, script: scripts.get(id)!,
    screens: stepScreens(TUTORIALS[id]!), scriptFiles: scriptFiles(id), changes: changesSince(film?.commit), code
  });
  const said = asBefore(statusBefore, id);
  if (causes.length && !named && !test && film && said && open.coming.some((c) => isAbout(c, id, language))) {
    stay.set(id, said);
    coming.push(id);
    continue;
  }
  if (!named && !test) {
    const next = collect({ causes, filmedAt: film?.filmedAt, last: said, now: { look: looks.get(id)!, script: scripts.get(id)!, frame: FRAME, plays: PLAYS }, open: open.items.some((o) => isAbout(o, id, language)), at: Date.now() });
    if (next.act === 'held') { stay.set(id, said!); continue; }
    if (next.act === 'waits') { waits.set(id, { until: next.until, why: causes }); continue; }
  }
  if (causes.length || test) why.set(id, causes.length ? causes : [{ kind: 'asked' }]);
}
const changed = ids.filter((id) => why.has(id));
console.log(`${language}: ${tried.size} of ${ids.length} tried (${triedAgain} tries again), ${changed.length} to film: ${changed.join(' ') || 'none'}`);
const asHeld = [...stay.keys()].filter((id) => !coming.includes(id));
if (asHeld.length) console.log(`${language}: ${asHeld.length} held films read as they did, not filmed again: ${asHeld.join(' ')}`);
if (waits.size) console.log(`${language}: ${waits.size} let their changes collect: ${[...waits].map(([id, w]) => `${id} (until ${w.until.slice(0, 10)})`).join(' ')}`);
if (coming.length) console.log(`${language}: ${coming.length} wait for the test film of a change that Claude makes now: ${coming.join(' ')}`);
for (const id of changed) console.log(`${language}: ${id}: ${why.get(id)!.map(causeLine).join('; ')}`);

const filmed = changed.length ? makeVideos(changed, false) : new Set<string>();
// A film that failed although its dry run passed is filmed once more, alone: two films at once share the
// stack, and a slow answer or a screen drawn again under a tap fails one now and then.
const missed = changed.filter((id) => !filmed.has(id));
if (missed.length) {
  console.log(`${language}: ${missed.length} to film again, alone: ${missed.join(' ')}`);
  for (const id of makeVideos(missed, false, true)) filmed.add(id);
}
// Each new film's stills looked at, two films at a time (frame-check.ts): five languages film at once, on one
// Claude plan. A film with something wrong, or one that could not be looked at, is held: it is not put up, and the
// video keeps its last film until a night's is right.
const held = new Map<string, string[]>();
// A held film and its wrong stills go into the release too (not into the manifest, so never to YouTube): the intake
// brings them into R2, and the ops dashboard's card shows each still ringed and plays the film at its time.
const heldFilms = new Map<string, HeldFilm>();
const keepHeld = (id: string, checked: Checked[]) => {
  const mp4 = path.join(results, language!, `${id}.mp4`);
  const sha256 = createHash('sha256').update(readFileSync(mp4)).digest('hex');
  copyFileSync(mp4, path.join(outDir!, heldFilmName(language!, id, sha256)));
  const stills = checked.filter((s) => s.problems.length && existsSync(s.file)).map((s) => {
    const bytes = readFileSync(s.file);
    const hash = createHash('sha256').update(bytes).digest('hex');
    copyFileSync(s.file, path.join(outDir!, heldStillName(language!, hash)));
    return { t: s.t, says: s.says, picture: `${hash}.jpg`, bytes: bytes.length, problems: s.problems, boxes: s.problems.map((_, i) => s.boxes?.[i] ?? null) };
  });
  heldFilms.set(id, { sha256, bytes: readFileSync(mp4).length, stills });
};
// What each new film shows of the problems of its video that wait for an answer.
const answers = new Map<string, FilmAnswer[]>();
const toCheck = [...filmed];
await Promise.all([0, 1].map(async () => {
  for (let id = toCheck.shift(); id; id = toCheck.shift()) {
    try {
      const { stills: checked, open: shown } = await checkFilm(path.join(results, 'films', language!, id), path.join(results, language!, `${id}.mp4`), language!, { open: open.items.filter((o) => isAbout(o, id, language!)) });
      if (shown.length) answers.set(id, shown);
      const found = problemLines(checked);
      if (found.length) {
        held.set(id, found);
        try {
          keepHeld(id, checked);
        } catch (error) {
          console.log(`${language}: ${id}: the held film was not kept for the dashboard: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } catch (error) {
      held.set(id, [`The stills could not be looked at: ${error instanceof Error ? error.message : String(error)}`]);
    }
  }
}));
if (held.size) {
  const escape = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const summary = [`### Held by the frame check (${language})`, '', ...[...held].flatMap(([id, found]) => [`- **${id}**`, ...found.map((f) => `  - ${f}`)]), ''];
  if (process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${summary.join('\n')}\n`);
  for (const [id, found] of held) {
    console.log(`${language}: ${id} held by the frame check:\n  ${found.join('\n  ')}`);
    if (process.env['GITHUB_ACTIONS']) console.log(`::warning title=${escape(`Frame check: ${id} (${language})`).replace(/:/g, '%3A').replace(/,/g, '%2C')}::${escape(found.join('\n'))}`);
  }
}
// Slightly wrong content is better than no content (Caleb, 2026-12-17): a held film of a video with no film yet in
// this language goes up all the same, and stays held on the dashboard's card for a person or an agent to fix. A
// video with an older film keeps that one until a night's film is right.
const heldUp = new Set([...held.keys()].filter((id) => filmed.has(id) && !kept.has(id)));
for (const id of heldUp) console.log(`${language}: ${id}: held, but put up all the same: the video has no film in ${language} yet`);
const order = Object.keys(TUTORIALS);
const now = new Date().toISOString();
/** What the manifest says of a film made now. */
function filmOf(id: string): Film {
  const tutorial = TUTORIALS[id]!;
  const mp4 = path.join(results, language!, `${id}.mp4`);
  const sha256 = createHash('sha256').update(readFileSync(mp4)).digest('hex');
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }));
  const who = GROUPS.find((g) => g.videos.includes(tutorial))!.who;
  const opening = tutorial.steps.find((s) => s.say)?.say;
  const { chapters } = JSON.parse(readFileSync(path.join(results, 'films', language!, id, 'film.json'), 'utf8')) as { chapters?: { t: number; title: string }[] };
  const text = youtubeText(
    say(tutorial.title), opening ? firstSentence(say(opening)) : '',
    { language: language!, tutorial: id, ...(tutorial.notIn ? { notIn: tutorial.notIn } : {}), names: videosNamed(tutorial).map((v) => ({ tutorial: v, title: say(TUTORIALS[v]!.title) })), ...(chapters ? { chapters } : {}) },
    tutorial.tune ? TUNE.credit : undefined
  );
  return {
    tutorial: id, sha256, bytes: readFileSync(mp4).length, seconds: Math.max(1, Math.round(seconds)), ...text,
    playlist: PLAYLISTS[language!]![who], position: order.indexOf(id), look: looks.get(id)!, frame: FRAME,
    ...(head ? { commit: head } : {}), filmedAt: now, script: scripts.get(id)!, steps: steps.get(id)!, why: why.get(id)!
  };
}
const made = new Map([...filmed].map((id) => [id, filmOf(id)]));
if (test) writeFileSync(path.join(outDir, madeName(language)), `${JSON.stringify({ language, commit: head ?? null, films: [...made.values()] }, null, 2)}\n`);
for (const [id, film] of made) {
  if (held.has(id) && !heldUp.has(id)) continue;
  kept.set(id, film);
  copyFileSync(path.join(results, language, `${id}.mp4`), path.join(outDir, filmName(language, id, film.sha256)));
}
// A film tried tonight that reads as it did is checked as of tonight: changes merged before now slot it no more.
// One from before films kept their script, steps and commit takes tonight's as its own, once.
for (const id of ids) {
  const film = kept.get(id);
  if (!film || why.has(id) || !looks.has(id) || film.look !== looks.get(id)) continue;
  kept.set(id, {
    ...film, script: film.script ?? scripts.get(id)!, steps: film.steps ?? steps.get(id)!,
    ...(head ? { commit: film.commit ?? head, checked: { commit: head, at: now } } : {})
  });
}

/** The trailer: captured until its look is sure (as a video's dry run is tried again), made when it changed. */
function trailer(): boolean {
  const dir = path.join('e2e', 'results', 'trailer', language!);
  const film = kept.get(TRAILER)?.look;
  const framed = !kept.has(TRAILER) || kept.get(TRAILER)!.frame === TRAILER_FRAME;
  const tries: string[] = [];
  do {
    const capture = spawnSync('npx', ['tsx', path.join(TRAILER_DIR, 'capture.ts'), dir], { stdio: 'inherit', env: { ...process.env, TUTORIAL_LANGUAGE: language } });
    if (capture.status !== 0) return false;
    tries.push(trailerLook(language!, dir));
  } while (!trailerNamed && framed && tryAgain(tries, film));
  const look = tries[tries.length - 1]!;
  const same = look === film && framed && !trailerNamed;
  console.log(`${language}: the trailer ${same ? 'looks as it did' : 'to make'}${tries.length > 1 ? ` (${tries.length} captures)` : ''}`);
  if (same) return true;
  const mp4 = path.join(dir, `${TRAILER}-${language}.mp4`);
  const render = spawnSync('npx', ['tsx', path.join(TRAILER_DIR, 'render.ts'), '--lang', language!, '--capture', dir, '--out', mp4, '--sub', '4'], { stdio: 'inherit' });
  if (render.status !== 0 || !existsSync(mp4)) return false;
  const sha256 = createHash('sha256').update(readFileSync(mp4)).digest('hex');
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }));
  // First in the playlist for everyone, and the channel's trailer once it is up (server/tutorialPublisher.ts).
  kept.set(TRAILER, {
    tutorial: TRAILER, sha256, bytes: readFileSync(mp4).length, seconds: Math.max(1, Math.round(seconds)), ...trailerText(language!),
    playlist: PLAYLISTS[language!]!.everyone, position: 0, look, frame: TRAILER_FRAME
  });
  copyFileSync(mp4, path.join(outDir!, filmName(language!, TRAILER, sha256)));
  return true;
}
const trailerMade = !named || trailerNamed ? trailer() : true;

const films = [...kept.values()].sort((a, b) => a.position - b.position);
writeFileSync(path.join(outDir, manifestName(language)), `${JSON.stringify({ language, films }, null, 2)}\n`);
// What the films say that the repository has no words for: the next filming says it the same way (said.ts).
const madeHere = language === 'en' ? {} : linesMadeHere(language);
if (Object.keys(madeHere).length) writeFileSync(path.join(outDir, linesName(language)), `${JSON.stringify(madeHere, null, 1)}\n`);
const failed = [...ids.filter((id) => !tried.has(id) || (changed.includes(id) && !filmed.has(id))), ...(trailerMade ? [] : [TRAILER])];

// Every public video's state in this language, for the release and the chart: its film and why it was made,
// tonight's try, and the changes that slot it (merged since its last check, touching a screen it shows).
type Tonight = 'filmed' | 'held' | 'failed' | 'same' | 'waits' | 'not tried';
const tonight = (id: string): Tonight =>
  !ids.includes(id) ? 'not tried' : held.has(id) ? 'held' : filmed.has(id) ? 'filmed' : changed.includes(id) || !tried.has(id) ? 'failed' : waits.has(id) ? 'waits' : 'same';
/** Tonight's try was enough: the video reads as its film does, or its changes collect. */
const checkedNow = (id: string) => tonight(id) === 'same' || tonight(id) === 'waits';
/** Why a film stopped, as its log ends (`error`): a test film's stop is judged by it (scripts/tutorial-review-test.mjs). */
function stopError(dir: string): { error?: string } {
  const log = path.join(dir, 'log.txt');
  const error = existsSync(log) ? stopOf(readFileSync(log, 'utf8')) : null;
  return error ? { error } : {};
}
/**
 * The screen where a film stopped (film.ts keepFailure), for the dashboard's card: kept in the release as a held
 * film's stills are. Null when the film left no picture.
 */
function stoppedAt(id: string): StoppedFilm | null {
  try {
    const dir = path.join(results, 'films', language!, id);
    const shots = readdirSync(dir).filter((f) => /^failed-(before|start|step-\d+)\.png$/.test(f));
    const last = shots.map((f) => ({ f, at: statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at)[0]?.f;
    if (!last) return null;
    const jpg = path.join(dir, `${path.basename(last, '.png')}.jpg`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, last), '-q:v', '3', jpg]);
    const bytes = readFileSync(jpg);
    const hash = createHash('sha256').update(bytes).digest('hex');
    copyFileSync(jpg, path.join(outDir!, heldStillName(language!, hash)));
    const step = Number(/step-(\d+)/.exec(last)?.[1]) || null;
    return { step, screen: step ? TUTORIALS[id]!.steps[step - 1]?.screen ?? null : null, picture: `${hash}.jpg`, bytes: bytes.length, ...stopError(dir) };
  } catch (error) {
    console.log(`${language}: ${id}: the screen where the film stopped was not kept: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
const slots = new Map<string, Slot[]>();
const status = Object.keys(TUTORIALS).filter((id) => !TUTORIALS[id]!.staff && !TUTORIALS[id]!.notIn?.includes(language)).map((id) => {
  const film = kept.get(id);
  const last = stay.get(id) ?? (ids.includes(id) || test ? undefined : asBefore(statusBefore, id));
  if (last) return last;
  // A video filmed tonight has answered what slotted it: its causes say which changes.
  const slot = tonight(id) === 'filmed' ? [] : slotsOf(stepScreens(TUTORIALS[id]!), changesSince(lastCheck.get(id)), code);
  if (slot.length) slots.set(id, slot);
  const stopped = tonight(id) === 'failed' ? stoppedAt(id) : null;
  // A video whose film is the one it had keeps what that film shows.
  const was = before.get(id);
  const shown = answers.has(id) ? { at: now, answers: answers.get(id)! } : checkedNow(id) && was?.film?.sha256 === film?.sha256 ? was?.open : undefined;
  return {
    tutorial: id, title: TUTORIALS[id]!.title, tonight: tonight(id),
    film: film ? { sha256: film.sha256, filmedAt: film.filmedAt ?? null, commit: film.commit ?? null, why: film.why ?? null } : null,
    why: why.get(id) ?? waits.get(id)?.why ?? [], slots: checkedNow(id) ? [] : slot, checked: checkedNow(id) ? slot : [],
    ...(waits.has(id) ? { until: waits.get(id)!.until } : {}),
    ...(held.has(id) ? { held: held.get(id)!, read: { look: looks.get(id)!, script: scripts.get(id)!, frame: FRAME, plays: PLAYS } } : {}),
    ...(heldFilms.has(id) ? { heldFilm: heldFilms.get(id)! } : {}),
    ...(stopped ? { stopped } : {}),
    ...(shown ? { open: shown } : {})
  };
});
// `commit`: what every video was tried from, so a filming of a few named ones leaves it (take-test-films.ts asks it).
const allFrom = named && !test && statusBefore ? statusBefore.commit : head ?? null;
writeFileSync(path.join(outDir, `status-${language}.json`), `${JSON.stringify({ language, commit: allFrom, at: now, videos: status }, null, 2)}\n`);
const summary = [
  ...(changed.length ? [`### Why each video was filmed (${language})`, '', ...changed.map((id) => `- **${id}** (${tonight(id)}): ${why.get(id)!.map(causeLine).join('; ')}`), ''] : []),
  ...(slots.size ? [`### Slotted by code changes to their screens (${language})`, '',
    ...[...slots].map(([id, s]) => `- **${id}** (${tonight(id) === 'same' ? 'words the same, slot cleared' : tonight(id) === 'waits' ? `collects until ${waits.get(id)!.until.slice(0, 10)}` : tonight(id)}): ${s.map((c) => `${c.pr ? `#${c.pr}` : c.sha.slice(0, 7)} (${c.screens.join(', ')})`).join(', ')}`), ''] : [])
];
if (summary.length && process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${summary.join('\n')}\n`);
console.log(`${language}: ${filmed.size - held.size} filmed, ${films.length} in the manifest${failed.length ? `, failed: ${failed.join(' ')}` : ''}` +
  `${held.size ? `, held by the frame check: ${[...held.keys()].join(' ')}` : ''}${heldUp.size ? `, of which up all the same (no film yet): ${[...heldUp].join(' ')}` : ''}`);
if (failed.length || held.size) process.exit(1);
