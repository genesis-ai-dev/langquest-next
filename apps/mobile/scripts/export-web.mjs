#!/usr/bin/env node
// The web build (decisions.md 58): `npm run export:web -- <development|preview|production>`.
//
// 1. `expo export -p web` with that environment's public settings
//    (apps/mobile/.env.<env>) and EXPO_PUBLIC_BUILD_ID, the commit.
// 2. `version.json` beside the page, which the open app polls to offer a
//    reload after a deploy (UpdateBanner.web.tsx).
// 3. Source maps moved out of what is served, to dist-sourcemaps/: rebuild
//    the commit a diagnostics record names to read a stack (docs/diagnostics.md).
// 4. `_headers`, which the Worker's static assets serve with the files:
//    a content security policy built from what the app loads, and caching.
//
// The Worker in apps/web serves dist/ (its wrangler.jsonc).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headersFor } from './webHeaders.mjs';
import { mergeWords } from './mergeWords.cjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '..');
const env = process.argv[2] ?? 'production';
if (!['development', 'preview', 'production'].includes(env)) {
  console.error(`usage: npm run export:web -- <development|preview|production>, got ${env}`);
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

fs.rmSync(dist, { recursive: true, force: true });
fs.rmSync(maps, { recursive: true, force: true });
execFileSync('npx', ['dotenvx', 'run', '-f', `.env.${env}`, '--strict', '--', 'npx', 'expo', 'export', '-p', 'web', '--output-dir', 'dist', '--source-maps', 'external', '--clear'], {
  cwd: app,
  stdio: 'inherit',
  env: {
    ...process.env, EXPO_NO_DOTENV: '1', EXPO_PUBLIC_BUILD_ID: build, NODE_ENV: 'production',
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

// The other languages' words, fetched by a browser when someone picks one
// (src/i18n/catalogs.web.ts), so a first visit downloads English only. Nearby
// sync's words (src/nearby/i18n) join each file, since the web bundles only
// their English, with the nearby screens (src/nearby/nearbyWords.web.ts).
// Joined section by section (mergeWords.cjs): both hold words under "offline".
const catalogs = path.join(app, 'src/i18n');
const nearbyWords = path.join(app, 'src/nearby/i18n');
fs.mkdirSync(path.join(dist, 'i18n'), { recursive: true });
for (const name of fs.readdirSync(catalogs).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
  const words = JSON.parse(fs.readFileSync(path.join(catalogs, name), 'utf8'));
  const nearby = path.join(nearbyWords, name);
  if (fs.existsSync(nearby)) mergeWords(words, JSON.parse(fs.readFileSync(nearby, 'utf8')));
  fs.writeFileSync(path.join(dist, 'i18n', name), JSON.stringify(words));
}

// Two fitness functions (decisions.md 58): the JavaScript a first visit
// downloads (the files index.html loads), and all of it (every chunk, loaded
// or not). They were one number until screens were split into chunks that
// load when opened (src/shell/lazyScreens.tsx). The production export is the
// one held to them: Workers Builds builds it, and its settings make it about
// 500 bytes bigger than the development export the tests serve, so CI's
// web-smoke and `npm run guardrails -- --web` build it too (decision 123).
// 4.8 MB when this was set (catalog data, study texts, the map's shapes); a
// rise past it is a change someone should notice, not drift. Raised to 6 MB
// with localization (decision 81): the app's words moved from the code into
// the English catalog, which also carries their keys, and i18next came with
// them (5.67 MB then). The other languages' catalogs stay out of it: a browser
// fetches only the one chosen (src/i18n/catalogs.web.ts). Raised to 6.1 MB
// when the app's logic moved out of its screens into small modules
// (decision 105): Metro wraps each module, about half a kilobyte apiece,
// and 57 new ones cost 30 KB beyond the code they moved (6.01 MB then).
// Raised to 6.25 MB when every part of every screen got its help line
// (decision 71, amended 2026-10-14): 883 English lines add 59 KB to the
// catalog a first visit downloads (6.17 MB then).
// Then the split: Reports, Config, Org, Content, Checks, Sources and
// Reference load when first opened. The first visit's budget is 5.7 MB (5.41
// MB then, 5% of room), and the 6.25 MB above stays as the cap on every chunk
// together (6.21 MB then). That cap rose to 6.5 MB when main's security fixes
// and field diagnostics merged with the split (6.26 MB in all, a first visit
// 5.46 MB): it catches growth that runs away, and what a visit pays is held
// by the first-visit budget (decision 123). 6.55 MB since notes on what a
// check shows (decision 149) took it to 6.51 MB, 15 KB of that their lines
// in 15 languages after six were merged into two. 6.6 MB since uploads and
// downloads shown by passage, with their moving packages (decision 166), took
// it 5 KB past 6.55 MB; a first visit stays under its own budget.
// Lowered to 4.75 MB when icons came one file each (src/ui/icons.ts) instead
// of through lucide's entry, which brought all 1,800-odd: 6.54 MB to 4.54 MB
// in all (performance-audit-2026-10-26.md item 1, decision 123 amended).
// Raised to 4.85 MB when the UI audit's fixes across the app (the audit of
// 2026-10-28, decision 185) took it 13 KB past 4.75 MB partway through (4.76
// MB then): what they add is screens' code, and a first visit stays under its
// own budget. Raised to 4.9 MB when the fixes from Carl's UI review
// (LAN-125 to LAN-144, 2026-11-02) took it 2 KB past 4.85 MB: they too are
// screens' code (a Bible pane that follows the voice, hints, New cluster, a
// third way to join), and a first visit stays under its own budget.
// Raised to 4.92 MB with Share nearby (Carl, 2026-11-07), 4.92 MB then (4.90
// MB before): 13 KB is its screen's chunk, which the web never opens but the
// screen map names, and the rest its English words and the Sync and History
// lines; its radios, cover and per-phone code stay in .android files.
// Raised to 4.93 MB with "A phone of mine was lost or taken" (Carl,
// 2026-11-08), 4.92 MB then: it took all chunks 1.4 KB past 4.92 MB, its
// words in 16 catalogs and the New password and More settings rows; a first
// visit stays under its own budget.
// Raised by 2 KB with joining offline's identity side (Carl, 2026-11-08), 1.0 KB
// past 4.93 MB then: the first visit's growth below, which every chunk counts too.
// Raised by 34 KB with joining offline's screens (Carl, 2026-11-08), 34 KB past then: the first
// visit's growth below, and 17 KB in the nearby chunk for Let someone in and Join without internet,
// which the web never opens but the screen map names; their QR code, radios and passes stay in
// .android files.
// Raised by 3 KB with the carried build (Carl, 2026-11-08), 2 KB past then: the install file's lines
// on Let someone in, in every language's catalog.
// Raised by 1 KB with Remove me from this phone and a helper's code for a local person (Carl,
// 2026-11-08), 337 bytes past then: their English words in the catalog every visit carries, and
// sign-in's id for the code; the row and the removal stay in .android files.
// Raised by 1 KB with the SQL driver asking a native call again after a lookup that missed (Carl,
// 2026-11-09), 250 bytes past then: the store every client opens steps a write through prepare, run
// and finalize, each asked again, so expo-modules-core's unlocked lookup cannot drop or repeat it.
// Raised by 3 KB with getting and checking the install file on Let someone in (Carl, 2026-11-09,
// decision 246 as amended), 2,900 bytes past then: the first visit's growth below, and the install
// file part, its rules and the stub the web takes for its hook in the nearby chunk, which the web
// never opens; the browser link, the meta row and the file picker stay in .android files.
// Raised by 3 KB with Get the install file split from Let someone in (Carl, 2026-11-09, decision 246
// amended again), 2,845 bytes past then: the new screen, Share nearby's second row and Let someone
// in's line in the nearby chunk, which the web never opens; the words in all 16 catalogs; and the
// screen's id and edges in the flow. A first visit stays under its own budget (163 bytes left).
// Raised by 1 KB with Share nearby's two jobs (Carl, 2026-11-09), 689 bytes past then: the first
// visit's growth below, and the two headed sections and the Sync row's rule in the nearby chunk,
// which the web never opens.
// Raised by 2 KB with the Sync reminders to get the install file (Carl, 2026-11-09, decision 246
// amended again), 1,189 bytes past then: the first visit's growth below, and the reminder's rule
// in the model the nearby chunk carries, which the web never opens.
// Raised by 5 KB with the fixes from the two-emulator test and main merged in (Carl, 2026-11-09),
// 4,505 bytes past then: the starting copy's checkpoint, the copy-short line and its words in all 16
// catalogs, names from checked chains, the join link's route, the start deadline and Ready to carry's
// server check, most of it in the nearby chunk, which the web never opens; and main's own growth.
// Lowered by 5 KB with a trim pass (Carl, 2026-11-10): nearby sync's words left the catalogs and
// join each language's file the web serves, so a fetched catalog no longer duplicates them.
// Raised by 15 KB with main merged in (Carl, 2026-11-12), 13,852 bytes past then: main's
// organization export sheet and recorded key-term examples, whose own budget main kept at
// 4.9 MB; with nearby sync's chunks they no longer fit the branch's.
// Raised by 50 KB with Expo SDK 58 (Carl, 2026-11-11, decision 250), 50,620 bytes past then:
// the first visit's growth below, which every chunk counts too.
// Both raises together with nearby sync merged in (Carl, 2026-11-12): the upgrades come to 49,438
// bytes over nearby sync's 65 KB, 1,762 bytes under the two together.
// Raised by 3 KB with back translation's two rows (Caleb Koster, 2026-11-13, LAN-234), 1 KB past then:
// the same words and rows' model as the first visit's raise below, which every chunk counts too.
// Raised by 2 KB with the app lock (Caleb Koster, 2026-11-16, LAN-255), 35 bytes past then with main
// merged in (the Map's download card, LAN-253): the first visit's raise below, which every chunk counts too.
// Raised by 1 KB when nearby sync on iPhones (Carl, 2026-11-17, decision 256) merged with main: the
// production export came out 437 bytes past and Workers Builds refused to deploy it, though the
// development export CI measured then was 59 bytes under. CI now measures the production export.
// Raised by 1 KB with carried files matched by their versions (Carl, 2026-11-18,
// docs/decisions/2026-11-18-carried-file-matches-by-versions.md), 365 bytes past then: core's two
// name rules (a name's versions start, and whether two names share it) that Check my file and the
// Worker share, and the nearby chunk's showing of that start, which the web never opens.
// Raised by 4 KB with Sync and offline (Carl, 2026-11-18, docs/decisions/2026-11-18-sync-and-offline-one-screen.md),
// 3,095 bytes past then: its English words in the catalog every visit carries (the folds' titles and
// lines, the packing list, the screen's new name), the screen's rules and the sideways strip. The
// screen itself moved into a chunk of its own (screens/sync.tsx), loaded when opened, so a first
// visit stays under its own budget.
// Raised by 5 KB with an email and a password on Edit Profile (Carl, 2026-11-18, LAN-304,
// docs/decisions/2026-11-18-edit-profile-holds-email-and-password.md), 3,975 bytes past then with
// Sync and offline merged in: its words in all 16 catalogs, the email and confirm fields, and New
// password's confirm field. Edit Profile moved to a chunk of its own, loaded when opened, so a
// first visit stays under its own budget (17,240 bytes left with Sync and offline's chunk too).
// Raised by 5 KB more with Give the app (Carl, 2026-11-18,
// docs/decisions/2026-11-18-give-the-app-over-wifi.md), 4,512 bytes past then with Edit Profile's
// email merged in: its English words and Check my file's in the nearby chunk the web loads with
// Share nearby (5,037 bytes), and the kept file's rules (840 bytes in the entry, 411 in the shared
// chunk). The screen itself is Android only (src/nearby/GiveAppScreen.android.tsx), so the web
// carries a plain stub of it. A first visit has 16,500 bytes left.
// Raised by 1 KB with the install file's steps, its newer-file notice and Let someone in asking
// for its own permissions (Carl, 2026-11-19, docs/decisions/2026-11-19-carried-build-refreshed-daily.md),
// 746 bytes past it: their English words in the nearby chunk the web loads with Share nearby (the
// steps after Download in the browser, Choose a file you already have, a newer file is ready), the
// notice's rule on Sync, and Let someone in's permission step on its screen. The rule that decides
// that step is in a file only Android loads (src/nearby/letInPermitModel.ts), and the screens are
// Android only; the web never opens them. A first visit has 14,132 bytes left.
// Raised by 14 KB with six changes that were made ready together (Caleb Koster, 2026-11-19), so that
// they merge in any order: each carries this same raise, and the first to merge brings it. Together
// they came out 13,152 bytes past main, which had 44 bytes left: the Key words chip's tiles (LAN-233,
// about 12 KB), "All uploaded" leaving the upload bar in the draw that brings the next screen
// (LAN-284), French elision before a name (LAN-295), Welcome back's Continue without it (LAN-250),
// a library read asked again (LAN-254) and Reports naming a language's template (LAN-114).
// 1,228 bytes are left with all six. If one of them does not merge, lower this by what it adds.
// Raised by 1 KB with the browser handing the install file to the app (Carl, 2026-11-20,
// docs/decisions/0246-a-carried-build-is-the-newcomers.md, amended 2026-11-20), 603 bytes past it:
// the new steps' English words in the nearby chunk the web loads with Share nearby (tap Open, and
// if it has gone, come back and choose the file), and core's second name for the file, which the
// Worker serves it under. The rules, the store and the hook that take the file are in files only
// Android loads (src/nearby/handedFile.android.ts, useHandedFile.android.ts, handedFileModel.ts),
// since the web never gets one, and the screen is Android only. 421 bytes are left; a first visit
// has 10,297.
// Raised by 2 KB with the new phone's fewer steps (Carl, 2026-11-20,
// docs/decisions/2026-11-18-give-the-app-over-wifi.md, amended 2026-11-20), 1,562 bytes past it:
// their English words in the nearby chunk the web loads with Share nearby (Send with Quick Share and
// its line, the line that the new phone finds this phone by itself, the page's Join step, the code's
// minutes left and its help), and Let someone in's code lifetime on Give the app's group in the
// shared let-in model. The hand-over, the new phone's finder and Give the app's rules are in files
// only Android loads (giveHandOver.ts, useGiveJoinFinder.android.ts, giveAppModel.ts), and the screens
// are Android only. 486 bytes are left; a first visit has 9,813.
// Raised by 5 KB with the download buttons' key and a book's Remove sheet (Carl, 2026-11-20, LAN-316,
// docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended 2026-11-20), 3,865 bytes past
// it: the key that names every mark a download button shows, the sheet that asks before a book's files are
// removed, the line naming study files their source does not have, and their English words in the catalog
// every visit carries. The Map is where a visit starts, so none of it can load later. 1,255 bytes are left;
// a first visit has 6,897.
// Raised by 2 KB with a play's wait for sound measured in parts (Caleb Koster, 2026-11-21, LAN-323,
// docs/decisions/0182-every-recording-people-make-plays-at.md, amended 2026-11-21), about 1 KB past it:
// the measure (src/audio/playWait.ts) that the three players use and the tally's new fields. Every
// player of a recording can be on the first screen, so it cannot load later.
// Raised by 3 KB with reference audio counted in "On this device" (Carl, 2026-11-23, LAN-316,
// docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended 2026-11-23), 1,938 bytes
// past it: each passage's reference audio worked out and published (src/sources/referenceCounts.ts,
// `wantsByUnit`), the pass working it out offline from the documents the device holds and keeping
// it for the next start, and the words for reference audio that cannot come in every catalog. The
// pass runs from the app's root and the Map's download buttons read it, so none of it can load
// later. 1,134 bytes are left; a first visit has 1,751.
// Raised by 2 KB with a recording not yet sent named on its passage's line, and a cleaned part's original
// kept while a version still plays it (Carl, 2026-11-23, LAN-316, docs/decisions/0061-every-passage-says-whether-it-is.md
// and 0176-clean-up-puts-a-parts-cleaned.md, both amended 2026-11-23), 289 bytes past it: the passage's
// and the book's words for a recording its device has not sent, in every catalog, and core's file plan
// asking which takes still play a part as recorded. Both are read by the Map and the sync every visit
// starts, so neither can load later. 1,759 bytes are left; a first visit has 328.
// Raised by 1 KB with a book's counts in its header and only buttons over its passages (Carl, 2026-11-23,
// LAN-316, docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended twice more that day),
// 143 bytes past it: the header's line, the size on the Download button and what a dimmed one says, and
// their words in every catalog (four keys, sixteen languages), all in the Map every visit opens on.
// 881 bytes are left; a first visit has 493.
// Raised by 1 KB with study files no kept passage needs cleared when the device needs room (Carl,
// 2026-11-23, LAN-316, docs/decisions/2026-11-23-study-files-are-cleared-when-no-kept-passage-needs-them.md),
// 310 bytes past it: each language's saved list and the clearing in study/studyFiles.ts, which the Map's
// download buttons read, so it cannot load later; on the web it does nothing, since a browser keeps no study
// files. 714 bytes are left; a first visit has 326.
// Raised by 1 KB with the Teammates fold on Sync and offline and Me's reminder that recordings are only
// on this phone (Carl, 2026-11-23, docs/nearby-sync-plan.md 15.4 and 15.5,
// docs/decisions/2026-11-18-sync-and-offline-one-screen.md, amended 2026-11-23), 69 bytes past it: their
// English words in the nearby chunk the web loads with Share nearby, a teammate's line in a module Share
// nearby and the fold share, and Me's stub. The fold, the reminder and their rules are in files only a
// phone loads (NearbyRow.native.tsx, useNearby.native.ts, useOnlyHereNote.native.ts,
// readyToCarryModel.ts), since the web shares nothing nearby. 955 bytes are left; a first visit has 117.
// Raised by 1 KB with a Share nearby resetting the quiet mode's window, and the Teammates fold saying until
// when it shares with each teammate (Carl, 2026-11-24, docs/nearby-sync-plan.md 15.8,
// docs/decisions/0230-a-phone-keeps-who-it-last.md, amended 2026-11-24), 335 bytes past it: the fold's
// three lines and the switch's new help sentence, in English, in the nearby chunk the web loads with Share
// nearby. The dates, their reading and the line are in files only a phone loads (quietUntilModel.ts,
// nearbyCarry.native.ts, useNearby.native.ts, NearbyRow.native.tsx), since the web shares nothing nearby.
// 689 bytes are left; a first visit has 749.
// Raised by 2 KB with @supabase/supabase-js 2.119.0 to 2.119.2 (Carl, 2026-11-24, Dependabot's app group),
// 1,156 bytes past it: the client now names the runtime and platform it runs on in the X-Client-Info header
// it already sent, and storage-js builds its object URLs in one place, 1,845 bytes in all. The client is
// made as the app starts, in the bundle every visit loads, so none of it can load later. lucide-react-native
// 1.74 to 1.77, in the same bump, changed none of the icons the app draws (src/ui/icons.ts). 892 bytes are
// left; a first visit has 952.
// Raised by 1 KB with Download the install file offering no download once the file is in hand, and
// Share nearby saying offline that the file is ready (Carl, 2026-11-24, docs/nearby-sync-plan.md 14.4,
// docs/decisions/2026-11-19-carried-build-refreshed-daily.md and decision 246, amended 2026-11-24), 86
// bytes past it with the Teammates fold's lines (PR 685) merged in: Share nearby's ready line and its rule
// (installFileRow), in the nearby chunk the web loads with Share nearby. The screen's own rule is in a file
// only a phone loads (installFileOfferModel.ts), and its three words left all 16 catalogs. 938 bytes are
// left; a first visit has 847.
// Raised by 1 KB with the library documents a language uses going between any two teammates (Carl,
// 2026-11-24): the same 880 bytes a first visit grew by (see there), in the document store every screen
// reads through. 1,082 bytes are left; a first visit has 991.
// Raised by 1 KB with FIA's study files going between teammates (Carl, 2026-11-24): the same 590 bytes a
// first visit grew by (see there). 1,065 bytes are left; a first visit has 974.
// Raised by 1 KB with a library source's chapter audio going between teammates and the lines that say guide
// pictures and audio come over Wi-Fi (Carl, 2026-11-24, docs/nearby-sync-plan.md 5.12, Library files), 371
// bytes past it: the sources' pass now indexes a chapter already in the store while offline and says which
// chapters it wants by hash (sources/offline.ts, useSourceOffline.ts), in the chunk the sources' screens load,
// and Share nearby's count of guide files and Let someone in's and Join without internet's line, in English, in
// the nearby chunk. The asking and the landing are in files only a phone loads. 653 bytes are left; a first
// visit has 352.
// Raised by 1 KB with a newcomer let in offline lasting 90 days from their invite link, and Let someone in
// saying how many days this phone can still let people in and warning under 30 (Carl, 2026-11-24,
// docs/decisions/0240-a-join-pass-lets-a-member.md, amended that day), 340 bytes past it: the screen's line
// and its amber warning, and their two English lines, in the nearby chunk the web loads with Share nearby.
// Which pass is in effect, the days left and the clock they are read on are in files only a phone loads
// (nearbyModel.ts, useLetIn.android.ts), and the link's time is in the nearby entry. 684 bytes are left; a
// first visit has 947.
// Raised by 5 KB with the review of 2026-11-24's items 3 to 7 and 26 to 28 (Carl, 2026-11-24,
// docs/decisions/2026-11-24-a-starting-copy-comes-whole-from-one-checkpoint.md and
// 2026-11-24-a-lost-or-short-copy-is-taken-again-and-updates-wait.md), 4,569 bytes past it: `SyncClient`, which the
// web runs too, marks a stream downloaded to the server's newest, and a copy lost, and answers whether it can give
// a copy and what a copy still needs (about 2.4 KB, in a first visit as well); the app looks for an over-the-air
// update itself (shell/useUpdateAtStart.ts); and Share nearby's and Let someone in's lines and their six English
// words, in the nearby chunk. The copy's checks, the copy target, the update hold and a document this build cannot
// read are in files only a phone loads (the nearby entry, nearbyCopyTarget.native.ts, updatesHeld.native.ts,
// nearbyModel.ts). 551 bytes are left; a first visit has 659. The review of the fixes (2026-11-24) added the inviter's
// line for a copy cut during its documents, and moved the start look's setting check into updatesHeld.native.ts: 433
// bytes are left; a first visit has 747.
// Raised by 5 KB with the review of 2026-11-24's items 12, 13, 15 to 18 (Carl, 2026-11-24,
// docs/decisions/2026-11-24-a-checkpoint-keeps-its-rows-for-claims.md and
// 2026-11-24-server-written-team-work-travels-as-a-claim.md), 4,425 bytes past it: the event stores, which the web
// runs too, keep the rows a checkpoint of a phone's own drops for claims (`nearby_claimable`, `claimableAfter`,
// `claimableFrom`) and `SyncClient` asks for that on its own checkpoints (about 3.5 KB, in a first visit as well);
// saved names are split from the server's read so a phone's nearby code reads them without the server's client
// (library/labelsKept.ts); and the chain names a session reports are kept in one write. Claims, labels between
// phones, the documents worked out again after events and older versions are in the nearby entry and in files only
// a phone loads (library/labelsTeammate.native.ts, nearbyLibrary.native.ts). 695 bytes are left; a first visit
// has 1,008.
// Raised by 4 KB with the review of 2026-11-24's files and performance groups (Carl, 2026-11-24,
// docs/decisions/2026-11-24-nearby-sessions-spare-the-radios-and-the-round-trips.md), about 3 KB past it: the 2 KB
// a first visit grew by (FIRST_VISIT_BUDGET_BYTES, below, says what), and Share nearby's line for guide files that did
// not fit in its 16 languages. The rest of the review's work is in the nearby entry and in files only a phone loads.
// Raised by 1 KB with Let someone in's bar and Sync's line for sharing while LangQuest is open (Carl, 2026-11-25,
// docs/decisions/2026-11-18-sync-and-offline-one-screen.md as amended), 305 bytes past it with main merged in: the
// starting copy's estimate (`CopyTally`), the Let someone in stage's share, and the Sync row's rule with its three
// English lines, all in the nearby chunk, which the web never opens. A first visit does not grow (58 bytes left).
// Raised by 4 KB with what teammates share (Carl, 2026-11-25,
// docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md), 3,678 bytes past it: the first visit's
// growth below, and in the nearby chunk the work set on Let someone in (`letInBooks`, `workSetOf` and the grant's `kept`)
// and the limit of file bytes a session moves while LangQuest is open, which the web never opens.
// Raised by 4 KB with a book's download asking first and showing how far it has come (Carl, 2026-11-25,
// docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended that day), 3,907 bytes past it: the first
// visit's growth below, which every chunk counts too. 189 bytes are left.
// Raised by 4 KB with every request ending (Caleb, 2026-11-26, LAN-339,
// docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md), 3,229 bytes past it: the first
// visit's growth below, and nearby's calls to the Worker held to the same limit. 867 bytes are left.
// Raised by 3 KB with the follow-up to LAN-317 (Carl, 2026-11-25,
// docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md as amended), 2,264 bytes past it with main merged in: the
// first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what) and the back translation's hold on deleting a
// part that cannot be heard. 808 bytes are left.
// Raised by 2 KB with the one Share nearby switch (Carl, 2026-11-29,
// docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), 1,844 bytes past it: the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), and on the web's Share nearby, which only says it is not in this
// build, the switch's stages and their English lines (the switch's help among them) in place of the quiet mode's
// five. 204 bytes are left.
// Raised by 2 KB with saving from a teammate's phone on the Map (Carl, 2026-11-30,
// docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md), 1,762 bytes past it: the save's English
// lines in the nearby chunk (1,436 bytes), which the web never opens, and the Map's plain stubs on the web
// (map/NearbySave.tsx: no offer over a book, and a chapter's own download button), which load with the book. A first
// visit does not grow. 286 bytes are left.
// Raised by 1 KB with an older install file shown amber beside a newer one (Carl, 2026-11-30), 152 bytes past it: its
// five English lines in the nearby chunk, which the web never opens (Download the install file is Android's alone). A
// first visit does not grow. 872 bytes are left.
// Raised by 1 KB with the sync status and the Share nearby button in every header (Carl, 2026-11-30,
// docs/decisions/2026-11-30-share-nearby-in-every-header.md), 279 bytes past it: the first visit's growth (below), and
// Sync's two nearby rows in the nearby chunk. 745 bytes are left.
// Raised by 1 KB with the switch's card in the Share nearby button's sheet (Carl, 2026-11-30, the same decision), 748
// bytes past it: its English lines that say to give permission now and that LangQuest uses it only while it is open, in
// the nearby chunk the web never opens; and, in a first visit, which stays under its own budget, the Sheet's badge beside
// its title and the header's round buttons made one size. 276 bytes are left.
// Raised by 2 KB with the Share nearby button's looks (Carl, 2026-11-30,
// docs/decisions/2026-11-30-share-nearby-in-every-header.md), 1,650 bytes past it: grey with a slash and a globe while
// it waits for no internet, pale or filled as the radios rest or find, and, where the organization has Share nearby but
// this phone cannot share the open language, grey with a slash and a sheet that says why, never gone; their words in the
// nearby chunk, which the web never opens; and the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what).
// 398 bytes are left.
// Raised by 2 KB with one copy of the phone's network state, read again where Android sends no event (Carl, 2026-11-30,
// docs/performance-audit.md, a network rejoined behind another app), 1,157 bytes past it: the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what). 891 bytes are left.
// Raised by 34 KB with key word fields (Caleb Koster, 2026-11-30, docs/decisions/2026-11-30-key-word-fields.md), 33,567
// bytes past it: the Key word fields screen, a word's field rows, the sheets that set a value and the word's History,
// in their own chunk that loads when a word or the screen opens (src/keyTerms/FieldParts.tsx, about 19 KB); the rows
// and switches the reference screens add in the config chunk; and the first visit's growth (FIRST_VISIT_BUDGET_BYTES,
// below, says what). 1,249 bytes are left.
// Raised by 32 KB with shared key words and their links (Caleb Koster, 2026-11-30,
// docs/decisions/2026-11-30-shared-key-words.md), 30,259 bytes past it: the Shared key words screens, a word's links,
// the link picker and the sheet with notes on a link, in their own chunk that loads when a word or the screen opens
// (src/keyTerms/SharedParts.tsx, about 18 KB); the rows the reference screens add in the config chunk; and the first
// visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what). 2,508 bytes are left.
// Raised by 3 KB with help mode's play button and its list of each screen's tutorial videos (Caleb Koster, 2026-11-30,
// LAN-244, docs/decisions/2026-11-17-help-page-tutorial-video-links.md), 2,591 bytes past it in production with main at PR 771: the button, the sheet
// that lists the videos, the hook that asks the Worker for them and their words in every catalog. The button is in
// help mode on every screen, so none of it can load later. 481 bytes are left.
// Raised by 1 KB with what a book waiting for its files from a teammate's phone says (Carl, 2026-11-30,
// docs/decisions/2026-11-30-a-share-cut-partway-is-picked-up-again.md), 626 bytes past it with main at PR 773: its
// words in English in the nearby chunk, which the web never opens, and the header's check in the shared download hook.
// A first visit carries none of the words. 398 bytes are left.
// Raised by 1 KB, measured before PR 780 merged, with Share nearby's one Teammates list (Carl, 2026-11-30,
// docs/decisions/2026-11-30-teammates-on-share-nearby.md), 261 bytes past it: the list that joins the teammates heard
// and Ready to carry's rows (`teammateRowsOf`), their badges and the until-when line's words, in the nearby chunk the
// web never opens. The until-when model stays in the phone's hook (useNearby.native.ts). 763 bytes are left.
// Raised by 1 KB with each teammate's last session on that list (Carl, 2026-11-30,
// docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md), 154 bytes past it: the row's
// "Last shared" and amber lines and their words (`lastSharedWords`, `lastFailedWords`), in the nearby chunk the web
// never opens, and the view's empty record in the web's stub. The record's model stays in the phone's hook
// (nearbyCarry.native.ts). With PR 780 merged in, 802 bytes are left.
// Raised by 4 KB with the sync icon, the upload bar and Sync's Uploads fold counting the work people did, by passage
// (Carl, 2026-12-01, docs/decisions/2026-12-01-sync-counts-work-by-passage.md), 3,312 bytes past it, measured with main
// at 8a87ea05 (the dependency updates of PRs 755, 756 and 795 in): the rule that turns waiting events and files into
// passages and things done runs in the sync session every phone and browser opens (packages/sync/src/waitingWork.ts,
// about 2.2 KB), the icon and Me's badge now read the other languages' waiting work too, and the upload bar keeps its
// tallest height on a screen until the next (useBarMoves, with "All uploaded"). The Uploads fold's lists moved to the
// Sync screen's chunk (src/sync/uploadLists.tsx), so a first visit stays within its own budget. 784 bytes are left.
// Raised by 6 KB with a book's download that says how it goes and how it ended (Carl, 2026-12-01,
// docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md), 5,386 bytes past it: its words, in
// 16 languages, are in nearby sync's catalog, which the web loads only with Share nearby's screens but whose chunks count
// here; the first visit carries none of them. 1,639 bytes are left, measured with main at 12c0a4c5.
// Raised by 1 KB with a passage's line saying why it waits (Carl, 2026-12-01, the same decision), 247 bytes past it: nine
// lines in nearby sync's catalog in 16 languages, and the first visit's share above. 777 bytes are left.
// Raised by 1 KB with an address the email service refuses for good (LAN-353, 2026-12-02): the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), and in the org chunk the invite's and the blue check code's line for it.
// Raised by 1 KB with a book's download buttons on a card titled "Offline storage" and its header saying when the
// passages coming are only the person's own (Carl, 2026-12-02, docs/decisions/2026-11-20-a-book-has-its-own-download-button.md
// amended 2026-12-02), under 1 KB past it: three lines in each of the 16 catalogs, and the first visit's share above.
// Raised by 10 KB with Key Words in two columns (Caleb Koster, 2026-12-01,
// docs/decisions/2026-12-01-key-words-in-two-columns.md), 8,801 bytes past it in production with main at 30162c6f: the
// list with a language on each side, its rows of pills, + and its picker, in the same chunk as the shared key words that
// loads when the screen opens (src/keyTerms/WordColumns.tsx through SharedParts.tsx, about 14 KB; a chunk of its own
// moved the modules the two share into the first visit). Its English words are in the catalog every visit carries
// (about 1 KB), within the first visit's budget. 1,439 bytes are left.
// Raised by 2 KB with the down arrow at the foot of a page longer than the screen (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-down-arrow-on-long-pages.md), 1,472 bytes past it in production with main at 5281768a: the
// arrow, the hook that measures a scroll view and the rule for when it shows, in every Screen and four screens with their
// own scroll view or list. It has no words. A first visit stays under its own budget. 576 bytes are left.
// Raised by 6 KB with Ask for review on every version (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-ask-for-review-on-any-version.md), about 4 KB past it in the development export: the
// record's ask page for one version (src/passage/askVersion.tsx) and core's versionChecks, in the passage record's
// chunk, and two lines in each of the 16 catalogs.
// Raised by 1 KB with reference audio that never waits for ever (Carl, 2026-12-02,
// docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md amended 2026-12-02), 19 bytes past it
// in the release export with main at 56e673a1: the pass that runs again after a dropped connection
// (src/sources/passRunner.ts), its count of drops, and the Bible Brain client held to the app's time limit. It has no
// words. A first visit stays under its own budget (431 bytes left). 1,005 bytes are left.
// Raised by 1 KB with a tap on the down arrow scrolling the page (Caleb Koster, 2026-12-02, the same decision, amended),
// 189 bytes past it in production with main at 56e673a1: the arrow's button, its help line and screen reader name in
// each of the 16 catalogs, and the rule for how far a tap scrolls. A first visit stays under its own budget (361 bytes
// left). 835 bytes are left.
// Raised by 12 KB with notes on verses and the importer of Aquifer Open Study Notes (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md), 11,027 bytes past it in production with main at
// 7c3dff45: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what);
// in the reference chunk, the notes sheet and the model that finds the notes on a passage in the books a phone fetched;
// in the config chunk, a set's page (its books and how many notes each holds) and the import sheet's lines for a second
// importer. 1,261 bytes are left.
// Raised by 22 KB with key marks (Caleb Koster, 2026-12-02, docs/decisions/2026-12-02-key-word-change-flags.md),
// 20.7 KB past it in production with main at 56e673a1, merged with the raise above: the first visit's 12 KB below, the key mark's sheets
// (KeyMarkSheets.tsx, its own chunk, loaded when a key mark is first opened), and "Instead of / As well as" and
// "Ask to record again" in the key word page's chunk (config). With main at 7c3dff45 merged (the down arrow's touch
// square) 25 bytes were left, so 22 KB in all. With main at 00cf4ba5 merged (notes on verses, raised 12 KB above),
// 1,575 bytes are left.
// Raised by 2 KB with unfoldingWord's Translation Questions (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-unfoldingword-notes-come-from-aquifer.md, amended that day), 1,303 bytes past it in
// production with main at 2e43f07e: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), and in the
// reference chunk the card's questions line and button. 745 bytes are left.
// Raised by 9 KB with an update's restart reopening the page and New language kept on the phone (Caleb Koster,
// 2026-12-03, docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md), 9,341 bytes past main at
// 5d8081cf in production: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), 5,621 bytes in the
// org screens' chunk (New language's kept value, the check that a kept one is readable, and handing it back to each
// step), and the 1,370-byte chunk that reads the kept page back when the app starts. 620 bytes are left.
// Raised by 3 KB with Bible Aquifer's open Bibles (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-open-bibles-come-from-aquifer.md), 1,818 bytes past it in production with main at
// 704d77d2: the names of Ancient Greek, Gujarati and Hebrew and the hint of Add a Bible's field that finds a Bible in
// each of the 16 catalogs, and in the reference chunk the From LangQuest list in the team's languages first and that
// field, since LangQuest's ready Bibles go from 11 to 44; a Bible of a few books saying how many; and LangQuest's own
// Bibles before Aquifer's where one is chosen for a team. 1,254 bytes are left.
// Raised by 1 KB with LangQuest keeping the files its FIA guides name (Carl Sauder, 2026-12-03,
// docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md), 229 bytes past it in production with main
// at fa08e3f5 merged (603 bytes in all): the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), which is
// all of it. 795 bytes are left.
// Raised by 12 KB with an admin removing an organization and restoring it (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-an-admin-removes-an-organization.md), about 10 KB past it in the development export: the
// first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), the bin and its sheet in the org screens' chunk,
// the banner, Switch Organization's Removed list and the bin on its cards in chunks of their own that load only when
// one shows (src/org/lazyRemoval.tsx), and 13 lines in each of the 16 catalogs.
// Raised by 1 KB with "Who is listening?" said aloud (Caleb Koster, 2026-12-03, LAN-374), 19 bytes past it in
// production with main at e97588aa: the record button in the review's who sheet and its clip kept with the draft and
// named by where (reviewing/capture.ts), the review's play row for it on the passage, and 5 English lines in the
// catalog every visit carries. With main's Bible Brain list in Get ready merged (above, which raised only the
// first visit), all chunks were 272 bytes past that, so 2 KB in all. 752 bytes are left.
// Raised by 4 KB with shared key words in any language (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-shared-words-in-any-language.md), about 2 KB past it in the development export: the first
// visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), the language search on Key Words in two columns and New
// (keyTerms/SharedLanguageSearch.tsx, which loads with that screen), and 7 lines in each of the 16 catalogs.
// Raised by 9 KB with saying a shared key word aloud (Caleb Koster, 2026-12-03, LAN-373,
// docs/decisions/2026-12-03-shared-key-words-are-recorded.md), about 8 KB past it in the development export: Say the
// word, ▶ and Say a new word in each of the 16 catalogs, in the shared key words chunk the sheet that says a new word
// and the team's word for a row, the ▶ beside a word and on its page, the sending of a recording in a chunk of its own,
// and the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what).
// Raised by 2 KB more when main's Bible Brain list on Reference material merged in (its first-visit growth, which
// every chunk counts too, raised only the first visit's budget): a few hundred bytes past in production.
// Main's 6 KB and this branch's 11 KB, added when both merged.
// Raised by 1 KB with the bell's number going away once the Inbox is seen (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-the-bell-counts-what-is-new-since-the-inbox-was-seen.md), 944 bytes past it in production:
// the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), which every chunk counts too.
// Raised by 8 KB with a reviewer's note saying what it is on (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md), 6,386 bytes past it in production with main at ff1f3879: the
// first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), which is all of it. 1,806 bytes are left.
// Raised by 19 KB more when Caleb asked for a hold on anything on Listen and Feedback at the bottom of Listen and
// Decide (2026-12-03, the same decision), 18,158 bytes past it in production with main at 47e6fcac: the first visit's
// growth (below), the key word and study rows, what changed, the note sheets' tops and Feedback, which load when a
// review shows them (reviewing/lazyListen.tsx), and, against main, 33 lines added and 11 taken out in each of the 16
// catalogs. 1,298 bytes are left.
// Main's 12 KB and this branch's 27 KB, added when both merged: 1,044 bytes left in production with main at f35e4aa4.
// Raised by 10 KB with an admin removing a language and restoring it (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-an-admin-removes-a-language.md), about 8 KB past it in production: the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), the bin and its sheet in the org screens' chunk, the banner and
// Manage's Removed in chunks of their own that load only when a language is removed (src/org/lazyRemoval.tsx), and 5
// lines in each of the 16 catalogs.
// Main's 1 KB and this branch's 10 KB, added when both merged.
// Main's 10 KB (removing a language) and this branch's 27 KB, added when both merged again: 2,329 bytes left in
// production with main at 4ffd1546.
// Raised by 18 KB with an audit of what field diagnostics record (Carl Sauder, 2026-12-04,
// docs/decisions/2026-12-04-diag-reports-judge-what-people-wait-on.md), 16,738 bytes past it in production with main at
// fb1d0502: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), which is nearly all of it, and the
// plays and waits counted by the players in the screens' own chunks (the source reader, the review's chips, study and
// key-word audio, live parts). 1,694 bytes are left.
// Raised by 1 KB with a language that failed to open opened again (Carl, 2026-12-04, decision 92 amended), 8 bytes
// past it: the same code as the first visit's raise, below.
// Main's 1 KB (opening a language again) and this branch's 18 KB, added when both merged.
// Raised by 19 KB with dictionaries as reference material (Caleb Koster, 2026-12-07,
// docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md), about 18 KB past it in production: the
// first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), the article's sheet and a key word's Look it up in
// chunks of their own, the dictionary's card on What helps here in the reference chunk, and 26 lines in each of the 16
// catalogs.
// Main's 19 KB (dictionaries) and this branch's 18 KB, added when both merged.
// Raised by 14 KB with Bibles from the Digital Bible Library with an organization's own key (Caleb Koster, 2026-12-04,
// docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md), 13 KB past it in production with
// main at e978e551: the sheet, its row and its rules in the config chunk, the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), and 47 lines in each of the 16 catalogs.
// Main's 19 KB and this branch's 14 KB, added when both merged.
// Main's 14 KB (Bibles from the Digital Bible Library) and this branch's 18 KB, added when both merged.
// Raised by 4 KB with a Dictionary pill and a Dictionary switch on each step (Caleb Koster, 2026-12-07, the same
// decision amended), about 3 KB past it in production: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says
// what), the pill's pane in a chunk of its own, and 4 lines in each of the 16 catalogs.
// Main's 14 KB (DBL) and this branch's 4 KB, added when both merged.
// Main's 4 KB (the Dictionary pill) and this branch's 18 KB, added when both merged.
// Raised by 3 KB with DBL recordings joined to their Bibles (Caleb Koster, 2026-12-07, the DBL decision, amended):
// 1 KB past it in the development export: "Add audio" rows in the DBL sheet, 4 lines in each of the 16 catalogs, and
// the passage reader fetching and playing a chapter kept only by hash (sources/offline.ts, useSources.ts).
// Main's 4 KB (the Dictionary pill) and this branch's 3 KB, added when both merged.
// Main's 3 KB (DBL recordings) and this branch's 18 KB, added when both merged.
// Raised by 12 KB with key words that mean the same thing as one row (Caleb Koster, 2026-12-07,
// docs/decisions/2026-12-07-key-words-in-rows.md), 11 KB past it in the development export: the first visit's
// growth (FIRST_VISIT_BUDGET_BYTES, below, says what), which every chunk counts too. The Key Words page and a
// word's page about as much as they shrank (the two-word links and suggestions are gone), and the small table of
// rows (keyTerms/RowTable.tsx) loads with the sheets.
// Main's 7 KB (the Dictionary pill and DBL recordings) and this branch's 12 KB, added when both merged.
// Main's 12 KB (key words in rows) and this branch's 18 KB, added when both merged.
// 2026-12-07 (Caleb Koster): +2 KB for the languoid link (decision
// 2026-12-07-imported-material-links-to-its-languoid): reading a document's languoid code where the app asks which
// languages material is in (reference/languages.ts docCodes, docInLanguages; guideSets, languageChoices).
// Main's 2 KB (the languoid link) and this branch's 18 KB, added when both merged.
// 2026-12-07 (Caleb Koster): +4 KB for a dictionary in several languages (Caleb chose tick boxes with each
// language's size): the tick-box sheet (reference/GuideLanguageSheet.tsx ManyLanguagesSheet) and 6 lines in each catalog.
// Raised by 14 KB with steps that make something from an earlier step (Caleb Koster, 2026-12-04 and 2026-12-07,
// docs/decisions/2026-12-04-back-translation-in-stages.md), a few hundred bytes past 12 KB in production with main at
// efe81a8e: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), Checks something or Makes something
// when a check is added, Made from and Checks on a step's page with their sheets, the workspace playing what it is
// made from and the feedback above its parts, and 21 lines in each of the 16 catalogs.
// Main's and this branch's raises, added when both merged.
// Raised by 3 KB more with Caleb Koster's notes of 2026-12-07 on that change: the first visit's 2 KB
// (FIRST_VISIT_BUDGET_BYTES, below, says what), the language pills and the arrows on the Checks screens, and the
// longer lines in the 16 catalogs.
// Main's 25 KB (the Dictionary pill, DBL recordings, key words in rows, the languoid link, dictionaries in several
// languages) and this branch's 17 KB (steps that make something), added when both merged.
// Main's 4 KB (a dictionary in several languages) and this branch's 18 KB, added when both merged.
// Raised by 7 KB with Languages I know (Caleb Koster, 2026-12-04,
// docs/decisions/2026-12-04-each-person-sees-their-languages-first.md), 5 KB past it in the development export: the
// first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what) and the sheet that chooses the languages
// (account/KnownSheet.tsx), with a margin for the production export's larger entry chunk.
// Main's 498 KB and this branch's 7 KB, added when both merged.
// Main's 7 KB (Languages I know) and this branch's 17 KB (steps that make something), added when both merged.
// Main's 7 KB (Languages I know) and this branch's 18 KB, added when both merged.
// 2026-12-08 (Caleb Koster): +2 KB, a few bytes past it in the development export: reading every shared library item
// a page at a time (server/library.ts allSharedItems) and the Terms of Use's license line in each of the 16 catalogs.
// Main's 2 KB (shared library items a page at a time) and this branch's 18 KB, added when both merged.
// Main's 20 KB (a dictionary in several languages, Languages I know, shared library items a page at a time) and this
// branch's 17 KB (steps that make something), added when both merged.
// +2 KB (2026-12-08, the Greek, Hebrew and Aramaic lexicons,
// docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md, amended 2026-12-08): a lexicon's
// words rarest first with their meaning, search by meaning and exact matches first (reference/dictionaryModel.ts,
// in the dictionary's own chunk and the reference screen). The first visit does not grow.
// Main's 2 KB (the lexicons) and this branch's 17 KB (steps that make something), added when both merged.
// Raised by 2 KB with a guide set in several languages, each person reading theirs (Caleb Koster, 2026-12-08, decision 84
// amended), 1 KB past it in the development export: the guide's language mark on each step (study/guide.tsx), the
// matcher's order of languages (study/guideMatch.ts), and 4 lines in each of the 16 catalogs.
// Main's 527 KB and this branch's 2 KB, added when both merged.
// Main's 2 KB (a guide set in several languages) and this branch's 17 KB (steps that make something), added when both
// merged.
// 2026-12-08 (Carl Sauder): +2 KB, about 1 KB past it, for Share nearby as one switch with cards
// (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): the cards and the tapped share's card on Share nearby's
// page (screens/nearby.tsx, in the screen's own chunk) and the header button's "needs you" look. The first visit stays
// within its budget.
// Main's 546 KB and this branch's 2 KB, added when both merged.
// Raised by 2 KB with supabase-js 2.120.0 (Dependabot's app group, Carl Sauder, 2026-12-08), 796 bytes past it in
// production with main at 60efb0d4: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), 1,569
// bytes in the entry chunk and nothing in any other, which main's 772 bytes left could not hold. 1,252 bytes are left.
// 2026-12-08 (Carl Sauder): +1 KB, 240 bytes past it, for Share nearby's Starting… that says when it is slow
// (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md): its two English lines, startingLookModel.ts and the
// web's stub, all in Share nearby's own chunk. The first visit does not grow.
// Main's 1 KB (Share nearby's Starting…) and this branch's 2 KB (supabase-js 2.120.0), added when both merged.
// Raised by 16 KB with the video dictionary and the admin's choice whether phones download videos (Caleb Koster,
// 2026-12-08, docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md), 14 KB past it in
// production: the browser's player and its film tile (study/VideoPlayer.web.tsx, VideoTile.tsx, useVideoSource.ts),
// finding a book's videos (study/useKeptVideos.ts), the admin's row and sheet on Reference material
// (reference/VideoDownloadsRow.tsx), the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what), and
// 21 lines in each of the 16 catalogs.
// Main's 551 KB and this branch's 16 KB, added when both merged.
// Raised by 4 KB with a step's language linked to the language list (Caleb Koster, 2026-12-08,
// docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md): the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what).
// Main's 567 KB and that branch's 4 KB (a step's language linked to the language list), added when both merged, and
// 1 KB more: the merged production export came out a few hundred bytes past the sum.
// 2026-12-09 (Carl Sauder): +1 KB, 944 bytes past it in production, for "They will work on" chosen every time and Start
// now on the new phone (docs/decisions/2026-12-09-guide-files-go-only-to-phones-that-keep-the-book.md): their English
// lines and the join model's few lines, in Share nearby's own chunk. The let-in model's are in the shared chunk a first
// visit loads, which stays within its own budget with no bytes left, once the web's stub of a native-only lookup
// (guideFilesOfUnit) was left out.
// 2026-12-09 (Carl Sauder): +2 KB, 1,284 bytes past it in production, where main had 11 bytes left: an outline section's
// download mark in a book's flow, the first visit's growth below (1,295 bytes), which every chunk counts too.
// 2026-12-09 (Carl Sauder): +3 KB with New language's six steps drawn before its library reads start, 1,831 bytes past
// it in the development export, where main had 507 bytes left: 2,338 bytes, 1,932 of them the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), and in the org chunk New language holding its reads back until its six
// steps are in. The production export, which CI measures, was not built here: the third KB is room for it.
// Main's 575 KB (an outline section's download mark) and this branch's 3 KB (New language's six steps first), added
// when both merged.
// 2026-12-09 (Caleb Koster): +1 KB, under 1 KB past it in production, for videos off until an admin turns them on and
// the Videos on phones row for FIA's guides (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md,
// amended): the same bytes the first visit's budget took, below. Main's 578 KB and this branch's 1 KB, added when both merged.
// Raised by 10 KB with asking LangQuest to add a language the language list lacks from every search of it (Caleb
// Koster, 2026-12-08 and 2026-12-09, docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md):
// the request's form (org/LanguoidAsk.tsx, a chunk that loads when first opened), the pending marks and the relinking
// after staff decide (org/useLanguoidStates.ts), and the request's lines in each of the 16 catalogs.
// Main's 579 KB and this branch's 10 KB (a missing language's request), added when both merged.
// 2026-12-09 (Caleb Koster): +4 KB with names from the language list
// (docs/decisions/2026-12-09-a-language-without-a-name-takes-the-language-lists.md): the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what), and the reference language page's ten languages and whole-list search.
// Main's 589 KB and this branch's 4 KB (names from the language list), added when both merged.
// 2026-12-10 (Caleb Koster): +6 KB, 5 KB past it in production, for headings that stay in view and a part for each
// language on New language's Reference material (decision 146 amended 2026-12-10): the first visit's growth
// (FIRST_VISIT_BUDGET_BYTES, below, says what) and, in the org chunk, the language parts (org/MaterialPicker.tsx).
// Raised by 3 KB on release/ios with the copy of PR 1064: the first visit's growth (FIRST_VISIT_BUDGET_BYTES, below, says what).
const TOTAL_BUDGET_BYTES = 4.93 * 1024 * 1024 + 602 * 1024;
// A first visit's cap rose to 5.75 MB when Global Viewers' read-only guard on
// the recorder (decisions.md 158) took it past 5.7 MB by a few hundred bytes
// (5.70 MB then): main had 50 bytes left, and a guard that refuses before the
// microphone opens has to be loaded with the recorder.
// Lowered to 3.9 MB with the icons above: 5.70 MB to 3.71 MB.
// Raised to 3.93 MB with nearby sync (Carl, 2026-11-07), 3.91 MB then: main had
// about 2 KB left, and what every client must carry stayed after the rest moved
// behind the Android-only nearby entries: the checkpoint gates, the pull's
// comparison, the stores' nearby tables and ids that name their author.
// Raised to 3.94 MB with Share nearby (Carl, 2026-11-07), 3.93 MB then (3.92
// MB before): 6 KB is its English words in the catalog every visit carries,
// and the rest the stubs the web takes in their place (the Sync row, the
// History line) and its flow edges; the screen loads when opened.
// Raised by 4 KB with joining offline's identity side (Carl, 2026-11-08), 3.0 KB
// past 3.94 MB then: who the app runs as (a session, or a local person) and the
// serverSession split every client takes, the scanner's Let someone in code,
// the join call, and the stubs the web takes for the local person, the
// membership overlay and first contact; the record, the gate and first contact
// themselves stay in .android files.
// Raised by 19 KB with joining offline's screens (Carl, 2026-11-08), 18.x KB past then: about 10 KB is the
// English words of Let someone in, Join without internet, a local person's Me and Sign In, and New
// password's warning, in the catalog every visit carries; the rest is Me's and Sign In's local-person
// branches, the sign-in guard and the stubs the web takes for both screens' hooks. Both screens load
// when opened, and their radios, passes and the join itself stay in .android files.
// Raised by 2 KB with the carried build (Carl, 2026-11-08), 1 KB past then: the install file's
// lines on Let someone in, in the catalog every visit carries.
// Raised by 1 KB with Remove me from this phone and a helper's code for a local person (Carl,
// 2026-11-08), 23 bytes past then: their English words in the catalog every visit carries.
// Raised by 2 KB with getting and checking the install file on Let someone in (Carl, 2026-11-09,
// decision 246 as amended), 1,054 bytes past then: its English words (the download, the name
// check, a file too old, and both phones' words on a version refusal) in the catalog every visit
// carries; the screen loads when opened.
// Raised by 1 KB with Share nearby's two jobs (Carl, 2026-11-09), 255 bytes past then: their
// English words (the intro, the two headings and their lines, the Sync row's second line and help)
// in the catalog every visit carries; the screen loads when opened.
// Raised by 1 KB with the Sync reminders to get the install file and the Sync row's new words (Carl,
// 2026-11-09), 251 bytes past then: their English words (the two lines on Ready for offline, Get it,
// the row's amber line and help) in the catalog every visit carries, and the card's stub.
// Raised by 2 KB more for LAN-221 (3.9 MB to 3.902 MB on main): a grey Inbox badge and a
// "Sign-in not renewed" state on the sync icon took the first visit 1 KB over
// when merged with main.
// Raised to 3.925 MB when the organization export (decision 206, LAN-227) merged
// with main: its 21 English lines (the sheet's words and its help, which the
// catalog a first visit downloads must hold; the sheet's code loads with Org)
// took a first visit under 1 KB past the budget, and LAN-221's lines above sit
// beside them. The export plan itself stays out of the app (packages/sync,
// server only): moving it there took 12 KB off this bundle.
// The key-term check's recorded-example event (decision 207, LAN-228) fits in
// the same 3.925 MB: its core rules are small, and its evaluation code stays out.
// Raised by 3 KB with the fixes from the two-emulator test (Carl, 2026-11-09), 2,460 bytes past then,
// with main merged in: the copy-short line in the catalog every visit carries, names from checked
// chains laid under the directory, the join link's route, and the start deadline's stub.
// Lowered by 21 KB with a trim pass (Carl, 2026-11-10), 22,348 bytes less then: nearby sync's
// English words (15.4 KB) come with the nearby screens (src/nearby/nearbyWords.web.ts), not with
// every visit; the get_user_state readers left nearbyModel.ts (5.8 KB, now nearbyFlagModel.ts), and
// the token check left firstContactModel.ts (1.9 KB, now tokenModel.ts).
// Raised by 5 KB with main merged in (Carl, 2026-11-12), 4,024 bytes past then: main's
// organization export and recorded key-term examples above, on top of nearby sync's budget.
// Raised by 20 KB with the library upgrades (Carl, 2026-11-11), 20,164 bytes past then, measured
// package by package from the source maps: lucide-react-native 1.52 to 1.70 (7.6 KB), i18next 26.4
// to 26.7 (6.6 KB), React Navigation 7.20 to 7.21 (2.2 KB), supabase-js 2.117 to 2.119 (1.9 KB) and
// react-i18next 17.0 to 17.1 (1.5 KB). All the chunks together came out 1.9 KB smaller.
// Raised by 52 KB with Expo SDK 58 (Carl, 2026-11-11, decision 250), 52,380 bytes past then, by
// package from the source maps: React DOM 19.2 to 19.3 (28.5 KB), react-native-svg 15.15 to 15.16
// (5.5 KB), expo (3.4 KB), expo-audio (2.2 KB), expo-sqlite (1.5 KB), safe-area-context (1.4 KB),
// expo-file-system (1.3 KB), expo-status-bar (1.1 KB) and React Navigation under React 19.3 (1.5 KB).
// None of it is the app's code.
// Both raises together with nearby sync merged in (Carl, 2026-11-12): the upgrades come to 72,051
// bytes over nearby sync's 19 KB, 1,677 bytes under the two together.
// Raised by 2 KB with back translation's two rows (Caleb Koster, 2026-11-13, LAN-234), 1 KB past then
// with main merged in: the six new English words in the catalog every visit carries, and the rows' model.
// Raised by 2 KB with the app lock (Caleb Koster, 2026-11-16, LAN-255, decision 253), a few hundred bytes
// past then with main merged in: its English words in the catalog every visit carries, and Sign Out's
// steps moved into one function the lock shares. The lock itself is phones only; the web takes stubs.
// Raised by 1 KB with the passage row's download button beside the row, not inside it (Caleb Koster,
// 2026-11-17, LAN-158), 250 bytes past then: Row's action slot, its wrapper and three styles, in the
// kit every visit carries. All chunks still fit their own budget.
// Raised by 16 KB with the Key words chip's tiles (Caleb Koster, 2026-11-17, LAN-233,
// docs/decisions/2026-11-17-key-words-tiles-sheet-in-place.md), 15 KB past then with main merged in:
// the tiles, the switch for the team's words in the Bible text and their chips in a verse, the word
// grouping in the key terms model, the recorder's listen hooks in the clip player, and their English
// words in the catalog every visit carries. They show on the recording screen as it opens; the word's
// sheet loads when first opened (keyTerms/lazySheets.tsx).
// Raised by 1 KB with a book's download button on a row of its own and Sync now fetching what failed at
// once (Carl, 2026-11-23, LAN-316, docs/decisions/2026-11-20-a-book-has-its-own-download-button.md,
// amended 2026-11-23), 105 bytes past it: the line's two styles in the Map every visit opens on, and
// the session's download trigger beside the upload one, which the language hook every screen uses
// hands on. 919 bytes are left; all chunks have 1,306.
// Raised by 1 KB with where a book's passages stand said in its header, under how many are recorded (Carl,
// 2026-11-23, LAN-316, the same decision, amended again that day), 301 bytes past it: the header's line
// that holds its height, the group's count lifted so the screen's header and its line share it
// (sync/useGroupOffline.ts), and the none/some/all words in the catalog every visit carries. All chunks
// have 87 bytes left.
// Raised by 1 KB with a book being downloaded said in its header and Remove's sheet saying it stops
// keeping (Carl, 2026-11-23, LAN-316, the same decision, amended again that day), 136 bytes past it: the
// header's waiting and connect words and the sheet's longer words, in the catalog every visit carries.
// 888 bytes are left; all chunks have 252.
// Raised by 1 KB with sharing while LangQuest is open (Carl, 2026-11-23, docs/nearby-sync-plan.md 15.6,
// docs/decisions/2026-11-23-share-while-langquest-is-open.md), 152 bytes past it with main merged in: the
// plain stub the web takes for the mode's mount beside the screens (src/shell/NearbyWhileOpen.tsx), and
// whether anything is playing (src/audio/nowPlaying.ts), which the mode pauses for and every player shares.
// The mode, its gate and its room are in files only a phone loads (useNearbyWhileOpen.native.ts,
// NearbyWhileOpen.native.tsx), since the web shares nothing nearby. 872 bytes are left; all chunks have 132.
// Raised by 2 KB with @supabase/supabase-js 2.119.0 to 2.119.2 (Carl, 2026-11-24, Dependabot's app group),
// 1,096 bytes past it: the same 1,845 bytes all chunks grew by (see there), since the client is made as the
// app starts. 952 bytes are left; all chunks have 892.
// Raised by 1 KB with the library documents a language uses going between any two teammates (Carl,
// 2026-11-24, docs/nearby-sync-plan.md 5.12 and 14.1, docs/decisions/2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses.md,
// amended that day), 33 bytes past it: the document store every screen reads through
// (library/docStore.ts) keeps a teammate's guides on disk only and reads them as heads (`docHeadOf`),
// so a walk over FIA's 1,525 English guides never holds them in memory, tells the screens once per half
// second of them, and `useLibraryDocs` reads from disk what an open screen still lacks when they come.
// The walk, the asks and the serving are in files only a phone loads (nearbyLibrary.native.ts and the
// nearby entries). 991 bytes are left; all chunks have 1,082.
// Raised by 1 KB with FIA's study files going between teammates on a teammate's word (Carl, 2026-11-24,
// docs/nearby-sync-plan.md 5.12, docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md,
// amended that day), 50 bytes past it: the study folder every guide screen reads through
// (study/studyFiles.ts) now hands a phone's nearby moves its folder, file names and wish list
// (`studyFolder`), 590 bytes, since the minifier no longer folds those away. The moves, the landing
// and fetching them again online are in a file only a phone loads (study/nearbyStudyFiles.native.ts),
// and the team's own library files' rule is in the nearby entry. 974 bytes are left; all chunks have 1,065.
// Raised by 1 KB with the security review of the library files (Carl, 2026-11-24, docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md,
// amended that day), 63 bytes past it with the sources' chapters and the lines on screen merged in: a phone keeps a
// record of where each library file came from, so the guide file a screen fetches (study/useStudyFileUri.ts), the
// guide editor's upload (guides/files.ts) and a source's chapter (sources/offline.ts) each note it
// (library/libraryOrigins.ts). The web keeps no record: its copy of that module does nothing, and the record itself
// is in a file only a phone loads (libraryOrigins.native.ts). 961 bytes are left; all chunks have 189.
// Raised by 3 KB with the review of 2026-11-24's items 4 to 7, 26 and 27 (Carl, 2026-11-24,
// docs/decisions/2026-11-24-a-starting-copy-comes-whole-from-one-checkpoint.md), 2,413 bytes past it: `SyncClient`,
// which every visit carries, marks a stream downloaded to the server's newest (`downloaded:`) and a copy lost
// (`copyLost:`), and answers `canGiveCopy`, `copyNeed`, `dropStartingCopy` and `startingCopyRowsAt`, which need its
// own fields; the app's own look for an over-the-air update at start (shell/useUpdateAtStart.ts), whose hold is a
// web stub here (updatesHeld.ts); and Let someone in's two new reasons. 659 bytes are left; all chunks have 551.
// After the review of the fixes (2026-11-24), 747 bytes are left; all chunks have 433.
// Raised by 5 KB with the review of 2026-11-24's items 12, 13, 15 to 18 (Carl, 2026-11-24,
// docs/decisions/2026-11-24-a-checkpoint-keeps-its-rows-for-claims.md), 4,112 bytes past it: the event stores and
// `SyncClient`, which every visit carries, keep a checkpoint's rows for claims on a phone that shares nearby (the
// web never asks them to); saved library names in the app's language split from the server's read
// (library/labelsKept.ts); and a session's chain names kept in one write (account/chainNames.ts). What moves names
// between phones is in files only a phone loads (library/labelsTeammate.native.ts). 1,008 bytes are left; all
// chunks have 695.
// Raised by 3 KB with the review of 2026-11-24's files and performance groups (Carl, 2026-11-24,
// docs/decisions/2026-11-24-nearby-sessions-spare-the-radios-and-the-round-trips.md), about 2 KB past it: an open
// guide takes up a picture or audio that arrives without being reopened (study/ui.tsx, study/useStudyAudio.ts), a
// passage's study counts take in a team's guide files by hash (study/studyFiles.ts), core's head names a guide set so
// the app and nearby leave out the same languages, and `SyncClient` says when it last wrote. What only a phone does
// stays in files the web never loads: the download ahead (study/guideFilesAhead.native.ts), heads kept on disk
// (library/docHeads.native.ts) and shared Bibles between phones (library/sharedTeammate.native.ts).
// Raised by 4 KB with what teammates share (Carl, 2026-11-25,
// docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md), 3,386 bytes past it: the download buttons'
// rule for keeping a passage or a book offline where Share nearby can run (sync/offlineModel.ts, sync/offline.tsx,
// sync/useGroupOffline.ts), the one answer they share (nearby/useNearbyCanRun.ts), and their seven English lines in the
// catalog every visit carries. The web never shows those lines, since Share nearby never runs there, but the buttons
// are the same code on every platform.
// Raised by 4 KB with a book's download asking first and showing how far it has come (Carl, 2026-11-25,
// docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended that day), 3,482 bytes past it: the sheet
// that says how much data the recordings are before they come, with Download and Cancel, and the file count and bar
// that take the Download button's place (sync/offline.tsx), the words and the count they read
// (`keepAsk`, `groupProgress` in sync/offlineModel.ts, sync/useGroupOffline.ts), and their thirteen English lines in
// the catalog every visit carries. A book's screen is the Map's, which every visit loads, so none of it can load
// later. 614 bytes are left; all chunks have 189.
// Raised by 4 KB with every request ending (Caleb, 2026-11-26, LAN-339,
// docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md), 2,755 bytes past it: the time
// limit held through a body's read, the list of requests still out that a network change stops, and the limited
// fetch for the Worker (server/sessionSafeFetch.ts), the stop on a network change (sync/wake.ts), and `SyncClient`'s
// backup limit (packages/sync/src/requestLimit.ts). Every Supabase request and every sync go through them, so none
// of it can load later. 1,341 bytes are left; all chunks have 867.
// Raised by 2 KB with the follow-up to LAN-317 (Carl, 2026-11-25,
// docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md as amended), 1,789 bytes past it with main merged in: six
// English lines in the catalog every visit carries (the lock banner's three, Keep's two, Done's one); the lock
// banner's New version and the Done screen that stays open when the device goes offline (screens/translate.tsx,
// recording/workspaceModel.ts); Keep's hold on spoken feedback (screens/passage.tsx, passage/reviewModel.ts); Done's
// line for it (recording/publish.tsx); and the Versions page's dimmed Done. 259 bytes are left.
// Raised by 1 KB with the one Share nearby switch (Carl, 2026-11-29,
// docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), 14 bytes past it: My Work's switch card, which only a
// phone draws, is a plain stub on the web (shell/NearbyWorkCard.tsx), with its import and the two flow edges between
// My Work and Share nearby (shell/flow.ts). My Work is the first screen, so none of it can load later. 1,010 bytes are
// left.
// Raised by 1 KB with the sync status in every header and the bell on Me (Carl, 2026-11-30,
// docs/decisions/2026-11-30-share-nearby-in-every-header.md), 292 bytes past it: the header's slot filled in App.tsx
// with the sync icon and the Share nearby button's plain stub, the title rule that counts them, and Me's bell and its
// route; the Work card's stub and its routes went. Every header is on the first screen, so none of it can load later.
// 732 bytes are left.
// Raised by 1 KB with the header's round buttons made one (Carl, 2026-11-30, the same decision), 526 bytes past it: the
// sync status, Share nearby, the bell and the ? one size and outline, their dots on the edge, the offline cloud grey;
// the Sheet's badge beside its title; Share nearby's own arrows the other way up, so the slash it shares with the offline
// cloud misses their heads; and the header's button hook on the web, which draws nothing. Every header is on the first
// screen. 498 bytes are left.
// Raised by 2 KB with one copy of the phone's network state, read again where Android sends no event (Carl, 2026-11-30,
// docs/performance-audit.md, a network rejoined behind another app), 1,068 bytes past it: src/sync/osNetwork.ts, its
// model and its hook, which replace expo-network's useNetworkState. A phone that left and rejoined Wi-Fi with LangQuest
// behind another app stayed Offline until the next change; the language's online state, which every screen reads,
// needs them on the first screen. 980 bytes are left.
// Raised by 14 KB with key word fields (Caleb Koster, 2026-11-30, docs/decisions/2026-11-30-key-word-fields.md), 12,832
// bytes past it: the fold that every phone and browser runs must know the new events (packages/core/src/keyTermFields.ts
// with their commands, checks and reducer cases, about 9.6 KB), and their English words are in the catalog that every
// visit carries (about 3.2 KB). The Key word fields screen and a word's fields load when they open
// (src/keyTerms/FieldParts.tsx through lazyFields.tsx). 1,504 bytes are left.
// Raised by 12 KB with shared key words and their links (Caleb Koster, 2026-11-30,
// docs/decisions/2026-11-30-shared-key-words.md), 10,226 bytes past it: the fold that every phone and browser runs
// must know the six new events (packages/core/src/sharedKeyTerms.ts with their commands, checks and reducer cases,
// about 8 KB), and their English words are in the catalog that every visit carries (about 3.9 KB). The screens load
// when they open (src/keyTerms/SharedParts.tsx through lazyShared.tsx). 2,062 bytes are left.
// Raised by 2 KB with help mode's play button and its list of each screen's tutorial videos (Caleb Koster, 2026-11-30,
// LAN-244, the same decision as TOTAL_BUDGET_BYTES above), 1,277 bytes past it in production: help mode is on every
// first screen. 648 bytes are left.
// Raised by 1 KB with study files' refusals kept across restarts (Carl, 2026-12-01,
// docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md), 333 bytes past it:
// src/study/studyFiles.ts is shared with the web, which keeps no study files, and reading and writing the kept list
// is its own state. What only nearby uses went to nearbyStudyFiles.native.ts. 691 bytes are left.
// Raised by 1 KB with More settings folded into Me (Carl, 2026-12-01, decision 71 amended 2026-12-01), 307 bytes past
// it in production with the raise above (990 bytes more in the development export): Me, in the first visit's account.tsx, now draws the
// account card with the role, organization and helper lines, and the running build that Sync and offline's details
// had (that screen loads when opened, so it shrank outside the first visit). 717 bytes are left.
// Raised by 3 KB with a book's download that says how it goes and how it ended (Carl, 2026-12-01,
// docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md), 2,688 bytes past it: the book's bar
// and its hook choose the button by where the files would come from, and the line's reasons are in the group's words,
// which the web shares. The sheet, its store, its words and the watching are a phone's only (`.native` files and the
// nearby catalog), which took it from 14 KB over to this. With the raise above, 418 bytes are left.
// Raised by 1 KB with a passage's line saying why it waits, as its book's does, and the book's progress bar opening the
// download sheet again (Carl, 2026-12-01, the same decision), 635 bytes past it: `offlineLook`, which the web shares,
// chooses the words. 389 bytes are left.
// Raised by 1 KB with an address the email service refuses for good (LAN-353, 2026-12-02), under 512 bytes past it with
// main at 1799edea: three English lines that say the address cannot get email (Forgot password, the invite, the blue
// check code), in the catalog every visit carries, and Forgot password's case for them. The new words were already cut
// short once; a first visit must carry English, and the Forgot password screen is a first screen.
// Raised by 1 KB with a book's download buttons on a card titled "Offline storage" and its header saying when the
// passages coming are only the person's own (Carl, 2026-12-02, docs/decisions/2026-11-20-a-book-has-its-own-download-button.md
// amended 2026-12-02), under 1 KB past it: the card in the book's bar, which the web shares, and three lines in the
// first visit's English catalog.
// Raised by 3 KB with Ask for review on every version (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-ask-for-review-on-any-version.md), about 2 KB past it in production with main at 1e46bbf2:
// core's versionChecks and the request that names a version (core loads with every visit), and the two English
// lines of the Versions page's button in the catalog every visit carries.
// Raised by 1 KB with a tap on the down arrow scrolling the page (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-down-arrow-on-long-pages.md, amended), 749 bytes past it in production with main at
// 95ef84c3 merged: the arrow's button with its help line in every Screen, and its two English lines in the catalog
// every visit carries. 275 bytes are left.
// Raised by 7 KB with notes on verses and the importer of Aquifer Open Study Notes (Caleb Koster, 2026-12-02,
// docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md), 6,311 bytes past it in production with main at
// 7c3dff45: core's helpDocs (the set's and book's shapes, their validation and
// placing a row on a passage; core loads with every visit), the guide sets' and helps' lines for a set of notes, which
// Get ready's first screens share, and the importer's and the notes' English lines in the catalog every visit carries.
// The notes sheet itself is in the reference chunk. 857 bytes are left.
// Raised by 14 KB with key marks (Caleb Koster, 2026-12-02, docs/decisions/2026-12-02-key-word-change-flags.md),
// 12,359 bytes past it in production with main at 56e673a1: core's two events and the marks they make (core loads with
// every visit), the amber key and its count in the Map, My Work and Key Words, the passage's amber rows and the hook
// that reads the marks once for every list, and 31 English lines in the catalog every visit carries. The sheets the
// rows open load when first opened (lazySheets.tsx), which took it from 15 KB over to this. 953 bytes were left; with
// main at 95ef84c3 merged (reference audio that never waits for ever) and the Key Words pill that wraps, it was 18 bytes
// over, so 14 KB in all. With main at 00cf4ba5 merged (the down arrow's touch square and notes on verses, raised
// above), 1,431 bytes are left.
// Raised by 1 KB with unfoldingWord's Translation Questions (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-unfoldingword-notes-come-from-aquifer.md, amended that day), 760 bytes past it in production
// with main at 2e43f07e (unfoldingWord's notes, merged that day, took the rest): a set of questions' row, count and
// language sheet in Get ready's first screens, and their 13 English lines in the catalog every visit carries. 264 bytes
// are left.
// Raised by 3 KB with an update's restart reopening the page and New language kept on the phone (Caleb Koster,
// 2026-12-03, docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md): the web update line's reload
// writing waiting drafts and keeping the open screens first (shell/reopen.ts, drafts/flushDrafts.ts), the routing
// effect that asks for the kept page once, and the navigator's whole-stack reset. Reading the kept page back
// (shell/reopenTake.ts) loads only when the app starts; New language's own keeping is in the org screens' chunk.
// 2,317 bytes past main at 5d8081cf in production; 1,019 bytes are left.
// Raised by 1 KB with LangQuest keeping the files its FIA guides name (Carl Sauder, 2026-12-03,
// docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md), 67 bytes past it in production with main
// at 57ed4822 merged (603 bytes in all): a guide file waiting for LangQuest's copy before FIA's address stands in, and
// a key word's recording read from the blob store (study/useStudyFileUri.ts, keyTerms/useKeyWordAudio.ts), the study
// files leaving out an address whose file the guide names by hash (study/studyFiles.ts, which the Map's download
// buttons read), and the stored formats in a module of their own (storage/storedFormat.ts), so studyFiles.ts needs no
// crypto. Moving kept files under their hashes is in a file only a phone loads (guideFilesAhead.native.ts). 957 bytes
// are left.
// Raised by 4 KB with an admin removing an organization and restoring it (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-an-admin-removes-an-organization.md), about 3 KB past it in the development export: core's
// v1.OrgRemoved and its reading (core loads with every visit), Switch Organization's split of removed organizations
// and the list's new fields (Me's screen is in every visit), the room kept for a card's bin while it loads, and the 13
// English lines in the catalog every visit carries. The banner, the Removed list and the cards' bin load only when one
// shows (src/org/lazyRemoval.tsx); Manage's bin and its sheet are in the org screens' chunk.
// Raised by 2 KB with shared key words in any language (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-shared-words-in-any-language.md), a few hundred bytes past it in the development export:
// core's v1.OrgKeyTermLanguageNamed, its fold and sharedLanguageName (core loads with every visit), and the app's own
// language names split from languageLabel (admin/adminModel.ts, appLanguageName). The language search, the typed
// language's code and the names kept for the organization load with Key Words in two columns (keyTerms/lazyShared.tsx).
// Raised by 2 KB with a ready language's Reference material listing Bible Brain's Bibles as New language does
// (Caleb Koster, 2026-12-03, decision 146 amended), about 1 KB past it: Get ready is in every visit, and its list now
// asks Bible Brain for the team's languages and publishes one turned on (reference/helpItemsModel.ts, screens/getReady.tsx).
// Raised by 1 KB with "Who is listening?" said aloud (Caleb Koster, 2026-12-03, LAN-374), 820 bytes past it in
// production with main at e97588aa: the review screen and the passage's review page load with a first visit, and so do
// the clip's naming (reviewing/capture.ts) and its 5 English lines. 975 bytes are left.
// Raised by 3 KB with saying a shared key word aloud (Caleb Koster, 2026-12-03, LAN-373,
// docs/decisions/2026-12-03-shared-key-words-are-recorded.md), about 2 KB past it in the development export: core's
// fold of the new event, its check at the door and the organization's file verdicts (org.ts, sharedKeyTerms.ts,
// validate.ts), and the hook that sends a recording made here (keyTerms/useSharedRecordingUploads.ts). The sending
// itself loads only when there is a recording to send (keyTerms/sendSharedRecordings.ts), and the screens are in the
// shared key words chunk.
// Main's 3 KB and this branch's 3 KB, added when both merged.
// Raised by 1 KB with the bell's number going away once the Inbox is seen (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-the-bell-counts-what-is-new-since-the-inbox-was-seen.md), 401 bytes past it in production:
// the Inbox's seen ids and the badge read from them (shell/useInbox.ts, shell/badgeModel.ts; the shell is in every
// visit), and the join requests read as ids in place of a count (invites/useInviteRequests.ts). 623 bytes are left.
// Raised by 6 KB with a reviewer's note saying what it is on (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md), 5,000 bytes past it in production with main at ff1f3879: the
// note sheet's chips for the part that played, its verses, the key words, the study's steps, the helps and the whole
// passage, and the choosing between them (reviewing/noteOnModel.ts, notesOn.tsx), in the review every visit can open;
// the verse and the study step in what a note says it is on (reviewing/capture.ts); the translator's Open on each
// note and the workspace choosing the noted part (passage/checkNotes.tsx, screens/translate.tsx), in the passage's
// screens; and 5 English lines in the catalog every visit carries. 1,144 bytes are left.
// Raised by 8 KB more when Caleb asked for a hold on anything on Listen (2026-12-03, the same decision), 6,926 bytes
// past it in production with main at 47e6fcac: the hold and its fill on kit's Row and on the parts (ui/useHold.ts,
// ui/hold.tsx, passage/versionParts.tsx), the first-time line and its finger, the count of notes on each row, the
// review's handlers for each thing held and the grouping that Feedback and the counts read (reviewing/feedbackModel.ts),
// and, against main, 33 English lines added and 11 taken out in the catalog every visit carries (the 5 above among
// them). The rows, the sheets' tops and Feedback itself load when a review shows them (reviewing/lazyListen.tsx).
// 1,266 bytes are left.
// Main's 4 KB and this branch's 14 KB, added when both merged: 168 bytes left in production with main at f35e4aa4.
// Raised by 2 KB with an admin removing a language and restoring it (Caleb Koster, 2026-12-03,
// docs/decisions/2026-12-03-an-admin-removes-a-language.md), about 1 KB past it in production: core's
// v1.LanguageRemoved and its reading (core loads with every visit), the phone's choice of which language opens, Manage's
// and Map's lists without removed languages, and the 5 English lines in the catalog every visit carries. The banner and
// Manage's Removed load only when a language is removed (src/org/lazyRemoval.tsx); the bin and its sheet are in the org
// screens' chunk.
// Main's 1 KB and this branch's 2 KB, added when both merged.
// Main's 2 KB (removing a language) and this branch's 14 KB, added when both merged again, and 1 KB more: the two
// together were 349 bytes past that in production with main at 4ffd1546, the 168 bytes this branch had left being
// less than what the merge added. 675 bytes are left.
// Raised by 1 KB with More Bibles listing every team language and each Bible saying what it holds (Caleb Koster,
// 2026-12-04, LAN-381, decision 84 amended), a few bytes past it in production: the Bible lists' line by testament now in
// the shared sources model (sources/model.ts) that Get ready reads in every visit, and the line for a Bible with nothing
// for the passage in the catalog every visit carries; Get ready's 7 old media lines went out of the catalog.
// Raised by 18 KB with an audit of what field diagnostics record (Carl Sauder, 2026-12-04,
// docs/decisions/2026-12-04-diag-reports-judge-what-people-wait-on.md), 17,374 bytes past it in production with main at
// fb1d0502: what every visit needs to say what went wrong, so none of it can wait for a screen. The reporter's handlers
// for promises nobody caught, an error's code and class (diagnostics/report.ts, errorCode.ts), the tallies closed on a
// timer and when the page is hidden (diagnostics/diagnostics.ts); the sync client's records of failed fills and
// checkpoints, snapshots cut short or moved, opens across sessions and the time calls were out (packages/sync:
// syncClient.ts, requestLimit.ts, diagnostics.ts); a player's cause and the plays and waits each player counts
// (audio/playerErrorModel.ts, audioTally.ts, the clip and recording players); a download's time limit by its size
// (server/sessionSafeFetch.ts) and a token that says a sign-in was not renewed (server/accessToken.ts); and the drafts'
// and recorder's expected failures. 1,058 bytes are left.
// Main's 1 KB and this branch's 18 KB, added when both merged.
// Raised by 1 KB with a language that failed to open opened again (Carl, 2026-12-04, decision 92 amended), 273
// bytes past it: `keepOpening` and its wait, opening without sharing nearby when that fails, and the one transaction
// helper every write to the file ledger's database goes through, all in what opens a language on every visit.
// Main's 1 KB (opening a language again) and this branch's 18 KB, added when both merged again.
// Raised by 12 KB with dictionaries as reference material (Caleb Koster, 2026-12-07,
// docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md), about 11 KB past it in production: core's
// three dictionary formats, their checks and their reading (core loads with every visit, and a phone checks each
// document it keeps), the dictionary's card on What helps here and its kind in the reference models Get ready reads,
// what a dictionary shows (reference/dictionaryModel.ts, in the chunk every screen shares), and 26 English lines in the
// catalog every visit carries. The article's sheet and a key word's Look it up load when they show
// (helps/lazyDictionary.tsx).
// Main's 12 KB (dictionaries) and this branch's 18 KB, added when both merged.
// Raised by 4 KB with Bibles from the Digital Bible Library with an organization's own key (Caleb Koster, 2026-12-04,
// docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md), 2 KB past it in the development
// export: the sheet's 47 English lines in the catalog every visit carries. The row and the sheet themselves are in the
// config chunk, which loads with Reference material.
// Main's 12 KB and this branch's 4 KB, added when both merged.
// Main's 4 KB (Bibles from the Digital Bible Library) and this branch's 18 KB, added when both merged.
// Raised by 2 KB with a Dictionary pill and a Dictionary switch on each step (Caleb Koster, 2026-12-07,
// docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md amended), about 2 KB past it in
// production: the recording screen's pill and the check's Dictionary section with the hook that finds the team's
// dictionaries (helps/useDictionaries.ts), the switch on each step's page and its short name, core's one more thing a
// step shows, and 4 English lines in the catalog every visit carries. The pane itself loads when the pill or the section
// shows (helps/lazyDictionary.tsx).
// Main's 4 KB (DBL) and this branch's 2 KB, added when both merged.
// Main's 2 KB (the Dictionary pill) and this branch's 18 KB, added when both merged.
// Raised by 15 KB with key words that mean the same thing as one row, in three or more columns (Caleb Koster,
// 2026-12-07, docs/decisions/2026-12-07-key-words-in-rows.md), 14 KB past it in production: core's four
// row events, their checks, their folding and the rows' reading (core loads with every visit, and a phone folds
// every row it keeps), and the column and row lines in the catalog every visit carries. The Key Words page, a
// word's page with its rows, the recorder sheet's table and Add a key word's rows load when they show
// (keyTerms/lazyShared.tsx, keyTerms/lazySheets.tsx).
// Main's 2 KB (the Dictionary pill) and this branch's 15 KB, added when both merged.
// Main's 15 KB (key words in rows) and this branch's 18 KB, added when both merged.
// 2026-12-07 (Caleb Koster): +1 KB for the languoid link (decision 2026-12-07-imported-material-links-to-its-languoid):
// reference/languages.ts `docCodes` and `docInLanguages`, which the first visit's language checks use.
// Main's 1 KB (the languoid link) and this branch's 18 KB, added when both merged.
// 2026-12-07 (Caleb Koster): +4 KB for a dictionary in several languages: the tick-box sheet rides with Get ready's
// language sheet (reference/GuideLanguageSheet.tsx), and its 6 English lines with the catalog every visit carries.
// Raised by 9 KB with back translation in stages (Caleb Koster, 2026-12-04,
// docs/decisions/2026-12-04-back-translation-in-stages.md), about 7 KB past it in development: core's step made from
// another step's content and feedback that names the back translation to fix (passage.ts, commands.ts, validate.ts;
// core loads with every visit), the review's "Goes to" link and its sheet and the second clip of what a back
// translation was made from (screens/review.tsx, reviewing/parts.tsx, in the review every visit can open), and 20
// English lines in the catalog every visit carries.
// Main's and this branch's raises, added when both merged.
// Raised by 2 KB more with Caleb Koster's notes of 2026-12-07 on that change: a step that makes something is named
// for the work by its two languages ("Record Swahili to English back translation", checks/stepNames.ts, which the
// passage path loads with every visit), and longer English lines for those names and for "What to check".
// Main's 22 KB (the Dictionary pill, key words in rows, the languoid link, dictionaries in several languages) and
// this branch's 11 KB (steps that make something), added when both merged, and 1 KB more: the merged first visit came
// out 1 KB past the sum in production.
// Main's 4 KB (a dictionary in several languages) and this branch's 18 KB, added when both merged.
// Raised by 5 KB with Languages I know (Caleb Koster, 2026-12-04,
// docs/decisions/2026-12-04-each-person-sees-their-languages-first.md), about 4 KB past it in the development export:
// Me's row and the list kept on the phone and sent to the person's stream (account/KnownLanguages.tsx,
// knownLanguagesKept.ts, useKnownLanguages.ts), the sort that puts the reader's helps and Bibles first and the Other
// languages row in the review every visit can open (reference/knownModel.ts, OtherLanguagesRow.tsx), and 5 English
// lines in the catalog every visit carries. The sheet that chooses the languages loads when opened
// (account/KnownSheet.tsx).
// 1 KB more with the merge: the merged first visit was a few hundred bytes past the sum (the sort's language reading
// now goes through main's languoid codes).
// Main's 287 KB and this branch's 6 KB, added when both merged.
// Main's 6 KB (Languages I know) and this branch's 12 KB (steps that make something), added when both merged.
// Main's 6 KB (Languages I know) and this branch's 18 KB, added when both merged.
// 2026-12-08 (Caleb Koster): +1 KB with reading every shared library item a page at a time: allSharedItems in
// server/library.ts, which the library's first read loads (library/useLibrary.ts).
// Main's 1 KB (shared library items a page at a time) and this branch's 18 KB, added when both merged.
// Main's 19 KB (a dictionary in several languages, Languages I know, shared library items a page at a time) and this
// branch's 12 KB (steps that make something), added when both merged.
// Raised by 2 KB with a guide set in several languages, each person reading theirs (Caleb Koster, 2026-12-08, decision 84
// amended), 1 KB past it in production: the guide's language mark on each step (study/guide.tsx) and the matcher's
// order of languages (study/guideMatch.ts), which every visit that opens a passage carries.
// Main's 2 KB (a guide set in several languages) and this branch's 12 KB (steps that make something), added when both
// merged.
// Raised by 2 KB with supabase-js 2.120.0 (Dependabot's app group, Carl Sauder, 2026-12-08), 642 bytes past it in
// production: 1,569 bytes in the entry chunk, nearly all of it the new global.clientInfo that every client's settings
// pass through (appendClientInfo, its checks and their messages), which the app does not use and cannot leave out.
// lucide-react-native 1.87.0's redrawn icons change the files the app imports by 29 bytes; the QR code is Android only.
// 2026-12-08 (Caleb Koster): +9 KB with the video dictionary and the admin's choice whether phones download videos
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md), about 8 KB past it in the development
// export: the videos row, the free room and its bar in a book's download sheet (sync/offline.tsx, useRoom.ts,
// study/keptVideosModel.ts), this phone's choice (study/videoChoice.ts, useVideoChoice.ts), the new event in the fold
// every visit runs, and 21 English lines in the catalog every visit carries. The player (study/lazyVideoPlayer.tsx) and
// finding a book's videos (study/videosAhead.tsx) load when they are needed.
// Main's 328 KB and this branch's 10 KB (9 KB, and 1 KB more with an earlier merge), added when both merged.
// Raised by 4 KB with a step's language linked to the language list (Caleb Koster, 2026-12-08,
// docs/decisions/2026-12-08-a-steps-language-links-to-the-language-list.md): about 3 KB past it in the development
// export. The rule for when two steps are in one language and the new step's linked language
// (checks/stepLanguageModel.ts), and the read of each team language's languoid (org/useLanguoids.ts), which the
// language's Checks list carries; the Language sheet's sections and Link it (checks/IntoSheet.tsx).
// Main's 338 KB and this branch's 4 KB (a step's language linked to the language list), added when both merged.
// Raised by 1 KB with an outline section's download mark in a book's flow (Carl Sauder, 2026-12-09,
// docs/decisions/2026-12-01-a-books-download-says-how-it-goes-and-how-it-ended.md amended), 340 bytes past it in
// production: 1,295 bytes in the main chunk, where the Map and its download parts are (sync/offline.tsx): the flow the
// book's card and the section's mark now share (useGroupDownload), the mark's tap order (sync/offlineModel.ts
// sectionTapOf), and each section's teammate offer and the outline's save bar, plain stubs on the web (screens/map.tsx).
// Raised by 2 KB with New language's six steps drawn before its library reads start (Carl Sauder, 2026-12-09), 480
// bytes past it in the development export, where main had 1,452 bytes left: 1,932 bytes in the library code a first
// visit already loads, so none of it can load later. One read of a kind's shared list for every hook asking at once
// (library/sharedLists.ts), one read of a document at a time from disk and from the server (library/docStore.ts), and
// the reads holding back under LibraryWaitContext (library/libraryWaitContext.ts). New language is in the org chunk.
// Raised by 1 KB with videos off until an admin turns them on, and the Videos on phones row for FIA's guides
// (Caleb Koster, 2026-12-09, docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md, amended):
// under 1 KB past it. `videoDownloadsOf` in the core every visit carries, and the reference page's check for an FIA guide set.
// Raised by 3 KB with asking LangQuest to add a language the language list lacks from every search of it (Caleb
// Koster, 2026-12-08 and 2026-12-09, docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md):
// the English lines in the catalog every visit carries, the search's "Not found? Ask to add" row and Pending marks
// (org/languoidPicker.tsx), the two server calls (server/languages.ts) and the relinking hook (org/useLanguoidStates.ts).
// The request's form loads when first opened (org/lazyLanguoidAsk.tsx).
// Raised by 4 KB with names from the language list (Caleb Koster, 2026-12-09,
// docs/decisions/2026-12-09-a-language-without-a-name-takes-the-language-lists.md): 3 KB past it in production.
// languageLabel, which every screen calls, asks the list's names kept on the phone (reference/listNamesModel.ts),
// and every screen's host draws again when they come (reference/useListNames.ts); the read itself loads when a name
// is first missing.
// Raised by 2 KB on release/ios with the copy of main's changes: main's own raises (the Expo SDK's 1 KB is not here)
// and the copied code came out 1 KB past the sum in this branch's export.
// Raised by 1 KB on release/ios with the copy of PR 1055 (a passage's guide looks first, and the library's reads wait
// less on a slow connection): the copied code in the library and study hooks, which a first visit already loads, came
// out 1 KB past the budget in this branch's export.
// Raised by 3 KB with headings that stay in view and a part for each language on New language's Reference material
// (Caleb Koster, 2026-12-10, decision 146 amended 2026-12-10): 2 KB past it in production. The kit's Disclosure,
// which every screen draws, and Screen carry the sticky heading (ui/useStickyHead.ts, ui/useStickyScroll.ts).
// Raised by 3 KB on release/ios with the copy of PR 1064 (a word the team adds comes first, and a word only said
// plays from its row; Caleb, 2026-12-11): the copied code in the Key Words screen (screens/config.tsx) and the chip
// came out 2 KB past the budget in this branch's export.
const FIRST_VISIT_BUDGET_BYTES = 3.94 * 1024 * 1024 + 362 * 1024;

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
const entryScripts = [...fs.readFileSync(path.join(dist, 'index.html'), 'utf8').matchAll(/<script[^>]*\ssrc="([^"]+\.js)"/g)].map((m) => m[1]);
if (entryScripts.length === 0) throw new Error('dist/index.html loads no script: the first-visit budget has nothing to measure');
const entryBytes = entryScripts.reduce((n, src) => n + fs.statSync(path.join(dist, src)).size, 0);
const mb = (n) => (n / 1048576).toFixed(2);
// NO_WEB_BUDGET=1 leaves the budget to another build: the guardrails ui-web shards build the development export
// with it, since web-smoke's production export, the bigger one, holds the budget, so a bundle over it fails one job
// and not five. Every other build, here and in CI, holds it.
const budgeted = process.env.NO_WEB_BUDGET !== '1';
for (const [what, bytes, budget] of [['a first visit', entryBytes, FIRST_VISIT_BUDGET_BYTES], ['all chunks', scriptBytes, TOTAL_BUDGET_BYTES]]) {
  if (budgeted && bytes > budget) {
    console.error(`x the web app's JavaScript for ${what} is ${mb(bytes)} MB, over its ${mb(budget)} MB budget by ${((bytes - budget) / 1024).toFixed(0)} KB (scripts/export-web.mjs). Trim it, load the screen that grew when it is opened (src/shell/lazyScreens.tsx), or raise the budget in the same change and say why.`);
    process.exit(1);
  }
}

fs.writeFileSync(path.join(dist, '_headers'), headersFor({ supabaseUrl }));
console.log(`web build ${build} for ${env} in apps/mobile/dist: ${mb(entryBytes)} MB of JavaScript on a first visit, ${mb(scriptBytes)} MB in all (${moved} source maps kept in dist-sourcemaps/, not served)`);
