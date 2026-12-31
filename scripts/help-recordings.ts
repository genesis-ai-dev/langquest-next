// The weekly recordings of help mode's new words (docs/localization.md "Help audio",
// docs/decisions/2026-12-31-help-words-are-recorded-each-week.md). .github/workflows/help-recordings.yml runs it.
//
// The app's words change with each merge, and a changed line has no recording: its play button goes away on a phone.
// For each app language this finds the lines that help can say (help-keys.ts) and that have no recording, says them
// with the tutorial videos' voice (e2e/tutorials/gemini-voice.mjs), checks each sound, puts the files in the app's
// store and then rewrites the language's list, which is what phones read. It works in batches, so a run that stops
// keeps what it paid for, and the next one takes the rest.
//
//   npx tsx scripts/help-recordings.ts              records, in the workflow only (its OIDC token opens the door)
//   npx tsx scripts/help-recordings.ts --dry-run    says how many lines each language misses, and changes nothing
//
// It holds the Gemini key and no production key: files, lists and the record for the ops dashboard go through the app
// Worker's door (apps/web/worker/helpRecordings.ts).
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { geminiDollars } from '../e2e/tutorials/gemini-usage.mjs';
import { oidcToken } from './gh.mjs';
import { catalogOf, helpLines, leaves, type Tree } from './help-audio';
import { canSay, helpKeys } from './help-keys';

const APP = process.env.HELP_RECORDINGS_URL ?? 'https://next.langquest.org';
const AUDIENCE = 'https://next.langquest.org/api/help-recordings';
/** Lines said, checked and put in the app together: a run that stops loses at most this many. */
const BATCH = 800;
/** The most lines in one run, about two new languages: a fault in the words cannot spend without end. */
export const MOST_LINES = 6000;
/** How often a line is said again when its sound is wrong. */
const TRIES = 3;
/** Lines whose words the dashboard keeps, for each language. */
const EXAMPLES = 25;

export interface Line { hash: string; text: string }
/** One language in one run, as the door takes it (apps/web/worker/helpRecordings.ts). */
export interface LanguageRecord {
  language: string;
  /** The lines help can say, those of them that had no recording, and what became of these: the rest wait. */
  lines: number; missing: number; made: number; failed: number;
  bytes: number;
  /** Some of the lines it recorded: the file's name and the words. */
  examples: [string, string][];
}
export interface RunRecord { startedAt: string; finishedAt: string | null; usd: number; problem: string | null; languages: LanguageRecord[] }

/** The lines help can say in a language, and the file name of every line of the language that is still current. */
export function linesOf(language: string, said: (key: string) => boolean, spoken: Tree, all: Tree = spoken): { lines: Line[]; current: Set<string> } {
  // The keys as one flat tree, because helpLines names a line by its first key.
  const flat: Tree = Object.fromEntries(leaves(spoken).filter(([key]) => said(key)).map(([key, text]) => [key.replace(/\./g, '/'), text]));
  return { lines: helpLines(language, flat).map(({ hash, text }) => ({ hash, text })), current: new Set(helpLines(language, all).map((l) => l.hash)) };
}

/** A WAV file's length in seconds and its loudest sample (0 to 32768); null when it is no 16-bit mono WAV. */
export function soundOf(wav: Buffer): { seconds: number; peak: number } | null {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16) return null;
  const rate = wav.readUInt32LE(24);
  // Gemini's files hold more pieces than the sound, so its size is read from its own piece, never from the file's.
  for (let at = 12; at + 8 <= wav.length; ) {
    const size = wav.readUInt32LE(at + 4), from = at + 8;
    if (wav.toString('ascii', at, at + 4) !== 'data') { at = from + size + (size % 2); continue; }
    const to = Math.min(from + size, wav.length) - 1;
    let peak = 0;
    for (let i = from; i < to; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    return { seconds: (to + 1 - from) / 2 / rate, peak };
  }
  return null;
}

/**
 * What is wrong with a line's sound: silence, a cut, or a voice that goes on long after the words. Gemini does each now
 * and then (one line of a few words ran for 651 seconds). Of 46,000 lines on 2026-12-30 a letter took 0.06 to 0.11
 * seconds in every language but Chinese (0.16), and no good line took 3.5 times that.
 */
export function soundFault(sound: { seconds: number; peak: number } | null, text: string): 'silent' | 'short' | 'long' | 'unreadable' | null {
  if (!sound) return 'unreadable';
  if (sound.peak < 1000) return 'silent';
  if (sound.seconds < 0.2) return 'short';
  const letter = /\p{Script=Han}/u.test(text) ? 0.16 : 0.08;
  return sound.seconds > 2.5 + 3.5 * letter * (text.length + 6) ? 'long' : null;
}

/** The world the recordings are made in; the tests give another. */
export interface Deps {
  /** The recordings a language has: the file names its list holds. */
  listed(language: string): Promise<string[]>;
  /** Says each line into a folder as <hash>.wav; a line it could not say has no file. */
  say(lines: Line[], folder: string): Promise<void>;
  /** Makes the phone's file of a WAV, and answers its bytes. */
  encode(wav: string): Promise<Buffer>;
  putFile(language: string, hash: string, bytes: Buffer): Promise<void>;
  putList(language: string, lines: string[]): Promise<void>;
  report(record: RunRecord): Promise<void>;
  usd(): number;
  log(line: string): void;
  now(): Date;
  folder: string;
}

const each = async <T>(list: readonly T[], atOnce: number, work: (item: T) => Promise<void>) => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, async () => { while (next < list.length) await work(list[next++]!); }));
};

/** Records what is missing in each language, and answers the run's record. */
export async function recordMissing(languages: { language: string; lines: Line[]; current: Set<string> }[], deps: Deps, most = MOST_LINES): Promise<RunRecord> {
  const run: RunRecord = { startedAt: deps.now().toISOString(), finishedAt: null, usd: 0, problem: null, languages: [] };
  const lists = new Map<string, Set<string>>();
  const todo: (Line & { language: string })[] = [];
  for (const { language, lines, current } of languages) {
    const listed = await deps.listed(language);
    // A recording stays while its words are anywhere in the app: help-keys.ts may not see each way to a word.
    const kept = new Set(listed.filter((h) => current.has(h)));
    const missing = lines.filter((l) => !kept.has(l.hash));
    lists.set(language, kept);
    todo.push(...missing.map((l) => ({ ...l, language })));
    run.languages.push({ language, lines: lines.length, missing: missing.length, made: 0, failed: 0, bytes: 0, examples: [] });
  }
  deps.log(`${todo.length} of ${run.languages.reduce((n, l) => n + l.lines, 0)} help lines have no recording.`);
  if (todo.length > most) deps.log(`This run records ${most}; the other ${todo.length - most} wait for the next one.`);
  await deps.report(run);
  const of = (language: string) => run.languages.find((l) => l.language === language)!;
  try {
    for (let from = 0; from < Math.min(todo.length, most); from += BATCH) {
      const batch = todo.slice(from, Math.min(from + BATCH, most));
      const faulty = await sayWell(batch, deps);
      const made = new Set<string>();
      await each(batch.filter((l) => !faulty.has(l.hash)), 4, async (l) => {
        const wav = join(deps.folder, `${l.hash}.wav`);
        const bytes = await deps.encode(wav);
        await deps.putFile(l.language, l.hash, bytes);
        rmSync(wav, { force: true });
        lists.get(l.language)!.add(l.hash);
        made.add(l.language);
        const record = of(l.language);
        record.made++;
        record.bytes += bytes.length;
        if (record.examples.length < EXAMPLES) record.examples.push([l.hash, l.text]);
      });
      for (const l of batch) if (faulty.has(l.hash)) of(l.language).failed++;
      // The list last: a phone that reads it finds every file it names.
      for (const language of made) await deps.putList(language, [...lists.get(language)!].sort());
      run.usd = deps.usd();
      deps.log(`${Math.min(from + BATCH, todo.length, most)} lines done, ${run.languages.reduce((n, l) => n + l.made, 0)} recorded.`);
      await deps.report(run);
    }
    const tried = Math.min(todo.length, most), failed = run.languages.reduce((n, l) => n + l.failed, 0);
    // A few words that Gemini will not say are tried again next week. Many are a fault of the voice or of this job.
    if (failed >= 20 && failed > tried / 20) run.problem = `Gemini could not say ${failed} of ${tried} lines.`;
  } catch (e) {
    run.problem = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 300);
  }
  run.usd = deps.usd();
  run.finishedAt = deps.now().toISOString();
  await deps.report(run);
  return run;
}

/** Says each line, and again when its sound is wrong; answers those that never came out well. */
async function sayWell(batch: Line[], deps: Deps): Promise<Set<string>> {
  let left = batch;
  for (let attempt = 1; left.length && attempt <= TRIES; attempt++) {
    await deps.say(left, deps.folder);
    left = left.filter((l) => {
      const wav = join(deps.folder, `${l.hash}.wav`);
      const fault = existsSync(wav) ? soundFault(soundOf(readFileSync(wav)), l.text) : 'unreadable';
      if (fault) rmSync(wav, { force: true });
      return fault !== null;
    });
    if (left.length) deps.log(`${left.length} of ${batch.length} lines had no good sound (try ${attempt} of ${TRIES}).`);
    // Not one line said: Gemini refuses, and asking again only waits longer.
    if (left.length === batch.length && batch.length >= 20) throw new Error(`Gemini said none of ${batch.length} lines.`);
  }
  return new Set(left.map((l) => l.hash));
}

/** The app Worker's door, with this run's OIDC token; asked again when it does not answer. */
async function door(method: string, path: string, body?: Buffer | string, tries = 4): Promise<Response> {
  for (let i = 1; ; i++) {
    const authorization = `Bearer ${await oidcToken(AUDIENCE, { workflow: 'help-recordings.yml', keepMs: 4 * 60_000 })}`;
    const type = typeof body === 'string' ? 'application/json' : 'audio/mp4';
    const res = await fetch(`${APP}/api/help-recordings${path}`, { method, headers: { authorization, ...(body ? { 'content-type': type } : {}) }, ...(body ? { body: body as BodyInit } : {}) }).catch(() => null);
    if (res && (res.ok || (method === 'GET' && res.status === 404))) return res;
    if (i >= tries || (res && res.status < 500 && res.status !== 429)) throw new Error(`the app's door answered ${res?.status ?? 'nothing'} to ${method} ${path}: ${(await res?.text().catch(() => '') ?? '').slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 3000 * 2 ** i));
  }
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const names = readdirSync('apps/mobile/src/i18n').map((f) => /^([a-z]{2,3}(?:-[A-Z][a-z]{3})?)\.json$/.exec(f)?.[1]).filter((l) => l !== undefined);
  // The part of the app that has no tutorials has no recorded voice either (docs/tutorial-teaching.md).
  const spoken = (language: string) => catalogOf(language, ['nearby', 'backup', 'ownContent']);
  const traced = helpKeys('apps/mobile', spoken('en'));
  const said = canSay(traced);
  const languages = names.map((language) => ({ language, ...linesOf(language, said, spoken(language), catalogOf(language)) }));
  const english = languages.find((l) => l.language === 'en')!.lines.length;
  if (english < 1500) throw new Error(`help can say only ${english} English lines: the walk of help-keys.ts no longer finds them.`);

  const publicList = async (language: string) => {
    const res = await fetch(`${APP}/api/help-audio/${language}/index.json`);
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`the list of ${language} answered ${res.status}`);
    return ((await res.json()) as { lines: string[] }).lines;
  };
  if (dry) {
    let all = 0;
    for (const { language, lines } of languages) {
      const have = new Set(await publicList(language));
      const missing = lines.filter((l) => !have.has(l.hash)).length;
      all += missing;
      console.log(`${language}: ${missing} of ${lines.length} lines have no recording`);
    }
    console.log(`${all} lines in all`);
    return;
  }

  const folder = mkdtempSync(join(tmpdir(), 'help-recordings-'));
  const usage = join(folder, 'usage.jsonl');
  const run = promisify(execFile);
  const record = await recordMissing(languages, {
    folder, now: () => new Date(), log: (line) => console.log(line),
    listed: async (language) => {
      const res = await door('GET', `/${language}/index.json`);
      return res.status === 404 ? [] : ((await res.json()) as { lines: string[] }).lines;
    },
    // It leaves the lines Gemini would not say without a file, and ends with 1: sayWell counts the files.
    say: (lines, to) => new Promise((done) => {
      mkdirSync(to, { recursive: true });
      spawn(process.execPath, ['e2e/tutorials/gemini-voice.mjs', ...lines.flatMap((l) => [join(to, `${l.hash}.wav`), l.text])], { stdio: 'inherit', env: { ...process.env, TUTORIAL_GEMINI_USAGE: usage } })
        .on('error', () => done()).on('exit', () => done());
    }),
    encode: async (wav) => {
      const out = wav.replace(/\.wav$/, '.m4a');
      await run('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', '-f', 'mp4', out]);
      const bytes = readFileSync(out);
      rmSync(out);
      return bytes;
    },
    putFile: async (language, hash, bytes) => { await door('PUT', `/${language}/${hash}.m4a`, bytes); },
    putList: async (language, lines) => { await door('PUT', `/${language}/index.json`, JSON.stringify({ lines })); },
    report: async (r) => { await door('POST', '', JSON.stringify(r)); },
    usd: () => (existsSync(usage) ? readFileSync(usage, 'utf8').split('\n').filter(Boolean).reduce((n, line) => { const j = JSON.parse(line) as { model: string }; return n + (geminiDollars(j.model, j) ?? 0); }, 0) : 0)
  });
  for (const l of record.languages) console.log(`${l.language}: ${l.made} of ${l.missing} recorded${l.failed ? `, ${l.failed} without a good sound` : ''}`);
  console.log(`About US$${record.usd.toFixed(2)} for Gemini.`);
  if (record.problem) { console.error(record.problem); process.exitCode = 1; }
}

if (process.argv[1]?.endsWith('help-recordings.ts')) await main();
