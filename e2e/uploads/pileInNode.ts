// Thousands of waiting recordings sent for real (docs/testing.md, "Thousands of waiting
// recordings"): the app's own language session on a SQLite file and real time, with real audio
// files, to the real local server and the app's Worker, over a slow connection that can be cut.
// What a phone adds (its own network code, its slower processor and disk) is pileOnPhone.ts.
//
//   npm run bench:uploads:server -- 500                     500 recordings, the usual connection
//   npm run bench:uploads:server -- 500 --link=slow --at-once=1
//   npm run bench:uploads:server -- 2000 --cut-every=60 --restart-every=150
//
// Needs the local stack and the Worker on :8787 (npm run dev). `--at-once` sets the most files on
// their way at once, to compare; without it, what the app uses.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { LanguageSession, SqliteStore, SupabaseTransport, type SqlDriver } from '@langquest-next/sync';
import { SimFiles } from '../../packages/sync/src/testing/fleet/device';
import { UPLOAD_DEFAULTS } from '../../packages/sync/src/transferWorker';
import { buildWorld, localServer } from '../ui/fixture';
import { makePile } from './pile';
import { serverHas } from './serverHas';
import { LINKS, slowLink } from './slowLink';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const count = Number(args.find((a) => !a.startsWith('--')) ?? 500);
const link = LINKS[option('link', 'usual') as keyof typeof LINKS];
if (!link) throw new Error(`--link is one of ${Object.keys(LINKS).join(', ')}`);
const atOnce = Number(option('at-once', '0'));
if (atOnce) Object.assign(UPLOAD_DEFAULTS, { concurrency: atOnce });
const cutEvery = Number(option('cut-every', '0'));
const cutFor = Number(option('cut-for', '15'));
const restartEvery = Number(option('restart-every', '0'));
/** The phone knows that the signal went and came back (apps/mobile/src/sync/wake.ts); `--told=no`: it still shows bars. */
const told = option('told', 'yes') === 'yes';
const SUPABASE_PORT = 54431;
const WORKER_PORT = 8797;
/** How much later than the local Worker the real one answers (slowLink.ts). */
const ANSWER_MS = 500;

const dir = mkdtempSync(join(tmpdir(), 'pile-phone-'));
mkdirSync(join(dir, 'blobs'));
const world = await buildWorld();
const { events, hashes, passages } = await makePile(world, count, 'node-phone', ({ hash, bytes }) => writeFileSync(join(dir, 'blobs', hash), bytes));
const size = new Map(hashes.map((h) => [h, readFileSync(join(dir, 'blobs', h)).length]));

function driver(): SqlDriver {
  const db = new DatabaseSync(join(dir, 'langquest-next.db'));
  db.exec('pragma journal_mode = wal; pragma synchronous = normal');
  const self: SqlDriver = {
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[],
    transaction: async (fn) => { db.exec('begin'); try { await fn(self); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; } }
  };
  return self;
}
const store = await SqliteStore.open(driver());
await store.commit({ events: events.map((event) => ({ event, status: 'pending' as const })) });

const connection = await slowLink(link, { [SUPABASE_PORT]: { port: 54421 }, [WORKER_PORT]: { port: 8787, answerMs: ANSWER_MS } });
const trans = world.accounts.TRANS;
const sb = createClient(`http://127.0.0.1:${SUPABASE_PORT}`, localServer().anon, { auth: { persistSession: false } });
const signedIn = await sb.auth.signInWithPassword({ email: trans.email, password: trans.password! });
if (signedIn.error) throw signedIn.error;

const languageId = world.languages.A.languageId;
const tally = { sent: 0, failed: 0, ms: [] as number[], now: 0, most: 0, reasons: new Map<string, number>() };
async function upload(ref: { hash: string }): Promise<void> {
  const token = (await sb.auth.getSession()).data.session!.access_token;
  const started = Date.now();
  tally.now += 1;
  tally.most = Math.max(tally.most, tally.now);
  try {
    const res = await fetch(`http://127.0.0.1:${WORKER_PORT}/api/blobs/${world.orgId}/${languageId}/${ref.hash}.m4a`, {
      method: 'PUT', body: readFileSync(join(dir, 'blobs', ref.hash)), headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mp4' }, signal: AbortSignal.timeout(180_000)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 80)}`);
    tally.sent += 1;
    tally.ms.push(Date.now() - started);
  } catch (e) {
    tally.failed += 1;
    const why = String((e as Error).message).slice(0, 80);
    tally.reasons.set(why, (tally.reasons.get(why) ?? 0) + 1);
    throw e;
  } finally {
    tally.now -= 1;
  }
}

async function open(): Promise<LanguageSession> {
  const files = new SimFiles(Infinity, () => {});
  for (const [h, bytes] of size) { files.present.add(h); files.sizeMap.set(h, bytes); }
  const session = await LanguageSession.open({
    orgId: world.orgId, languageId, actorId: trans.id, deviceId: 'node-phone', store, files, keepOnDisk: true,
    transport: new SupabaseTransport(sb), upload, download: async () => {}, onSettled: () => {},
    limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER }
  });
  session.start();
  return session;
}

const server = await serverHas(world);
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
let session = await open();
let [cuts, restarts, eventsS] = [0, 0, 0];
let [cutAt, backAt, restartAt] = [cutEvery || Infinity, Infinity, restartEvery || Infinity];
for (let last = -1; ;) {
  await new Promise((r) => setTimeout(r, 1000));
  const s = seconds();
  if (s >= cutAt) { connection.cut(); if (told) session.wake(); cuts += 1; cutAt = Infinity; backAt = s + cutFor; }
  if (s >= backAt) { connection.restore(); backAt = Infinity; cutAt = s + cutEvery; if (told) session.wake(); }
  if (s >= restartAt) { session.close(); restarts += 1; session = await open(); restartAt = s + restartEvery; }
  if (s % 5 && s - last < 5) continue;
  last = s;
  const has = await server.count();
  if (!eventsS && has.recordings >= count) eventsS = s;
  if (s % 15 < 5) console.log(`${s} s: ${has.recordings} recordings and ${has.files} files at the server, ${tally.now} on their way, waiting ${session.status.pendingUp}`);
  if (has.files >= count) break;
}
const total = seconds();
tally.ms.sort((a, b) => a - b);
const { missing, twice } = await server.check(hashes);
console.log(JSON.stringify({
  link: link.name, atOnce: atOnce || UPLOAD_DEFAULTS.concurrency, count, passages, eventsS, filesS: total - eventsS, total, perFileS: Number(((total - eventsS) / count).toFixed(2)),
  medianMs: tally.ms[tally.ms.length >> 1], p95Ms: tally.ms[Math.floor(tally.ms.length * 0.95)], most: tally.most, failed: tally.failed, reasons: Object.fromEntries(tally.reasons),
  sentTwice: tally.sent - count, missing, confirmedTwice: twice, cuts, restarts, upMB: Math.round(connection.bytes.up / 1e6), cpuS: Math.round(process.cpuUsage().user / 1e6)
}));
session.close();
await connection.close();
rmSync(dir, { recursive: true });
process.exit(0);
