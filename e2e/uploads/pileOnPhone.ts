// Tens of thousands of waiting recordings on a phone (docs/testing.md, "Thousands of waiting
// recordings"): the app as built, on an Android emulator, signed in, with weeks of recordings put
// in its database and its folder as the app keeps them. Then the signal comes back, slowly, goes
// again and again in the middle of files, and the app is closed and opened. The server's own log
// says what arrived.
//
//   npm run test:uploads:phone -- 20000 --results=<folder>
//     [--link=good|usual|slow|poor] [--cut-every=300] [--cut-for=30] [--restart-every=900] [--minutes=180]
//
// Needs the local stack, the Worker on :8787, and one emulator with root (a Google APIs image) and
// the test build installed (npm run test:ui:build). `.github/workflows/phone-uploads.yml` runs it.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore, type SqlDriver } from '@langquest-next/sync';
import type { UiWorld } from '../ui/fixture';
import { makePile, type Part } from './pile';
import { serverHas } from './serverHas';
import { LINKS, slowLink } from './slowLink';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const count = Number(args.find((a) => !a.startsWith('--')) ?? 2000);
const results = option('results', 'e2e/results/uploads');
const link = LINKS[option('link', 'good') as keyof typeof LINKS];
if (!link) throw new Error(`--link is one of ${Object.keys(LINKS).join(', ')}`);
const [cutEvery, cutFor, restartEvery, minutes] = [Number(option('cut-every', '300')), Number(option('cut-for', '30')), Number(option('restart-every', '900')), Number(option('minutes', '180'))];
const device = option('device', 'emulator-5554');

const APP = 'com.frontierrnd.langquestnext';
const HOME = `/data/data/${APP}/files`;
const DB = `${HOME}/SQLite/langquest-next.db`;
const BLOBS = `${HOME}/blobs`;
/** The slow connection's own ports on this machine; the phone still asks for 54421 and 8787. */
const SLOW = { supabase: 54431, worker: 8797 };
/** How much later than the local Worker the real one answers (slowLink.ts). */
const ANSWER_MS = 500;
/** Files put on the phone in one archive. */
const BATCH = 500;

mkdirSync(results, { recursive: true });
const say = (line: string) => { console.log(line); appendFileSync(join(results, 'log.txt'), `${line}\n`); };
const adb = (...a: string[]) => execFileSync('adb', ['-s', device, ...a], { encoding: 'utf8', maxBuffer: 1 << 26 });
const shell = (command: string) => adb('shell', command).trim();
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const picture = (name: string) => {
  const png = spawnSync('adb', ['-s', device, 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 });
  if (png.stdout.length) writeFileSync(join(results, `${name}.png`), png.stdout);
};
const openApp = () => shell(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
const closeApp = () => shell(`am force-stop ${APP}`);

// The account, and the app signed in with its language here.
const signedIn = spawnSync('npm', ['run', 'test:ui:phone', '--', '--platform', 'android', '--device', device, '--label', 'uploads', '--flow', 'e2e/uploads/signIn.yaml'], { stdio: 'inherit' });
if (signedIn.status !== 0) { picture('sign-in'); throw new Error('The app did not sign in.'); }
const world = JSON.parse(readFileSync('e2e/results/maestro/android/uploads/world.json', 'utf8')) as UiWorld;
const server = await serverHas(world);

// Weeks of recordings with no signal: the app closed, its files and events put where it keeps them.
adb('root');
adb('wait-for-device');
closeApp();
await wait(3000);
const dir = mkdtempSync(join(tmpdir(), 'pile-'));
const owner = shell(`stat -c %U:%G ${HOME}`);
const context = shell(`ls -Zd ${HOME}`).split(/\s+/)[0]!;
const pullDb = (name: string) => { for (const end of ['', '-wal']) spawnSync('adb', ['-s', device, 'pull', `${DB}${end}`, join(dir, `${name}${end}`)], { stdio: 'ignore' }); };
pullDb('phone.db');
const db = new DatabaseSync(join(dir, 'phone.db'));
const driver: SqlDriver = {
  run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
  all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[],
  transaction: async (fn) => { db.exec('begin'); try { await fn(driver); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; } }
};
const store = await SqliteStore.open(driver);
const deviceId = await store.meta('deviceId');
if (!deviceId) throw new Error('The phone has no device id: its database was not read.');

const started = Date.now();
let batch: Part[] = [];
shell(`mkdir -p ${BLOBS}`);
const send = () => {
  if (!batch.length) return;
  const files = mkdtempSync(join(tmpdir(), 'parts-'));
  for (const p of batch) writeFileSync(join(files, `${p.hash}.m4a`), p.bytes);
  const tar = `${files}.tar`;
  execFileSync('tar', ['-cf', tar, '-C', files, '.']);
  adb('push', tar, '/data/local/tmp/parts.tar');
  shell(`tar -xf /data/local/tmp/parts.tar -C ${BLOBS} && rm /data/local/tmp/parts.tar`);
  rmSync(files, { recursive: true });
  rmSync(tar);
  batch = [];
};
const { events, hashes, passages, days } = await makePile(world, count, deviceId, (part) => { batch.push(part); if (batch.length === BATCH) send(); });
send();
await store.commit({ events: events.map((event) => ({ event, status: 'pending' as const })) });
db.exec('pragma wal_checkpoint(truncate)');
db.close();
adb('push', join(dir, 'phone.db'), DB);
shell(`rm -f ${DB}-wal ${DB}-shm; chown -R ${owner} ${HOME}/SQLite ${BLOBS}; chcon -R ${context} ${HOME}/SQLite ${BLOBS}`);
const onPhone = Number(shell(`ls ${BLOBS} | wc -l`));
say(`${count} recordings of ${passages} passages and ${days} days, ${events.length} events, are on the phone (${onPhone} files) after ${Math.round((Date.now() - started) / 1000)} s; ${shell('df -h /data | tail -1')}`);

// The signal comes back: the phone's two addresses now go through the slow connection.
const connection = await slowLink(link, { [SLOW.supabase]: { port: 54421 }, [SLOW.worker]: { port: 8787, answerMs: ANSWER_MS } });
adb('reverse', 'tcp:54421', `tcp:${SLOW.supabase}`);
adb('reverse', 'tcp:8787', `tcp:${SLOW.worker}`);
shell('svc power stayon true');
adb('logcat', '-c');
openApp();

const from = Date.now();
const seconds = () => Math.round((Date.now() - from) / 1000);
const pid = () => spawnSync('adb', ['-s', device, 'shell', 'pidof', APP], { encoding: 'utf8' }).stdout.trim();
const memoryMb = () => Math.round(Number(/TOTAL PSS:\s+(\d+)/.exec(shell(`dumpsys meminfo ${APP}`))?.[1] ?? 0) / 1024);
/** The app's processor time so far, in seconds: user and system ticks of 10 ms. */
const cpuS = (of: string) => { const f = shell(`cat /proc/${of}/stat`).split(') ')[1]?.split(' ') ?? []; return (Number(f[11]) + Number(f[12])) / 100; };

let running = '';
let [cuts, restarts, stops, eventsS, filesS, mostMb, busy] = [0, 0, 0, 0, 0, 0, 0];
let [cutAt, backAt, restartAt] = [cutEvery || Infinity, Infinity, restartEvery || Infinity];
let [lastFiles, lastS, lastCpu, quietSince] = [0, 0, 0, 0];
const timeline = join(results, 'timeline.csv');
writeFileSync(timeline, 'seconds,recordings,files,files_a_second,memory_mb,processor_percent,cuts,restarts\n');
let has = { recordings: 0, files: 0 };
let lastRecordings = 0;
while (has.files < count) {
  await wait(5000);
  const s = seconds();
  // No signal: Android says so to the app, and what is on its way is lost.
  if (s >= cutAt) { shell('cmd connectivity airplane-mode enable'); connection.cut(); cuts += 1; cutAt = Infinity; backAt = s + cutFor; }
  if (s >= backAt) { connection.restore(); shell('cmd connectivity airplane-mode disable'); backAt = Infinity; cutAt = s + cutEvery; }
  if (s >= restartAt) { closeApp(); await wait(2000); openApp(); restarts += 1; running = ''; restartAt = s + restartEvery; }
  if (s - lastS < 30) continue;
  has = await server.count();
  if (!eventsS && has.recordings >= count) eventsS = s;
  const now = pid();
  if (running && now !== running) {
    stops += 1;
    say(`${s} s: the app stopped by itself`);
    writeFileSync(join(results, `stopped-${stops}.txt`), adb('logcat', '-d', '-t', '2000'));
    if (!now) openApp();
  }
  const memory = now ? memoryMb() : 0;
  const cpu = now ? cpuS(now) : 0;
  const percent = running && now === running ? Math.round((100 * (cpu - lastCpu)) / (s - lastS)) : 0;
  running = now;
  mostMb = Math.max(mostMb, memory);
  busy = Math.max(busy, percent);
  const rate = (has.files - lastFiles) / (s - lastS);
  appendFileSync(timeline, `${s},${has.recordings},${has.files},${rate.toFixed(2)},${memory},${percent},${cuts},${restarts}\n`);
  say(`${s} s: the server has ${has.recordings} recordings and ${has.files} files (${rate.toFixed(1)} a second); the app uses ${memory} MB and ${percent}% of one processor`);
  if (has.files !== lastFiles) filesS = s;
  if (has.files !== lastFiles || has.recordings !== lastRecordings) quietSince = s;
  if (Math.floor(s / 600) !== Math.floor(lastS / 600) || lastS === 0) picture(`at-${s}-s`);
  [lastFiles, lastRecordings, lastS, lastCpu] = [has.files, has.recordings, s, cpu];
  if (s - quietSince > 900) { say('Nothing arrived for 15 minutes.'); break; }
  if (s > minutes * 60) { say(`${minutes} minutes are over.`); break; }
}
picture('end');
const { missing, twice } = await server.check(hashes);
// What the phone still holds back, and why: the server's refusals are only there.
closeApp();
await wait(3000);
pullDb('end.db');
const kept = new DatabaseSync(join(dir, 'end.db'));
const heldBack = kept.prepare(`select status, reject_reason as reason, count(*) as events from events where status in ('pending', 'rejected') group by 1, 2 order by 3 desc limit 20`).all();
kept.close();
const report = {
  link: link.name, count, passages, days, secondsForEvents: eventsS, secondsToLastFile: filesS, secondsAFile: Number((filesS / Math.max(1, has.files)).toFixed(3)),
  arrived: has.files, missing, confirmedTwice: twice, heldBack, cuts, restarts, appStoppedByItself: stops, mostMemoryMb: mostMb, mostProcessorPercent: busy,
  sentMb: Math.round(connection.bytes.up / 1e6), pileMb: Math.round((hashes.length * 168) / 1000)
};
writeFileSync(join(results, 'report.json'), JSON.stringify(report, null, 2));
say(JSON.stringify(report));
await connection.close();
rmSync(dir, { recursive: true });
process.exit(missing || stops ? 1 : 0);
