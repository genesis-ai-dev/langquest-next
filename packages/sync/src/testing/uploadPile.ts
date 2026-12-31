/**
 * A phone back from weeks offline with a pile of recordings that wait to upload (LAN-58): the
 * app's own `LanguageSession` on SQLite and simulated time, against the in-memory server. It
 * counts the phone's work, so a cost that grows with the pile shows: the old app sent each file
 * at a cost that grew with every file still waiting. `npm run bench:uploads` prints it and
 * `uploadPile.test.ts` holds it.
 */
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { AnyEvent, BlobRef } from '@langquest-next/core';
import { LanguageSession } from '../languageSession';
import { SqliteStore, type SqlDriver } from '../sqliteStore';
import type { Transport } from '../types';
import { FakeServer } from './fakeServer';
import { SimFiles } from './fleet/device';
import { VirtualTime } from './virtualTime';

const ORG = 'org1';
const LANGUAGE = 'luke';
const ME = 'akol';
const START = Date.UTC(2026, 9, 1);
/** Parts to a passage: a passage of ten verses, each recorded on its own. */
const PARTS = 10;
const FILE_BYTES = 70_000;
/** One upload on a real phone: half of them take longer (diag.records, 2026-12). */
const UPLOAD_MS = 1000;
/** One answer of the server; `callMs` makes the link slower. */
const CALL_MS = 300;

/** What a stretch of the phone's work cost: CPU, statements run, rows read, and characters written to the database. */
export interface Cost { cpuMs: number; statements: number; rowsRead: number; writtenKb: number }

export interface UploadPileReport {
  /** Opening the language with the pile here. */
  open: Cost;
  /** One more part recorded with no signal, on average. */
  record: Cost;
  /** Sending all the events that wait, each. */
  event: Cost & { count: number; simulatedS: number };
  /** Each file uploaded. */
  file: Cost & { count: number; simulatedS: number };
  /** Files the server holds at the end, and work lists made for uploads. */
  stored: number;
  workLists: number;
}

/** node:sqlite as the app's expo-sqlite driver, counting what goes through it. */
function countingDriver(seen: { statements: number; rows: number; chars: number }): SqlDriver {
  const db = new DatabaseSync(':memory:');
  const prepared = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const statement = (sql: string) => {
    seen.statements += 1;
    let s = prepared.get(sql);
    if (!s) prepared.set(sql, s = db.prepare(sql));
    return s;
  };
  const driver: SqlDriver = {
    run: async (sql, params = []) => {
      for (const p of params) if (typeof p === 'string') seen.chars += p.length;
      statement(sql).run(...(params as never[]));
    },
    all: async <T,>(sql: string, params: unknown[] = []) => {
      const rows = statement(sql).all(...(params as never[])) as T[];
      seen.rows += rows.length;
      return rows;
    },
    transaction: async (fn) => {
      db.exec('begin');
      try { await fn(driver); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; }
    }
  };
  return driver;
}

const hashOf = (i: number) => createHash('sha256').update(`part ${i}`).digest('hex');
const unitOf = (i: number) => `u${Math.floor(i / PARTS)}`;

/** The events a part writes: the recording and its verse, and with a passage's last part, its draft handed on. */
function partEvents(i: number, last: boolean): { type: AnyEvent['type']; payload: unknown }[] {
  const unitId = unitOf(i);
  const out: { type: AnyEvent['type']; payload: unknown }[] = [
    { type: 'v1.RecordingAdded', payload: { recordingId: `r${i}`, unitId, kind: 'target', cards: [{ hash: hashOf(i), durationMs: 4000, format: 'm4a' }] } },
    { type: 'v1.CardVerseSet', payload: { unitId, hash: hashOf(i), mark: 'next' } }
  ];
  if (last) {
    const first = Math.floor(i / PARTS) * PARTS;
    const takeId = `t${unitId}`;
    out.push({ type: 'v1.TakeComposed', payload: { takeId, unitId, cardHashes: Array.from({ length: i - first + 1 }, (_, k) => hashOf(first + k)), parentTakeId: null } });
    out.push({ type: 'v1.TakeSubmitted', payload: { takeId } });
  }
  return out;
}

/** `files` stops after that many uploads; `records` is how many parts are recorded with no signal. */
export async function measureUploads(o: { recordings: number; files?: number; records?: number; callMs?: number; onPhase?: (name: string) => void }): Promise<UploadPileReport> {
  const { recordings } = o;
  const records = o.records ?? 10;
  const callMs = o.callMs ?? CALL_MS;
  const time = new VirtualTime(START);
  const server = new FakeServer();
  server.now = time.now;
  const seen = { statements: 0, rows: 0, chars: 0 };
  const store = await SqliteStore.open(countingDriver(seen));
  const files = new SimFiles(Infinity, () => {});

  // The passages came from the server before the person left; everything after waits here.
  let n = 0;
  const stamp = (wall: number) => `${String(wall).padStart(15, '0')}:000000:phone`;
  const passages = Math.ceil((recordings + records) / PARTS);
  for (let p = 0; p < passages; p += 1) {
    server.appendAsServer(ORG, LANGUAGE, 'setup', 'v1.UnitAdded', { unitId: `u${p}`, parentUnitId: null, kind: 'passage', label: `P ${p}`, order: String(p).padStart(6, '0') });
  }
  const here = server.stream(ORG, LANGUAGE);
  await store.commit({ events: here.map((event) => ({ event, status: 'confirmed' as const })), cursor: { orgId: ORG, streamId: LANGUAGE, seq: here.length } });
  const waiting: AnyEvent[] = [];
  for (let i = 0; i < recordings; i += 1) {
    for (const e of partEvents(i, i % PARTS === PARTS - 1)) {
      n += 1;
      waiting.push({ id: `by:${ME}:w${n}`, ...e, orgId: ORG, streamId: LANGUAGE, actorId: ME, deviceId: 'phone', hlc: stamp(START - recordings * 3000 + n) } as AnyEvent);
    }
    files.put(hashOf(i), FILE_BYTES);
  }
  await store.commit({ events: waiting.map((event) => ({ event, status: 'pending' as const })) });

  const cost = async (phase: string, run: () => Promise<unknown>, per = () => 1): Promise<Cost> => {
    const before = { ...seen };
    const cpu = process.cpuUsage();
    await run();
    const used = process.cpuUsage(cpu);
    o.onPhase?.(phase);
    const by = Math.max(1, per());
    const round = (x: number) => Math.round(x * 100) / 100;
    return {
      cpuMs: round((used.user + used.system) / 1000 / by), statements: round((seen.statements - before.statements) / by),
      rowsRead: round((seen.rows - before.rows) / by), writtenKb: round((seen.chars - before.chars) / 1024 / by)
    };
  };

  // The server's answers cross a link; a change on the server pokes the phone, as the live channel does.
  const inner = server.transportFor();
  const slow = <A extends unknown[], T>(call: (...a: A) => Promise<T>) => async (...a: A): Promise<T> => {
    if (!server.offline) await time.sleep(callMs);
    return call(...a);
  };
  const transport: Transport = {
    ...inner, append: slow(inner.append), pull: slow(inner.pull),
    watch: (_org, _stream, on) => {
      const poke = () => { time.setTimeout(on.onPoke, callMs / 2); };
      server.appended.add(poke);
      on.onStatus?.(true);
      return () => { server.appended.delete(poke); };
    }
  };
  server.offline = true;
  let workLists = 0;
  let sent = 0;
  let session!: LanguageSession;
  let ids = 0;
  const open = await cost('open', async () => {
    const opening = LanguageSession.open({
      orgId: ORG, languageId: LANGUAGE, actorId: ME, deviceId: 'phone', store, transport, files, keepOnDisk: true,
      upload: async (ref: BlobRef) => {
        await time.sleep(UPLOAD_MS);
        server.storeBlob(ORG, LANGUAGE, ref.hash, FILE_BYTES);
        sent += 1;
      },
      download: async () => {},
      onSettled: () => {},
      limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
      timers: { now: time.now, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, random: () => 0.5 },
      client: { newId: () => `n${(ids += 1)}`, now: time.now },
      aroundWork: (which, run) => { if (which === 'upload') workLists += 1; return run(); }
    });
    session = await opening;
    session.start();
    await time.runFor(20_000);
  });

  const record = await cost('record', async () => {
    for (let i = recordings; i < recordings + records; i += 1) {
      files.put(hashOf(i), FILE_BYTES);
      await session.appendMany(partEvents(i, false) as Parameters<typeof session.appendMany>[0]);
      session.triggerUpload();
      await time.runFor(10_000);
    }
  }, () => records);

  // A signal: the events go first, then the files.
  server.offline = false;
  const total = await session.client.pendingCount();
  let from = time.now();
  const event = await cost('event', async () => {
    session.wake();
    while (await session.client.pendingCount() > 0) await time.runFor(5000);
  }, () => total);
  const eventS = (time.now() - from) / 1000;

  const before = sent;
  const target = Math.min(recordings + records, before + (o.files ?? Infinity));
  const lists = workLists;
  from = time.now();
  const file = await cost('file', async () => {
    while (sent < target) {
      const at = sent;
      await time.runFor(60_000);
      if (sent === at) throw new Error(`no file went up in a minute: ${sent} of ${target}`);
    }
  }, () => sent - before);
  const report: UploadPileReport = {
    open, record, event: { ...event, count: total, simulatedS: Math.round(eventS) },
    file: { ...file, count: sent - before, simulatedS: Math.round((time.now() - from) / 1000) },
    stored: server.blobs.size, workLists: workLists - lists
  };
  session.close();
  if (time.errors.length) throw time.errors[0];
  return report;
}
