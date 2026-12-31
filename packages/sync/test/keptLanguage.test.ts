import { DatabaseSync } from 'node:sqlite';
import {
  buildIndexes, derivePassage, emptyLanguageState, foldLanguage, HlcClock, newCommandId, REDUCER_VERSION, keptVerdict, languageLines, LINES_VERSION, PART_OF_KIND, putEntry, referencedBlobs, updatesFor, withOwnParts,
  type LanguageState
} from '@langquest-next/core';
import { PART_KINDS } from '../src/keptLanguage';
import { MemoryStore } from '../src/memoryStore';
import { SqliteStore, type SqlDriver } from '../src/sqliteStore';
import type { EventStore } from '../src/types';
import { nearbyClient } from '../src/nearbyClient';
import { keptCheckpointVersion, LANGUAGE_MATERIALIZER, SyncClient, type Materializer } from '../src/syncClient';
import { LanguageFiles } from '../src/languageFiles';
import { FakeServer } from '../src/testing/fakeServer';
import { intakeFor, signerOf, teammate } from './nearbyFixtures';

/**
 * A big language keeps each passage's records (recordings, versions,
 * reviews, notes, requests and the rest) and the file verdicts on the
 * phone, not in memory, and holds in memory only the passages a screen has
 * open, with a line per passage for lists (decisions.md 143). Why these tests: memory must shrink without the
 * phone's language ever differing from what folding everything in memory
 * gives, whatever order things arrive in, and without losing anything to a
 * dropped link, an old checkpoint or a redaction.
 */
type Lang = LanguageState;
let ids = 0;

/** node:sqlite, the test twin of the phone's driver: the kept table's SQL runs for real. */
function sqlite(): EventStore {
  const db = new DatabaseSync(':memory:');
  const driver: SqlDriver = {
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[],
    transaction: async (fn) => { db.exec('begin'); try { await fn(driver); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; } }
  };
  let opened: Promise<SqliteStore> | null = null;
  const store = () => (opened ??= SqliteStore.open(driver));
  // Every method waits for the schema, so the store can be handed over at once.
  return new Proxy({} as EventStore, { get: (_t, k) => async (...a: unknown[]) => ((await store()) as unknown as Record<string, (...x: unknown[]) => unknown>)[k as string]!(...a) });
}

/** Each test runs on both stores: the memory twin, and SQLite as the phone runs it. */
let makeStore: () => EventStore = () => new MemoryStore();

function phone(server: FakeServer, deviceId: string, actorId: string, opts: { keepOnDisk?: boolean; checkpointEvery?: number; pullPageSize?: number; store?: EventStore; build?: string; materializer?: Materializer<Lang>; sweepPauseMs?: number } = {}) {
  const store = opts.store ?? makeStore();
  const client = new SyncClient({
    orgId: 'org1', streamId: 'p1', actorId, deviceId, store, transport: server.transportFor(),
    clock: new HlcClock(deviceId, () => ++ids), newId: () => `${deviceId}-${++ids}`, nearby: nearbyClient(),
    ...(opts.keepOnDisk ? { keepOnDisk: true } : {}),
    ...(opts.checkpointEvery ? { checkpointEvery: opts.checkpointEvery } : {}),
    ...(opts.pullPageSize ? { pullPageSize: opts.pullPageSize } : {}),
    ...(opts.build ? { build: opts.build } : {}),
    ...(opts.materializer ? { materializer: opts.materializer } : {}),
    ...(opts.sweepPauseMs !== undefined ? { sweepPauseMs: opts.sweepPauseMs } : {})
  });
  return { client, store };
}

/** The language as a phone that keeps records on disk has it: memory combined with everything kept. */
async function whole(c: SyncClient, store: EventStore): Promise<Lang> {
  const s = withOwnParts(structuredClone(c.getState()) as Lang);
  for (const kind of PART_KINDS) {
    for (const row of await store.keptAll('org1', 'p1', kind)) putEntry(s, PART_OF_KIND.get(kind)!, row.id, JSON.parse(row.json));
  }
  for (const row of await store.keptAll('org1', 'p1', 'file')) {
    const kept = JSON.parse(row.json) as Lang['blobs'][string];
    const here = s.blobs[row.id];
    s.blobs[row.id] = here ? keptVerdict(kept, here) : kept;
  }
  return s;
}
const comparable = (s: Lang) => ({ ...s, appliedEventIds: {} });

/**
 * A round of everything a team does to a few passages, from one phone:
 * versions, reviews and their answers, requests and withdrawals,
 * departures and undos, notes with voice, key-term ties, releases, study
 * marks, verse marks, references. Some arrive before what they hang on.
 */
async function work(c: SyncClient, tag: string, units: string[]) {
  const [a, b] = units as [string, string];
  await c.append('v1.TakeComposed', { takeId: `t-${tag}`, unitId: a, cardHashes: [`c-${tag}`], parentTakeId: null });
  await c.append('v1.TakeSubmitted', { takeId: `t-${tag}` });
  await c.append('v1.ReviewRecorded', { reviewId: `rv-${tag}`, takeId: `t-${tag}`, kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'slower', commentBlobHash: `cv-${tag}` });
  await c.append('v1.TakeComposed', { takeId: `t2-${tag}`, unitId: a, cardHashes: [`c2-${tag}`], parentTakeId: `t-${tag}` });
  await c.append('v1.TakeSubmitted', { takeId: `t2-${tag}` });
  await c.append('v1.ResponseRecorded', { takeId: `t2-${tag}`, respondsToTakeId: `t-${tag}`, note: 'slowed down' });
  await c.append('v1.TakeComposed', { takeId: `d-${tag}`, unitId: b, cardHashes: [`dc-${tag}`], parentTakeId: null });
  await c.append('v1.RequestMade', { requestId: `q-${tag}`, unitId: a, what: 'review', kindId: 'community', profileId: 'lead' });
  await c.append('v1.RequestMade', { requestId: `q2-${tag}`, unitId: b, what: 'record', profileId: 'r1', noteBlobHash: `qv-${tag}` });
  await c.append('v1.RequestWithdrawn', { requestId: `q2-${tag}` });
  await c.append('v1.DepartureUndone', { departureId: `dep-${tag}` });
  await c.append('v1.DepartureRecorded', { departureId: `dep-${tag}`, unitId: b, type: 'skip', kindId: 'peer', reason: 'no peer' });
  await c.append('v1.NoteAdded', { noteId: `n-${tag}`, unitId: b, anchor: { kind: 'passage' }, text: 'hm', blobHash: `nv-${tag}` });
  await c.append('v1.KeyTermLinked', { takeId: `t2-${tag}`, termId: 'logos', note: 'word' });
  await c.append('v1.VersionReleased', { takeId: `t2-${tag}`, channel: 'web', live: true });
  await c.append('v1.StudyStepMarked', { unitId: a, guideId: 'fia:g1', stepId: 's1', done: true });
  await c.append('v1.CardVerseSet', { unitId: a, hash: `c2-${tag}`, mark: 'next' });
  await c.append('v1.PassageReferenceLinked', { unitId: a, itemId: 'bsb', linked: true });
  await c.append('v1.ReferencesUsed', { unitId: a, reviewId: `rv-${tag}`, items: [{ itemId: 'bsb', name: 'BSB', kind: 'source', opened: true }] });
  // Archived before it was ever composed (another phone's compose arrives later), and an undo of a departure nobody made.
  await c.append('v1.TakeArchived', { takeId: `late-${tag}` });
  await c.append('v1.DepartureUndone', { departureId: `never-${tag}` });
}

/** Each passage's line, a lists' view, compared by value. */
function linesOf(lines: { get(u: string): unknown }, units: string[]) {
  return Object.fromEntries(units.map((u) => [u, JSON.parse(JSON.stringify(lines.get(u)))]));
}

/** A language with `n` passages, each with a recording whose file the server stored. */
async function language(server: FakeServer, n: number) {
  const lead = phone(server, 'dA', 'lead');
  await lead.client.load();
  for (let i = 0; i < n; i++) {
    await lead.client.append('v1.UnitAdded', { unitId: `u${i}`, parentUnitId: null, kind: 'passage', label: `P${i}`, order: `a${String(i).padStart(3, '0')}` });
    await lead.client.append('v1.RecordingAdded', { recordingId: `r${i}`, unitId: `u${i}`, kind: 'target', cards: [{ hash: `h${i}`, durationMs: 1000 + i }] });
  }
  await lead.client.sync();
  for (let i = 0; i < n; i++) server.storeBlob('org1', 'p1', `h${i}`, 100 + i);
  return lead;
}

describe.each([['memory', () => new MemoryStore() as EventStore], ['SQLite', sqlite]] as const)('on the %s store', (_name, make) => {
beforeEach(() => { makeStore = make; });

describe('nearby rows', () => {
  /** Work by Sam on `u1` and `u2`, with every id naming him, as a current build writes it. */
  async function nearbyWork(c: SyncClient, tag: string) {
    const by = (name: string) => newCommandId('sam', `${name}-${tag}`);
    await c.append('v1.RecordingAdded', { recordingId: by('r'), unitId: 'u1', kind: 'target', cards: [{ hash: `h-${tag}`, durationMs: 1000 }] });
    await c.append('v1.TakeComposed', { takeId: by('t'), unitId: 'u1', cardHashes: [`h-${tag}`], parentTakeId: null });
    await c.append('v1.TakeSubmitted', { takeId: by('t') });
    await c.append('v1.ReviewRecorded', { reviewId: by('rv'), takeId: by('t'), kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'slower' });
    await c.append('v1.RequestMade', { requestId: by('q'), unitId: 'u2', what: 'record', profileId: 'r1' });
    await c.append('v1.NoteAdded', { noteId: by('n'), unitId: 'u2', anchor: { kind: 'passage' }, text: 'hm' });
    await c.append('v1.DepartureRecorded', { departureId: by('dep'), unitId: 'u2', type: 'skip', kindId: 'peer', reason: 'no peer' });
    await c.append('v1.NoteWithdrawn', { noteId: by('n') });
  }

  it.each([['in order', [0, 1, 2]], ['newest first', [2, 1, 0]], ['with a page again', [1, 0, 1, 2, 0]]] as const)('agrees with a phone that keeps everything in memory, %s, through a checkpoint and a relaunch', async (_how, order) => {
    const server = new FakeServer();
    await language(server, 3);
    const sam = await teammate('sam');
    const author = phone(server, sam.deviceId, 'sam', { store: new MemoryStore() });
    await author.client.load();
    await author.client.pull();
    const pages = [];
    for (let i = 0; i < 3; i++) {
      await nearbyWork(author.client, `t${i}`);
      await author.client.signUnsigned(signerOf(sam));
      pages.push((await author.client.nearbyBatchPage(sam.key, i + 1))!);
    }
    const held = phone(server, 'dM', 'r1', { store: new MemoryStore() });
    const kept = phone(server, 'dK', 'r1', { keepOnDisk: true, checkpointEvery: 2 });
    for (const p of [held, kept]) { await p.client.load(); await p.client.pull(); }
    await kept.client.loadUnits(['u1']);

    for (const at of order) {
      for (const p of [held, kept]) await p.client.receiveNearby(pages[at]!, intakeFor());
    }
    expect(await kept.store.nearbyCount('org1', 'p1')).toBe(24);
    const units = ['u0', 'u1', 'u2'];
    await kept.client.settleLines();
    expect(linesOf(kept.client.passageLines(), units)).toEqual(linesOf(held.client.passageLines(), units));
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(held.client.getState()));

    // A pull past a checkpoint leaves them out of it and holds them still.
    await author.client.append('v1.UnitAdded', { unitId: 'u9', parentUnitId: null, kind: 'passage', label: 'P9', order: 'z' });
    await server.transportFor().append([(await author.store.pending('org1', 'p1')).at(-1)!.event]);
    for (const p of [held, kept]) await p.client.pull();
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(held.client.getState()));

    // A relaunch reads the rows back the same way.
    await kept.client.load();
    await kept.client.settleLines();
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(held.client.getState()));
    expect(linesOf(kept.client.passageLines(), units)).toEqual(linesOf(held.client.passageLines(), units));

    // And once the server has them all, nothing is left nearby, and both still agree.
    await author.client.sync();
    for (const p of [held, kept]) await p.client.sync();
    for (const p of [held, kept]) expect(await p.store.nearbyCount('org1', 'p1')).toBe(0);
    await kept.client.settleLines();
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(held.client.getState()));
    expect(linesOf(kept.client.passageLines(), units)).toEqual(linesOf(held.client.passageLines(), units));
  });

  it('agrees with a phone that keeps everything in memory across a reducer bump, with the rows still waiting for the server', async () => {
    // Why: a new REDUCER_VERSION makes every checkpoint unreadable (decisions.md 110), and nearby rows are in none, so
    // after an update both phones fold them again from the log beside the stream pulled from the start. A kept phone
    // must not lose them to its rebuilt rows, nor hold them twice.
    const server = new FakeServer();
    await language(server, 3);
    const sam = await teammate('sam');
    const author = phone(server, sam.deviceId, 'sam', { store: new MemoryStore() });
    await author.client.load();
    await author.client.pull();
    const pages = [];
    for (let i = 0; i < 2; i++) {
      await nearbyWork(author.client, `b${i}`);
      await author.client.signUnsigned(signerOf(sam));
      pages.push((await author.client.nearbyBatchPage(sam.key, i + 1))!);
    }
    const stores = { held: makeStore(), kept: makeStore() };
    const open = (materializer?: Materializer<Lang>) => ({
      held: phone(server, 'dM', 'r1', { store: stores.held, checkpointEvery: 2, ...(materializer ? { materializer } : {}) }),
      kept: phone(server, 'dK', 'r1', { store: stores.kept, keepOnDisk: true, checkpointEvery: 2, ...(materializer ? { materializer } : {}) })
    });
    const before = open();
    for (const p of [before.held, before.kept]) {
      await p.client.load();
      await p.client.pull();
      for (const page of pages) await p.client.receiveNearby(page, intakeFor());
    }
    expect((await before.kept.client.inspect()).checkpointSeq).toBeGreaterThan(0);
    const units = ['u0', 'u1', 'u2'];
    const agree = async (o: ReturnType<typeof open>) => {
      await o.kept.client.settleLines();
      expect(comparable(await whole(o.kept.client, o.kept.store))).toEqual(comparable(o.held.client.getState()));
      expect(linesOf(o.kept.client.passageLines(), units)).toEqual(linesOf(o.held.client.passageLines(), units));
    };
    await agree(before);

    // The update: the same stores, a reducer that cannot read either checkpoint, and no server snapshot for it yet.
    const after = open({ ...LANGUAGE_MATERIALIZER, version: LANGUAGE_MATERIALIZER.version + 1 } as Materializer<Lang>);
    for (const p of [after.held, after.kept]) await p.client.load();
    for (const p of [after.held, after.kept]) expect(await p.store.nearbyCount('org1', 'p1')).toBe(16);
    await agree(after);
    for (const p of [after.held, after.kept]) await p.client.pull();
    await agree(after);

    // Once the server has them, nothing is left nearby, and both are the server's fold.
    await author.client.sync();
    for (const p of [after.held, after.kept]) await p.client.sync();
    for (const p of [after.held, after.kept]) expect(await p.store.nearbyCount('org1', 'p1')).toBe(0);
    await agree(after);
    expect(comparable(after.held.client.getState())).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });
});

describe('a language that keeps its recordings on disk', () => {
  it('opens from a server snapshot holding no recordings in memory until a passage opens', async () => {
    const server = new FakeServer();
    await language(server, 40);
    server.makeSnapshot('org1', 'p1');
    server.chunkChars = 500;
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true });
    await client.load();
    await client.pull();
    const s = client.getState();
    expect(Object.keys(s.units)).toHaveLength(40);
    expect(Object.keys(s.recordings)).toHaveLength(0);
    // Every passage's line is there before any list asks, worked out from disk.
    expect(await store.keptCount('org1', 'p1', 'line')).toBe(40);
    expect(client.passageLines().get('u7').worked).toBe(true);
    expect(Object.keys(s.blobs)).toHaveLength(0);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(40);
    expect(await store.keptCount('org1', 'p1', 'file')).toBe(40);

    await client.loadUnits(['u3', 'u4']);
    expect(Object.keys(client.getState().recordings).sort()).toEqual(['r3', 'r4']);
    expect(Object.keys(client.getState().blobs).sort()).toEqual(['h3', 'h4']);
    expect(client.getState().blobs['h3']).toMatchObject({ stored: true, size: 103 });
  });

  it('a pull of the whole log from the start, with no server snapshot, checkpoints as it goes and never holds the language whole', async () => {
    // Why: after a reducer bump the server has no snapshot for the new reducer for a while, and a phone pulls the
    // whole log from the start (decisions.md 110). Checkpoints waited for the tail, so the whole language was folded into
    // memory before its first cut to rows: the 850 MB case on a phone, for a language of Santhali's size.
    const server = new FakeServer();
    await language(server, 60);
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 25, pullPageSize: 10 });
    await client.load();
    await client.loadUnits(['u1']);
    let peak = 0;
    const stop = client.subscribe((s) => { peak = Math.max(peak, Object.keys((s.state as Lang).recordings).length); });
    await client.pull();
    stop();
    // Checkpoints were taken on the way, so memory never held more than a couple of checkpoints' worth of passages.
    expect(peak).toBeLessThan(45);
    expect((await client.inspect()).checkpointSeq).toBe(server.head('org1', 'p1'));
    expect(Object.values(client.getState().recordings).every((r) => r.unitId === 'u1')).toBe(true);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(60);
    // And the language on disk is the server's.
    expect(comparable(await whole(client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('a checkpoint lets go of the guard against applying an event twice, but for the events still in the log', async () => {
    // Why: the live guard kept an id per event pulled in a session, the most a pull of the whole log held
    // (11 MB of 40 in the capped-heap test). A relaunch loads the checkpoint with an empty guard; so may memory.
    const server = new FakeServer();
    await language(server, 60);
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 25, pullPageSize: 10 });
    await client.load();
    // Ours, sent and not yet pulled: its pull at the end must still find it applied.
    const mine = await client.append('v1.RecordingAdded', { recordingId: 'mine', unitId: 'u1', kind: 'target', cards: [{ hash: 'm', durationMs: 9 }] });
    await client.push();
    let peak = 0;
    let keptMine = true;
    const stop = client.subscribe((s) => {
      const guard = (s.state as Lang).appliedEventIds;
      peak = Math.max(peak, Object.keys(guard).length);
      keptMine &&= guard[mine.id] === true;
    });
    await client.pull();
    stop();
    expect(peak).toBeLessThan(45);
    expect(keptMine).toBe(true);
    expect(Object.keys(client.getState().appliedEventIds).sort()).toEqual((await store.all('org1', 'p1')).map((l) => l.event.id).sort());
    expect(comparable(await whole(client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('folds what another client on this device wrote to the open language, past a checkpoint', async () => {
    // Why: New language writes a new language's stream with a client of its own while the language is open
    // (apps/mobile languageWriter.ts). A Whole Bible template is over 2,000 events and its checks come last:
    // the checkpoint's guard counted every event in the log as applied, so the pull past it skipped the
    // checks this client had never folded, and the language asked "Who checks the recordings?" until a reload.
    const server = new FakeServer();
    const store = makeStore();
    const open = phone(server, 'dB', 'lead', { keepOnDisk: true, checkpointEvery: 25, pullPageSize: 10, store });
    await open.client.load();
    const writer = phone(server, 'dB', 'lead', { store });
    await writer.client.load();
    await writer.client.appendMany([
      ...Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, type: 'v1.UnitAdded' as const, payload: { unitId: `n${i}`, parentUnitId: null, kind: 'passage', label: `N${i}`, order: `b${String(i).padStart(3, '0')}` } })),
      { id: 'flow', type: 'v1.FlowSelected' as const, payload: { flowId: 'standard' } }
    ]);
    while ((await writer.client.push()).more) { /* every batch */ }
    await open.client.pull();
    expect(open.client.getState().flow?.value.flowId).toBe('standard');
    expect(comparable(await whole(open.client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('agrees with a phone that keeps everything in memory, through checkpoints, in any order', async () => {
    const server = new FakeServer();
    await language(server, 30);
    const onDisk = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 7 });
    const inMemory = phone(server, 'dC', 'r2', { checkpointEvery: 7 });
    await onDisk.client.load();
    await inMemory.client.load();
    await onDisk.client.loadUnits(['u1']);
    for (let round = 0; round < 3; round++) {
      // Work arrives from someone else, and from this phone, between checkpoints.
      const other = phone(server, `dX${round}`, `t${round}`);
      await other.client.load();
      await other.client.sync();
      for (let i = 0; i < 5; i++) {
        await other.client.append('v1.RecordingAdded', { recordingId: `x${round}-${i}`, unitId: `u${(round * 7 + i) % 30}`, kind: 'target', cards: [{ hash: `x${round}-${i}`, durationMs: 5 }] });
      }
      await other.client.sync();
      server.storeBlob('org1', 'p1', `x${round}-0`, 7);
      await onDisk.client.append('v1.RecordingAdded', { recordingId: `mine${round}`, unitId: 'u1', kind: 'target', cards: [{ hash: `m${round}`, durationMs: 9 }] });
      for (let k = 0; k < 3; k++) { await onDisk.client.sync(); await inMemory.client.sync(); }
    }
    expect(comparable(await whole(onDisk.client, onDisk.store))).toEqual(comparable(inMemory.client.getState()));
    // Memory holds the open passage's recordings, not the language's.
    const inMemoryNow = Object.values(onDisk.client.getState().recordings);
    expect(inMemoryNow.length).toBeLessThan(10);
    expect(inMemoryNow.every((r) => r.unitId === 'u1')).toBe(true);
  });

  it('keeps versions, reviews, notes and requests per passage, and agrees with memory on every passage and line', async () => {
    const server = new FakeServer();
    await language(server, 12);
    await (async () => {
      const lead = phone(server, 'dL', 'lead');
      await lead.client.load();
      await lead.client.sync();
      await lead.client.append('v1.FlowSelected', { flowId: 'f', name: 'F' });
      await lead.client.append('v1.FlowStepSet', { stepId: 'f/s1', order: 's0', kindIds: ['peer'], checkpoint: false });
      await lead.client.append('v1.FlowStepSet', { stepId: 'f/s2', order: 's1', kindIds: ['community'], checkpoint: true });
      await lead.client.sync();
    })();
    const onDisk = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 9 });
    const inMemory = phone(server, 'dC', 'r2', { checkpointEvery: 9 });
    await onDisk.client.load();
    await inMemory.client.load();
    await onDisk.client.loadUnits(['u2']);
    for (let round = 0; round < 4; round++) {
      const other = phone(server, `dX${round}`, `t${round}`);
      await other.client.load();
      await other.client.sync();
      await work(other.client, `x${round}`, [`u${round}`, `u${round + 4}`]);
      await other.client.sync();
      server.storeBlob('org1', 'p1', `nv-x${round}`, 50);
      // This phone works on the passage it has open, and on one it does not.
      await work(onDisk.client, `m${round}`, ['u2', `u${round + 8}`]);
      for (let k = 0; k < 3; k++) { await onDisk.client.sync(); await inMemory.client.sync(); }
      // The other phone's compose of the take archived first, a round later.
      if (round > 0) {
        await other.client.append('v1.TakeComposed', { takeId: `late-x${round - 1}`, unitId: 'u11', cardHashes: ['lc'], parentTakeId: null });
        await other.client.sync();
      }
    }
    for (let k = 0; k < 3; k++) { await onDisk.client.sync(); await inMemory.client.sync(); }
    const full = inMemory.client.getState();
    expect(comparable(await whole(onDisk.client, onDisk.store))).toEqual(comparable(full));

    // Memory holds the open passage's versions and what came since the last checkpoint, not the language's.
    // (A take archived before anyone composed it has no passage yet and waits in memory.)
    const takesHere = Object.values(onDisk.client.getState().takes);
    expect(takesHere.filter((t) => t.unitId !== 'u2' && t.unitId !== '').length).toBeLessThanOrEqual(2);
    expect(Object.keys(full.takes).length).toBeGreaterThan(takesHere.length + 5);

    // Every passage's line, as lists read it, is memory's.
    await onDisk.client.settleLines();
    const units = Object.keys(full.units);
    expect(linesOf(onDisk.client.passageLines(), units)).toEqual(linesOf(languageLines(full), units));
    expect([...onDisk.client.passageLines().worked()].sort()).toEqual([...languageLines(full).worked()].sort());

    // A screen that reads a few passages from disk reads them as memory would.
    const view = await onDisk.client.withPassages(['u1', 'u5', 'u9']);
    const idx = buildIndexes(full);
    for (const u of ['u1', 'u5', 'u9']) expect(derivePassage(view, u)).toEqual(derivePassage(full, u, idx));
    expect(updatesFor(view, 'lead').filter((x) => ['u1', 'u5', 'u9'].includes(x.unitId)))
      .toEqual(updatesFor(full, 'lead').filter((x) => ['u1', 'u5', 'u9'].includes(x.unitId)));
    // And knows which of their files the server stored, though memory keeps only the verdicts its own records name.
    const files = [...referencedBlobs(view).keys()];
    expect(files.filter((h) => !onDisk.client.getState().blobs[h]).length).toBeGreaterThan(0);
    for (const h of files) expect(view.blobs[h], h).toEqual(full.blobs[h]);

    // Opening a passage brings its whole record back.
    await onDisk.client.loadUnits(['u5']);
    expect(onDisk.client.isLoaded('u5')).toBe(true);
    expect(derivePassage(onDisk.client.getState(), 'u5')).toEqual(derivePassage(full, 'u5', idx));
  });

  for (const order of ['insertion', 'jsonb', 'reversed'] as const) {
    it(`a first download reads a whole team's work in ${order} key order, with what waits for what it hangs on`, async () => {
      // Why: the server's snapshot text is jsonb, whose keys are ordered by length (decision 89), not as the
      // fold wrote them, and its pieces are cut anywhere. Entries that hang on a take, review, departure, request
      // or note must find their passage whichever comes first in the text; entries that hang on nothing that
      // arrived (a take archived before its compose, an undo of a departure nobody made) stay with the
      // checkpoint; and key-term links are rows per take and term (decisions.md 143).
      const server = new FakeServer();
      await language(server, 12);
      for (let round = 0; round < 3; round++) {
        const other = phone(server, `dX${round}`, `t${round}`);
        await other.client.load();
        await other.client.sync();
        await work(other.client, `x${round}`, [`u${round}`, `u${round + 4}`]);
        await other.client.append('v1.KeyTermLinked', { takeId: `t-x${round}`, termId: 'grace' });
        await other.client.append('v1.ReviewWithdrawn', { reviewId: `rv-x${round}` });
        await other.client.append('v1.NoteWithdrawn', { noteId: `n-x${round}` });
        await other.client.sync();
      }
      server.makeSnapshot('org1', 'p1');
      server.keyOrder = order;
      server.chunkChars = 701;
      const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true });
      await client.load();
      await client.pull();
      const full = foldLanguage(server.stream('org1', 'p1'), emptyLanguageState());
      expect(comparable(await whole(client, store))).toEqual(comparable(full));
      expect(await store.keptCount('org1', 'p1', 'termLink')).toBe(6);
      expect(await store.keptCount('org1', 'p1', 'withdrawnReview')).toBe(3);
      expect(await store.keptCount('org1', 'p1', 'withdrawnNote')).toBe(3);
      // What hangs on nothing that arrived waits with the checkpoint, in memory.
      expect(Object.keys(client.getState().takes).sort()).toEqual(['late-x0', 'late-x1', 'late-x2']);
      expect(Object.keys(client.getState().undoneDepartures).sort()).toEqual(['never-x0', 'never-x1', 'never-x2']);
      const units = Object.keys(full.units);
      expect(linesOf(client.passageLines(), units)).toEqual(linesOf(languageLines(full), units));
    });
  }

  /** What the language is with this phone's unsent work in it: every event the server has, and those still here. */
  const withUnsent = async (server: FakeServer, c: SyncClient) => foldLanguage([...server.stream('org1', 'p1'), ...(await c.inspect()).pending.map((l) => l.event)], emptyLanguageState());

  it('reading passage after passage on a quiet language lets go of them, and keeps any work not yet sent', async () => {
    // Why: memory lets go of passages only at a checkpoint, which a quiet language never pulls enough to take, so
    // a reader's memory grew with every passage opened, and what memory names was worked out again over all of
    // it at each open (performance-audit-2026-10-26.md item 13).
    const server = new FakeServer();
    await language(server, 80);
    server.makeSnapshot('org1', 'p1');
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true });
    await client.load();
    await client.pull();
    for (let i = 0; i < 70; i++) await client.loadUnits([`u${i}`]);
    // Twelve open, and at most four times that taken in since the last time memory let go.
    const bound = 12 * 4 + 1;
    expect(Object.keys(client.getState().recordings).length).toBeLessThanOrEqual(bound);
    expect(Object.keys(client.getState().blobs).length).toBeLessThanOrEqual(bound);
    expect(Object.keys(client.getState().recordings)).toEqual(expect.arrayContaining(['r69', 'r58']));
    expect(comparable(await whole(client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
    // With work not sent, it lets go all the same, but for that work: a day's recording with no connection reads as many.
    server.offline = true;
    await client.append('v1.RecordingAdded', { recordingId: 'mine', unitId: 'u2', kind: 'target', cards: [{ hash: 'hm', durationMs: 9 }] });
    await client.append('v1.CardVerseSet', { unitId: 'u3', hash: 'h3', mark: 'next' });
    for (let i = 0; i < 70; i++) {
      await client.loadUnits([`u${(i + 10) % 80}`]);
      expect(Object.keys(client.getState().recordings).length).toBeLessThanOrEqual(bound + 1);
    }
    expect(Object.keys(client.getState().blobs).length).toBeLessThanOrEqual(bound);
    expect(client.getState().recordings['mine']).toBeDefined();
    expect(client.getState().cardVerses!['u3']).toBeDefined();
    expect(comparable(await whole(client, store))).toEqual(comparable(await withUnsent(server, client)));
    server.offline = false;
    await client.sync();
    expect(comparable(await whole(client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('lets go with everything a team does still unsent in the passages it lets go of, and the language and its lines stay as memory has them', async () => {
    // Why: unsent work is in no checkpoint, so letting go of any of it loses it from the screen until a relaunch. The
    // work here changes records already on disk as well as adding its own, and some of it hangs on what is not here yet.
    const server = new FakeServer();
    await language(server, 80);
    const lead = phone(server, 'dL', 'lead');
    await lead.client.load();
    await lead.client.sync();
    await work(lead.client, 'theirs', ['u2', 'u3']);
    await lead.client.sync();
    const kept = phone(server, 'dK', 'r1', { keepOnDisk: true, checkpointEvery: 20 });
    const held = phone(server, 'dM', 'r1', { store: new MemoryStore() });
    for (const p of [kept, held]) { await p.client.load(); await p.client.pull(); }
    await kept.client.loadUnits(['u2', 'u3']);
    // A newer word on a file than its row has, since the last checkpoint, of a passage not open.
    server.storeBlob('org1', 'p1', 'h0', 999);
    await kept.client.pull();
    server.offline = true;
    await work(kept.client, 'mine', ['u3', 'u2']);
    // On records of the others', which are on disk: an answer to a request, a version archived, a note taken back.
    await kept.client.append('v1.TakeArchived', { takeId: 't-theirs' });
    await kept.client.append('v1.RequestWithdrawn', { requestId: 'q-theirs' });
    await kept.client.append('v1.NoteWithdrawn', { noteId: 'n-theirs' });
    await kept.client.append('v1.CardVerseSet', { unitId: 'u2', hash: 'c2-theirs', mark: 'join' });
    for (let i = 10; i < 75; i++) await kept.client.loadUnits([`u${i}`]);
    expect(Object.keys(kept.client.getState().recordings).length).toBeLessThanOrEqual(12 * 4 + 1);
    const expected = await withUnsent(server, kept.client);
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(expected));
    // What a list reads, and a passage opened again.
    await kept.client.settleLines();
    const units = Array.from({ length: 80 }, (_, i) => `u${i}`);
    expect(linesOf(kept.client.passageLines(), units)).toEqual(linesOf(languageLines(expected), units));
    await kept.client.loadUnits(['u2', 'u3']);
    const open = kept.client.getState();
    expect(JSON.parse(JSON.stringify(derivePassage(open, 'u2')))).toEqual(JSON.parse(JSON.stringify(derivePassage(expected, 'u2'))));
    expect(open.notes['n-theirs']).toEqual(expected.notes['n-theirs']);
    // And it all goes out, and ends as the server has it.
    server.offline = false;
    await kept.client.sync();
    await kept.client.settleLines();
    expect(comparable(await whole(kept.client, kept.store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('lets go of nothing when someone records while it works out what it may let go of', async () => {
    // Why: what is unsent is read from the log, and a record made after that is not in it. Letting go then would lose
    // the work from the screen, though the log has it.
    const server = new FakeServer();
    const lead = await language(server, 80);
    await lead.client.append('v1.CardVerseSet', { unitId: 'u0', hash: 'theirs', mark: 'next' });
    await lead.client.sync();
    const store = makeStore();
    let during: (() => Promise<unknown>) | null = null;
    const slow = new Proxy(store, { get: (t, k) => async (...a: unknown[]) => {
      const run = during;
      if (k === 'keptById' && a[2] === 'recording' && run) { during = null; await run(); }
      return (t as unknown as Record<string, (...x: unknown[]) => unknown>)[k as string]!(...a);
    } });
    const { client } = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 20, store: slow });
    await client.load();
    await client.pull();
    server.offline = true;
    await client.append('v1.CardVerseSet', { unitId: 'u79', hash: 'h79', mark: 'next' });
    let marked = 0;
    for (let i = 0; i < 75; i++) {
      during = async () => { marked += 1; await client.append('v1.CardVerseSet', { unitId: 'u0', hash: `mine${marked}`, mark: 'join' }); };
      await client.loadUnits([`u${i}`]);
    }
    during = null;
    expect(marked).toBeGreaterThan(0);
    expect(comparable(await whole(client, store))).toEqual(comparable(await withUnsent(server, client)));
  });

  it('a checkpoint taken with work not yet sent keeps the passages on disk and the unsent work in the log', async () => {
    // Why: with events still to send, the live state is not the confirmed fold, so a checkpoint folds the
    // confirmed log onto the last checkpoint instead (the slow path). For a language kept on disk that state
    // must be cut too, or the checkpoint would hold every passage again (decisions.md 143).
    const server = new FakeServer();
    await language(server, 20);
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 5 });
    await client.load();
    await client.pull();
    // Offline, this phone records in a passage; meanwhile others add work the next pull brings.
    server.offline = true;
    await client.append('v1.RecordingAdded', { recordingId: 'mine', unitId: 'u3', kind: 'target', cards: [{ hash: 'hm', durationMs: 9 }] });
    server.offline = false;
    const other = phone(server, 'dX', 't0');
    await other.client.load();
    await other.client.sync();
    for (let i = 0; i < 8; i++) {
      await other.client.append('v1.RecordingAdded', { recordingId: `o${i}`, unitId: `u${i + 10}`, kind: 'target', cards: [{ hash: `ho${i}`, durationMs: 5 }] });
    }
    await other.client.sync();
    // A pull alone: the recording made here is still unsent when the checkpoint is taken.
    await client.pull();
    expect((await client.inspect()).pending).toHaveLength(1);
    const checkpoint = JSON.parse((await store.meta('snapshot:org1/p1'))!) as { serverSeq: number; state: Lang };
    expect(checkpoint.serverSeq).toBe(server.head('org1', 'p1'));
    expect(Object.keys(checkpoint.state.recordings)).toEqual([]);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(28);
    expect(await store.keptById('org1', 'p1', 'recording', ['mine'])).toHaveLength(0);
    // Memory lets go of what that put on disk: a phone that cannot send holds no more for pulling than one that can.
    expect(Object.keys(client.getState().recordings)).toEqual(['mine']);
    expect(Object.keys(client.getState().appliedEventIds)).toHaveLength(1);
    expect(comparable(await whole(client, store))).toEqual(comparable(await withUnsent(server, client)));
    // The unsent recording is in the fold, and goes out and onto disk with the next sync and checkpoint.
    expect(client.getState().recordings['mine']).toBeDefined();
    await client.sync();
    const full = foldLanguage(server.stream('org1', 'p1'), emptyLanguageState());
    expect(comparable(await whole(client, store))).toEqual(comparable(full));
  });

  it('a checkpoint taken with work not yet sent combines a passage open on screen with its kept rows', async () => {
    // Why: the slow path folds the last checkpoint and the confirmed tail, and a checkpoint holds no records, so an
    // entry in that fold has only what the tail said. A passage open on screen must not have its rows replaced by that.
    const server = new FakeServer();
    const lead = await language(server, 20);
    await lead.client.append('v1.CardVerseSet', { unitId: 'u3', hash: 'first', mark: 'next' });
    for (let i = 0; i < 6; i++) {
      await lead.client.append('v1.RecordingAdded', { recordingId: `b${i}`, unitId: `u${i + 10}`, kind: 'target', cards: [{ hash: `hb${i}`, durationMs: 5 }] });
    }
    await lead.client.sync();
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 5 });
    await client.load();
    await client.pull();
    expect(await store.keptById('org1', 'p1', 'cardVerses', ['u3'])).toHaveLength(1);
    await client.loadUnits(['u3']);
    server.offline = true;
    await client.append('v1.RecordingAdded', { recordingId: 'mine', unitId: 'u5', kind: 'target', cards: [{ hash: 'hm', durationMs: 9 }] });
    server.offline = false;
    // Someone marks another card in that passage, and enough other work follows that the next pull takes a checkpoint.
    await lead.client.append('v1.CardVerseSet', { unitId: 'u3', hash: 'second', mark: 'join' });
    for (let i = 0; i < 8; i++) {
      await lead.client.append('v1.RecordingAdded', { recordingId: `o${i}`, unitId: `u${i + 10}`, kind: 'target', cards: [{ hash: `ho${i}`, durationMs: 5 }] });
    }
    await lead.client.sync();
    await client.pull();
    expect((await client.inspect()).pending).toHaveLength(1);
    await client.sync();
    const full = foldLanguage(server.stream('org1', 'p1'), emptyLanguageState());
    expect(comparable(await whole(client, store))).toEqual(comparable(full));
    // And the row itself, which a later session reads with nothing in memory.
    const [row] = await store.keptById('org1', 'p1', 'cardVerses', ['u3']);
    expect(JSON.parse(row!.json)).toEqual(full.cardVerses!['u3']);
  });

  it('a list reads each passage as the state shows it, without waiting for its line to be worked out', async () => {
    // Why: the web UI suite read the Map as soon as the language showed, and
    // lines worked out a moment later said "Not started" for recorded passages.
    const server = new FakeServer();
    await language(server, 8);
    const other = phone(server, 'dX', 't9');
    await other.client.load();
    await other.client.sync();
    await work(other.client, 'a', ['u1', 'u2']);
    await other.client.sync();
    // A new phone folds the log: everything is in memory, so lines read off it at once.
    const fresh = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 5 });
    await fresh.client.load();
    await fresh.client.sync();
    const units = Object.keys(fresh.client.getState().units);
    const truth = async () => linesOf(languageLines(await whole(fresh.client, fresh.store)), units);
    expect(linesOf(fresh.client.passageLines(), units)).toEqual(await truth());
    // With the passages on disk, a change from elsewhere to one not open shows in its line when the pull is shown.
    expect(await fresh.store.keptCount('org1', 'p1', 'take')).toBeGreaterThan(0);
    await other.client.append('v1.ReviewRecorded', { reviewId: 'late', takeId: 't2-a', kindId: 'peer', outcome: 'looks_good', via: 'app' });
    await other.client.sync();
    await fresh.client.sync();
    expect(fresh.client.isLoaded('u1')).toBe(false);
    expect(linesOf(fresh.client.passageLines(), units)).toEqual(await truth());
  });

  it('works out every line again when the flow changes, and after a restart owes none it forgot', async () => {
    const server = new FakeServer();
    await language(server, 6);
    const store = makeStore();
    const a = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 4, store });
    await a.client.load();
    await a.client.sync();
    await work(a.client, 'w', ['u1', 'u2']);
    await a.client.sync();
    await a.client.settleLines();
    expect(a.client.passageLines().get('u1').steps).toHaveLength(0);
    await a.client.append('v1.FlowSelected', { flowId: 'f', name: 'F' });
    await a.client.append('v1.FlowStepSet', { stepId: 'f/s1', order: 's0', kindIds: ['peer'], checkpoint: false });
    await a.client.sync();
    await a.client.settleLines();
    expect(a.client.passageLines().get('u1').steps).toHaveLength(1);
    expect(a.client.passageLines().get('u1').done).toBe(false);
    // Work, then a checkpoint prunes its events before the lines were worked out: they are still owed after a restart.
    await a.client.append('v1.ReviewRecorded', { reviewId: 'ok', takeId: 't2-w', kindId: 'peer', outcome: 'looks_good', via: 'app' });
    for (let i = 0; i < 5; i++) await a.client.append('v1.UnitAdded', { unitId: `z${i}`, parentUnitId: null, kind: 'passage', label: 'Z', order: `z${i}` });
    await a.client.sync();
    const b = phone(server, 'dB', 'r1', { keepOnDisk: true, store });
    await b.client.load();
    await b.client.settleLines();
    expect(b.client.passageLines().get('u1').done).toBe(true);
    expect(linesOf(b.client.passageLines(), ['u1', 'u2'])).toEqual(linesOf(languageLines(await whole(b.client, store)), ['u1', 'u2']));
  });

  it('a line whose write failed is written on the next try, so the disk never keeps an old line', async () => {
    // Why: a line went into memory before its write. When the write failed (a full disk), the next try found the
    // same line in memory and skipped its row: Map, Progress and My Work showed the old line after a restart.
    const server = new FakeServer();
    await language(server, 6);
    const store = makeStore();
    let failNext = false;
    let failed = 0;
    const full = new Proxy(store, { get: (t, k) => {
      const v = (t as unknown as Record<string, unknown>)[k as string];
      if (k !== 'commit') return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      return async (batch: { kept?: { upsert?: { kind: string }[] } }) => {
        if (failNext && batch.kept?.upsert?.some((r) => r.kind === 'line')) { failNext = false; failed += 1; throw new Error('database or disk is full'); }
        return (v as (b: unknown) => Promise<void>).call(t, batch);
      };
    } });
    const units = ['u1', 'u2', 'u4'];
    const onDisk = async () => Object.fromEntries((await store.keptAll('org1', 'p1', 'line')).filter((r) => units.includes(r.unitId)).map((r) => [r.unitId, JSON.parse(r.json)]));
    const a = phone(server, 'dB', 'r1', { keepOnDisk: true, store: full });
    await a.client.load();
    await a.client.sync();
    await work(a.client, 'w', ['u1', 'u2']);
    await a.client.sync();
    await a.client.settleLines();
    // Every line owed (a new flow), and its write fails once.
    failNext = true;
    await a.client.append('v1.FlowSelected', { flowId: 'f', name: 'F' });
    await a.client.append('v1.FlowStepSet', { stepId: 'f/s1', order: 's0', kindIds: ['peer'], checkpoint: false });
    await a.client.settleLines().catch(() => undefined);
    expect(failed).toBe(1);
    await a.client.settleLines();
    expect(a.client.passageLines().get('u1').steps).toHaveLength(1);
    expect(await onDisk()).toEqual(linesOf(a.client.passageLines(), units));
    // One passage's line owed (a review), and its write fails once.
    failNext = true;
    await a.client.append('v1.ReviewRecorded', { reviewId: 'ok', takeId: 't2-w', kindId: 'peer', outcome: 'looks_good', via: 'app' });
    await a.client.settleLines().catch(() => undefined);
    expect(failed).toBe(2);
    await a.client.settleLines();
    expect(a.client.passageLines().get('u1').done).toBe(true);
    expect(await onDisk()).toEqual(linesOf(a.client.passageLines(), units));
    // A restart reads the lines off the disk.
    await a.client.sync();
    const b = phone(server, 'dB', 'r1', { keepOnDisk: true, store });
    await b.client.load();
    await b.client.settleLines();
    expect(linesOf(b.client.passageLines(), units)).toEqual(linesOf(languageLines(await whole(b.client, store)), units));
  });

  it('a line owed by an event on a passage kept on disk is worked out on the next try when finding that passage failed', async () => {
    // Why: what such an event owes was taken off before the read that finds its passage on disk. When that read failed,
    // nothing was owed any more: the line kept what it said before the event until that passage changed again.
    const server = new FakeServer();
    await language(server, 8);
    const other = phone(server, 'dX', 't9');
    await other.client.load();
    await other.client.sync();
    await other.client.append('v1.FlowSelected', { flowId: 'f', name: 'F' });
    await other.client.append('v1.FlowStepSet', { stepId: 'f/s1', order: 's0', kindIds: ['peer'], checkpoint: false });
    await work(other.client, 'a', ['u1', 'u2']);
    await other.client.sync();
    const store = makeStore();
    let failNext = false;
    let failed = 0;
    const flaky = new Proxy(store, { get: (t, k) => {
      const v = (t as unknown as Record<string, unknown>)[k as string];
      if (k !== 'keptById') return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      return async (...a: unknown[]) => {
        if (failNext && a[2] === 'take') { failNext = false; failed += 1; throw new Error('disk I/O error'); }
        return (v as (...x: unknown[]) => Promise<unknown>).apply(t, a);
      };
    } });
    const a = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 5, store: flaky });
    await a.client.load();
    await a.client.sync();
    await a.client.settleLines();
    const units = Object.keys(a.client.getState().units);
    expect(await store.keptCount('org1', 'p1', 'take')).toBeGreaterThan(0);
    expect(a.client.passageLines().get('u1').done).toBe(false);
    // A review of a version whose passage is only on disk, and finding that passage fails once.
    await other.client.append('v1.ReviewRecorded', { reviewId: 'late', takeId: 't2-a', kindId: 'peer', outcome: 'looks_good', via: 'app' });
    await other.client.sync();
    failNext = true;
    await a.client.sync();
    expect(failed).toBe(1);
    expect(a.client.isLoaded('u1')).toBe(false);
    await a.client.settleLines();
    expect(linesOf(a.client.passageLines(), units)).toEqual(linesOf(languageLines(await whole(a.client, store)), units));
  });

  it.each([
    ['an earlier LINES_VERSION', `${LINES_VERSION - 1}`, undefined],
    ['a build that stamped them with its own name', 'runtime:update', undefined],
    ['another launch, in development', `${LINES_VERSION}launch:1`, 'launch:2']
  ])('works out again every line kept by %s, and none after an update that leaves LINES_VERSION alone', async (_, by, launch) => {
    const server = new FakeServer();
    await language(server, 6);
    const store = makeStore();
    const units = ['u1', 'u2', 'u4'];
    const a = phone(server, 'dB', 'r1', { keepOnDisk: true, checkpointEvery: 4, store });
    await a.client.load();
    await a.client.sync();
    await work(a.client, 'w', ['u1', 'u2']);
    await a.client.sync();
    await a.client.settleLines();
    const truth = linesOf(a.client.passageLines(), units);
    // u4's line as earlier code might have read it. Nothing since touched u4.
    const kept = (await store.keptAll('org1', 'p1', 'line')).find((r) => r.unitId === 'u4')!;
    await store.commit({ kept: { orgId: 'org1', streamId: 'p1', upsert: [{ ...kept, kind: 'line', json: JSON.stringify({ ...JSON.parse(kept.json), takes: 99 }) }] } });
    const same = phone(server, 'dB', 'r1', { keepOnDisk: true, store });
    await same.client.load();
    await same.client.settleLines();
    expect(same.client.passageLines().get('u4').takes, 'the same version trusts the lines it kept').toBe(99);
    const owed = JSON.parse((await store.meta('linesOwed:org1/p1'))!) as { settings: string };
    expect(owed.settings.startsWith(`${LINES_VERSION}|`)).toBe(true);
    const settings = owed.settings.slice(owed.settings.indexOf('|'));
    await store.commit({ meta: { 'linesOwed:org1/p1': JSON.stringify({ ...owed, settings: `${by}${settings}` }) } });
    const next = phone(server, 'dB', 'r1', { keepOnDisk: true, store, ...(launch ? { build: launch } : {}) });
    await next.client.load();
    await next.client.settleLines();
    expect(linesOf(next.client.passageLines(), units)).toEqual(truth);
    expect(linesOf(next.client.passageLines(), units)).toEqual(linesOf(languageLines(await whole(next.client, store)), units));
  });

  it('a dropped link resumes from the pieces already here, and nothing half-read is kept', async () => {
    const server = new FakeServer();
    await language(server, 40);
    server.makeSnapshot('org1', 'p1');
    server.chunkChars = 400;
    server.failChunkAfter = 5;
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true });
    await client.load();
    expect((await client.sync()).offline).toBe(true);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(0);
    const before = server.chunkCalls;
    server.failChunkAfter = Infinity;
    await client.pull();
    const total = Math.ceil(JSON.stringify(server.snapshots.get('org1/p1')!.state).length / 400);
    expect(server.chunkCalls - before).toBe(total - 5);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(40);
    expect(Object.keys(client.getState().units)).toHaveLength(40);
  });

  it('a resumed download asks for its next piece without reading the text of the pieces already here (LAN-524)', async () => {
    // Why: each resume read the whole text of every saved piece only to learn it was there, up to 38 MB for a large
    // language, before it asked for one new piece. The text is read once, after the last piece comes.
    const server = new FakeServer();
    await language(server, 40);
    server.makeSnapshot('org1', 'p1');
    server.chunkChars = 400;
    server.failChunkAfter = 5;
    const inner = makeStore();
    let pieceTextReads = 0;
    const store = new Proxy(inner, {
      get: (t, k) => k === 'meta'
        ? async (key: string) => { if (key.startsWith('snapchunks:org1/p1:')) pieceTextReads += 1; return t.meta(key); }
        : (t as unknown as Record<string | symbol, unknown>)[k as string] instanceof Function
          ? ((t as unknown as Record<string, (...a: unknown[]) => unknown>)[k as string]!).bind(t)
          : (t as unknown as Record<string | symbol, unknown>)[k as string]
    });
    const { client } = phone(server, 'dB', 'r1', { keepOnDisk: true, store });
    await client.load();
    expect((await client.sync()).offline).toBe(true);
    const before = server.chunkCalls;
    let readBeforeNextPiece = -1;
    const transport = server.transportFor();
    const ask = transport.snapshotChunk.bind(transport);
    server.failChunkAfter = Infinity;
    const resumed = new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId: 'r1', deviceId: 'dB', store, keepOnDisk: true, nearby: nearbyClient(),
      clock: new HlcClock('dB', () => ++ids), newId: () => `dB-${++ids}`,
      transport: { ...transport, snapshotChunk: async (...a) => { if (readBeforeNextPiece < 0) readBeforeNextPiece = pieceTextReads; return ask(...a); } }
    });
    pieceTextReads = 0;
    await resumed.load();
    await resumed.pull();
    const total = Math.ceil(JSON.stringify(server.snapshots.get('org1/p1')!.state).length / 400);
    expect(server.chunkCalls - before, 'only the missing pieces are asked for').toBe(total - 5);
    expect(readBeforeNextPiece, 'no saved piece is read before the next piece is asked for').toBe(0);
    expect(pieceTextReads, 'each piece is read once, to write the language').toBe(total);
    expect(await inner.keptCount('org1', 'p1', 'recording')).toBe(40);
    expect(Object.keys(resumed.getState().units)).toHaveLength(40);
  });

  it('tells a screen when the passage it waits for is ready, even one with nothing on disk', async () => {
    // Why: a passage's screen waits until its passage is in memory; on the
    // web a new language's passages had nothing on disk, nothing changed in
    // memory, nobody was told, and the screen waited for ever.
    const server = new FakeServer();
    await language(server, 3);
    const { client } = phone(server, 'dB', 'r1', { keepOnDisk: true });
    await client.load();
    await client.sync();
    let told = 0;
    client.subscribe(() => { told += 1; });
    expect(client.isLoaded('u1')).toBe(false);
    await client.loadUnits(['u1']);
    expect(client.isLoaded('u1')).toBe(true);
    expect(told).toBeGreaterThan(0);
  });

  it('two syncs at once (the scheduler and "Sync now") download the language once, whole', async () => {
    // Why: a UI test caught a phone showing recorded passages as not started after its first download:
    // the scheduler's sync and a manual one each downloaded the snapshot, and each cleared the other's rows.
    const server = new FakeServer();
    await language(server, 30);
    server.makeSnapshot('org1', 'p1');
    server.chunkChars = 300;
    for (let round = 0; round < 8; round++) {
      // A network that answers after a moment, in any order.
      const direct = server.transportFor();
      let seed = round + 1;
      const later = () => new Promise<void>((r) => setTimeout(r, (seed = (seed * 48271) % 2147483647) % 4));
      const transport = Object.fromEntries(Object.entries(direct).map(([k, f]) => [k, async (...a: unknown[]) => { await later(); return (f as (...x: unknown[]) => unknown)(...a); }])) as unknown as typeof direct;
      const store = makeStore();
      const client = new SyncClient({
        orgId: 'org1', streamId: 'p1', actorId: 'r1', deviceId: `dS${round}`, store, transport,
        clock: new HlcClock(`dS${round}`, () => ++ids), newId: () => `dS${round}-${++ids}`, keepOnDisk: true
      });
      await client.load();
      const results = await Promise.allSettled([client.sync(), client.sync(), client.sync()]);
      expect(results.map((r) => r.status), `round ${round}`).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
      await client.sync();
      expect(await store.keptCount('org1', 'p1', 'recording'), `round ${round}`).toBe(30);
      expect(await store.keptCount('org1', 'p1', 'audio'), `round ${round}`).toBe(30);
      expect(await store.keptCount('org1', 'p1', 'line'), `round ${round}`).toBe(30);
      await client.loadUnits(['u7']);
      expect(Object.keys(client.getState().recordings), `round ${round}`).toEqual(['r7']);
      // A session closed while its first download goes on, and the language opened again on the same phone.
      const again = makeStore();
      const first = new SyncClient({ orgId: 'org1', streamId: 'p1', actorId: 'r1', deviceId: `dT${round}`, store: again, transport, keepOnDisk: true });
      await first.load();
      const going = first.sync();
      const reopened = new SyncClient({ orgId: 'org1', streamId: 'p1', actorId: 'r1', deviceId: `dT${round}`, store: again, transport, keepOnDisk: true });
      await reopened.load();
      await Promise.all([going, reopened.sync()]);
      expect(await again.keptCount('org1', 'p1', 'recording'), `round ${round}, reopened`).toBe(30);
      await reopened.loadUnits(['u7']);
      expect(Object.keys(reopened.getState().recordings), `round ${round}, reopened`).toEqual(['r7']);
    }
  });

  it('a first download cut short while its rows are written leaves nothing the next open trusts', async () => {
    // Why: a first download writes its rows in place (moving them took a test
    // phone 200 s for Koro Miyan); a phone that dies part-way must not read them.
    const server = new FakeServer();
    await language(server, 30);
    server.makeSnapshot('org1', 'p1');
    server.chunkChars = 300;
    const store = makeStore();
    let kept = 0;
    const dying = new Proxy(store, { get: (t, k) => {
      const v = (t as unknown as Record<string, unknown>)[k as string];
      if (k !== 'commit') return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      return async (batch: { kept?: { upsert?: unknown[] } }) => {
        if (batch.kept?.upsert?.length && ++kept === 2) throw new Error('the phone died');
        return (v as (b: unknown) => Promise<void>).call(t, batch);
      };
    } });
    const a = phone(server, 'dB', 'r1', { keepOnDisk: true, store: dying });
    await a.client.load();
    await expect(a.client.pull()).rejects.toThrow('the phone died');
    expect(await store.keptCount('org1', 'p1', 'recording')).toBeGreaterThan(0);
    const b = phone(server, 'dB', 'r1', { keepOnDisk: true, store });
    await b.client.load();
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(0);
    await b.client.pull();
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(30);
    expect(await store.keptCount('org1', 'p1', 'line')).toBe(30);
  });

  it('moves a checkpoint from before onto disk the first time it opens', async () => {
    const server = new FakeServer();
    await language(server, 20);
    const store = makeStore();
    const old = phone(server, 'dB', 'r1', { store, checkpointEvery: 5 });
    await old.client.load();
    await old.client.pull();
    const full = comparable(old.client.getState());
    expect(Object.keys(full.recordings)).toHaveLength(20);
    const updated = phone(server, 'dB', 'r1', { store, keepOnDisk: true });
    await updated.client.load();
    expect(Object.keys(updated.client.getState().recordings)).toHaveLength(0);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(20);
    expect(comparable(await whole(updated.client, store))).toEqual(full);
    await updated.client.settleLines();
    expect(linesOf(updated.client.passageLines(), Object.keys(full.units))).toEqual(linesOf(languageLines(full), Object.keys(full.units)));
  });

  it('opens a checkpoint that left a withdrawal unplaced without losing a row kept on disk', async () => {
    // Why: a checkpoint keeps an entry whose passage it cannot find yet. A review's withdrawal that arrives with the
    // review, of a version already on disk, is one: the review goes to disk in that same write. The next open finds
    // it on disk and placed the withdrawal, and read that as a checkpoint from before records were kept on disk:
    // it replaced every kept row with the one it placed (found by the fleet, docs/fleet-simulation.md, 2026-12-15).
    const server = new FakeServer();
    const lead = await language(server, 20);
    await lead.client.append('v1.TakeComposed', { takeId: 't1', unitId: 'u3', cardHashes: ['h3'], parentTakeId: null });
    await lead.client.append('v1.TakeSubmitted', { takeId: 't1' });
    await lead.client.sync();
    const store = makeStore();
    const first = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 3 });
    await first.client.load();
    for (let k = 0; k < 3; k++) await first.client.sync();
    expect(await store.keptCount('org1', 'p1', 'take')).toBe(1);
    // The review and its withdrawal reach the phone together, with enough after them for a checkpoint.
    const reviewer = phone(server, 'dR', 'r2');
    await reviewer.client.load();
    await reviewer.client.sync();
    await reviewer.client.append('v1.ReviewRecorded', { reviewId: 'rv1', takeId: 't1', kindId: 'peer', outcome: 'looks_good', via: 'app' });
    await reviewer.client.append('v1.ReviewWithdrawn', { reviewId: 'rv1' });
    for (let i = 0; i < 3; i++) await reviewer.client.append('v1.StudyStepMarked', { unitId: `u${i}`, guideId: 'fia:g1', stepId: 's1', done: true });
    await reviewer.client.sync();
    for (let k = 0; k < 3; k++) await first.client.sync();
    const inMemory = phone(server, 'dC', 'r3');
    await inMemory.client.load();
    await inMemory.client.sync();
    const expected = comparable(inMemory.client.getState());
    expect(comparable(await whole(first.client, store))).toEqual(expected);
    // The app opens the language again on the same store.
    const reopened = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 3 });
    await reopened.client.load();
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(20);
    expect(comparable(await whole(reopened.client, store))).toEqual(expected);
  });

  it('an update rolled back drops the checkpoint it cannot read, and rolled forward again keeps the language whole', async () => {
    // Why: a kept language's checkpoint leaves its passages out. A build from before (an update rolled back) read it
    // as the whole language, showed passages empty and saved that, at the same reducer version (decisions.md 143).
    const server = new FakeServer();
    const lead = await language(server, 20);
    const store = makeStore();
    const kept = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 5 });
    await kept.client.load();
    await kept.client.pull();
    const tagged = JSON.parse((await store.meta('snapshot:org1/p1'))!) as { reducerVersion: number };
    expect(tagged.reducerVersion).toBe(keptCheckpointVersion(REDUCER_VERSION));
    expect(tagged.reducerVersion).not.toBe(REDUCER_VERSION);

    // Rolled back: the old build drops the checkpoint with the cursor and fetches the stream again.
    const old = phone(server, 'dB', 'r1', { store, checkpointEvery: 5 });
    await old.client.load();
    await old.client.pull();
    const server1 = comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState()));
    expect(comparable(old.client.getState())).toEqual(server1);

    // Something on disk from before is redacted meanwhile; the old build takes the server's snapshot past it.
    const target = server.log.find((e) => e.type === 'v1.RecordingAdded' && e.payload.recordingId === 'r2')!;
    await lead.client.append('v1.Redacted', { eventId: target.id });
    await lead.client.sync();
    server.makeSnapshot('org1', 'p1');
    await old.client.pull();
    await old.client.pull();
    expect(old.client.getState().recordings['r2']).toBeUndefined();
    expect(await store.keptById('org1', 'p1', 'recording', ['r2'])).toHaveLength(1);

    // Rolled forward: the whole checkpoint goes onto disk, replacing the rows left from before, not combined with them.
    const again = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 5 });
    await again.client.load();
    await again.client.pull();
    expect(await store.keptById('org1', 'p1', 'recording', ['r2'])).toHaveLength(0);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(19);
    expect(comparable(await whole(again.client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('a recording redacted after it went to disk disappears once the new snapshot arrives', async () => {
    const server = new FakeServer();
    const lead = await language(server, 10);
    server.makeSnapshot('org1', 'p1');
    const { client, store } = phone(server, 'dB', 'r1', { keepOnDisk: true });
    await client.load();
    await client.pull();
    expect((await store.keptById('org1', 'p1', 'recording', ['r2']))).toHaveLength(1);
    const target = server.log.find((e) => e.type === 'v1.RecordingAdded' && e.payload.recordingId === 'r2')!;
    await lead.client.append('v1.Redacted', { eventId: target.id });
    await lead.client.sync();
    server.makeSnapshot('org1', 'p1');
    await client.pull();
    await client.pull();
    expect(await store.keptById('org1', 'p1', 'recording', ['r2'])).toHaveLength(0);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(9);
    await client.loadUnits(['u2']);
    expect(client.getState().recordings['r2']).toBeUndefined();
  });

  it('a switch to the new snapshot that fails to write leaves the lists on the language the phone holds', async () => {
    // Why: every line was let go of before the write that switches to the new snapshot. When that write failed (a full
    // disk), every passage read as having nothing on its record until the next try landed or the language opened again.
    const server = new FakeServer();
    const lead = await language(server, 10);
    server.makeSnapshot('org1', 'p1');
    const store = makeStore();
    let failNext = false;
    const full = new Proxy(store, { get: (t, k) => {
      const v = (t as unknown as Record<string, unknown>)[k as string];
      if (k !== 'commit') return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      return async (batch: Parameters<EventStore['commit']>[0]) => {
        if (failNext && batch.kept?.replaceFrom) { failNext = false; throw new Error('database or disk is full'); }
        return (v as (b: unknown) => Promise<void>).call(t, batch);
      };
    } });
    const { client } = phone(server, 'dB', 'r1', { keepOnDisk: true, store: full });
    await client.load();
    await client.pull();
    await client.settleLines();
    const units = Object.keys(client.getState().units);
    expect(client.passageLines().get('u2').worked).toBe(true);
    const target = server.log.find((e) => e.type === 'v1.RecordingAdded' && e.payload.recordingId === 'r2')!;
    await lead.client.append('v1.Redacted', { eventId: target.id });
    await lead.client.sync();
    server.makeSnapshot('org1', 'p1');
    failNext = true;
    await expect(client.pull()).rejects.toThrow('database or disk is full');
    expect(failNext).toBe(false);
    expect(linesOf(client.passageLines(), units)).toEqual(linesOf(languageLines(await whole(client, store)), units));
    expect(client.passageLines().get('u2').worked).toBe(true);
    // The next try lands.
    await client.pull();
    await client.pull();
    await client.settleLines();
    expect(await store.keptById('org1', 'p1', 'recording', ['r2'])).toHaveLength(0);
    expect(linesOf(client.passageLines(), units)).toEqual(linesOf(languageLines(await whole(client, store)), units));
    expect(client.passageLines().get('u2').worked).toBe(false);
  });
});

describe('file planning for a language kept on disk', () => {
  it('still sends a recording made here whose file never went up, after the recording went to disk', async () => {
    // Why: the recording's event can reach the server before its audio does.
    // If the checkpoint then moves the recording to disk, a planner that
    // looked only in memory would never send the file: lost audio.
    const server = new FakeServer();
    await language(server, 12);
    const { client, store } = phone(server, 'dB', 't1', { keepOnDisk: true, checkpointEvery: 3 });
    await client.load();
    await client.sync();
    await client.append('v1.RecordingAdded', { recordingId: 'mine', unitId: 'u7', kind: 'target', cards: [{ hash: 'unsent', durationMs: 3 }] });
    await client.sync();
    // More work arrives, a checkpoint takes the recording to disk, and memory lets it go.
    const other = phone(server, 'dX', 't2');
    await other.client.load();
    for (let i = 0; i < 6; i++) await other.client.append('v1.UnitAdded', { unitId: `n${i}`, parentUnitId: null, kind: 'passage', label: `N${i}`, order: `z${i}` });
    await other.client.sync();
    await client.sync();
    expect(client.getState().recordings['mine']).toBeUndefined();
    expect(await store.keptById('org1', 'p1', 'recording', ['mine'])).toHaveLength(1);

    const files = new LanguageFiles(client, store, 'org1', 'p1');
    const present = new Set(['unsent', 'h2']);
    expect((await files.upload(present)).map((r) => r.hash)).toEqual(['unsent']);
    expect(await files.hasRecording('mine', 'u7')).toBe(true);
    // The passage this person recorded in is theirs to keep offline.
    expect([...(await files.scope('t1'))]).toContain('u7');
    // Kept offline: the stored files of u2 and u7 come down, with the server's size; the unsent one cannot.
    const down = await files.download(new Set(), new Set(['u2', 'u7']));
    expect(down.map((r) => r.hash)).toEqual(['h2', 'h7']);
    expect(files.sizeOf('h2')).toBe(102);
    // Room: h2 may go once u2 is not kept; the unsent file never may.
    expect((await files.evictable(present, new Set(['u7']))).map((r) => r.hash)).toEqual(['h2']);
    expect(await files.evictable(present, new Set(['u2', 'u7']))).toEqual([]);
    const counts = await files.byUnit(['u2', 'u7'], present, 't1', new Set());
    expect(counts.get('u2')).toMatchObject({ audio: 1, here: 1 });
    expect(counts.get('u7')).toMatchObject({ audio: 2, here: 1, toFetch: 1, reason: 'worked' });
    expect(await files.lost(['unsent'])).toMatchObject({ unsent: 1, unitIds: ['u7'] });
  });

  it('still sends a voice note made here after its note went to disk, and plans a passage\'s files without its records', async () => {
    const server = new FakeServer();
    await language(server, 8);
    const { client, store } = phone(server, 'dB', 't1', { keepOnDisk: true, checkpointEvery: 3 });
    await client.load();
    await client.sync();
    await client.append('v1.NoteAdded', { noteId: 'n1', unitId: 'u3', anchor: { kind: 'passage' }, blobHash: 'voice' });
    await client.sync();
    const other = phone(server, 'dX', 't2');
    await other.client.load();
    for (let i = 0; i < 4; i++) await other.client.append('v1.UnitAdded', { unitId: `n${i}`, parentUnitId: null, kind: 'passage', label: `N${i}`, order: `z${i}` });
    await other.client.sync();
    await client.sync();
    expect(client.getState().notes['n1']).toBeUndefined();
    expect(await store.keptById('org1', 'p1', 'note', ['n1'])).toHaveLength(1);
    const files = new LanguageFiles(client, store, 'org1', 'p1');
    expect(await files.upload(new Set(['voice']))).toEqual([{ hash: 'voice', format: 'm4a', unitId: 'u3' }]);
    server.storeBlob('org1', 'p1', 'voice', 9);
    await client.sync();
    await client.sync();
    // Kept offline: the passage's recording and its voice note, read from the file list alone.
    expect((await files.download(new Set(), new Set(['u3']))).map((r) => r.hash).sort()).toEqual(['h3', 'voice']);
  });

  it('fetches a cleaned part\'s sound and not the part as recorded after the note went to disk, and the part again after Undo', async () => {
    // Why: rows on disk are written again, never taken away, so the row for
    // the cleaned sound must stop saying it plays instead of the part once
    // Undo takes the note away (decisions.md 176).
    const server = new FakeServer();
    await language(server, 8);
    const { client, store } = phone(server, 'dB', 't1', { keepOnDisk: true, checkpointEvery: 3 });
    await client.load();
    await client.sync();
    const other = phone(server, 'dX', 't2');
    await other.client.load();
    let more = 0;
    const checkpoint = async () => {
      for (let i = 0; i < 4; i++, more++) await other.client.append('v1.UnitAdded', { unitId: `n${more}`, parentUnitId: null, kind: 'passage', label: `N${more}`, order: `z${more}` });
      await other.client.sync();
      await client.sync();
    };
    await client.append('v1.CardCleanUpSet', { unitId: 'u3', hash: 'h3', use: 'cleaned', cleanedHash: 'h3c', cleanedFormat: 'm4a', tool: 'dfn3' });
    await client.sync();
    await checkpoint();
    expect(client.getState().cardCleanUps['u3']).toBeUndefined();
    expect(await store.keptById('org1', 'p1', 'cardCleanUps', ['u3'])).toHaveLength(1);

    const files = new LanguageFiles(client, store, 'org1', 'p1');
    expect((await files.upload(new Set(['h3', 'h3c']))).map((r) => [r.hash, r.format])).toEqual([['h3c', 'm4a']]);
    server.storeBlob('org1', 'p1', 'h3c', 50);
    await client.sync();
    await client.sync();
    expect((await files.download(new Set(), new Set(['u3']))).map((r) => r.hash)).toEqual(['h3c']);
    expect((await files.evictable(new Set(['h3', 'h3c']), new Set(['u3']))).map((r) => r.hash)).toEqual(['h3']);

    await client.append('v1.CardCleanUpSet', { unitId: 'u3', hash: 'h3', use: 'none' });
    await client.sync();
    await checkpoint();
    expect(client.getState().cardCleanUps['u3']).toBeUndefined();
    const again = new LanguageFiles(client, store, 'org1', 'p1');
    expect((await again.download(new Set(), new Set(['u3']))).map((r) => r.hash).sort()).toEqual(['h3', 'h3c']);
  });

  // A version handed on before the clean-up still plays the part as recorded; LAN-317 held a review of it offline
  // while the passage read "On this device" (decisions.md 176, amended 2026-11-23).
  it('keeps fetching the part as recorded while a version on disk plays it, and stops once that version is deleted', async () => {
    const server = new FakeServer();
    await language(server, 8);
    const { client, store } = phone(server, 'dB', 't1', { keepOnDisk: true, checkpointEvery: 3 });
    await client.load();
    await client.sync();
    const other = phone(server, 'dX', 't2');
    await other.client.load();
    let more = 0;
    const checkpoint = async () => {
      for (let i = 0; i < 4; i++, more++) await other.client.append('v1.UnitAdded', { unitId: `n${more}`, parentUnitId: null, kind: 'passage', label: `N${more}`, order: `z${more}` });
      await other.client.sync();
      await client.sync();
    };
    await client.append('v1.TakeComposed', { takeId: 'v3', unitId: 'u3', cardHashes: ['h3'], parentTakeId: null });
    await client.append('v1.TakeSubmitted', { takeId: 'v3' });
    await client.append('v1.CardCleanUpSet', { unitId: 'u3', hash: 'h3', use: 'cleaned', cleanedHash: 'h3c', cleanedFormat: 'm4a', tool: 'dfn3' });
    await client.sync();
    await checkpoint();
    // The version and the note are on disk, not in memory: the plan reads the version from the table.
    expect(client.getState().takes['v3']).toBeUndefined();
    expect(await store.keptById('org1', 'p1', 'take', ['v3'])).toHaveLength(1);
    server.storeBlob('org1', 'p1', 'h3c', 50);
    await client.sync();
    await client.sync();
    const files = new LanguageFiles(client, store, 'org1', 'p1');
    expect((await files.download(new Set(), new Set(['u3']))).map((r) => r.hash).sort()).toEqual(['h3', 'h3c']);
    expect(await files.evictable(new Set(['h3', 'h3c']), new Set(['u3']))).toEqual([]);
    expect((await files.byUnit(['u3'], new Set(['h3c']), 't1', new Set(['u3']))).get('u3')).toMatchObject({ toFetch: 1, ready: false });

    await client.append('v1.TakeArchived', { takeId: 'v3' });
    await client.sync();
    await checkpoint();
    const after = new LanguageFiles(client, store, 'org1', 'p1');
    expect((await after.download(new Set(), new Set(['u3']))).map((r) => r.hash)).toEqual(['h3c']);
    expect((await after.evictable(new Set(['h3', 'h3c']), new Set(['u3']))).map((r) => r.hash)).toEqual(['h3']);
  });
});
});

describe('a big language opened after an update that changed the reducer (LAN-385)', () => {
  /**
   * node:sqlite that counts the kept rows each write deletes. Why: a phone's open of a language whose
   * checkpoint an older reducer wrote deleted its 66,000 kept rows and more in one write, and that write
   * held the open, and every other save on the phone, for up to 8 seconds.
   */
  function countingSqlite() {
    const db = new DatabaseSync(':memory:');
    const deleted: number[] = [];
    let open: number | null = null;
    const driver: SqlDriver = {
      run: async (sql, params = []) => {
        const changes = Number(db.prepare(sql).run(...(params as never[])).changes);
        if (!/^\s*delete from kept_rows\b/i.test(sql)) return;
        if (open === null) deleted.push(changes);
        else open += changes;
      },
      all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[],
      transaction: async (fn) => {
        db.exec('begin');
        open = 0;
        try { await fn(driver); db.exec('commit'); deleted.push(open); } catch (e) { db.exec('rollback'); throw e; } finally { open = null; }
      }
    };
    const count = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
    return { store: SqliteStore.open(driver), deleted, rows: () => count('select count(*) as n from kept_rows'), hidden: () => count('select count(*) as n from kept_hidden') };
  }

  /** `n` more kept rows for the language's passages, written as a checkpoint writes them. */
  async function bigRows(store: EventStore, n: number) {
    for (let i = 0; i < n; i += 1000) {
      const upsert = Array.from({ length: Math.min(1000, n - i) }, (_, j) => ({ kind: 'recording', id: `big${i + j}`, unitId: `u${(i + j) % 20}`, ref: 'r1', json: '{}' }));
      await store.commit({ kept: { orgId: 'org1', streamId: 'p1', upsert } });
    }
  }

  const bumped = { ...LANGUAGE_MATERIALIZER, version: LANGUAGE_MATERIALIZER.version + 1 } as Materializer<Lang>;

  it('hides 70,000 kept rows at once and deletes them after the open, never more than 500 in one write', async () => {
    const server = new FakeServer();
    await language(server, 20);
    const sql = countingSqlite();
    const store = await sql.store;
    const before = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 5, sweepPauseMs: 0 });
    await before.client.load();
    await before.client.pull();
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(20);
    await bigRows(store, 70_000);
    const all = sql.rows();
    expect(all).toBeGreaterThan(70_000);

    // The update: the same store, a reducer that cannot read the checkpoint, and no server snapshot for it yet.
    const from = sql.deleted.length;
    const after = phone(server, 'dB', 'r1', { store, keepOnDisk: true, materializer: bumped, sweepPauseMs: 0 });
    await after.client.load();
    // The open hides the old rows at once: no read finds them, and they are still on disk.
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(0);
    expect(await store.keptById('org1', 'p1', 'recording', ['r3', 'big7'])).toEqual([]);
    expect(await store.keptIdsAnywhere('recording', ['r3', 'big7'])).toEqual(new Set());
    expect(sql.rows()).toBeGreaterThanOrEqual(all - 500);

    // The background deletes them all, 500 rows a write at most, and forgets the hidden rows once none are left.
    expect(await after.client.keptSwept()).toBe(all);
    const writes = sql.deleted.slice(from);
    expect(Math.max(...writes)).toBeLessThanOrEqual(500);
    expect(writes.filter((n) => n > 0).length).toBeGreaterThanOrEqual(Math.ceil(all / 500));
    expect(sql.hidden()).toBe(0);
    expect(sql.rows()).toBe(await store.keptCount('org1', 'p1', 'line'));

    // The phone takes the language from the server again, whole.
    await after.client.pull();
    expect(comparable(await whole(after.client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });

  it('goes on deleting hidden rows at the next open, after a restart cut the sweep short', async () => {
    const server = new FakeServer();
    await language(server, 20);
    const sql = countingSqlite();
    const store = await sql.store;
    const first = phone(server, 'dB', 'r1', { store, keepOnDisk: true, checkpointEvery: 5, sweepPauseMs: 0 });
    await first.client.load();
    await first.client.pull();
    await first.client.keptSwept();
    await bigRows(store, 3_000);
    // Hidden, and the phone stops before any sweep runs.
    await store.commit({ kept: { orgId: 'org1', streamId: 'p1', clear: true } });
    const hidden = sql.rows();
    expect(hidden).toBeGreaterThan(3_000);
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(0);

    const again = phone(server, 'dB', 'r1', { store, keepOnDisk: true, sweepPauseMs: 0 });
    await again.client.load();
    expect(await again.client.keptSwept()).toBe(hidden);
    expect(sql.rows()).toBe(0);
    expect(sql.hidden()).toBe(0);
  });

  it('switches to a new snapshot of a language it has without moving or deleting a row in that write', async () => {
    const server = new FakeServer();
    const lead = await language(server, 20);
    server.makeSnapshot('org1', 'p1');
    const sql = countingSqlite();
    const store = await sql.store;
    const { client } = phone(server, 'dB', 'r1', { store, keepOnDisk: true, sweepPauseMs: 0 });
    await client.load();
    await client.pull();
    await client.keptSwept();
    await bigRows(store, 2_000);

    // A redaction makes the phone take the server's new snapshot aside and switch to it.
    const target = server.log.find((e) => e.type === 'v1.RecordingAdded' && e.payload.recordingId === 'r2')!;
    await lead.client.append('v1.Redacted', { eventId: target.id });
    await lead.client.sync();
    server.makeSnapshot('org1', 'p1');
    const from = sql.deleted.length;
    await client.pull();
    await client.pull();
    expect(await store.keptCount('org1', 'p1', 'recording')).toBe(19);
    expect(await store.keptById('org1', 'p1', 'recording', ['r2', 'big5'])).toEqual([]);
    await client.keptSwept();
    expect(Math.max(0, ...sql.deleted.slice(from))).toBeLessThanOrEqual(500);
    expect(sql.hidden()).toBe(0);
    expect(comparable(await whole(client, store))).toEqual(comparable(foldLanguage(server.stream('org1', 'p1'), emptyLanguageState())));
  });
});
