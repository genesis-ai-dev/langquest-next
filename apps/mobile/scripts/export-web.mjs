#!/usr/bin/env node
// The web build (decisions.md 58): `npm run export:web -- <development|production>`.
//
// 1. `expo export -p web` with that environment's public settings
//    (apps/mobile/.env.<env>) and EXPO_PUBLIC_BUILD_ID, the commit.
// 2. `version.json` beside the page, which the open app polls to offer a
//    reload after a deploy (UpdateBanner.web.tsx).
// 3. Source maps moved out of what is served, to dist-sourcemaps/: rebuild
//    the commit a diagnostics record names to read a stack (docs/diagnostics.md).
// 4. The main file split in two (splitEntry.mjs), so a deploy changes the
//    app's own code and not the libraries a browser already has.
// 5. `_headers`, which the Worker's static assets serve with the files:
//    a content security policy built from what the app loads, and caching.
//
// The Worker in apps/web serves dist/ (its wrangler.jsonc).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headersFor } from './webHeaders.mjs';
import { mergeWords } from './mergeWords.cjs';
import { named, splitEntry } from './splitEntry.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '..');
// Two fitness functions (decisions.md 58, 123), in bytes in webBudget.json:
// `firstVisitBytes`, the JavaScript a first visit downloads (the files
// index.html loads), and `allChunksBytes`, every chunk, loaded or not. The
// production export is the one held to them (Workers Builds builds it). A
// raise goes in webBudget.json in the same change, its reason in the commit
// message; the raises before 2026-12-10 are in this file's git history.
const budget = JSON.parse(fs.readFileSync(path.join(app, 'webBudget.json'), 'utf8'));
const FIRST_VISIT_BUDGET_BYTES = budget.firstVisitBytes;
const TOTAL_BUDGET_BYTES = budget.allChunksBytes;
if (![FIRST_VISIT_BUDGET_BYTES, TOTAL_BUDGET_BYTES].every((n) => Number.isInteger(n) && n > 0)) {
  throw new Error('webBudget.json needs firstVisitBytes and allChunksBytes, each a whole number of bytes');
}
const env = process.argv[2] ?? 'production';
if (!['development', 'production'].includes(env)) {
  console.error(`usage: npm run export:web -- <development|production>, got ${env}`);
  process.exit(2);
}
// The filming build shows a phone's screens with a scripted card and teammate (film/README.md): never what people open.
if (process.env.FILM_PHONE === '1' && env === 'production') {
  console.error('FILM_PHONE=1 is only for the development export, which the tutorial films are made from.');
  process.exit(2);
}
const dist = path.join(app, 'dist');
const maps = path.join(app, 'dist-sourcemaps');

const build = process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12)
  ?? execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: app }).toString().trim();
const settings = Object.fromEntries(fs.readFileSync(path.join(app, `.env.${env}`), 'utf8').split('\n')
  .map((l) => /^([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2]]));
const supabaseUrl = settings.EXPO_PUBLIC_SUPABASE_URL;
if (!supabaseUrl) throw new Error(`.env.${env} has no EXPO_PUBLIC_SUPABASE_URL`);

// The other languages' words, fetched by a browser when someone picks one
// (src/i18n/catalogs.web.ts), so a first visit downloads English only. Nearby
// sync's words (src/nearby/i18n), backups' (src/backup/i18n) and those of an
// organization's own content (src/ownContent/i18n) join each
// file, since the web bundles only their English, with the screens that show
// them (src/nearby/nearbyWords.web.ts, src/backup/backupWords.web.ts).
// Joined section by section (mergeWords.cjs): two of them hold words under "offline".
// The app asks for them by the words' own id (EXPO_PUBLIC_WORDS_ID), not the
// build's, so a deploy that changed no words leaves a browser the file it has.
const catalogs = path.join(app, 'src/i18n');
const wordsApart = ['src/nearby/i18n', 'src/backup/i18n', 'src/ownContent/i18n'].map((dir) => path.join(app, dir));
const wordFiles = fs.readdirSync(catalogs).filter((f) => f.endsWith('.json') && f !== 'en.json').sort().map((name) => {
  const words = JSON.parse(fs.readFileSync(path.join(catalogs, name), 'utf8'));
  for (const file of wordsApart.map((dir) => path.join(dir, name))) {
    if (fs.existsSync(file)) mergeWords(words, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return [name, JSON.stringify(words)];
});
const wordsId = createHash('md5').update(JSON.stringify(wordFiles)).digest('hex').slice(0, 12);

fs.rmSync(dist, { recursive: true, force: true });
fs.rmSync(maps, { recursive: true, force: true });
execFileSync('npx', ['dotenvx', 'run', '-f', `.env.${env}`, '--strict', '--', 'npx', 'expo', 'export', '-p', 'web', '--output-dir', 'dist', '--source-maps', 'external', '--clear'], {
  cwd: app,
  stdio: 'inherit',
  env: {
    ...process.env, EXPO_NO_DOTENV: '1', EXPO_PUBLIC_BUILD_ID: build, EXPO_PUBLIC_WORDS_ID: wordsId, NODE_ENV: 'production',
    // Modules numbered by their paths (metro.config.js).
    WEB_EXPORT: '1',
    // The Worker that serves this build answers its /api too: always the page's own origin, whichever
    // address it was opened at (EXPO_PUBLIC_API_URL is for phones and Metro). dotenvx keeps a value already set.
    EXPO_PUBLIC_API_URL: '',
    // A development export is a release build of the local stack, for the web smoke test (src/server/supabase.ts).
    ...(env === 'development' ? { EXPO_PUBLIC_LOCAL_RELEASE: '1' } : {})
  }
});

fs.writeFileSync(path.join(dist, 'version.json'), `${JSON.stringify({ build })}\n`);

// The speech model and the runtime it needs (modules/microphone-energy/src/speechModel.web.ts,
// decision 135), and Clean up's DeepFilterNet3 on the same runtime
// (cleanUp.web.ts, decision 179): served as files, loaded when the
// microphone first opens or a part is first cleaned, so they are in neither
// JavaScript budget below. NO_SPEECH_MODEL=1 leaves them out, for the UI
// tests, whose microphones are tones: their parts are timed by level, as
// without a model (e2e/ui-web.sh, e2e/web-smoke.sh).
if (process.env.NO_SPEECH_MODEL !== '1') {
  const ortDist = path.dirname(createRequire(import.meta.url).resolve('onnxruntime-web'));
  fs.mkdirSync(path.join(dist, 'ort'), { recursive: true });
  for (const name of ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    fs.copyFileSync(path.join(ortDist, name), path.join(dist, 'ort', name));
  }
  fs.mkdirSync(path.join(dist, 'models'), { recursive: true });
  for (const name of ['silero_vad_16k_op15.onnx', 'deepfilter.onnx']) {
    fs.copyFileSync(path.join(app, 'modules/microphone-energy/models', name), path.join(dist, 'models', name));
  }
}

// pdf.js, which reads the PDF files an organization brings in (src/ownContent/pdfReader.ts):
// loaded when the first is read. The build for older browsers, as the libraries of the app are.
const pdfjs = path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'legacy/build');
fs.mkdirSync(path.join(dist, 'pdfjs'), { recursive: true });
for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(pdfjs, name), path.join(dist, 'pdfjs', name));

// Mediabunny and its AAC encoder, which make a team's own sound files into what phones play
// (src/ownContent/soundFiles.ts): loaded when the first is opened. Both set a global of the page.
fs.mkdirSync(path.join(dist, 'mediabunny'), { recursive: true });
for (const [from, name, to] of [['mediabunny', 'mediabunny.min.cjs', 'mediabunny.min.js'], ['@mediabunny/aac-encoder', 'mediabunny-aac-encoder.min.js', 'aac-encoder.min.js']]) {
  fs.copyFileSync(path.join(path.dirname(createRequire(import.meta.url).resolve(from)), name), path.join(dist, 'mediabunny', to));
}
// The encoder has FFmpeg in it: its licenses go where it goes.
const encoder = path.join(path.dirname(createRequire(import.meta.url).resolve('@mediabunny/aac-encoder')), '../..');
fs.cpSync(path.join(encoder, 'licenses'), path.join(dist, 'mediabunny/licenses'), { recursive: true });
fs.copyFileSync(path.join(encoder, 'LICENSE'), path.join(dist, 'mediabunny/LICENSE'));

fs.mkdirSync(path.join(dist, 'i18n'), { recursive: true });
for (const [name, text] of wordFiles) fs.writeFileSync(path.join(dist, 'i18n', name), text);

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
let moved = 0;
for (const file of walk(dist).filter((f) => f.endsWith('.map'))) {
  const to = path.join(maps, path.relative(dist, file));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(file, to);
  moved++;
}
// The bundles still name their maps; nothing serves them, so the browser asks once and gets the page.
for (const file of walk(dist).filter((f) => f.endsWith('.js'))) {
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/m, ''));
}

// The main file in two. Both get a name from their own text: a browser keeps a
// file under its name for good, so one name must never hold two texts.
const page = path.join(dist, 'index.html');
const pageHtml = fs.readFileSync(page, 'utf8');
const mainTag = /<script src="(\/_expo\/static\/js\/web\/)(index-[0-9a-f]+\.js)" defer><\/script>/.exec(pageHtml);
if (!mainTag) throw new Error('dist/index.html does not load the main file as it did: see splitEntry.mjs');
const [, webJs, mainName] = mainTag;
for (const file of walk(dist).filter((f) => f.endsWith('.js'))) {
  if (fs.readFileSync(file, 'utf8').includes(mainName)) throw new Error(`${path.relative(dist, file)} loads the main file by its name, which the split changes`);
}
const mainFile = path.join(dist, webJs, mainName);
const mainMap = path.join(maps, webJs, `${mainName}.map`);
const split = splitEntry(fs.readFileSync(mainFile, 'utf8'), JSON.parse(fs.readFileSync(mainMap, 'utf8')));
fs.rmSync(mainFile);
fs.rmSync(mainMap);
const loads = [['lasting', split.lasting], ['index', split.main]].map(([kind, { code, map }]) => {
  const name = named(kind, code);
  fs.writeFileSync(path.join(dist, webJs, name), code);
  fs.writeFileSync(path.join(maps, webJs, `${name}.map`), JSON.stringify(map));
  return `<script src="${webJs}${name}" defer></script>`;
});
fs.writeFileSync(page, pageHtml.replace(mainTag[0], loads.join('')));

// Universal links and app links (appLinks.json): written once their IDs are filled in.
const links = JSON.parse(fs.readFileSync(path.join(app, 'appLinks.json'), 'utf8'));
const config = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8')).expo;
const wellKnown = path.join(dist, '.well-known');
if (links.appleTeamId) {
  fs.mkdirSync(wellKnown, { recursive: true });
  fs.writeFileSync(path.join(wellKnown, 'apple-app-site-association'), JSON.stringify({
    applinks: { details: [{ appIDs: [`${links.appleTeamId}.${config.ios.bundleIdentifier}`], components: links.paths.map((p) => ({ '/': p })) }] }
  }, null, 2));
}
if (links.androidSha256.length) {
  fs.mkdirSync(wellKnown, { recursive: true });
  fs.writeFileSync(path.join(wellKnown, 'assetlinks.json'), JSON.stringify([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: config.android.package, sha256_cert_fingerprints: links.androidSha256 }
  }], null, 2));
}
if (!links.appleTeamId || !links.androidSha256.length) console.warn('appLinks.json is not filled in: links will open the web app on phones too.');

const scriptBytes = walk(path.join(dist, '_expo')).filter((f) => f.endsWith('.js') && !f.includes('/worker-')).reduce((n, f) => n + fs.statSync(f).size, 0);
const entryScripts = [...fs.readFileSync(page, 'utf8').matchAll(/<script[^>]*\ssrc="([^"]+\.js)"/g)].map((m) => m[1]);
if (entryScripts.length === 0) throw new Error('dist/index.html loads no script: the first-visit budget has nothing to measure');
const entryBytes = entryScripts.reduce((n, src) => n + fs.statSync(path.join(dist, src)).size, 0);
const mb = (n) => (n / 1048576).toFixed(2);
// NO_WEB_BUDGET=1 leaves the budget to another build: the guardrails ui-web shards build the development export
// with it, since web-smoke's production export, the bigger one, holds the budget, so a bundle over it fails one job
// and not five. So does e2e/ui-web.sh on GitHub, for the phone tests. Every other build, here and in CI, holds it.
// Nor does the filming build, which starts with all of a phone's words.
const budgeted = process.env.NO_WEB_BUDGET !== '1' && process.env.FILM_PHONE !== '1';
for (const [what, bytes, budget] of [['a first visit', entryBytes, FIRST_VISIT_BUDGET_BYTES], ['all chunks', scriptBytes, TOTAL_BUDGET_BYTES]]) {
  if (budgeted && bytes > budget) {
    console.error(`x the web app's JavaScript for ${what} is ${mb(bytes)} MB, over its ${mb(budget)} MB budget by ${((bytes - budget) / 1024).toFixed(0)} KB (apps/mobile/webBudget.json). Trim it, load the screen that grew when it is opened (src/shell/lazyScreens.tsx), or raise the budget there in the same change and say why in the commit message.`);
    process.exit(1);
  }
}

fs.writeFileSync(path.join(dist, '_headers'), headersFor({ supabaseUrl }));
console.log(`web build ${build} for ${env} in apps/mobile/dist: ${mb(entryBytes)} MB of JavaScript on a first visit, ${mb(Buffer.byteLength(split.lasting.code))} of it in the file that lasts, ${mb(scriptBytes)} MB in all (${moved} source maps kept in dist-sourcemaps/, not served)`);
