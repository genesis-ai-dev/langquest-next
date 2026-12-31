import { HlcClock, type BlobRef } from '@langquest-next/core';
import { reconcileBlobs, reconcilerDeps } from '../src/blobReconciler';
import { LanguageSession } from '../src/languageSession';
import { MemoryStore } from '../src/memoryStore';
import { FakeServer } from '../src/testing/fakeServer';
import { SimFiles } from '../src/testing/fleet/device';
import type { BlobFiles } from '../src/workerBlobs';
import { fakeSupabase } from './fakeSupabase';

/**
 * Why: people who record many passages filled their phones with audio the server had held for months, and then could not
 * record (LAN-18, LAN-20). The phone now clears its person's own finished passages when it is short of room, and must
 * never clear one the server has not confirmed (docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md).
 */
const RESERVE = 500;
const SIZE = 100;

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}
/** Long enough for a gathered reclaim, a download pass and a recount to have run. */
const settle = () => new Promise((r) => setTimeout(r, 1600));

/** A phone whose files take `disk` bytes at most, with a person who recorded one-part passages. */
function phone(o: { keepOnDisk: boolean; cap?: number }) {
  const server = new FakeServer();
  const disk = { bytes: 1_000_000 };
  const freed: string[] = [];
  const files = new SimFiles(0, (hash) => freed.push(hash));
  files.free = () => disk.bytes - files.used();
  const fetched: string[] = [];
  const wall = { t: 0 };
  /** Files the server refuses for now: they stay unconfirmed. */
  const refuse = new Set<string>();
  /** Every file the phone began to send. */
  const tried: string[] = [];
  const open = () => LanguageSession.open({
    orgId: 'org1', languageId: 'luke', actorId: 'akol', deviceId: 'phone', store: new MemoryStore(), transport: server.transportFor(), files,
    upload: async (ref: BlobRef) => {
      tried.push(ref.hash);
      if (refuse.has(ref.hash)) throw new Error('no answer');
      server.storeBlob('org1', 'luke', ref.hash, files.sizeOf(ref.hash)!);
    },
    download: async (ref: BlobRef) => { fetched.push(ref.hash); files.put(ref.hash, SIZE); },
    limits: { minFreeBytes: RESERVE, maxTotalBytes: o.cap ?? Number.MAX_SAFE_INTEGER },
    client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}` },
    keepOnDisk: o.keepOnDisk
  });
  const record = async (session: LanguageSession, u: string, opts: { draft?: boolean } = {}) => {
    files.put(`h-${u}`, SIZE);
    await session.append('v1.UnitAdded', { unitId: u, parentUnitId: null, kind: 'passage', label: u, order: u });
    await session.append('v1.RecordingAdded', { recordingId: `r-${u}`, unitId: u, kind: 'target', cards: [{ hash: `h-${u}`, durationMs: 1000 }] });
    await session.append('v1.TakeComposed', { takeId: `t-${u}`, unitId: u, cardHashes: [`h-${u}`], parentTakeId: null });
    if (!opts.draft) await session.append('v1.TakeSubmitted', { takeId: `t-${u}` });
  };
  /** Everything the server takes is up and confirmed here. */
  const sent = async (session: LanguageSession) => {
    await session.sync();
    session.triggerUpload();
    await until(() => [...files.present].every((h) => refuse.has(h) || server.blobs.has(h)));
    await session.sync();
    await session.sync();
  };
  /** Leave this many bytes free, and tell the session as a file landing does. */
  const leaveFree = (bytes: number) => { disk.bytes = files.used() + bytes; files.changed(); };
  return { server, files, freed, fetched, refuse, tried, open, record, sent, leaveFree };
}

/** The server's nightly check, as server/reconcileJob.ts runs it, over the files the server holds now, with what the second copy holds when there is one. */
function nightlyCheck(server: FakeServer, second?: ReadonlySet<string>) {
  const files: BlobFiles = {
    list: async (prefix) => [...server.blobs].map(([hash, size]) => ({ key: `org1/luke/${hash}.wav`, size })).filter((f) => f.key.startsWith(prefix)),
    get: async () => { throw new Error('the nightly check reads no file'); },
    put: async () => {},
    remove: async () => { throw new Error('the nightly check removes no file'); }
  };
  const deps = reconcilerDeps(fakeSupabase(server).client, files);
  if (second) deps.bringBack = async ({ hash }) => {
    if (!second.has(hash)) return 'none';
    server.blobs.set(hash, SIZE);
    return { size: SIZE };
  };
  return reconcileBlobs(deps, { verify: false, countMissing: true });
}

describe.each([['held in memory', false], ['kept on disk', true]] as const)('a phone short of room, its language %s', (_how, keepOnDisk) => {
  it('clears its person\'s finished passages, the oldest first and no more than it needs, and never one not confirmed or not finished', async () => {
    const p = phone({ keepOnDisk });
    p.refuse.add('h-a1');
    const session = await p.open();
    session.start();
    await p.record(session, 'a1');
    await p.record(session, 'a2', { draft: true });
    for (const u of ['a3', 'a4', 'a5']) await p.record(session, u);
    await p.sent(session);
    await settle();
    expect(p.freed).toEqual([]);
    expect(session.status.keptOffline?.get('a3')).toMatchObject({ reason: 'worked', ready: true });

    // 150 bytes short: two files of 100.
    p.leaveFree(RESERVE - 150);
    await until(() => p.freed.length >= 2);
    await settle();
    expect(p.freed).toEqual(['h-a3', 'h-a4']);
    // Cleared passages do not come back while room is short, and their buttons offer the download again.
    expect(p.fetched).toEqual([]);
    expect(session.status.keptOffline?.has('a3')).toBe(false);
    expect(session.status.scope.has('a3')).toBe(false);
    expect(session.status.keptOffline?.get('a5')).toMatchObject({ reason: 'worked', ready: true });

    // However short it is, the one the server lacks and the draft stay.
    p.leaveFree(0);
    await until(() => p.freed.includes('h-a5'));
    await settle();
    expect([...p.files.present].sort()).toEqual(['h-a1', 'h-a2']);
    session.close();
  });

  it('keeps a finished recording the server has lost, and sends it again after the nightly check', async () => {
    // Why (LAN-683): the check only counted a lost file, so the phone still read that the server had it, and a full
    // phone deleted the last copy.
    const p = phone({ keepOnDisk });
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2']) await p.record(session, u);
    await p.sent(session);

    p.server.blobs.delete('h-a1');
    p.refuse.add('h-a1'); // The phone has no good connection for the upload yet.
    expect((await nightlyCheck(p.server)).missing).toBe(1);
    await session.sync();
    p.leaveFree(0);
    await until(() => p.freed.includes('h-a2'));
    await settle();
    expect([...p.files.present]).toEqual(['h-a1']);

    p.refuse.clear();
    session.triggerUpload();
    await until(() => p.server.blobs.has('h-a1'));
    expect((await nightlyCheck(p.server)).missing).toBe(0);
    session.close();
  });

  it('sends nothing again when the second copy brought the recording back, also after the server had asked for it', async () => {
    // Why: people in the field pay for data. A phone sends again only what no server has
    // (docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md).
    const p = phone({ keepOnDisk });
    const session = await p.open();
    session.start();
    await p.record(session, 'a1');
    await p.sent(session);
    const quiet = async () => {
      p.tried.length = 0;
      await session.sync();
      session.triggerUpload();
      await settle();
      expect(p.tried).toEqual([]);
    };

    p.server.blobs.delete('h-a1');
    expect(await nightlyCheck(p.server, new Set(['h-a1']))).toMatchObject({ missing: 0, restored: 1 });
    await quiet();

    p.server.blobs.delete('h-a1');
    p.refuse.add('h-a1'); // The phone has no good connection for the upload.
    expect(await nightlyCheck(p.server, new Set())).toMatchObject({ missing: 1, marked: 1 });
    await session.sync();
    session.triggerUpload();
    await until(() => p.tried.includes('h-a1'));
    expect(await nightlyCheck(p.server, new Set(['h-a1']))).toMatchObject({ missing: 0, restored: 1 });
    await quiet();
    session.close();
  });

  it('keeps a finished passage its person chose, and downloads a cleared one they ask for', async () => {
    const p = phone({ keepOnDisk });
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2']) await p.record(session, u);
    await p.sent(session);
    await session.keepOffline('a1', true);
    p.leaveFree(0);
    await until(() => p.freed.length > 0);
    await settle();
    expect(p.freed).toEqual(['h-a2']);
    expect(session.status.keptOffline?.get('a1')).toMatchObject({ reason: 'chosen', ready: true });

    // The person asks for it with little room: it comes, and stays.
    await session.keepOffline('a2', true);
    await until(() => p.fetched.includes('h-a2'));
    await settle();
    expect(p.freed).toEqual(['h-a2']);
    expect(session.status.keptOffline?.get('a2')).toMatchObject({ reason: 'chosen', ready: true });
    session.close();
  });

  it('brings a cleared passage back by itself once the phone has plenty of room', async () => {
    const p = phone({ keepOnDisk });
    const session = await p.open();
    session.start();
    await p.record(session, 'a1');
    await p.sent(session);
    p.leaveFree(RESERVE - 50);
    await until(() => p.freed.length === 1);
    // Enough above what recording keeps, but not twice that: it would soon be cleared again.
    p.leaveFree(2 * RESERVE - 1);
    await settle();
    expect(p.fetched).toEqual([]);
    p.leaveFree(2 * RESERVE + SIZE);
    await until(() => p.fetched.length === 1);
    await settle();
    expect(session.status.keptOffline?.get('a1')).toMatchObject({ reason: 'worked', ready: true });
    session.close();
  });

  it('clears none for the cap on the store alone, while there is free space', async () => {
    const p = phone({ keepOnDisk, cap: 150 });
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2', 'a3']) await p.record(session, u);
    await p.sent(session);
    await settle();
    expect(p.freed).toEqual([]);
    session.close();
  });

  it('counts finished passages as room a download may take', async () => {
    const p = phone({ keepOnDisk });
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2']) await p.record(session, u);
    await p.sent(session);
    expect((await session.offlineCost(['a1'])).freeable).toBe(SIZE);
    session.close();
  });
});
