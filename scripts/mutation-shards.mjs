// The nightly mutation run over packages/core and packages/sync, in shards
// (decisions.md 167, and 2026-12-15-mutation-runs-over-sync-and-says-its-score).
// One Stryker run over a whole package takes hours on a CI runner, past any
// nightly job's limit, so it never finished and never kept its incremental
// file. Each shard mutates a share of one package's files, dealt by what they
// cost so the shards end about together, with its own incremental file; `merge`
// puts their reports back together, scores each package, holds each to its
// floor, and says how each moved since the last night it has.
//
//   run <target> <i> <n>              Stryker over shard i (1-based) of n of a target (core, sync)
//   merge <dir> <out> [--prior <f>]   every mutation.json under dir, as one report per target in
//                                     out/<target>, with out/scores.json and out/detail.txt; the
//                                     change is against the scores in f, the last night's
//
// `npm run test:mutation` (core) and `npm run test:mutation:sync` still run a whole package at once, on a laptop.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** A GitHub runner has four cores: seven workers left Stryker's own timeouts killing mutants (2026-10-23). */
const CONCURRENCY = 4;

/**
 * What a file costs Stryker, in seconds on a laptop with four workers: its
 * mutants times the tests each one runs, so not its size. No shard can be
 * shorter than its longest file. A file not listed counts as DEFAULT_SECONDS;
 * when one shard stands out in the job's timings, measure again and list its
 * slow file here.
 */
export const SLOW_SECONDS = {
  // 2026-10-26. passage.ts and validate.ts each take about ten minutes alone, so four shards end as soon as eight would.
  'packages/core/src/passage.ts': 629,
  'packages/core/src/validate.ts': 579,
  'packages/core/src/reducer.ts': 173,
  'packages/core/src/passageLines.ts': 84,
  'packages/core/src/commands.ts': 47,
  'packages/core/src/portfolio.ts': 36,
  'packages/core/src/indexes.ts': 33,
  'packages/core/src/changes.ts': 32,
  'packages/core/src/blobs.ts': 30,
  'packages/core/src/coverage.ts': 28,
  'packages/core/src/references.ts': 26,
  'packages/core/src/reports.ts': 21,
  // 2026-12-15, from a whole run on a laptop (2 h 32 min, seven workers). syncClient.ts alone is about
  // 70 minutes on a runner, so eight shards end as soon as more would. Files under 90 s are not listed.
  'packages/sync/src/syncClient.ts': 2060,
  'packages/sync/src/nearbySession.ts': 1320,
  'packages/sync/src/nearbyRoom.ts': 990,
  'packages/sync/src/languageSession.ts': 900,
  'packages/sync/src/nearbyFiles.ts': 700,
  'packages/sync/src/nearbyPack.ts': 600,
  'packages/sync/src/nearbyClient.ts': 570,
  'packages/sync/src/nearbyWire.ts': 510,
  'packages/sync/src/memoryStore.ts': 440,
  'packages/sync/src/nearbyCopyDocs.ts': 440,
  'packages/sync/src/nearbyCopy.ts': 410,
  'packages/sync/src/nearbyFilesStep.ts': 370,
  'packages/sync/src/sqliteStore.ts': 370,
  'packages/sync/src/transferWorker.ts': 320,
  'packages/sync/src/keptLines.ts': 310,
  'packages/sync/src/nearbyArrange.ts': 310,
  'packages/sync/src/orgExport.ts': 300,
  'packages/sync/src/keptLanguage.ts': 290,
  'packages/sync/src/nearbyDeliver.ts': 290,
  'packages/sync/src/diagnostics.ts': 270,
  'packages/sync/src/nearbyUpkeep.ts': 260,
  'packages/sync/src/nearbyKeep.ts': 250,
  'packages/sync/src/keptFill.ts': 240,
  'packages/sync/src/nearbyCopyStep.ts': 240,
  'packages/sync/src/syncRecords.ts': 240,
  'packages/sync/src/nearbySender.ts': 210,
  'packages/sync/src/requestLimit.ts': 200,
  'packages/sync/src/checkpoints.ts': 160,
  'packages/sync/src/nearbyOpening.ts': 140,
  'packages/sync/src/snapshotWorker.ts': 140,
  'packages/sync/src/nearbyDiag.ts': 130,
  'packages/sync/src/nearbyIntake.ts': 130,
  'packages/sync/src/blobReconciler.ts': 120,
  'packages/sync/src/syncScheduler.ts': 110,
  'packages/sync/src/waitingWork.ts': 110,
  'packages/sync/src/languageFiles.ts': 100,
  'packages/sync/src/nearbyCopyPaging.ts': 100,
  'packages/sync/src/stateSplit.ts': 100,
  'packages/sync/src/durableOutbox.ts': 90,
  'packages/sync/src/handOver.ts': 90,
  'packages/sync/src/nearbyPartners.ts': 90
};

/** About what an unlisted file costs. */
export const DEFAULT_SECONDS = 10;

/**
 * Each package the nightly mutates: its Stryker config (whose thresholds.break
 * is its floor), its source, what in the source is not mutated, and how many
 * shards it runs in.
 */
export const TARGETS = {
  core: { config: 'stryker.config.json', source: 'packages/core/src', skip: [], shards: 4 },
  sync: { config: 'stryker.sync.config.json', source: 'packages/sync/src', skip: ['packages/sync/src/testing/'], shards: 8 }
};

const targetOf = (name) => {
  const t = Object.hasOwn(TARGETS, name) ? TARGETS[name] : null;
  if (!t) throw new Error(`no mutation target ${name}: one of ${Object.keys(TARGETS).join(', ')}`);
  return t;
};

/** A target's source files, relative to the repository root, as Stryker mutates them (no .d.ts, nothing skipped). */
export function targetFiles(name, root = ROOT) {
  const { source, skip } = targetOf(name);
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(path.join(root, dir)).sort()) {
      const rel = `${dir}/${entry}`;
      if (skip.some((s) => `${rel}/`.startsWith(s))) continue;
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) out.push(rel);
    }
  };
  walk(source);
  return out;
}

/** Core's source files, as Stryker mutates them. */
export const coreFiles = (root = ROOT) => targetFiles('core', root);

/**
 * The files of shard `index` (1-based) of `count`: each file goes to the
 * lightest shard so far, the slowest first, so the shards end about
 * together. Ties go by path, so every runner deals the same shards.
 */
export function shardOf(files, index, count) {
  const weight = (f) => SLOW_SECONDS[f] ?? DEFAULT_SECONDS;
  const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));
  const order = [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0));
  for (const f of order) {
    const lightest = shards.reduce((min, s) => (s.seconds < min.seconds ? s : min));
    lightest.seconds += weight(f);
    lightest.files.push(f);
  }
  return shards[index - 1].files.sort();
}

/**
 * A target's Stryker config narrowed to one shard: its files, its incremental file, its reports.
 * Without its `break`: the floor is a score over the whole package, which `merge` checks, and one
 * shard alone (passage.ts, say) may sit under it while the package as a whole does not.
 */
export function shardConfig(base, files, target, index) {
  const dir = `reports/mutation/${target}-shard-${index}`;
  return {
    ...base,
    thresholds: { ...base.thresholds, break: null },
    mutate: files,
    concurrency: CONCURRENCY,
    incrementalFile: `.stryker-tmp/incremental-${target}-${index}.json`,
    jsonReporter: { fileName: `${dir}/mutation.json` },
    htmlReporter: { fileName: `${dir}/index.html` },
    reporters: (base.reporters ?? []).map((r) => (r === 'progress' ? 'progress-append-only' : r))
  };
}

/** Several shards' reports (mutation-testing-report-schema) as one: their files and test files together. */
export function mergeReports(reports) {
  if (!reports.length) throw new Error('no shard left a report');
  const [first] = reports;
  return {
    ...first,
    files: Object.assign({}, ...reports.map((r) => r.files)),
    testFiles: Object.assign({}, ...reports.map((r) => r.testFiles ?? {}))
  };
}

/** One report split by the target each file belongs to; a target with no file is left out. */
export function byTarget(report) {
  const out = {};
  for (const [name, { source }] of Object.entries(TARGETS)) {
    const files = Object.fromEntries(Object.entries(report.files).filter(([f]) => f.startsWith(`${source}/`)));
    if (Object.keys(files).length) out[name] = { ...report, files };
  }
  return out;
}

const COUNTED = ['Killed', 'Timeout', 'Survived', 'NoCoverage'];
const scoreOf = (detected, valid) => (valid ? Math.round((detected / valid) * 1000) / 10 : 0);

/** Stryker's score: killed and timed out, of every mutant a test could have noticed or did not reach. */
export function mutationScore(report) {
  const count = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 };
  for (const file of Object.values(report.files)) {
    for (const m of file.mutants) if (COUNTED.includes(m.status)) count[m.status] += 1;
  }
  const detected = count.Killed + count.Timeout;
  return { ...count, score: scoreOf(detected, detected + count.Survived + count.NoCoverage) };
}

/** Each file's score and how many mutants it is over, by path; a file with none to count is left out. */
export function fileScores(report) {
  const out = {};
  for (const [f, file] of Object.entries(report.files)) {
    let detected = 0;
    let valid = 0;
    for (const m of file.mutants) {
      if (!COUNTED.includes(m.status)) continue;
      valid += 1;
      if (m.status === 'Killed' || m.status === 'Timeout') detected += 1;
    }
    if (valid) out[f] = { score: scoreOf(detected, valid), mutants: valid };
  }
  return out;
}

/**
 * Why a target's score fails the night, or null when it passes. A run that detected no mutant
 * did not test anything: from 2026-11-11 to 2026-12-08 a stale workaround left every mutant
 * running no test, and the nightly scored 0% and passed (decisions.md 167, amended
 * 2026-12-04). Under `floor` (the target's thresholds.break), its tests notice fewer of its
 * changes than they did when the floor was set.
 */
export function mutationVerdict(s, floor) {
  if (s.Killed + s.Timeout === 0) {
    return 'no mutant was killed: the tests never ran against the mutants (a runner or config fault, not weak tests)';
  }
  if (typeof floor === 'number' && s.score < floor) {
    return `the score ${s.score}% is under the floor of ${floor}% (thresholds.break)`;
  }
  return null;
}

/** A file this many points under the night before is named. */
export const FELL_POINTS = 5;
/** Files with fewer mutants than this move too much on one mutant to be named. */
export const FEW_MUTANTS = 20;
/** At most this many files are named in each list. */
const NAMED = 5;

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
const round1 = (n) => Math.round(n * 10) / 10;
const capital = (s) => s[0].toUpperCase() + s.slice(1);

function named(list) {
  const shown = list.slice(0, NAMED).join(', ');
  return list.length > NAMED ? `${shown} and ${list.length - NAMED} more` : shown;
}

/**
 * The night in one paragraph, for the ops dashboard's line and the job's summary: each
 * target's score, its change since the prior night it has and its floor; then each file that
 * fell FELL_POINTS or more, and each new file under its target's floor. `now` and `prior` are
 * scores.json's shape ({ at, targets: { name: { score, files } } }); prior may be null.
 */
export function scoreDetail(now, prior, floors) {
  const parts = [];
  const fell = [];
  const weak = [];
  for (const [name, t] of Object.entries(now.targets)) {
    const before = prior?.targets?.[name];
    const since = before ? `${signed(round1(t.score - before.score))} since ${String(prior.at ?? '').slice(0, 10) || 'the last night'}; ` : '';
    const floor = typeof floors[name] === 'number' ? `floor ${floors[name]}%` : 'no floor';
    parts.push(`${capital(name)} ${t.score}% (${since}${floor}).`);
    const source = TARGETS[name]?.source ?? '';
    const short = (f) => f.slice(source.length + 1);
    for (const [f, s] of Object.entries(t.files)) {
      if (s.mutants < FEW_MUTANTS) continue;
      const was = before?.files?.[f];
      if (was && was.score - s.score >= FELL_POINTS) fell.push([was.score - s.score, `${short(f)} ${was.score}% → ${s.score}% (${name})`]);
      if (before && !was && typeof floors[name] === 'number' && s.score < floors[name]) weak.push([s.score, `${short(f)} ${s.score}% (${name})`]);
    }
  }
  if (fell.length) parts.push(`Fell ${FELL_POINTS} points or more: ${named(fell.sort((a, b) => b[0] - a[0]).map(([, w]) => w))}.`);
  if (weak.length) parts.push(`New and under the floor: ${named(weak.sort((a, b) => a[0] - b[0]).map(([, w]) => w))}.`);
  return parts.join(' ');
}

function reportsUnder(dir) {
  const found = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const p = path.join(d, entry);
      if (statSync(p).isDirectory()) walk(p);
      else if (entry === 'mutation.json') found.push(JSON.parse(readFileSync(p, 'utf8')));
    }
  };
  walk(dir);
  return found;
}

const floorOf = (name) => JSON.parse(readFileSync(path.join(ROOT, targetOf(name).config), 'utf8')).thresholds?.break;

function run(target, index, count) {
  const mine = shardOf(targetFiles(target), index, count);
  const base = JSON.parse(readFileSync(path.join(ROOT, targetOf(target).config), 'utf8'));
  const config = path.join('.stryker-tmp', `${target}-shard-${index}.config.json`);
  mkdirSync(path.join(ROOT, '.stryker-tmp'), { recursive: true });
  writeFileSync(path.join(ROOT, config), JSON.stringify(shardConfig(base, mine, target, index), null, 2));
  console.log(`${target} shard ${index} of ${count}: ${mine.length} files\n${mine.map((f) => `  ${f}`).join('\n')}`);
  const result = spawnSync('npx', ['stryker', 'run', config], { cwd: ROOT, stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

function merge(dir, out, priorFile) {
  const split = byTarget(mergeReports(reportsUnder(dir)));
  const prior = priorFile && existsSync(priorFile) ? JSON.parse(readFileSync(priorFile, 'utf8')) : null;
  const lines = [];
  const failures = [];
  const now = { at: new Date().toISOString(), sha: process.env.GITHUB_SHA ?? null, targets: {} };
  const kept = { ...now, targets: {} };
  const floors = {};
  for (const name of Object.keys(TARGETS)) {
    const report = split[name];
    if (!report) { failures.push(`${name}: no shard left a report`); continue; }
    mkdirSync(path.join(out, name), { recursive: true });
    writeFileSync(path.join(out, name, 'mutation.json'), JSON.stringify(report));
    const s = mutationScore(report);
    floors[name] = floorOf(name);
    lines.push(`Mutation score over ${TARGETS[name].source.replace(/\/src$/, '')}: ${s.score}% (${s.Killed} killed, ${s.Timeout} timed out, ${s.Survived} survived, ${s.NoCoverage} with no test reaching them; ${Object.keys(report.files).length} files)`);
    now.targets[name] = { score: s.score, files: fileScores(report) };
    const why = mutationVerdict(s, floors[name]);
    if (why) failures.push(`${name}: ${why}`);
    // A night that tested nothing is no measure to compare the next one with: keep the last that did.
    if (s.Killed + s.Timeout > 0) kept.targets[name] = now.targets[name];
    else if (prior?.targets?.[name]) kept.targets[name] = prior.targets[name];
  }
  const detail = Object.keys(now.targets).length ? scoreDetail(now, prior, floors) : '';
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'scores.json'), JSON.stringify(kept));
  writeFileSync(path.join(out, 'detail.txt'), `${detail}\n`);
  const said = [...lines, detail, ...failures.map((f) => `Failed: ${f}.`)].filter(Boolean).join('\n');
  console.log(said);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${said.replace(/\n/g, '\n\n')}\n`, { flag: 'a' });
  if (failures.length) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const prior = rest.includes('--prior') ? rest[rest.indexOf('--prior') + 1] : null;
  const [a, b, c] = rest.filter((x, i) => x !== '--prior' && rest[i - 1] !== '--prior');
  if (command === 'run' && Object.hasOwn(TARGETS, a ?? '') && Number(b) >= 1 && Number(c) >= Number(b)) run(a, Number(b), Number(c));
  else if (command === 'merge' && a && b) merge(a, b, prior);
  else {
    console.error('usage: node scripts/mutation-shards.mjs run <core|sync> <i> <n> | merge <dir> <out> [--prior <scores.json>]');
    process.exit(2);
  }
}
