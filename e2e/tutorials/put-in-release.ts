// Puts one language's nightly films into the language's own release,
// `tutorials-<language>` (GitHub keeps at most 1,000 files in one release;
// .github/workflows/tutorials.yml, docs/tutorial-videos.md): the new
// films first, then the manifest that names them, so the intake job never
// reads a manifest naming a film that is not there yet, and each video's
// state (status-<language>.json, for the chart); then the voice they
// were said in, for the next night; last it deletes that language's films
// the manifest no longer names. A film the frame check held and its wrong
// stills go in beside them (not in the manifest, so never to YouTube), for the
// ops dashboard's card; the held ones status-<language>.json no longer names
// are taken out. A fix's test film that came in while this language was filmed stays (test-films.ts `keepTaken`).
// Uses gh, with GH_TOKEN. It says how many
// films it put in as the step's `films` output, so the workflow tells the
// app's Worker only when there are new ones (films-in.mjs, decisions.md 192).
//
//   npx tsx e2e/tutorials/put-in-release.ts fr <out dir>
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { filmName, heldFilmName, heldFilmsOf, heldPrefix, heldStillName, languageOfAsset, manifestName, readManifest, stoppedPicturesOf, TUTORIALS_TAG, tutorialsTag } from '../../server/tutorialIntakeModel';
import type { ChannelLanguage } from '../../server/youtube';
import { linesName, readLines, withKept } from './said';
import { keepTaken, type Status } from './test-films';

const [language, out] = process.argv.slice(2) as [ChannelLanguage | undefined, string | undefined];
if (!language || !out) {
  console.error('usage: npx tsx e2e/tutorials/put-in-release.ts <language> <out dir>');
  process.exit(2);
}
const gh = (...args: string[]) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
// The language's own release (tutorialIntakeModel.ts `tutorialsTag`): GitHub keeps at most 1,000 files in one.
const TAG = tutorialsTag(language);
try {
  gh('release', 'view', TAG, '--json', 'tagName');
} catch {
  gh('release', 'create', TAG, '--prerelease', '--latest=false', '--title', `Tutorial videos (${language})`,
    '--notes', `Each tutorial video's newest film in ${language}, made each night by .github/workflows/tutorials.yml (docs/tutorial-videos.md).`);
}

const manifest = path.join(out, manifestName(language));
if (!existsSync(manifest)) {
  console.log(`${language}: no manifest, nothing to put in the release`);
  process.exit(0);
}
// Every video's state in the language (nightly.ts): its film, why it was made, what slots it.
const status = path.join(out, `status-${language}.json`);
// The release as it is now, which may hold test films that came in since the filming read it (take-test-films.ts).
const there = mkdtempSync(path.join(tmpdir(), 'release-'));
const fetchNow = (name: string) => spawnSync('gh', ['release', 'download', TAG, '-p', name, '-D', there, '--clobber'], { stdio: 'ignore' });
const thereNow = [manifestName(language), `status-${language}.json`].map((name) => {
  fetchNow(name);
  return existsSync(path.join(there, name)) ? JSON.parse(readFileSync(path.join(there, name), 'utf8')) as unknown : null;
});
if (existsSync(status) && thereNow.every((x) => x !== null)) {
  const films = (json: unknown) => readManifest(language, json).films;
  const kept = keepTaken({ films: films(JSON.parse(readFileSync(manifest, 'utf8'))), status: JSON.parse(readFileSync(status, 'utf8')) as Status },
    { films: films(thereNow[0]), status: thereNow[1] as Status }, (commit) => spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { stdio: 'ignore' }).status === 0);
  writeFileSync(manifest, `${JSON.stringify({ language, films: kept.films }, null, 2)}\n`);
  writeFileSync(status, `${JSON.stringify(kept.status, null, 2)}\n`);
}
const named = new Set(readManifest(language, JSON.parse(readFileSync(manifest, 'utf8'))).films.map((f) => filmName(language, f.tutorial, f.sha256)));
const films = readdirSync(out).filter((f) => named.has(f));
if (films.length) gh('release', 'upload', TAG, ...films.map((f) => path.join(out, f)), '--clobber');
gh('release', 'upload', TAG, manifest, '--clobber');
// The lines translated for these films and not in the repository, with those of test films that came in since (said.ts).
const lines = path.join(out, linesName(language));
if (existsSync(lines)) {
  fetchNow(linesName(language));
  writeFileSync(lines, `${JSON.stringify(withKept(readLines(lines), readLines(path.join(there, linesName(language)))), null, 1)}\n`);
  gh('release', 'upload', TAG, lines, '--clobber');
}
// The held films and stills tonight's status names, and the screens where films stopped, before the status that names them.
const statusNow: unknown = existsSync(status) ? JSON.parse(readFileSync(status, 'utf8')) : null;
const stillName = (s: { picture: string }) => heldStillName(language, s.picture.slice(0, 64));
const heldNamed = new Set([
  ...heldFilmsOf(statusNow).flatMap(({ tutorial, held }) => [heldFilmName(language, tutorial, held.sha256), ...held.stills.map(stillName)]),
  ...stoppedPicturesOf(statusNow).map(stillName)
]);
const heldFiles = readdirSync(out).filter((f) => heldNamed.has(f));
if (heldFiles.length) gh('release', 'upload', TAG, ...heldFiles.map((f) => path.join(out, f)), '--clobber');
if (existsSync(status)) gh('release', 'upload', TAG, status, '--clobber');

// The voice: each line said, the speaker's readings and the pieces they are
// made of, so a line is never paid for twice. Kept whenever Gemini said
// something (gemini-voice.mjs writes what it counted), films or not.
const results = path.join('e2e', 'results', 'tutorials');
if (films.length || existsSync(path.join(results, 'gemini-usage.jsonl'))) {
  const voices = existsSync(path.join(results, 'films', language))
    ? readdirSync(path.join(results, 'films', language)).map((id) => path.join('films', language, id, 'voice')).filter((v) => existsSync(path.join(results, v)))
    : [];
  const speech = [path.join('speech', language), path.join('speech', 'pieces')].filter((s) => existsSync(path.join(results, s)));
  if (speech.length || voices.length) {
    const archive = path.join(out, `voice-${language}.tgz`);
    execFileSync('tar', ['czf', archive, '-C', results, ...speech, ...voices]);
    gh('release', 'upload', TAG, archive, '--clobber');
  }
}

const prefix = `${language}.`;
const assets = gh('release', 'view', TAG, '--json', 'assets', '--jq', '.assets[].name').split('\n').filter(Boolean);
const old = assets.filter((a) => a.startsWith(prefix) && a.endsWith('.mp4') && !named.has(a));
for (const name of old) gh('release', 'delete-asset', TAG, name, '--yes');
// A held film's assets stay while the status names them; a night that films it right, or holds a newer film, drops them.
const oldHeld = existsSync(status) ? assets.filter((a) => a.startsWith(heldPrefix(language)) && !heldNamed.has(a)) : [];
for (const name of oldHeld) gh('release', 'delete-asset', TAG, name, '--yes');
// The shared release (before 2026-12-18 every language's) gives up what this language's own release holds now, and
// the films and held files no one names any more. The voice moves over once, so it is never paid for twice.
let shared: string[] = [];
try {
  shared = gh('release', 'view', TUTORIALS_TAG, '--json', 'assets', '--jq', '.assets[].name').split('\n').filter((a) => a && languageOfAsset(a) === language);
} catch { /* no shared release */ }
const own = new Set(gh('release', 'view', TAG, '--json', 'assets', '--jq', '.assets[].name').split('\n').filter(Boolean));
const voice = `voice-${language}.tgz`;
if (shared.includes(voice) && !own.has(voice)) {
  gh('release', 'download', TUTORIALS_TAG, '-p', voice, '-D', out, '--clobber');
  gh('release', 'upload', TAG, path.join(out, voice), '--clobber');
  own.add(voice);
}
const unnamed = (a: string) => (a.endsWith('.mp4') && !named.has(a) && !heldNamed.has(a)) || (a.endsWith('.jpg') && !heldNamed.has(a));
const leaving = shared.filter((a) => own.has(a) || unnamed(a));
for (const name of leaving) gh('release', 'delete-asset', TUTORIALS_TAG, name, '--yes');
if (leaving.length) console.log(`${language}: ${leaving.length} files taken out of the shared release ${TUTORIALS_TAG}`);
const heldCount = heldFiles.filter((f) => f.endsWith('.mp4')).length;
console.log(`${language}: ${films.length} films put in the release, ${old.length} older ones taken out; ${heldCount} held films kept for the dashboard, ${oldHeld.length} held files taken out`);
// `held` starts the intake (tutorials.yml): a film held, or the screen where one stopped.
if (process.env['GITHUB_OUTPUT']) appendFileSync(process.env['GITHUB_OUTPUT'], `films=${films.length}\nheld=${heldFiles.length}\n`);
