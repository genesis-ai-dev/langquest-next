// Takes the test films of merged tutorial fixes into the release, so that a video a fix changed is not filmed a
// second time (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). A fix's test film is the whole video,
// filmed and looked at as each night's films are, from the fix's branch (tutorials.yml with `test`), and kept with
// that run (artifact new-film-<language>). Once the fix is in main, a film the frame check passed becomes the video's
// film, and goes to YouTube; one it held goes to the ops dashboard, for Claude's look. A film is left out, and the
// video filmed again, when its script on main is another one or another change touched its screens since
// (test-films.ts `unusable`), or when a filming with the fix in it ended first.
//
//   npx tsx e2e/tutorials/take-test-films.ts [--language fr]
//
// Run on main, with its history, by tutorial-review.yml when it sees a fix merged (every language), and by
// tutorials.yml before each language is filmed (that one), which finds what the other had no time for. Uses gh, with
// GH_TOKEN. It says how many films and held films it took as the step's `films` output.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { filmName, heldFilmName, heldStillName, manifestName, readManifest, tutorialsTag } from '../../server/tutorialIntakeModel';
import { CHANNELS, type ChannelLanguage } from '../../server/youtube';
import { TUTORIALS } from './all';
import { FRAME } from './playlists';
import { linesName, readLines, sayIn, scriptNow, withKept } from './said';
import { screenCode, stepScreens } from './screens';
import { madeName, unusable, withTestFilm, type Made, type Release, type Status } from './test-films';
import { prOf, readLog, slotsOf } from './why';

/** Fixes merged in this many days are looked for; the filming has a fix in it well before. */
const DAYS = 3;
const REPO = process.env['GITHUB_REPOSITORY'] ?? 'genesis-ai-dev/langquest-next';
const at = process.argv.indexOf('--language');
const asked = at < 0 ? null : process.argv[at + 1];
const languages = (Object.keys(CHANNELS) as ChannelLanguage[]).filter((l) => !asked || l === asked);
if (!languages.length) {
  console.error('usage: npx tsx e2e/tutorials/take-test-films.ts [--language <app language>]');
  process.exit(2);
}

const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const gh = (...a: string[]) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const has = (commit: string, inside: string) => spawnSync('git', ['merge-base', '--is-ancestor', commit, inside], { stdio: 'ignore' }).status === 0;
const temp = (name: string) => mkdtempSync(path.join(tmpdir(), `${name}-`));
const json = <T>(file: string): T | null => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : null);

// The merged fixes, oldest first, so that of two for one video the newer film stays.
const merges = git('log', '--first-parent', '--merges', '--reverse', `--since=${DAYS}.days`, '--format=%H%x09%P%x09%s').split('\n').flatMap((line) => {
  const [sha = '', parents = '', subject = ''] = line.split('\t');
  const branch = /\bfrom \S+?\/(tutorial-fix\/[0-9a-f]{8})$/.exec(subject)?.[1];
  const pr = prOf(subject);
  const head = parents.split(' ')[1];
  return branch && pr && head ? [{ sha, pr, subject, branch, head }] : [];
});
/** The run that made a fix's test film: the newest that ended, of the very commit that was merged. */
function testRun(branch: string, head: string): number | null {
  const runs = JSON.parse(gh('api', `repos/${REPO}/actions/workflows/tutorials.yml/runs?branch=${encodeURIComponent(branch)}&event=workflow_dispatch&per_page=20`)) as { workflow_runs: { id: number; head_sha: string; status: string; created_at: string }[] };
  return runs.workflow_runs.filter((r) => r.head_sha === head && r.status === 'completed').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id ?? null;
}
const fixes = merges.flatMap((m) => {
  const run = testRun(m.branch, m.head);
  if (!run) console.log(`PR ${m.pr}: no test film`);
  return run ? [{ ...m, run }] : [];
});

const code = fixes.length ? screenCode({ read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null) }) : null;
let count = 0;
let broken = 0;
/** One language's test films into its release. */
function takeIn(language: ChannelLanguage) {
  const tag = tutorialsTag(language);
  const from = temp('release');
  for (const name of [manifestName(language), `status-${language}.json`, linesName(language)]) spawnSync('gh', ['release', 'download', tag, '-R', REPO, '-p', name, '-D', from], { stdio: 'ignore' });
  const manifest = json<unknown>(path.join(from, manifestName(language)));
  const status = json<Status>(path.join(from, `status-${language}.json`));
  if (!manifest || !status) return console.log(`${language}: its release has no films yet; the filming makes them`);
  let release: Release = { films: readManifest(language, manifest).films, status };
  const out = temp('out');
  let lines = readLines(path.join(from, linesName(language)));
  let taken = 0;
  for (const fix of fixes) {
    // A filming with the fix in it ended: its films are newer than the test's.
    if (status.commit && has(fix.sha, status.commit)) continue;
    if (release.status.videos.some((v) => v.testFilm?.run === fix.run)) continue;
    const dir = temp('film');
    if (spawnSync('gh', ['run', 'download', String(fix.run), '-R', REPO, '-n', `new-film-${language}`, '-D', dir], { stdio: 'ignore' }).status !== 0) continue;
    const made = json<Made>(path.join(dir, madeName(language)));
    const tested = json<Status>(path.join(dir, `status-${language}.json`));
    // A new line of the fix, as its test film says it: from now on the video says it that way.
    const said = withKept(lines, readLines(path.join(dir, linesName(language))));
    for (const entry of tested?.videos.filter((v) => v.tonight !== 'not tried') ?? []) {
      const id = entry.tutorial;
      if (!TUTORIALS[id] || TUTORIALS[id]!.staff || TUTORIALS[id]!.notIn?.includes(language)) continue;
      // A later fix's test film of this video is in: this one's is older.
      if (release.status.videos.some((v) => v.tutorial === id && v.testFilm && has(fix.sha, v.testFilm.merge))) continue;
      const film = readManifest(language, { language, films: made?.films ?? [] }).films.find((f) => f.tutorial === id);
      const since = readLog(git('log', '--first-parent', '--diff-merges=first-parent', '--name-only', '--format=%x00%H%x09%s', `${fix.head}..HEAD`)).filter((c) => c.sha !== fix.sha);
      const why = unusable(entry, film, { script: scriptNow(id, sayIn(language, said)), frame: FRAME, touched: slotsOf(stepScreens(TUTORIALS[id]!), since, code!) });
      if (why) {
        console.log(`${language}: ${id}: the test film of PR ${fix.pr} is not used: ${why}`);
        continue;
      }
      const next = withTestFilm(release, entry, film!, { merge: { sha: fix.sha, pr: fix.pr, subject: fix.subject }, branch: fix.head, run: fix.run }, new Date().toISOString());
      const files = [
        ...(next.up ? [filmName(language, id, film!.sha256)] : []),
        ...(entry.tonight === 'held' ? [heldFilmName(language, id, entry.heldFilm!.sha256), ...entry.heldFilm!.stills.map((s) => heldStillName(language, s.picture.slice(0, 64)))] : [])
      ];
      const bytes = files.map((f) => path.join(dir, f));
      const whole = bytes.every((f) => existsSync(f)) && (!next.up || createHash('sha256').update(readFileSync(bytes[0]!)).digest('hex') === film!.sha256);
      if (!whole) {
        console.log(`::warning::${language}: ${id}: the test film of PR ${fix.pr} is not used: its run did not keep all its files`);
        continue;
      }
      mkdirSync(out, { recursive: true });
      files.forEach((f, i) => copyFileSync(bytes[i]!, path.join(out, f)));
      release = next;
      lines = said;
      taken += 1;
      console.log(`${language}: ${id}: the test film of PR ${fix.pr} is the video's film now${entry.tonight === 'held' ? `, held by the frame check${next.up ? ', and put up all the same: the video has no other' : ''}` : ''}`);
    }
  }
  if (!taken) return;
  writeFileSync(path.join(out, manifestName(language)), `${JSON.stringify({ language, films: release.films }, null, 2)}\n`);
  writeFileSync(path.join(out, `status-${language}.json`), `${JSON.stringify(release.status, null, 2)}\n`);
  if (Object.keys(lines).length) writeFileSync(path.join(out, linesName(language)), `${JSON.stringify(lines, null, 1)}\n`);
  // Its own `films` output would stand for this step's.
  const { GITHUB_OUTPUT: _, ...env } = process.env;
  execFileSync('npx', ['tsx', path.join('e2e', 'tutorials', 'put-in-release.ts'), language, out], { stdio: 'inherit', env });
  count += taken;
}

if (fixes.length) {
  for (const language of languages) {
    try {
      takeIn(language);
    } catch (error) {
      // The other languages go on; the filming makes this one's films.
      broken += 1;
      console.log(`::warning::${language}: its test films were not taken in: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
    }
  }
}
console.log(`${count} test films of ${fixes.length} merged fixes taken in`);
if (process.env['GITHUB_OUTPUT']) appendFileSync(process.env['GITHUB_OUTPUT'], `films=${count}\n`);
if (broken) process.exit(1);
