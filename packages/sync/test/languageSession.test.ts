import { HlcClock, type BlobRef } from '@langquest-next/core';
import { backupContentsOf } from '../src/backupContents';
import { keepOfflineUnopened, LanguageSession, type LanguageSessionOptions, type LocalFiles } from '../src/languageSession';
import { Diagnostics, MemoryDiagStore } from '../src/diagnostics';
import { MemoryStore } from '../src/memoryStore';
import { SyncClient } from '../src/syncClient';
import { FakeServer } from '../src/testing/fakeServer';
import type { EventPayloads, EventType } from '@langquest-next/core';

let remoteIds = 1000;
/** Someone else's phone: one event, sent at once. */
async function from<T extends EventType>(server: FakeServer, actorId: string, type: T, payload: EventPayloads[T]) {
  const c = new SyncClient({
    orgId: 'org1', streamId: 'luke', actorId, deviceId: `d-${actorId}`, store: new MemoryStore(), transport: server.transportFor(),
    clock: new HlcClock(`d-${actorId}`, () => (remoteIds += 1)), newId: () => `x${(remoteIds += 1)}`
  });
  await c.load();
  await c.append(type, payload);
  await c.push();
}

/** A phone's files in memory: what is here, how big, and who asked to be told of changes. */
function memoryFiles(): LocalFiles & { put(hash: string, size: number): void; reclaimed: string[][] } {
  const sizes = new Map<string, number>();
  const listeners = new Set<() => void>();
  const reclaimed: string[][] = [];
  return {
    reclaimed,
    put(hash, size) { sizes.set(hash, size); for (const l of listeners) l(); },
    snapshot: () => new Set(sizes.keys()),
    sizes: () => sizes,
    sizeOf: (hash) => sizes.get(hash),
    formatOf: (hash) => (sizes.has(hash) ? 'm4a' : undefined),
    reclaim: (lists) => { reclaimed.push((lists[0] ?? []).map((r) => r.hash)); },
    onChange: (l) => { listeners.add(l); return () => { listeners.delete(l); }; }
  };
}

async function until(ok: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

function phone(over: Partial<LanguageSessionOptions> = {}) {
  const server = new FakeServer();
  const store = new MemoryStore();
  const files = memoryFiles();
  const uploaded: string[] = [];
  const wall = { t: 0 };
  const open = () => LanguageSession.open({
    orgId: 'org1', languageId: 'luke', actorId: 'akol', deviceId: 'phone', store, transport: server.transportFor(), files,
    upload: async (ref: BlobRef) => { uploaded.push(ref.hash); server.storeBlob('org1', 'luke', ref.hash, files.sizeOf(ref.hash) ?? 0); },
    download: async () => {},
    limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
    client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}` },
    ...over
  });
  return { server, store, files, uploaded, open };
}

const unit = (label: string) => ({ unitId: label, parentUnitId: null, kind: 'passage', label, order: 'a' });

describe('LanguageSession: one language kept and moved (decisions.md 104)', () => {
  it('a write is pending until a sync, and the status says what the server answered', async () => {
    const { open } = phone();
    const session = await open();
    await session.append('v1.UnitAdded', unit('Luke 1'));
    await until(() => session.status.pending === 1);
    expect(session.state.units['Luke 1']).toBeDefined();
    expect(session.status.online).toBeNull();

    await session.sync();
    await until(() => session.status.pending === 0);
    expect(session.status).toMatchObject({ online: true, pulled: true, refused: null, tooOld: false, lastSync: 'pushed 1, pulled 1, rejected 0' });
    session.close();
  });

  it('offline is said as offline, and the work waits', async () => {
    const { server, open } = phone();
    const session = await open();
    server.offline = true;
    await session.append('v1.UnitAdded', unit('Luke 1'));
    await session.sync();
    expect(session.status).toMatchObject({ online: false, pulled: false, lastSync: 'offline' });
    await until(() => session.status.pending === 1);
    session.close();
  });

  it('tells subscribers only when something they can see changed', async () => {
    const { open } = phone();
    const session = await open();
    session.start();
    let told = 0;
    session.subscribe(() => { told += 1; });
    await session.sync();
    const after = told;
    // Up to date again: same answer, nothing new to tell.
    await session.sync();
    await new Promise((r) => setTimeout(r, 10));
    expect(told).toBe(after);
    session.close();
  });

  it('units kept offline are remembered for the next session', async () => {
    const { open } = phone();
    const first = await open();
    await first.keepOffline('Luke 2', true);
    expect([...first.status.keptUnits]).toEqual(['Luke 2']);
    first.close();
    const second = await open();
    expect([...second.status.keptUnits]).toEqual(['Luke 2']);
    second.close();
  });

  // docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: a newcomer let in offline keeps the passages the
  // inviter chose before the join's steps open the language, so their recordings are wanted on that link.
  it('passages kept before the language opens join what it keeps, and the session reads them when it opens', async () => {
    const { open, store } = phone();
    const first = await open();
    await first.keepOffline('Luke 2', true);
    first.close();
    await keepOfflineUnopened(store, 'org1', 'luke', ['Luke 1', 'Luke 2']);
    await keepOfflineUnopened(store, 'org1', 'luke', []);
    const second = await open();
    expect([...second.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2']);
    second.close();
    // Another language's keep is not touched.
    expect(await store.meta('keep:org1/other')).toBeFalsy();
  });

  it('storage reclaim that fails is counted for the language, and the session goes on', async () => {
    // Why (audit, 2026-12-04): a reclaim that failed on every change left no trace while the disk filled.
    const diagStore = new MemoryDiagStore();
    let id = 0;
    const diag = new Diagnostics({ store: diagStore, newId: () => `d${++id}` });
    const files = memoryFiles();
    files.reclaim = () => { throw new TypeError('disk query failed'); };
    const { open } = phone({ files, client: { clock: new HlcClock('phone', () => Date.now()), newId: () => `e${++id}`, diag } });
    const session = await open();
    session.start();
    const counted = () => { diag.closeTallies(); return diagStore.records.some((r) => r.kind === 'expected'); };
    await until(counted);
    expect(diagStore.records.find((r) => r.kind === 'expected')).toMatchObject({
      orgId: 'org1', streamId: 'luke', t: { where: 'storage reclaim', name: 'TypeError' }, n: { count: 1 }
    });
    session.close();
  });

  it("uploads this person's recording once started, and the server's confirmation clears it", async () => {
    const { files, uploaded, open } = phone();
    const session = await open();
    session.start();
    files.put('h1', 10);
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    expect((await session.unsent()).map((r) => r.hash)).toEqual(['h1']);
    session.triggerUpload();
    await until(() => uploaded.includes('h1'));
    await session.sync();
    let left = 1;
    await until(() => { void session.unsent().then((u) => { left = u.length; }); return left === 0; });
    session.close();
  });

  it('says a passage is uploading only while its file is going up, and keeps what waits for other screens (decisions.md 166)', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { files, store, open } = phone({ upload: async () => { await gate; } });
    const session = await open();
    session.start();
    files.put('h1', 10);
    await session.append('v1.UnitAdded', unit('Luke 1'));
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    expect(session.status.uploading.size).toBe(0);
    session.triggerUpload();
    await until(() => session.status.uploading.has('Luke 1'));
    expect(session.status.uploads.get('Luke 1')).toEqual({ waiting: 1, of: 1 });
    expect(await store.meta('files-waiting:org1/luke')).toBe('1');
    // Which one it is too, for a backup made with this language closed (unsentFiles.ts).
    expect(await store.meta('files-unsent:org1/luke')).toBe('[["h1","m4a"]]');
    release();
    await until(() => session.status.uploading.size === 0);
    await until(() => session.status.uploads.size === 0);
    await until(() => session.status.sent.some((e) => e.unitId === 'Luke 1' && e.files === 1));
    let saved: string | null = null;
    await until(() => { void store.meta('files-waiting:org1/luke').then((v) => { saved = v ?? null; }); return saved === '0'; });
    await until(() => { void store.meta('files-unsent:org1/luke').then((v) => { saved = v ?? null; }); return saved === '[]'; });
    session.close();
  });

  describe('a note of what waits that fails to save once', () => {
    // Why (LAN-613): the count was marked as saved before its write landed, so one failed write was never tried again, and
    // the other languages' screens said "All uploaded" over a recording that was still only on this phone.
    const hash = 'a'.repeat(64);
    const notes: [string, string][] = [
      ['files-waiting:org1/luke', '1'],
      ['files-unsent:org1/luke', JSON.stringify([[hash, 'm4a']])],
      ['work-waiting:org1/luke', JSON.stringify({ passages: 1, teammates: 0, other: 0 })]
    ];

    /** A recording whose change went up and whose file did not, with the first write of `key` that holds it refused by the disk. */
    async function failedOnce(key: string, upload: () => Promise<void>) {
      const { store, files, open } = phone({ upload });
      const session = await open();
      await session.append('v1.UnitAdded', unit('Luke 1'));
      await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash, durationMs: 1000, format: 'm4a' }] });
      await session.sync();
      await until(() => session.status.pending === 0 && session.status.work.passages === 0 && session.status.work.other === 0);
      const commit = store.commit.bind(store);
      let failed = 0;
      store.commit = async (batch) => {
        if (failed === 0 && batch.meta?.[key] === notes.find(([k]) => k === key)![1]) {
          failed += 1;
          throw new Error('disk I/O error');
        }
        await commit(batch);
      };
      // Listed now, with its change already the server's: only these notes say it is still here.
      files.put(hash, 10);
      session.triggerUpload();
      await until(() => failed === 1 && session.status.work.passages === 1);
      const saved = async () => {
        let text: string | undefined;
        const want = notes.find(([k]) => k === key)![1];
        await until(() => { void store.meta(key).then((v) => { text = v ?? undefined; }); return text === want; });
      };
      return { store, session, saved };
    }

    it.each(notes)('is saved by the next count: %s', async (key) => {
      const { session, saved } = await failedOnce(key, () => Promise.reject(new Error('no answer')));
      await saved();
      session.close();
    });

    it.each(notes)('is saved as the language closes, with no count between: %s', async (key) => {
      const { store, session, saved } = await failedOnce(key, () => new Promise(() => {}));
      session.close();
      await saved();
      const held = await backupContentsOf(store, new Set(['org1']), new Set([hash]));
      expect(held.files.map((f) => f.hash)).toEqual([hash]);
    });
  });

  it.each([false, true])('keeps on its list a file listed before that it cannot name yet, until all of the language is here (kept on disk: %s)', async (keepOnDisk) => {
    // Why: a recording restored before its language came down was on the list, and opening the language offline wrote an empty
    // one over it: no count and no backup had it, the card's copy went, and the screen said the server had everything.
    const [named, stray, gone] = ['a', 'b', 'c'].map((c) => c.repeat(64)) as [string, string, string];
    const { server, files, store, uploaded, open } = phone({ keepOnDisk });
    await from(server, 'ruth', 'v1.UnitAdded', unit('Luke 1'));
    await from(server, 'ruth', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: named, durationMs: 1000, format: 'm4a' }] });
    await store.setMeta('files-unsent:org1/luke', JSON.stringify([[named, 'm4a'], [stray, 'wav'], [gone, 'm4a']]));
    await store.setMeta('files-waiting:org1/luke', '3');
    files.put(named, 10);
    files.put(stray, 20);
    server.offline = true;
    const session = await open();
    session.start();
    session.triggerUpload();
    let list: string | undefined;
    const listed = (text: string) => until(() => { void store.meta('files-unsent:org1/luke').then((v) => { list = v; }); return list === text; });
    // One no longer on this phone goes.
    await listed(JSON.stringify([[named, 'm4a'], [stray, 'wav']]));
    expect(await store.meta('files-waiting:org1/luke')).toBe('2');
    // All of it here: the one a change names goes up, and the one none does waits for nothing.
    server.offline = false;
    session.wake();
    await until(() => uploaded.includes(named));
    await listed('[]');
    expect(uploaded).toEqual([named]);
    expect(await store.meta('files-waiting:org1/luke')).toBe('0');
    session.close();
  });

  it('counts and sends what a restore wrote while the language was open, and puts right the list the restore added to', async () => {
    // Why: the screen said "All uploaded" with a restored change still here, then counted that change after it had gone; and a
    // recording no change names stayed "not on the server yet" until the language was opened again.
    const { server, files, store, uploaded, open } = phone();
    const session = await open();
    session.start();
    await until(() => session.status.pulled);
    session.triggerUpload();
    const meta = async (key: string) => (await store.meta(key)) ?? null;
    let list: string | null = null;
    const listed = (text: string) => {
      list = null;
      return until(() => { void meta('files-unsent:org1/luke').then((v) => { list = v; }); return list === text; });
    };
    await listed('[]');
    server.offline = true;
    const [named, stray] = ['a'.repeat(64), 'b'.repeat(64)] as [string, string];
    const row = (id: string, type: string, payload: object, n: number) => ({ status: 'pending' as const, event: { id, type, orgId: 'org1', streamId: 'luke', actorId: 'akol', deviceId: 'old', hlc: `00000000000000${n}:000000:old`, payload } as never });
    await store.commit({ receive: [row('u', 'v1.UnitAdded', unit('Luke 1'), 1), row('r', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: named, durationMs: 1000, format: 'm4a' }] }, 2)] });
    files.put(named, 10);
    files.put(stray, 20);
    await store.setMeta('files-unsent:org1/luke', JSON.stringify([[named, 'm4a'], [stray, 'm4a']]));
    await store.setMeta('files-waiting:org1/luke', '2');
    await session.restored();
    await until(() => session.status.pending === 2);
    expect(session.state.units['Luke 1']).toBeDefined();
    server.offline = false;
    session.wake();
    await until(() => session.status.pending === 0 && uploaded.includes(named));
    await listed('[]');
    expect(await meta('files-waiting:org1/luke')).toBe('0');
    expect(uploaded).toEqual([named]);
    // In reach all along, the session's own list has not changed since, and is still written over the restore's.
    await store.setMeta('files-unsent:org1/luke', JSON.stringify([[stray, 'm4a']]));
    await store.setMeta('files-waiting:org1/luke', '1');
    await session.restored();
    await listed('[]');
    expect(await meta('files-waiting:org1/luke')).toBe('0');
    session.close();
  });

  it('tells screens as a passage starts or stops uploading, not with each of its files', async () => {
    // Why: every download button on a list read the set, and redrew twice for each file.
    const going: (() => void)[] = [];
    const { files, open } = phone({ upload: async () => { await new Promise<void>((r) => going.push(r)); } });
    const session = await open();
    session.start();
    for (const h of ['h1', 'h2', 'h3']) files.put(h, 10);
    await session.append('v1.UnitAdded', unit('Luke 1'));
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: ['h1', 'h2', 'h3'].map((hash) => ({ hash, durationMs: 1000, format: 'm4a' as const })) });
    const told = new Set<ReadonlySet<string>>();
    session.subscribe(() => { told.add(session.status.uploading); });
    session.triggerUpload();
    for (let file = 0; file < 3; file++) {
      await until(() => going.length > file);
      expect(session.status.uploading).toEqual(new Set(['Luke 1']));
      going[file]!();
    }
    await until(() => session.status.uploading.size === 0);
    expect([...told].map((passages) => [...passages])).toEqual([[], ['Luke 1'], []]);
    session.close();
  });

  it('counts what waits as people count their work: a passage for a recording and its events, one for laying out passages (docs/decisions/2026-12-01-sync-counts-work-by-passage.md)', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { files, store, open } = phone({ upload: async () => { await gate; } });
    const session = await open();
    files.put('h1', 10);
    await session.run([{ id: 'by:akol:lay:0', type: 'v1.UnitAdded', payload: unit('Luke 1') }]);
    await session.run([
      { id: 'by:akol:rec:0', type: 'v1.RecordingAdded', payload: { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] } },
      { id: 'by:akol:rec:1', type: 'v1.TakeComposed', payload: { takeId: 'take:by:akol:rec', unitId: 'Luke 1', cardHashes: ['h1'], parentTakeId: null } }
    ]);
    await until(() => session.status.pending === 3);
    await until(() => session.status.work.other === 1);
    expect(session.status.work).toEqual({ passages: 1, teammates: 0, other: 1 });
    let saved: string | null = null;
    await until(() => { void store.meta('work-waiting:org1/luke').then((v) => { saved = v ?? null; }); return saved === JSON.stringify(session.status.work); });
    // The changes go up first; the passage waits on its recording, listed for upload, until that goes too.
    session.start();
    session.triggerUpload();
    await until(() => session.status.uploading.has('Luke 1'));
    await until(() => session.status.pending === 0);
    await until(() => session.status.work.other === 0);
    expect(session.status.work).toEqual({ passages: 1, teammates: 0, other: 0 });
    release();
    await until(() => session.status.work.passages === 0);
    session.close();
  });

  it('says each time the server answers a sync, and not when it does not (decisions.md 166)', async () => {
    let now = 5_000;
    let ids = 0;
    const answered: number[] = [];
    // The app's clock (`now`) says when; the event clock only orders events.
    const { server, open } = phone({
      client: { clock: new HlcClock('phone', () => (ids += 1)), newId: () => `e${(ids += 1)}`, now: () => now },
      onAnswered: (at) => answered.push(at)
    });
    const session = await open();
    await session.sync();
    now = 7_000;
    // Nothing new: still told, since how recently it answered is the point.
    await session.sync();
    now = 9_000;
    server.offline = true;
    await session.sync();
    expect(answered).toEqual([5_000, 7_000]);
    session.close();
  });

  it('after close nothing more is said', async () => {
    const { open } = phone();
    const session = await open();
    let told = 0;
    session.subscribe(() => { told += 1; });
    session.close();
    await session.sync().catch(() => {});
    expect(told).toBe(0);
  });
});

describe('LanguageSession: commands, waking and what settles', () => {
  it('a command and a batch go in as one write each, and the counts follow', async () => {
    const { open } = phone();
    const session = await open();
    await session.run([{ id: 'c1', type: 'v1.UnitAdded', payload: unit('Luke 1') }]);
    await session.appendMany([{ type: 'v1.UnitAdded', payload: unit('Luke 2') }, { type: 'v1.UnitAdded', payload: unit('Luke 3') }]);
    await session.run([]);
    await session.appendMany([]);
    await until(() => session.status.pending === 3);
    expect(Object.keys(session.state.units).sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    expect((await session.inspect()).pending).toHaveLength(3);
    session.close();
  });

  it('inspect says a change is still being saved while the screen shows it and the log does not hold it yet', async () => {
    // Why: the UI tests' "nothing left to send" read only the log's pending rows. A check's lock turned
    // off on the screen while its write still waited behind another, the test read 0, closed the page,
    // and the write was lost: the next devices saw the lock on (LAN-434, LAN-214).
    const { open, store } = phone();
    const session = await open();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const commit = store.commit.bind(store);
    store.commit = async (batch) => { await gate; return commit(batch); };
    const step = { stepId: 'custom:s1', order: 's00', kindIds: ['community'], checkpoint: false };
    const saved = session.run([{ id: 'c1', type: 'v1.FlowStepSet', payload: step }]);
    expect(session.state.flowSteps['custom:s1']?.value?.checkpoint).toBe(false);
    const waiting = await session.inspect();
    expect(waiting.pending).toHaveLength(0);
    expect(waiting.saving).toBe(1);
    release();
    await saved;
    const done = await session.inspect();
    expect(done.pending).toHaveLength(1);
    expect(done.saving).toBe(0);
    session.close();
  });

  it('a sync that leaves nothing of its own to send is the moment to send diagnostics', async () => {
    const settled: number[] = [];
    const { open } = phone({ onSettled: ({ blobsWanted }) => settled.push(blobsWanted) });
    const session = await open();
    await session.sync();
    await until(() => settled.length === 1);
    expect(settled).toEqual([0]);
    session.close();
  });

  it('a sync that throws says so, and leaves online where it was', async () => {
    const { open } = phone({ aroundSync: async () => { throw new Error('boom'); } });
    const session = await open();
    await session.sync();
    expect(session.status).toMatchObject({ lastSync: 'error: boom', online: null });
    session.close();
  });

  it('woken, it syncs; a membership change sends refused work again', async () => {
    const { open } = phone();
    const session = await open();
    session.start();
    session.wake();
    await until(() => session.status.online === true);
    await session.membershipChanged();
    await session.refresh();
    expect(session.status.refused).toBeNull();
    session.close();
  });

  it('a unit no longer kept is let go', async () => {
    const { open } = phone();
    const session = await open();
    await session.keepOffline('Luke 2', true);
    await session.keepOffline('Luke 2', false);
    expect([...session.status.keptUnits]).toEqual([]);
    session.close();
  });

  // LAN-316: a book's passages are kept as one list.
  it("a book's passages are kept in one write, and remembered", async () => {
    const { store, open } = phone();
    const first = await open();
    const writes = vi.spyOn(store, 'setMeta');
    await first.keepOffline(['Luke 1', 'Luke 2', 'Luke 3'], true);
    expect(writes.mock.calls.filter(([key]) => key.startsWith('keep:'))).toHaveLength(1);
    expect([...first.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    first.close();
    const second = await open();
    expect([...second.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    second.close();
  });

  // A book's button kept its passages for their recordings alone, in a list of their own, from 2026-11-20 until 2026-11-23,
  // when every kept passage took its reference material along again (decision amended 2026-11-23).
  it("a book kept for its recordings by an earlier build is kept with its reference material, in the one list", async () => {
    const { store, open } = phone();
    await store.setMeta('keep:org1/luke', JSON.stringify(['Luke 1']));
    await store.setMeta('keep-recordings:org1/luke', JSON.stringify(['Luke 2', 'Luke 3']));
    const writes = vi.spyOn(store, 'setMeta');
    const first = await open();
    expect([...first.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    // The one list is written before the old one is emptied, so an app stopped between the two still keeps them.
    expect(writes.mock.calls.map(([key]) => key.split(':')[0])).toEqual(['keep', 'keep-recordings']);
    expect((JSON.parse((await store.meta('keep:org1/luke')) || '[]') as string[]).sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    expect(await store.meta('keep-recordings:org1/luke')).toBe('[]');
    first.close();
    // Once moved, nothing is written again when the language opens.
    writes.mockClear();
    const second = await open();
    expect([...second.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2', 'Luke 3']);
    expect(writes).not.toHaveBeenCalled();
    second.close();
  });

  it('an app stopped between the two writes finds the passage in both lists, and keeps it once', async () => {
    const { store, open } = phone();
    await store.setMeta('keep:org1/luke', JSON.stringify(['Luke 1', 'Luke 2']));
    await store.setMeta('keep-recordings:org1/luke', JSON.stringify(['Luke 2']));
    const session = await open();
    expect([...session.status.keptUnits].sort()).toEqual(['Luke 1', 'Luke 2']);
    expect(JSON.parse((await store.meta('keep:org1/luke')) || '[]')).toEqual(['Luke 1', 'Luke 2']);
    session.close();
  });

  it('keeping what is kept, or letting go what is not, writes and tells nothing', async () => {
    const { store, open } = phone();
    const session = await open();
    await session.keepOffline(['Luke 1', 'Luke 2'], true);
    const writes = vi.spyOn(store, 'setMeta');
    let told = 0;
    session.subscribe(() => { told += 1; });
    await session.keepOffline(['Luke 1', 'Luke 2'], true);
    await session.keepOffline('Luke 9', false);
    expect(writes).not.toHaveBeenCalled();
    expect(told).toBe(0);
    session.close();
  });

  it('letting a list go leaves the passages kept one by one', async () => {
    const { open } = phone();
    const session = await open();
    await session.keepOffline('Luke 9', true);
    await session.keepOffline(['Luke 1', 'Luke 2'], true);
    await session.keepOffline(['Luke 1', 'Luke 2'], false);
    expect([...session.status.keptUnits]).toEqual(['Luke 9']);
    session.close();
  });

  it('keeping what is already kept writes nothing and tells nobody', async () => {
    const { store, open } = phone();
    const session = await open();
    await session.keepOffline(['Luke 1', 'Luke 2'], true);
    const writes = vi.spyOn(store, 'setMeta');
    let told = 0;
    session.subscribe(() => { told += 1; });
    await session.keepOffline(['Luke 2', 'Luke 1'], true);
    await session.keepOffline('Luke 7', false);
    expect(writes.mock.calls.filter(([key]) => key.startsWith('keep:'))).toHaveLength(0);
    expect(told).toBe(0);
    session.close();
  });

  // Carl's simulator, 2026-11-23: the file server was down while the events still synced, so nothing looked offline.
  // Once it was back, Sync now brought most files at once and left two waiting out a ten-minute backoff.
  it('Sync now fetches at once a file that failed while the file server could not be reached, rather than at the end of its wait', async () => {
    const tried: string[] = [];
    let away = true;
    const { server, files, open } = phone({
      download: async (ref: BlobRef) => {
        tried.push(ref.hash);
        if (away) throw new Error('file server unreachable');
        files.put(ref.hash, 10);
      }
    });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    server.storeBlob('org1', 'luke', 'h1', 10);
    const session = await open();
    session.start();
    await session.keepOffline('Luke 1', true);
    await session.sync();
    await until(() => tried.length === 1);
    // Failed once: the next try waits 30 s, and a sync that finds the server as it was does not cut that short.
    away = false;
    await session.sync();
    await new Promise((r) => setTimeout(r, 100));
    expect(tried).toEqual(['h1']);
    expect(files.snapshot().has('h1')).toBe(false);
    // Sync now: the wait ends, and the file comes down.
    session.triggerDownload();
    await until(() => files.snapshot().has('h1'));
    expect(tried).toEqual(['h1', 'h1']);
    session.close();
  });

  it('a phone back in reach fetches at once the files that failed while it was away', async () => {
    const tried: string[] = [];
    let away = true;
    const { server, files, open } = phone({
      download: async (ref: BlobRef) => {
        tried.push(ref.hash);
        if (away) throw new Error('unreachable');
        files.put(ref.hash, 10);
      }
    });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    server.storeBlob('org1', 'luke', 'h1', 10);
    const session = await open();
    session.start();
    await session.keepOffline('Luke 1', true);
    await session.sync();
    await until(() => tried.length === 1);
    // The server goes out of reach, then answers again: that sync clears the download's wait.
    server.offline = true;
    await session.sync();
    expect(session.status.online).toBe(false);
    away = false;
    server.offline = false;
    await session.sync();
    await until(() => files.snapshot().has('h1'));
    expect(tried).toEqual(['h1', 'h1']);
    session.close();
  });

  it('counts what is kept offline again only when something it reads changed', async () => {
    // Why: the client tells its listeners after every write as well as every change, and three in four counts
    // recounted a whole language that had not changed (docs/fleet-simulation.md, What it found, 2026-12-15).
    let counts = 0;
    const { server, open } = phone({ aroundCount: async (run) => { counts += 1; await run(); } });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    const session = await open();
    session.start();
    await until(() => counts === 1);
    // News of a write, with nothing new in the language: nothing to count.
    (session.client as unknown as { publish(): void }).publish();
    await new Promise((r) => setTimeout(r, 900));
    expect(counts).toBe(1);
    // A passage kept, and a change pulled: each is counted. A sync that brings nothing is not.
    await session.keepOffline('Luke 1', true);
    await until(() => counts === 2);
    await session.sync();
    await new Promise((r) => setTimeout(r, 900));
    expect(counts).toBe(2);
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r2', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h2', durationMs: 1000, format: 'm4a' }] });
    await session.sync();
    await until(() => counts === 3);
    expect(session.status.keptOffline?.get('Luke 1')).toBeDefined();
    session.close();
  });

  it('does not fetch a file the phone has no room for, and fetches it once there is room', async () => {
    // Why: a download writes as its bytes come, so a full phone fetched each file that could not fit again at every
    // retry and failed each time: 79,007 a week on six phones (docs/fleet-simulation.md, What it found, 2026-12-15).
    const tried: string[] = [];
    let free = 5;
    const { server, files, open } = phone({
      download: async (ref: BlobRef) => {
        tried.push(ref.hash);
        files.put(ref.hash, 10);
      }
    });
    files.freeBytes = () => free;
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    server.storeBlob('org1', 'luke', 'h1', 10);
    const session = await open();
    session.start();
    await session.keepOffline('Luke 1', true);
    await session.sync();
    // The pass after the sync counts the file and then holds it back, with no fetch.
    await until(() => session.status.pendingDown === 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(tried).toEqual([]);
    // Room again (the person cleared space): the next try, Sync now here, brings it.
    free = 100;
    session.triggerDownload();
    await until(() => files.snapshot().has('h1'));
    expect(tried).toEqual(['h1']);
    session.close();
  });

  it('says what keeping passages would bring down, each file once, before any is kept', async () => {
    const { server, files, open } = phone();
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r2', unitId: 'Luke 2', kind: 'target', cards: [{ hash: 'h2', durationMs: 1000, format: 'm4a' }] });
    // Recorded, and not sent by the phone that made it: no download can bring it.
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r3', unitId: 'Luke 3', kind: 'target', cards: [{ hash: 'h3', durationMs: 1000, format: 'm4a' }] });
    server.storeBlob('org1', 'luke', 'h1', 1000);
    server.storeBlob('org1', 'luke', 'h2', 2500);
    const session = await open();
    await session.sync();
    expect(await session.offlineCost(['Luke 1', 'Luke 2', 'Luke 3', 'Luke 1'])).toEqual({ files: 2, bytes: 3500, freeable: 0, here: 0 });
    expect(await session.offlineCost([])).toEqual({ files: 0, bytes: 0, freeable: 0, here: 0 });
    // Asking keeps nothing.
    expect([...session.status.keptUnits]).toEqual([]);
    // One of them is here already.
    files.put('h1', 1000);
    expect(await session.offlineCost(['Luke 1', 'Luke 2'])).toMatchObject({ files: 1, bytes: 2500, here: 1 });
    // All here already, nothing to fetch: not the same as nothing recorded (Carl, 2026-11-23).
    files.put('h2', 2500);
    expect(await session.offlineCost(['Luke 1', 'Luke 2'])).toMatchObject({ files: 0, bytes: 0, here: 2 });
    expect(await session.offlineCost(['Luke 3'])).toMatchObject({ files: 0, bytes: 0, here: 0 });
    session.close();
  });

  it('counts a file every passage plays once, not once for each passage', async () => {
    const { server, files, open } = phone();
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r2', unitId: 'Luke 2', kind: 'target', cards: [{ hash: 'h2', durationMs: 1000, format: 'm4a' }] });
    // Reference audio for the whole language: each passage plays it, and it comes down once.
    await from(server, 'bol', 'v1.MaterialDefined', { materialId: 'm1', kind: 'reference', title: 'How to say names', scope: {} });
    await from(server, 'bol', 'v1.MaterialFieldSet', { materialId: 'm1', fieldId: 'audio', blobHash: 'g1' });
    server.storeBlob('org1', 'luke', 'h1', 1000);
    server.storeBlob('org1', 'luke', 'h2', 2500);
    server.storeBlob('org1', 'luke', 'g1', 700);
    const session = await open();
    await session.sync();
    expect(await session.offlineCost(['Luke 1', 'Luke 2'])).toMatchObject({ files: 3, bytes: 4200 });
    expect(await session.offlineCost(['Luke 1'])).toMatchObject({ files: 2, bytes: 1700 });
    // Which of them are here, for the size of each kept passage: the shared one is named by both.
    expect([...await session.filesHere(['Luke 1'])]).toEqual([['Luke 1', []]]);
    files.put('h1', 1000);
    files.put('g1', 700);
    const here = await session.filesHere(['Luke 1', 'Luke 2']);
    expect([...here.get('Luke 1')!].sort()).toEqual(['g1', 'h1']);
    expect(here.get('Luke 2')).toEqual(['g1']);
    session.close();
  });

  it('says how much this device would free for them by itself: files here that no kept passage needs', async () => {
    const { server, files, open } = phone();
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    await from(server, 'bol', 'v1.RecordingAdded', { recordingId: 'r2', unitId: 'Luke 2', kind: 'target', cards: [{ hash: 'h2', durationMs: 1000, format: 'm4a' }] });
    server.storeBlob('org1', 'luke', 'h1', 1000);
    server.storeBlob('org1', 'luke', 'h2', 2500);
    const session = await open();
    await session.sync();
    // Luke 1's file is here from an earlier listen, and nothing keeps it.
    files.put('h1', 1000);
    // Keeping Luke 2 could push Luke 1's file out to make room; keeping Luke 1 itself could not.
    expect(await session.offlineCost(['Luke 2'])).toEqual({ files: 1, bytes: 2500, freeable: 1000, here: 0 });
    expect(await session.offlineCost(['Luke 1'])).toEqual({ files: 0, bytes: 0, freeable: 0, here: 1 });
    // Once Luke 1 is kept, its file is no longer the device's to free.
    await session.keepOffline('Luke 1', true);
    expect(await session.offlineCost(['Luke 2'])).toEqual({ files: 1, bytes: 2500, freeable: 0, here: 0 });
    session.close();
  });
});

describe('LanguageSession: what tells a screen to redraw', () => {
  it('a write still on its way to disk tells nobody; only the fold changing does', async () => {
    // Why: the app redraws on every status change. Saying "saving" and then
    // "saved" around each commit redrew it twice per commit, and on a 2 GB
    // phone that was most of a 46-second first open of a big language.
    const { open } = phone();
    const session = await open();
    session.start();
    const seen: string[] = [];
    session.subscribe(() => { seen.push(Object.keys(session.status).sort().join(',')); });
    const before = session.status.revision;
    for (let i = 0; i < 5; i++) await session.append('v1.UnitAdded', unit(`Luke ${i + 2}`));
    await until(() => session.status.revision >= before + 5);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen.every((keys) => !keys.split(',').includes('saving'))).toBe(true);
    session.close();
  });

  it('counts what is offline while files keep coming down, not only once they pause', async () => {
    const { files, open } = phone();
    const session = await open();
    session.start();
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h0', durationMs: 1000, format: 'm4a' }] });
    await until(() => session.status.keptOffline?.get('Luke 1')?.here === 0);
    let n = 0;
    const coming = setInterval(() => files.put(`h${n++}`, 10), 50);
    await until(() => session.status.keptOffline?.get('Luke 1')?.here === 1);
    clearInterval(coming);
    session.close();
  });

  it('a count that finds nothing changed tells nobody, and one that moved keeps every other passage\'s count', async () => {
    const { files, open } = phone();
    const session = await open();
    session.start();
    for (const n of [1, 2]) await session.append('v1.RecordingAdded', { recordingId: `r${n}`, unitId: `Luke ${n}`, kind: 'target', cards: [{ hash: `h${n}`, durationMs: 1000, format: 'm4a' }] });
    await until(() => session.status.keptOffline?.size === 2);
    const before = session.status;
    files.put('nobodys', 10);
    await until(() => session.status.present.has('nobodys'));
    await new Promise((r) => setTimeout(r, 1000));
    expect(session.status.keptOffline).toBe(before.keptOffline);
    expect(session.status.offlineSummary).toBe(before.offlineSummary);
    expect(session.status.scope).toBe(before.scope);
    files.put('h1', 10);
    await until(() => session.status.keptOffline?.get('Luke 1')?.here === 1);
    expect(session.status.keptOffline?.get('Luke 2')).toBe(before.keptOffline?.get('Luke 2'));
    session.close();
  });
});

describe('LanguageSession: a language kept on disk (decisions.md 143)', () => {
  it('counts what is offline from the phone\'s table, and sends a recording made here', async () => {
    const { files, uploaded, open } = phone({ keepOnDisk: true });
    const session = await open();
    session.start();
    files.put('h1', 10);
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    await until(() => session.status.keptOffline !== null && session.status.scope.has('Luke 1'));
    expect(session.status.keptOffline?.get('Luke 1')).toMatchObject({ audio: 1, here: 1, reason: 'worked' });
    expect(await session.hasRecording('r1', 'Luke 1')).toBe(true);
    session.triggerUpload();
    await until(() => uploaded.includes('h1'));
    await session.loadUnits(['Luke 1']);
    expect(session.state.recordings['r1']).toBeDefined();
    session.close();
  });
});

describe('LanguageSession: lists of passages read lines (decisions.md 143)', () => {
  /** A passage recorded by akol, reviewed by lead with feedback, and asked of akol again; another merely drafted. */
  async function team(session: LanguageSession, server: FakeServer) {
    await session.append('v1.UnitAdded', unit('Luke 1'));
    await session.append('v1.UnitAdded', unit('Luke 2'));
    await session.append('v1.TakeComposed', { takeId: 't1', unitId: 'Luke 1', cardHashes: ['c1'], parentTakeId: null });
    await session.append('v1.TakeSubmitted', { takeId: 't1' });
    await session.append('v1.TakeComposed', { takeId: 'd2', unitId: 'Luke 2', cardHashes: ['c2'], parentTakeId: null });
    await session.append('v1.KeyTermLinked', { takeId: 't1', termId: 'logos' });
    await session.sync();
    await from(server, 'lead', 'v1.ReviewRecorded', { reviewId: 'r1', takeId: 't1', kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'slower' });
    await from(server, 'lead', 'v1.RequestMade', { requestId: 'q1', unitId: 'Luke 1', what: 'record', profileId: 'akol' });
    await session.sync();
  }

  for (const keepOnDisk of [false, true]) {
    it(`Map, My Work and the Inbox read the same from lines (${keepOnDisk ? 'kept on disk' : 'kept in memory'})`, async () => {
      const { server, open } = phone(keepOnDisk ? { keepOnDisk: true } : {});
      const session = await open();
      session.start();
      await team(session, server);
      await session.client.settleLines();
      await until(() => session.status.lines.get('Luke 1').awaitingResponse.length === 1);
      const line = session.status.lines.get('Luke 1');
      expect(line).toMatchObject({ recorded: true, latest: { n: 1, by: 'akol' } });
      expect(line.people).toEqual(['akol', 'lead']);
      expect(session.status.lines.get('Luke 2')).toMatchObject({ recorded: false, drafting: true, draftsBy: { akol: expect.any(String) } });
      expect([...session.status.lines.worked()].sort()).toEqual(['Luke 1', 'Luke 2']);
      // The Inbox: lead's review of akol's version, and lead's request.
      expect((await session.updatesFor('akol')).map((u) => u.id).sort()).toEqual(['request:q1', 'review:r1']);
      expect(await session.updatesFor('nobody')).toEqual([]);
      expect(await session.passagesLinkingTerm('logos')).toEqual(['Luke 1']);
      expect(await session.passageOfTake('d2')).toBe('Luke 2');
      session.close();
    });
  }

  for (const keepOnDisk of [false, true]) {
    it(`each reply to a person's note reaches their Inbox (LAN-727, ${keepOnDisk ? 'kept on disk' : 'kept in memory'})`, async () => {
      const { server, open } = phone(keepOnDisk ? { keepOnDisk: true } : {});
      const session = await open();
      session.start();
      await team(session, server);
      await session.append('v1.NoteAdded', { noteId: 'n1', unitId: 'Luke 2', anchor: { kind: 'passage' }, text: 'Which word?' });
      await session.sync();
      const replies = async () => {
        await session.sync();
        await session.client.settleLines();
        return (await session.updatesFor('akol')).filter((u) => u.unitId === 'Luke 2').map((u) => u.id).sort();
      };
      expect(await replies()).toEqual([]);
      await from(server, 'lead', 'v1.NoteAdded', { noteId: 'n2', unitId: 'Luke 2', anchor: { kind: 'passage', replyTo: 'n1' }, text: 'This one.' });
      expect(await replies()).toEqual(['reply:n2']);
      // A second one changes the passage's line too, or a language kept on disk would not read the passage again.
      await from(server, 'lead', 'v1.NoteAdded', { noteId: 'n3', unitId: 'Luke 2', anchor: { kind: 'passage', replyTo: 'n1' }, text: 'Or that one.' });
      expect(await replies()).toEqual(['reply:n2', 'reply:n3']);
      session.close();
    });
  }

  it('reads an Inbox passage from disk again only when its line changed', async () => {
    const { server, store, open } = phone({ keepOnDisk: true });
    const session = await open();
    session.start();
    await team(session, server);
    await session.client.settleLines();
    await session.updatesFor('akol');
    let reads = 0;
    const keptByUnit = store.keptByUnit.bind(store);
    store.keptByUnit = (...a) => { reads += 1; return keptByUnit(...a); };
    await session.updatesFor('akol');
    expect(reads).toBe(0);
    await from(server, 'lead', 'v1.RequestWithdrawn', { requestId: 'q1' });
    await session.sync();
    await session.client.settleLines();
    reads = 0;
    expect((await session.updatesFor('akol')).map((u) => u.id).sort()).toEqual(['request:q1', 'review:r1']);
    expect(reads).toBe(1);
    session.close();
  });
});

describe('LanguageSession: when diagnostics may go', () => {
  const recording = { recordingId: 'r1', unitId: 'Luke 1', kind: 'target' as const, cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' as const }] };

  it('an upload that fails every time holds diagnostics back only until it has been tried', async () => {
    // Why: uploads retry forever, and diagnostics waited for them to finish.
    // One recording the server always refused stopped every delivery from
    // that phone, the one phone support most needed to hear from.
    const settled: number[] = [];
    let recording_ = true;
    const tried: string[] = [];
    const { files, open } = phone({
      upload: async (ref) => { tried.push(ref.hash); throw new Error('http 500'); },
      isDeferred: () => recording_,
      onSettled: ({ blobsWanted }) => settled.push(blobsWanted)
    });
    const session = await open();
    session.start();
    files.put('h1', 10);
    await session.append('v1.RecordingAdded', recording);
    // The worker counts the file on a pass, and its first pass after a change
    // waits out a 2 s debounce: waiting for that raced `until`'s own 2 s. Run
    // the pass now; while recording it only counts the file and holds it.
    session.triggerUpload();
    await until(() => session.status.pendingUp === 1);
    // Still recording: the upload has not had its turn, so nothing goes.
    await session.sync();
    await new Promise((r) => setTimeout(r, 20));
    expect(tried).toEqual([]);
    expect(settled).toEqual([]);

    recording_ = false;
    session.triggerUpload();
    await until(() => tried.length === 1);
    await session.sync();
    await until(() => settled.length === 1);
    expect(session.status.pendingUp).toBe(1);
    session.close();
  });

  it('a refusal is an answer: diagnostics go though the work cannot', async () => {
    // Why: a refused phone keeps its outbox for good (invariant 1), so
    // "outbox empty" never came, and its diagnostics, which say why, never went.
    const settled: number[] = [];
    const { server, open } = phone({ onSettled: ({ blobsWanted }) => settled.push(blobsWanted) });
    const session = await open();
    await session.append('v1.UnitAdded', unit('Luke 1'));
    server.refuse = 'not a member';
    await session.sync();
    expect(settled).toEqual([0]);
    session.close();
  });

  it('never while offline', async () => {
    const settled: number[] = [];
    const { server, open } = phone({ onSettled: ({ blobsWanted }) => settled.push(blobsWanted) });
    const session = await open();
    server.offline = true;
    await session.sync();
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toEqual([]);
    session.close();
  });
});

describe('LanguageSession: uploads keep moving while sync runs again and again', () => {
  /** A store like a browser's: one lock for every read and write, each a few ms. */
  function lockedStore() {
    const inner = new MemoryStore();
    let lock: Promise<unknown> = Promise.resolve();
    const exclusive = <T,>(fn: () => Promise<T>): Promise<T> => {
      const next = lock.then(async () => { await new Promise((r) => setTimeout(r, 8)); return fn(); });
      lock = next.catch(() => {});
      return next;
    };
    return new Proxy(inner, {
      get: (t, k) => {
        const v = (t as unknown as Record<string, unknown>)[k as string];
        return typeof v === 'function' ? (...a: unknown[]) => exclusive(() => (v as (...x: unknown[]) => Promise<unknown>).apply(t, a)) : v;
      }
    });
  }

  for (const keepOnDisk of [false, true]) {
    it(`a recording goes up between syncs (${keepOnDisk ? 'kept on disk' : 'kept in memory'})`, async () => {
      // Why: an upload waits while a pull runs. A work list read from the
      // phone's table each time waited behind the sync's own writes, and by
      // then the next sync had started: on the web UI tests, whose probe
      // syncs again and again, a recording made offline never went up.
      const { files, uploaded, open } = phone({ store: lockedStore(), keepOnDisk });
      const session = await open();
      session.start();
      files.put('h1', 10);
      await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
      const started = Date.now();
      while (!uploaded.includes('h1') && Date.now() - started < 3000) await session.sync();
      session.close();
      expect(uploaded).toContain('h1');
    });
  }
});

describe('LanguageSession: the open record', () => {
  it('times a first open from opening to the first full pull, once', async () => {
    // Why: "the language takes forever to open" was the report support could
    // least answer: offline spells, a snapshot and folds all looked alike.
    const diagStore = new MemoryDiagStore();
    const wall = { t: 0 };
    let id = 0;
    const diag = new Diagnostics({ store: diagStore, newId: () => `d${++id}`, now: () => wall.t });
    const { server, open } = phone({
      client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}`, diag, now: () => wall.t }
    });
    const session = await open();
    server.offline = true;
    await session.sync();
    server.offline = false;
    wall.t += 60_000;
    await session.sync();
    await session.sync();
    await diag.settle();
    const opens = diagStore.records.filter((r) => r.kind === 'open');
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({ orgId: 'org1', streamId: 'luke', t: { cold: 'yes' }, n: { syncs: 2, pulled: 0 } });
    expect(opens[0]!.n.ms).toBeGreaterThanOrEqual(60_000);
    expect(diagStore.records.find((r) => r.kind === 'load')?.t.reason).toBe('open');
    session.close();
  });
});

describe('LanguageSession: its part of the device record', () => {
  it('counts recordings waiting to go up and how long the oldest has waited since it was recorded', async () => {
    // Why: "my recordings never upload" needs how many and since when, and a
    // phone restarted since must not reset the age.
    const wall = { t: 0 };
    const { files, open } = phone({
      upload: async () => { throw new Error('http 500'); },
      client: { clock: new HlcClock('phone', () => wall.t), newId: () => `e${(wall.t += 1)}`, now: () => wall.t }
    });
    const session = await open();
    expect(session.probe()).toEqual({ uploadsWaiting: 0 });
    files.put('h1', 10);
    await session.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'Luke 1', kind: 'target', cards: [{ hash: 'h1', durationMs: 1000, format: 'm4a' }] });
    wall.t += 90 * 60_000;
    expect(session.probe()).toMatchObject({ uploadsWaiting: 1, oldestUnsentMin: 90 });
    session.close();
  });
});
