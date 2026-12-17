import { HlcClock, ORG_STREAM, REDUCER_VERSION, type LanguageState } from '@langquest-next/core';
import { Diagnostics, MemoryDiagStore, type DiagRecord } from '../src/diagnostics';
import { LINE } from '../src/keptLanguage';
import { MemoryStore } from '../src/memoryStore';
import { diagCodeOf, LANGUAGE_MATERIALIZER, SyncClient, type Materializer, type SyncClientOptions } from '../src/syncClient';
import { CallClock } from '../src/requestLimit';
import { shownParts } from '../src/syncRecords';
import { FakeServer } from '../src/testing/fakeServer';
import { MissingRpcError, NOT_LISTED_TEXT, OfflineError, ServerError, UnrenewedError, type Transport, type WriteBatch } from '../src/types';

const unit = (i: number, label = `P${i}`) => ({ unitId: `u${i}`, parentUnitId: null, kind: 'passage', label, order: `a${i}` });

/** One phone's client with its own diagnostics, on simulated time. */
function phone(server: FakeServer, over: Partial<SyncClientOptions> = {}, store = new MemoryStore()) {
  const wall = { t: 1_000 };
  const records = new MemoryDiagStore();
  let n = 0;
  const diag = new Diagnostics({ store: records, newId: () => `d${++n}`, now: () => wall.t, maxRecords: Infinity });
  let e = 0;
  const client = new SyncClient({
    orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dA', store, transport: server.transportFor(),
    clock: new HlcClock('dA', () => (wall.t += 1)), now: () => wall.t, newId: () => `e${++e}`, diag, ...over
  });
  const of = async (kind: DiagRecord['kind']) => { await diag.settle(); return records.records.filter((r) => r.kind === kind); };
  return { client, store, wall, of };
}

describe('sync record', () => {
  it('splits refusals by reason, and counts work queued again after a membership change', async () => {
    // Why: "rejected 4" said nothing support could act on. A role missing a
    // privilege, a membership not there yet and a bad payload need three
    // different answers.
    const server = new FakeServer();
    const reasons: Record<string, string> = { A: 'not a member', B: 'may not emit v1.UnitAdded', C: 'invalid payload', D: 'something new' };
    server.authorize = (e) => reasons[(e.payload as { label?: string }).label ?? ''] ?? null;
    const { client, of } = phone(server);
    await client.load();
    for (const [i, label] of ['A', 'B', 'C', 'D'].entries()) await client.append('v1.UnitAdded', unit(i, label));
    await client.sync();
    const [first] = await of('sync');
    expect(first!.n).toMatchObject({ rejected: 4, rejNotMember: 1, rejNotAllowed: 1, rejInvalid: 1, rejOther: 1, requeued: 0, more: 0 });
    expect((await of('load')).map((r) => r.t.reason)).toEqual(['open', 'rejected']);

    server.authorize = () => null;
    expect(await client.retryRejected(['NOT_MEMBER', 'NOT_ALLOWED'], 'membership')).toBe(2);
    await client.sync();
    const syncs = await of('sync');
    expect(syncs[1]!.n).toMatchObject({ pushed: 2, requeued: 2, rejected: 0 });
    expect((await of('load')).at(-1)!.t.reason).toBe('membership');
  });

  it('counts a clock refusal on its own, apart from what was refused for good', async () => {
    const server = new FakeServer();
    let once = true;
    server.authorize = () => (once ? ((once = false), 'clock ahead: server time 500') : null);
    const { client, of } = phone(server);
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    await client.sync();
    expect((await of('sync'))[0]!.n).toMatchObject({ rejected: 0, rejClockAhead: 1 });
  });

  it('says when a run stopped with more to send', async () => {
    const server = new FakeServer();
    const { client, of } = phone(server, { pushBatchSize: 1, pushBatchesPerRun: 1 });
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    await client.append('v1.UnitAdded', unit(2));
    await client.sync();
    await client.sync();
    expect((await of('sync')).map((r) => r.n.more)).toEqual([1, 0]);
  });

  it('a server failure keeps its code and where it happened, never its message', async () => {
    // Why: every server failure read as "Error", the same for a statement
    // timeout as for a missing function.
    const server = new FakeServer();
    const real = server.transportFor();
    const transport: Transport = { ...real, pull: async () => { throw new ServerError('57014: canceling statement due to statement timeout', '57014'); } };
    const { client, of } = phone(server, { transport });
    await client.load();
    await expect(client.sync()).rejects.toBeInstanceOf(ServerError);
    const [r] = await of('sync');
    expect(r!.t).toEqual({ outcome: 'error', error: 'ServerError', code: '57014', phase: 'pull' });
    expect(JSON.stringify(r)).not.toMatch(/canceling/);
  });

  it('a failed write on the phone is the store, whichever step asked for it', async () => {
    class FullDisk extends MemoryStore {
      override async commit(batch: WriteBatch): Promise<void> {
        if (batch.cursor) throw new Error('database or disk is full');
        return super.commit(batch);
      }
    }
    const server = new FakeServer();
    const { client, of } = phone(server, {}, new FullDisk());
    await client.load();
    await expect(client.sync()).rejects.toThrow();
    expect((await of('sync'))[0]!.t).toMatchObject({ outcome: 'error', phase: 'store' });
  });

  it('a sign-in that could not be renewed is offline for the app and unrenewed for support', async () => {
    // Why: a rate limit or a captive portal answering the renewal read as
    // "offline" while the phone had signal, and support chased the network.
    const server = new FakeServer();
    const real = server.transportFor();
    let renewed = false;
    const fail = () => { if (!renewed) throw new UnrenewedError('Network request failed: the sign-in could not be renewed yet'); };
    const transport: Transport = {
      ...real,
      append: async (e) => { fail(); return real.append(e); },
      pull: async (...a) => { fail(); return real.pull(...a); }
    };
    const { client, wall, of } = phone(server, { transport });
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    const r = await client.sync();
    expect(r.offline).toBe(true);
    expect(await client.pendingCount()).toBe(1);
    renewed = true;
    wall.t += 10 * 60_000;
    await client.sync();
    const syncs = await of('sync');
    expect(syncs.map((s) => s.t.outcome)).toEqual(['unrenewed', 'ok']);
    expect(syncs[1]!.n.offlineMs).toBeGreaterThanOrEqual(10 * 60_000);
  });
});

describe('load, checkpoint and snapshot records', () => {
  it('a checkpoint says what it cost, and the next load starts from it', async () => {
    // Why: serializing a big language is a phone's longest single task, and
    // nothing recorded it; a slow open could not be told from a slow checkpoint.
    const server = new FakeServer();
    const store = new MemoryStore();
    const a = phone(server, { checkpointEvery: 3 }, store);
    await a.client.load();
    for (let i = 1; i <= 4; i++) await a.client.append('v1.UnitAdded', unit(i));
    await a.client.sync();
    const [cp] = await a.of('checkpoint');
    expect(cp).toMatchObject({ orgId: 'org1', streamId: 'p1', t: { path: 'fast' }, n: { seq: 4, pruned: 4 } });
    expect(cp!.n.kb).toBeGreaterThanOrEqual(0);
    expect(cp!.n.ms).toBeGreaterThanOrEqual(0);
    const [first] = await a.of('load');
    expect(first!.t).toEqual({ reason: 'open', checkpoint: 'none' });
    expect(first!.n).toMatchObject({ readMs: expect.any(Number), foldMs: expect.any(Number) });

    const b = phone(server, {}, store);
    await b.client.load();
    expect((await b.of('load'))[0]!.t).toEqual({ reason: 'open', checkpoint: 'ok' });
  });

  it('after a reducer update: the old checkpoint is named, and the snapshot that follows says why', async () => {
    // Why: after #134 a phone drops a checkpoint the new reducer cannot read
    // and fetches the stream again; that must not look like a cold install.
    const server = new FakeServer();
    const store = new MemoryStore();
    const before = phone(server, { checkpointEvery: 2 }, store);
    await before.client.load();
    for (let i = 1; i <= 3; i++) await before.client.append('v1.UnitAdded', unit(i));
    await before.client.sync();
    expect(await before.of('checkpoint')).toHaveLength(1);

    server.reducerVersion = REDUCER_VERSION + 1;
    server.makeSnapshot('org1', 'p1');
    const materializer: Materializer<LanguageState> = { ...LANGUAGE_MATERIALIZER, version: REDUCER_VERSION + 1 };
    const after = phone(server, { materializer }, store);
    await after.client.load();
    const [load] = await after.of('load');
    expect(load!.t).toEqual({ reason: 'open', checkpoint: 'old_reducer' });
    expect(load!.n.staleCheckpointSeq).toBe(3);
    await after.client.sync();
    expect((await after.of('snapshot')).map((r) => r.t)).toEqual([{ outcome: 'ok', why: 'reducer' }]);
    expect((await after.of('load')).map((r) => r.t.reason)).toEqual(['open', 'snapshot']);
  });

  it('a first install asks for a snapshot as a cold start', async () => {
    const server = new FakeServer();
    const writer = phone(server);
    await writer.client.load();
    await writer.client.append('v1.UnitAdded', unit(1));
    await writer.client.sync();
    server.makeSnapshot('org1', 'p1');
    const fresh = phone(server, { deviceId: 'dB' });
    await fresh.client.trackOpen();
    await fresh.client.load();
    await fresh.client.sync();
    expect((await fresh.of('snapshot')).map((r) => r.t)).toEqual([{ outcome: 'ok', why: 'cold' }]);
    const [open] = await fresh.of('open');
    expect(open).toMatchObject({ t: { cold: 'yes' }, n: { syncs: 1 } });
    expect(open!.n.snapshotMs).toBeGreaterThanOrEqual(0);
    expect(open!.n.loadMs).toBeGreaterThanOrEqual(0);
  });
});

/** A language of `n` passages on `server`, each with a recording, snapshotted with the server's cut (decisions.md 147). */
async function cutLanguage(server: FakeServer, n: number) {
  server.serverCut = true;
  const lead = phone(server, { deviceId: 'dL', actorId: 'lead' });
  await lead.client.load();
  for (let i = 0; i < n; i++) await lead.client.append('v1.UnitAdded', unit(i));
  for (let i = 0; i < n; i++) await lead.client.append('v1.RecordingAdded', { recordingId: `r${i}`, unitId: `u${i}`, kind: 'target', cards: [{ hash: `h${i}`, durationMs: 1000 }] });
  await lead.client.sync();
  server.makeSnapshot('org1', 'p1');
  return lead;
}

/** A store whose writes fail while `full` says, for the writes `which` picks. */
class FlakyStore extends MemoryStore {
  full = false;
  which: (batch: WriteBatch) => boolean = () => true;
  error: () => Error = () => new Error('database or disk is full');
  override async commit(batch: WriteBatch): Promise<void> {
    if (this.full && this.which(batch)) throw this.error();
    return super.commit(batch);
  }
}

describe('audit of 2026-12-04: every failure leaves a record, once', () => {
  it('a failure is throttled by outcome, phase and code: a second kind in the hour is kept, a repeat counted', async () => {
    // Why: the throttle keyed on the outcome alone, so `pull:57014` then a full disk within the hour kept only the first.
    const server = new FakeServer();
    const real = server.transportFor();
    let timeout = true;
    const transport: Transport = { ...real, pull: async (...a) => { if (timeout) throw new ServerError('57014: canceling statement', '57014'); return real.pull(...a); } };
    const store = new FlakyStore();
    store.which = (b) => !!b.cursor;
    const { client, wall, of } = phone(server, { transport }, store);
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    await expect(client.sync()).rejects.toBeInstanceOf(ServerError);
    wall.t += 60_000;
    await expect(client.sync()).rejects.toBeInstanceOf(ServerError);
    wall.t += 60_000;
    timeout = false;
    store.full = true;
    await expect(client.sync()).rejects.toThrow('disk is full');
    wall.t += 60 * 60_000;
    timeout = true;
    store.full = false;
    await expect(client.sync()).rejects.toBeInstanceOf(ServerError);
    const syncs = await of('sync');
    expect(syncs.map((r) => [r.t.outcome, r.t.phase, r.t.code ?? null, r.n.repeats ?? 0])).toEqual([
      ['error', 'pull', '57014', 0], ['error', 'store', null, 0], ['error', 'pull', '57014', 1]
    ]);
    // A sync that failed part-way says what it moved first: the push went before the pull failed.
    expect(syncs[0]!.n).toMatchObject({ pushed: 1, pulled: 0 });
  });

  it('offline carries what it moved before the link went, and the caller is told nothing moved, as before', async () => {
    const server = new FakeServer();
    const real = server.transportFor();
    const transport: Transport = { ...real, pull: async () => { throw new OfflineError('fetch failed'); } };
    const { client, of } = phone(server, { transport });
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    const r = await client.sync();
    expect(r).toMatchObject({ offline: true, pushed: 0 });
    expect((await of('sync'))[0]).toMatchObject({ t: { outcome: 'offline' }, n: { pushed: 1 } });
  });

  it('a refusal says where it happened', async () => {
    const server = new FakeServer();
    server.refuse = 'not a member';
    const { client, of } = phone(server);
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    await client.sync();
    expect((await of('sync'))[0]!.t).toEqual({ outcome: 'refused', phase: 'push' });
  });

  it("teammates' work that fails to deliver is the phase `deliver`, not `push`", async () => {
    const server = new FakeServer();
    const part = {
      claimable: null, nearbyAuthors: async () => new Set<string>(), afterSync: async () => {}, holdBack: async (b: unknown[]) => b,
      holdsAny: async () => false, pulled: async () => null, filled: async () => [],
      deliver: async () => { throw new ServerError('XX000: relay broke', 'XX000'); }
    };
    const { client, of } = phone(server, { nearby: (() => part) as unknown as NonNullable<SyncClientOptions['nearby']> });
    await client.load();
    await expect(client.sync()).rejects.toBeInstanceOf(ServerError);
    expect((await of('sync'))[0]!.t).toMatchObject({ outcome: 'error', phase: 'deliver', code: 'XX000' });
  });

  it("a fill step that fails is recorded with the phase `fill`, from the scheduler's slice and from a screen's passage", async () => {
    // Why: `fillSome` rethrew without a record and `loadUnits` swallowed its errors: a fill that failed every time left nothing.
    const server = new FakeServer();
    await cutLanguage(server, 8);
    const real = server.transportFor();
    let code: string | null = null;
    const transport: Transport = { ...real, snapshotRows: async (...a) => { if (code) throw new ServerError(`${code}: no`, code); return real.snapshotRows!(...a); } };
    const { client, wall, of } = phone(server, { deviceId: 'dB', actorId: 'r1', transport, keepOnDisk: true, fillAtOnceRows: 0, fillPageRows: 2, fillBudgetMs: 0 });
    await client.load();
    const first = await client.sync();
    expect(first.filling).toBe(true);
    code = '57014';
    await expect(client.fillSome()).rejects.toBeInstanceOf(ServerError);
    wall.t += 1000;
    // The same failure again in the hour: counted, not written.
    await expect(client.fillSome()).rejects.toBeInstanceOf(ServerError);
    // A screen asks for a passage not filled in yet: the fill fails another way, and the screen goes on.
    code = 'XX000';
    const missing = ['u7', 'u6', 'u5', 'u4', 'u3', 'u2', 'u1', 'u0'].find((u) => !client.isFilled(u))!;
    await client.loadUnits([missing]);
    const fails = (await of('sync')).filter((r) => r.t.outcome === 'error');
    expect(fails.map((r) => [r.t.phase, r.t.code])).toEqual([['fill', '57014'], ['fill', 'XX000']]);
    expect(fails[0]!.n.pullNetMs).toBeGreaterThanOrEqual(0);
    // A screen's step outside a sync gives no network time of its own.
    expect(fails[1]!.n.pullNetMs).toBeUndefined();
  });

  it("the phone's database gives its error number, never its text, and its direct writes are the store's", async () => {
    // Why: expo-sqlite gives every native failure the code ERR_INTERNAL_SQLITE_ERROR and the cause only in the text.
    const expo = Object.assign(new Error("Call to function 'NativeStatement.finalizeAsync' has been rejected.\n→ Caused by: Error code 13: database or disk is full"), { code: 'ERR_INTERNAL_SQLITE_ERROR' });
    expect(diagCodeOf(expo)).toBe('sqlite13');
    expect(diagCodeOf(Object.assign(new Error('database is locked'), { code: 'ERR_SQLITE_ERROR', errcode: 5 }))).toBe('sqlite5');
    expect(diagCodeOf(Object.assign(new Error('no number here'), { code: 'ERR_INTERNAL_SQLITE_ERROR' }))).toBe('ERR_INTERNAL_SQLITE_ERROR');
    expect(diagCodeOf(new ServerError('57014: x', '57014'))).toBe('57014');
    expect(diagCodeOf({ status: 503 })).toBe('http503');

    const server = new FakeServer();
    const writer = phone(server, { deviceId: 'dW' });
    await writer.client.load();
    for (let i = 0; i < 5; i++) await writer.client.append('v1.UnitAdded', unit(i));
    await writer.client.sync();
    server.chunkChars = 100;
    server.makeSnapshot('org1', 'p1');
    // A snapshot's pieces go straight to the store: a full disk there is the store's, not the snapshot's.
    const store = new FlakyStore();
    store.full = true;
    store.which = (b) => Object.keys(b.meta ?? {}).some((k) => k.startsWith('snapchunks:org1/p1:'));
    store.error = () => expo;
    const fresh = phone(server, { deviceId: 'dB' }, store);
    await fresh.client.load();
    await expect(fresh.client.sync()).rejects.toThrow();
    expect((await fresh.of('sync'))[0]!.t).toMatchObject({ outcome: 'error', phase: 'store', code: 'sqlite13' });
    expect(JSON.stringify(await fresh.of('sync'))).not.toMatch(/disk is full/);
  });

  it('a first open the app was closed during goes on: its time is the sessions\' own, and it is still cold', async () => {
    // Why: the clock was in memory; the next session started it again and, finding part of the stream, said `cold: no`.
    // The hours the app was closed are no download time: every reader takes `ms` as the time spent on it.
    const server = new FakeServer();
    const writer = phone(server, { deviceId: 'dW' });
    await writer.client.load();
    for (let i = 0; i < 4; i++) await writer.client.append('v1.UnitAdded', unit(i));
    await writer.client.sync();
    const store = new MemoryStore();
    const a = phone(server, { deviceId: 'dB', pullPageSize: 1, pullBudgetMs: 0 }, store);
    await a.client.trackOpen();
    await a.client.load();
    // 40 s into the first session it still has more to pull: that time is kept for the next.
    a.wall.t += 40_000;
    expect((await a.client.sync()).more).toBe(true);
    expect(await a.of('open')).toEqual([]);
    expect(await store.cursor('org1', 'p1')).toBeGreaterThan(0);

    const b = phone(server, { deviceId: 'dB' }, store);
    b.wall.t = 90_000;
    await b.client.trackOpen();
    await b.client.load();
    await b.client.sync();
    const [open] = await b.of('open');
    expect(open).toMatchObject({ t: { cold: 'yes' }, n: { sessions: 2, syncs: 1 } });
    expect(open!.n.ms).toBeGreaterThanOrEqual(40_000);
    expect(open!.n.ms).toBeLessThan(50_000);
    expect(await store.meta('opening:org1/p1')).toBe('');

    // Opened again later: a new open, timed from then.
    const c = phone(server, { deviceId: 'dB' }, store);
    c.wall.t = 500_000;
    await c.client.trackOpen();
    await c.client.load();
    await c.client.sync();
    expect((await c.of('open'))[0]).toMatchObject({ t: { cold: 'no' }, n: { sessions: 1 } });
    expect((await c.of('open'))[0]!.n.ms).toBeLessThan(10_000);
  });

  it('a spell offline that spans an app restart is measured from when it began', async () => {
    const server = new FakeServer();
    const store = new MemoryStore();
    const a = phone(server, {}, store);
    await a.client.load();
    server.offline = true;
    await a.client.sync();
    server.offline = false;
    const b = phone(server, {}, store);
    b.wall.t = 600_000;
    await b.client.load();
    await b.client.sync();
    const [ok] = await b.of('sync');
    expect(ok!.t.outcome).toBe('ok');
    expect(ok!.n.offlineMs).toBeGreaterThanOrEqual(590_000);
    expect(await store.meta('offlineSince:org1/p1')).toBe('');
  });
});

describe('audit of 2026-12-04: snapshot downloads say how they ended', () => {
  async function snapshotted(server: FakeServer, units = 30) {
    const writer = phone(server, { deviceId: 'dW' });
    await writer.client.load();
    for (let i = 0; i < units; i++) await writer.client.append('v1.UnitAdded', unit(i));
    await writer.client.sync();
    server.chunkChars = 300;
    server.makeSnapshot('org1', 'p1');
    return writer;
  }

  it('cut short says how far it got, once an hour; a newer snapshot on resume is `moved`; the one taken says its write time', async () => {
    const server = new FakeServer();
    const writer = await snapshotted(server);
    const store = new MemoryStore();
    const { client, wall, of } = phone(server, { deviceId: 'dB' }, store);
    await client.load();
    server.failChunkAfter = server.chunkCalls + 2;
    expect((await client.sync()).offline).toBe(true);
    wall.t += 60_000;
    expect((await client.sync()).offline).toBe(true);
    wall.t += 60 * 60_000;
    expect((await client.sync()).offline).toBe(true);
    const cut = await of('snapshot');
    expect(cut.map((r) => r.t.outcome)).toEqual(['cut_short', 'cut_short']);
    const chunks = cut[0]!.n.chunks!;
    expect(chunks).toBeGreaterThan(3);
    expect(cut[0]!.n).toMatchObject({ savedChunks: 2, resumedChunks: 0 });
    expect(cut[1]!.n).toMatchObject({ savedChunks: 2, resumedChunks: 2, repeats: 1 });

    // The server moves on before the phone comes back: what it saved is dropped, and said.
    await writer.client.append('v1.UnitAdded', unit(99));
    await writer.client.sync();
    const oldSeq = cut[0]!.n.seq;
    server.makeSnapshot('org1', 'p1');
    server.failChunkAfter = Infinity;
    await client.sync();
    const all = await of('snapshot');
    expect(all.slice(2).map((r) => r.t.outcome)).toEqual(['moved', 'ok']);
    expect(all[2]!.n).toEqual({ chunks, seq: oldSeq });
    expect(all[3]!.n.writeMs).toBeGreaterThanOrEqual(0);
    expect(all[3]!.n.seq).toBeGreaterThan(oldSeq!);
  });

  it('a snapshot that changes during its download is `moved`, not `stale`', async () => {
    // Why: `stale` reads as "older than the phone needs"; this one was the newest, and the server replaced it mid-way.
    const server = new FakeServer();
    const writer = await snapshotted(server);
    await writer.client.append('v1.UnitAdded', unit(99));
    await writer.client.sync();
    const real = server.transportFor();
    let first = true;
    const transport: Transport = {
      ...real,
      snapshotChunk: async (...a) => {
        const text = await real.snapshotChunk(...a);
        if (first) { first = false; server.makeSnapshot('org1', 'p1'); }
        return text;
      }
    };
    const { client, of } = phone(server, { deviceId: 'dB', transport });
    await client.load();
    await client.sync();
    const [moved] = await of('snapshot');
    expect(moved!.t.outcome).toBe('moved');
    expect(moved!.n.savedChunks).toBeGreaterThan(0);
    expect(moved!.n.savedChunks).toBeLessThan(moved!.n.chunks!);
  });

  it("the organization's stream, which never has a snapshot, records no `none`; a language does", async () => {
    // Why: every cold start or reinstall wrote a "no snapshot" record for the organization that read as trouble.
    const server = new FakeServer();
    const org = phone(server, { streamId: ORG_STREAM });
    await org.client.load();
    await org.client.sync();
    expect(await org.of('snapshot')).toEqual([]);
    const lang = phone(server);
    await lang.client.load();
    await lang.client.sync();
    expect((await lang.of('snapshot')).map((r) => r.t.outcome)).toEqual(['none']);
  });

  it('network ms are the time calls were out, not the phone writing what they brought', async () => {
    // Why: `pullNetMs` held writing a snapshot's pieces and a fill's rows, so a slow phone read as a slow link.
    const server = new FakeServer();
    const writer = phone(server, { deviceId: 'dW' });
    await writer.client.load();
    for (let i = 0; i < 3; i++) await writer.client.append('v1.UnitAdded', unit(i));
    await writer.client.sync();
    server.makeSnapshot('org1', 'p1');
    const wall = { t: 1_000 };
    const real = server.transportFor();
    const transport: Transport = { ...real, snapshotChunk: async (...a) => { wall.t += 300; return real.snapshotChunk(...a); } };
    class SlowDisk extends MemoryStore {
      override async commit(batch: WriteBatch): Promise<void> {
        if (Object.keys(batch.meta ?? {}).some((k) => k.startsWith('snapchunks:org1/p1:'))) wall.t += 1_000;
        return super.commit(batch);
      }
    }
    const records = new MemoryDiagStore();
    let n = 0;
    const diag = new Diagnostics({ store: records, newId: () => `d${++n}`, now: () => wall.t, maxRecords: Infinity });
    const client = new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dB', store: new SlowDisk(), transport, diag,
      clock: new HlcClock('dB', () => wall.t), now: () => wall.t, newId: () => `e${++n}`
    });
    await client.load();
    await client.sync();
    await diag.settle();
    const [r] = records.records.filter((x) => x.kind === 'sync');
    expect(r!.n.pullNetMs).toBe(300);
    expect(r!.n.applyMs).toBeGreaterThanOrEqual(1_000);
  });

  it('time off the screen is left out of a sync, and said as awayMs', async () => {
    // Why (LAN-322): a browser froze a hidden tab while its pull was out. The answer was read
    // 20 minutes later, and the record said a sync with nothing to move took 20 minutes.
    const server = new FakeServer();
    const wall = { t: 1_000 };
    const records = new MemoryDiagStore();
    let n = 0;
    const diag = new Diagnostics({ store: records, newId: () => `d${++n}`, now: () => wall.t, maxRecords: Infinity });
    const real = server.transportFor();
    let hide = false;
    const transport: Transport = {
      ...real,
      pull: async (...a) => {
        wall.t += 200;
        if (hide) {
          hide = false;
          diag.away(true);
          wall.t += 20 * 60_000;
          diag.away(false);
        }
        return real.pull(...a);
      }
    };
    const client = new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dA', store: new MemoryStore(), transport, diag,
      clock: new HlcClock('dA', () => wall.t), now: () => wall.t, newId: () => `e${++n}`
    });
    await client.load();
    await client.sync();
    hide = true;
    // Nothing to move: with the frozen 20 minutes left out, the sync is not slow, and not worth a record.
    await client.sync();
    await diag.settle();
    expect(records.records.filter((x) => x.kind === 'sync')).toHaveLength(1);
    await client.append('v1.UnitAdded', unit(1));
    hide = true;
    await client.sync();
    await diag.settle();
    const [shown, hidden, more] = records.records.filter((x) => x.kind === 'sync');
    expect(more).toBeUndefined();
    expect(shown!.n.awayMs).toBeUndefined();
    expect(hidden!.n.awayMs).toBe(20 * 60_000);
    expect(hidden!.n.ms).toBeLessThan(10_000);
    expect(hidden!.n.pullNetMs).toBeLessThan(10_000);
    expect(hidden!.n.applyMs).toBeLessThan(10_000);
    expect(hidden!.n.pullNetMs! + hidden!.n.pushNetMs! + hidden!.n.applyMs!).toBe(hidden!.n.ms);
  });

  it('a spell off the screen comes out of the own work first, then the pull, then the push', () => {
    expect(shownParts(10_000, 1_000, 2_000, 0)).toEqual({ pushNetMs: 1_000, pullNetMs: 2_000, applyMs: 7_000 });
    expect(shownParts(10_000, 1_000, 2_000, 5_000)).toEqual({ pushNetMs: 1_000, pullNetMs: 2_000, applyMs: 2_000 });
    expect(shownParts(10_000, 1_000, 2_000, 8_000)).toEqual({ pushNetMs: 1_000, pullNetMs: 1_000, applyMs: 0 });
    expect(shownParts(10_000, 1_000, 2_000, 10_000)).toEqual({ pushNetMs: 0, pullNetMs: 0, applyMs: 0 });
  });

  it('the recorder counts only the time off the screen since a moment', () => {
    const t = { now: 0 };
    const diag = new Diagnostics({ store: new MemoryDiagStore(), newId: () => 'x', now: () => t.now });
    diag.away(true);
    t.now = 100;
    diag.away(true);
    t.now = 300;
    diag.away(false);
    diag.away(false);
    t.now = 1_000;
    diag.away(true);
    t.now = 1_500;
    expect(diag.awayMs(0)).toBe(800);
    expect(diag.awayMs(200)).toBe(600);
    expect(diag.awayMs(1_200)).toBe(300);
  });

  it('calls out together count once', () => {
    const t = { now: 0 };
    const clock = new CallClock(() => t.now);
    clock.begin('pull');
    t.now = 100;
    clock.begin('pull');
    t.now = 300;
    clock.end('pull');
    t.now = 400;
    clock.end('pull');
    t.now = 1_000;
    clock.begin('push');
    expect(clock.ms('pull')).toBe(400);
    t.now = 1_050;
    expect(clock.ms('push')).toBe(50);
    clock.restart();
    t.now = 1_060;
    clock.end('push');
    expect([clock.ms('pull'), clock.ms('push')]).toEqual([0, 10]);
  });

  it('a request with no answer is tallied for its language', async () => {
    const server = new FakeServer();
    const real = server.transportFor();
    const transport: Transport = { ...real, pull: () => new Promise(() => {}) };
    const { client, of } = phone(server, { transport, requestLimitMs: 5 });
    await client.load();
    expect((await client.sync()).offline).toBe(true);
    const diag = (client as unknown as { opts: { diag: Diagnostics } }).opts.diag;
    diag.closeTallies();
    expect(await of('expected')).toMatchObject([{ orgId: 'org1', streamId: 'p1', t: { where: 'sync request', name: 'pull', code: 'no_answer' }, n: { count: 1 } }]);
  });
});

describe('audit of 2026-12-04: the fill and the redaction wait', () => {
  it('says once per snapshot why it took the whole snapshot, however often a dropped link restarts the download', async () => {
    const server = new FakeServer();
    const writer = phone(server, { deviceId: 'dW' });
    await writer.client.load();
    for (let i = 0; i < 30; i++) await writer.client.append('v1.UnitAdded', unit(i));
    await writer.client.sync();
    server.chunkChars = 300;
    server.makeSnapshot('org1', 'p1');
    const { client, of } = phone(server, { deviceId: 'dB', keepOnDisk: true });
    await client.load();
    server.failChunkAfter = server.chunkCalls + 2;
    expect((await client.sync()).offline).toBe(true);
    expect((await client.sync()).offline).toBe(true);
    server.failChunkAfter = Infinity;
    await client.sync();
    expect((await of('fill')).map((r) => r.t)).toEqual([{ event: 'fallback', why: 'cold', reason: 'no_cut' }]);
  });

  it('an older server, without the cut function, is `no_rpc`', async () => {
    const server = new FakeServer();
    await cutLanguage(server, 4);
    const real = server.transportFor();
    const transport: Transport = { ...real, snapshotHead: async () => { throw new MissingRpcError('Could not find the function'); } };
    const { client, of } = phone(server, { deviceId: 'dB', actorId: 'r1', transport, keepOnDisk: true });
    await client.load();
    await client.sync();
    expect((await of('fill')).map((r) => r.t.reason)).toEqual(['no_rpc']);
    expect((await of('snapshot')).map((r) => r.t.outcome)).toEqual(['ok']);
  });

  it('waiting for a snapshot past a redaction, it asks where the newest is before downloading the head, and says `stale` once', async () => {
    // Why: for half an hour after a redaction inside the checkpoint, every pull downloaded the whole head to find it older.
    const server = new FakeServer();
    const lead = await cutLanguage(server, 6);
    const { client, wall, of } = phone(server, { deviceId: 'dB', actorId: 'r1', keepOnDisk: true, fillAtOnceRows: 2_000 });
    await client.load();
    await client.sync();
    expect(client.fillProgress()).toBeNull();
    const target = server.log.find((e) => e.type === 'v1.RecordingAdded')!;
    await lead.client.append('v1.Redacted', { eventId: target.id });
    await lead.client.sync();
    const heads = server.headCalls;
    for (let i = 0; i < 3; i++) { wall.t += 60_000; await client.sync(); }
    expect(server.headCalls).toBe(heads);
    expect((await of('snapshot')).filter((r) => r.t.outcome === 'stale').map((r) => r.t.why)).toEqual(['redaction']);
    // Once the server has one past it, the phone takes it.
    server.makeSnapshot('org1', 'p1');
    await client.sync();
    expect(server.headCalls).toBe(heads + 1);
    expect((await of('snapshot')).at(-1)!.t).toEqual({ outcome: 'ok', why: 'redaction' });
  });

  it("a language never listed writes nothing more on each poll, and folds nothing again", async () => {
    // Why: a language whose organization never listed it wrote a `sync` and a `load` record on every poll.
    const server = new FakeServer();
    let listed = false;
    server.authorize = () => (listed ? null : `${NOT_LISTED_TEXT} in its organization`);
    const { client, wall, of } = phone(server);
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    await client.sync();
    expect((await of('sync')).map((r) => r.n.rejNotListed)).toEqual([1]);
    const loads = (await of('load')).length;
    for (let i = 0; i < 3; i++) { wall.t += 5 * 60_000; await client.sync(); }
    expect(await of('sync')).toHaveLength(1);
    expect(await of('load')).toHaveLength(loads);
    expect(client.getState().units.u1).toBeUndefined();
    // Listed at last: the work goes, and that is news.
    listed = true;
    wall.t += 5 * 60_000;
    await client.sync();
    expect((await of('sync')).at(-1)!.n).toMatchObject({ pushed: 1, rejected: 0 });
    expect(client.getState().units.u1).toBeDefined();
  });

  it("passages' lines that cannot be worked out are counted for the language", async () => {
    const server = new FakeServer();
    const lead = await cutLanguage(server, 4);
    const store = new FlakyStore();
    // What working out lines writes: the lines, and beside them what is still owed.
    store.which = (b) => !b.cursor && ((b.kept?.upsert ?? []).some((r) => r.kind === LINE) || Object.keys(b.meta ?? {}).some((k) => k.startsWith('linesOwed:')));
    const { client, of } = phone(server, { deviceId: 'dB', actorId: 'r1', keepOnDisk: true, fillAtOnceRows: 2_000 }, store);
    await client.load();
    await client.sync();
    await lead.client.append('v1.RecordingAdded', { recordingId: 'rX', unitId: 'u1', kind: 'target', cards: [{ hash: 'hX', durationMs: 1000 }] });
    await lead.client.sync();
    store.full = true;
    await client.sync();
    const diag = (client as unknown as { opts: { diag: Diagnostics } }).opts.diag;
    diag.closeTallies();
    const [lines] = (await of('expected')).filter((r) => r.t.where === 'passage lines');
    expect(lines).toMatchObject({ orgId: 'org1', streamId: 'p1', t: { name: 'Error' } });
    expect(lines!.n.count).toBeGreaterThanOrEqual(1);
  });
});
