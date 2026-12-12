import { emptyLanguageState, foldLanguage, HlcClock, languageLines, LINES_VERSION, ORG_STREAM, PERSON_ORG, PART_OF_KIND, putEntry, REDUCER_VERSION, withOwnParts, type LanguageState, type Snapshot } from '@langquest-next/core';
import { PART_KINDS } from '../src/keptLanguage';
import { cutLanguage } from '../src/serverCut';
import { MemoryStore } from '../src/memoryStore';
import { runSnapshotWorker } from '../src/snapshotWorker';
import { SyncClient } from '../src/syncClient';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSupabase } from './fakeSupabase';

const unit = (i: number) => ({ unitId: `u${i}`, parentUnitId: null, kind: 'passage', label: `P${i}`, order: `a${String(i).padStart(4, '0')}` });
const HOUR = 60 * 60 * 1000;

/** A stream with `n` units (numbered from `from`) written by a client and pushed to the server. */
async function language(server: FakeServer, streamId: string, n: number, orgId = 'org1', from = 0) {
  const wall = { t: from * 10 };
  let k = from;
  const client = new SyncClient({
    orgId, streamId, actorId: 'lead', deviceId: `d-${streamId}`, store: new MemoryStore(), transport: server.transportFor(),
    clock: new HlcClock(`d-${streamId}`, () => (wall.t += 1)), newId: () => `${streamId}-e${++k}`
  });
  await client.load();
  for (let i = from; i < from + n; i++) await client.append('v1.UnitAdded', unit(i));
  await client.sync();
  return client;
}

describe('runSnapshotWorker (the projection pass, against a fake service client)', () => {
  it('writes a first snapshot for each language, smallest first, and skips the organization and person streams', async () => {
    const server = new FakeServer();
    await language(server, 'big', 3);
    await language(server, 'small', 1);
    await language(server, ORG_STREAM, 1);
    await language(server, 'mine', 1, PERSON_ORG);
    const fake = fakeSupabase(server);
    const out = await runSnapshotWorker(fake.client);
    expect(out.map((r) => [r.streamId, r.serverSeq, r.updated, r.written])).toEqual([
      ['small', 1, true, true],
      ['big', 3, true, true]
    ]);
    expect(fake.puts().map((c) => [c.args['p_stream_id'], c.args['p_server_seq']])).toEqual([['small', 1], ['big', 3]]);
    expect(Object.keys(server.snapshots.get('org1/big')!.state.units)).toHaveLength(3);
    // Applied-id bookkeeping is not stored in a snapshot.
    expect(server.snapshots.get('org1/big')!.state.appliedEventIds).toEqual({});
  });

  it('a second pass over a stream that has not moved writes nothing, and still shows the Inbox the snapshot', async () => {
    const server = new FakeServer();
    await language(server, 'a', 2);
    const fake = fakeSupabase(server);
    await runSnapshotWorker(fake.client);
    const observed: Snapshot[] = [];
    const out = await runSnapshotWorker(fake.client, 1000, async (s) => { observed.push(s); });
    expect(out).toEqual([{ orgId: 'org1', streamId: 'a', serverSeq: 2, updated: false, written: false }]);
    expect(fake.puts()).toHaveLength(1);
    expect(observed.map((s) => s.serverSeq)).toEqual([2]);
  });

  it('asks for a snapshot\'s pieces a few at a time, and never more than six', async () => {
    const server = new FakeServer();
    await language(server, 'a', 5);
    const fake = fakeSupabase(server);
    await runSnapshotWorker(fake.client);
    server.chunkChars = 100;
    let now = 0;
    let most = 0;
    let pieces = 0;
    const rpc = fake.client.rpc.bind(fake.client) as (fn: string, args: unknown) => PromiseLike<unknown>;
    fake.client.rpc = ((fn: string, args: unknown) => {
      if (fn !== 'get_snapshot_chunk') return rpc(fn, args);
      most = Math.max(most, (now += 1));
      pieces += 1;
      return new Promise((r) => { setTimeout(r, 2); }).then(() => rpc(fn, args)).finally(() => { now -= 1; });
    }) as typeof fake.client.rpc;
    const observed: Snapshot[] = [];
    await runSnapshotWorker(fake.client, 1000, async (s) => { observed.push(s); });
    expect(pieces).toBeGreaterThan(6);
    expect(most).toBe(6);
    expect(Object.keys(observed[0]!.state.units)).toHaveLength(5);
  });

  it('pages the log by page size, including a stream that fills its last page exactly', async () => {
    const server = new FakeServer();
    await language(server, 'a', 5);
    for (const [pageSize, pulls] of [[2, 3], [5, 2], [100, 1]] as const) {
      const fake = fakeSupabase(server);
      server.snapshots.clear();
      const before = server.pullCalls;
      const [r] = await runSnapshotWorker(fake.client, pageSize);
      expect(r!.serverSeq).toBe(5);
      expect(server.pullCalls - before).toBe(pulls);
      expect(Object.keys(server.snapshots.get('org1/a')!.state.units)).toHaveLength(5);
    }
  });

  it('visit decides which languages are looked at; the others are not even read', async () => {
    const server = new FakeServer();
    await language(server, 'a', 1);
    await language(server, 'b', 1);
    const fake = fakeSupabase(server);
    const out = await runSnapshotWorker(fake.client, 1000, undefined, (_org, stream) => stream === 'b');
    expect(out.map((r) => r.streamId)).toEqual(['b']);
    expect(fake.calls.filter((c) => c.fn === 'get_snapshot_meta').map((c) => c.args['p_stream_id'])).toEqual(['b']);
  });

  describe('with a snapshot already stored (decisions.md 88)', () => {
    async function stored(created: string | null, snapshotsError?: string) {
      const server = new FakeServer();
      const client = await language(server, 'a', 3);
      server.makeSnapshot('org1', 'a');
      const fake = fakeSupabase(server, { snapshotCreatedAt: created, ...(snapshotsError ? { snapshotsError } : {}) });
      return { server, client, fake };
    }

    it('folds a short tail for the Inbox but waits to write while the snapshot is young', async () => {
      const { client, fake } = await stored(new Date().toISOString());
      await client.append('v1.UnitAdded', unit(3));
      await client.sync();
      const observed: Snapshot[] = [];
      const [r] = await runSnapshotWorker(fake.client, 1000, async (s) => { observed.push(s); });
      expect(r).toMatchObject({ serverSeq: 4, updated: true, written: false });
      expect(fake.puts()).toHaveLength(0);
      expect(Object.keys(observed[0]!.state.units)).toHaveLength(4);
    });

    it('writes once the snapshot is an hour old, or its age is unknown', async () => {
      for (const created of [new Date(Date.now() - 2 * HOUR).toISOString(), null]) {
        const { client, fake } = await stored(created);
        await client.append('v1.UnitAdded', unit(3));
        await client.sync();
        const [r] = await runSnapshotWorker(fake.client);
        expect(r).toMatchObject({ serverSeq: 4, written: true });
        expect(fake.puts()).toHaveLength(1);
      }
    });

    it('writes at 200 new events without asking how old the snapshot is', async () => {
      const { server, fake } = await stored('not read');
      await language(server, 'a', 200, 'org1', 3);
      const [r] = await runSnapshotWorker(fake.client);
      expect(r).toMatchObject({ serverSeq: 203, written: true });
    });

    it('a redaction of something inside the snapshot refolds the whole log and writes at once', async () => {
      const { client, fake } = await stored(new Date().toISOString());
      await client.append('v1.Redacted', { eventId: 'by:lead:a-e1' });
      await client.sync();
      const observed: Snapshot[] = [];
      const [r] = await runSnapshotWorker(fake.client, 2, async (s) => { observed.push(s); });
      expect(r).toMatchObject({ serverSeq: 4, written: true });
      expect(observed[0]!.state.units['u0']).toBeUndefined();
      expect(observed[0]!.state.units['u1']).toBeDefined();
    });

    it('a redaction drops every snapshot from before it, once one past it is stored', async () => {
      // Why: an older snapshot of any version still holds the redacted event, and members can read it (decisions.md 204).
      const { client, fake } = await stored(new Date().toISOString());
      await client.append('v1.Redacted', { eventId: 'by:lead:a-e1' });
      await client.sync();
      await runSnapshotWorker(fake.client);
      const order = fake.calls.filter((c) => c.fn === 'put_snapshot' || c.fn === 'drop_snapshots_before').map((c) => c.fn);
      expect(order.slice(-2)).toEqual(['put_snapshot', 'drop_snapshots_before']);
      const dropped = fake.calls.filter((c) => c.fn === 'drop_snapshots_before');
      expect(dropped.map((c) => c.args)).toEqual([{ p_org_id: 'org1', p_stream_id: 'a', p_server_seq: 4 }]);
    });

    it('a first snapshot of a new reducer, over a log with an old redaction, drops only what is older than that redaction', async () => {
      // Why: the tail of a new reducer's first fold is the whole log. Dropping everything below its new seq would
      // take the old version's snapshot from a phone part-way through a fill on it, though that one was folded past the redaction.
      const server = new FakeServer();
      const client = await language(server, 'a', 3);
      await client.append('v1.Redacted', { eventId: 'by:lead:a-e1' });
      await client.append('v1.UnitAdded', unit(9));
      await client.sync();
      const fake = fakeSupabase(server);
      const [r] = await runSnapshotWorker(fake.client);
      expect(r).toMatchObject({ serverSeq: 5, written: true });
      expect(fake.calls.filter((c) => c.fn === 'drop_snapshots_before').map((c) => c.args['p_server_seq'])).toEqual([4]);
    });

    it('new events with no redaction drop nothing', async () => {
      const { client, fake } = await stored(null);
      await client.append('v1.UnitAdded', unit(3));
      await client.sync();
      const [r] = await runSnapshotWorker(fake.client);
      expect(r).toMatchObject({ written: true });
      expect(fake.calls.filter((c) => c.fn === 'drop_snapshots_before')).toEqual([]);
    });

    it('a drop that fails is raised, as any write is', async () => {
      const { client, fake } = await stored(new Date().toISOString());
      await client.append('v1.Redacted', { eventId: 'by:lead:a-e1' });
      await client.sync();
      fake.fail.set('drop_snapshots_before', 'boom');
      await expect(runSnapshotWorker(fake.client)).rejects.toThrow('drop_snapshots_before org1/a: boom');
    });

    it('an error reading the snapshot age is raised, not guessed', async () => {
      const { client, fake } = await stored(null, 'boom');
      await client.append('v1.UnitAdded', unit(3));
      await client.sync();
      await expect(runSnapshotWorker(fake.client)).rejects.toThrow('snapshot age org1/a: boom');
    });
  });

  describe('failures', () => {
    it('without onError the first failing language stops the pass', async () => {
      const server = new FakeServer();
      await language(server, 'a', 1);
      await language(server, 'b', 1);
      const fake = fakeSupabase(server);
      fake.fail.set('put_snapshot:a', 'timeout');
      await expect(runSnapshotWorker(fake.client)).rejects.toThrow('put_snapshot org1/a: timeout');
    });

    it('with onError that language is reported and the pass goes on', async () => {
      const server = new FakeServer();
      await language(server, 'a', 1);
      await language(server, 'b', 1);
      const fake = fakeSupabase(server);
      fake.fail.set('put_snapshot:a', 'timeout');
      const errors: string[] = [];
      const out = await runSnapshotWorker(fake.client, 1000, undefined, undefined, (org, stream, e) => errors.push(`${org}/${stream}: ${(e as Error).message}`));
      expect(errors).toEqual(['org1/a: put_snapshot org1/a: timeout']);
      expect(out.map((r) => r.streamId)).toEqual(['b']);
    });
  });

  describe('the server\'s cut (decisions.md 147)', () => {
    /** A language whose passages hold recordings, versions and reviews. */
    async function worked(server: FakeServer, n: number) {
      const client = await language(server, 'a', n);
      for (let i = 0; i < n; i++) {
        await client.append('v1.RecordingAdded', { recordingId: `r${i}`, unitId: `u${i}`, kind: 'target', cards: [{ hash: `h${i}`, durationMs: 9 }] });
        await client.append('v1.TakeComposed', { takeId: `t${i}`, unitId: `u${i}`, cardHashes: [`h${i}`], parentTakeId: null });
        await client.append('v1.ReviewRecorded', { reviewId: `rv${i}`, takeId: `t${i}`, kindId: 'peer', outcome: 'looks_good', via: 'app' });
      }
      await client.sync();
      return client;
    }

    it('cuts each snapshot it writes with the phone\'s code, writes every line each fold, and a phone fills from them', async () => {
      const server = new FakeServer();
      const lead = await worked(server, 6);
      const fake = fakeSupabase(server);
      await runSnapshotWorker(fake.client);
      const snap = server.snapshots.get('org1/a')!;
      expect(server.hasCut(snap)).toBe(true);
      // Staged in batches, then moved in with the snapshot.
      const order = fake.calls.map((c) => c.fn).filter((f) => f === 'stage_snapshot_units' || f === 'put_snapshot' || f === 'put_passage_lines_delta');
      // Lines first: a phone that finds a cut with older lines downloads the whole snapshot instead (old_lines).
      expect(order).toEqual(['put_passage_lines_delta', 'stage_snapshot_units', 'put_snapshot']);
      const head = (await server.transportFor().snapshotHead!('org1', 'a', snap.reducerVersion, LINES_VERSION))!;
      expect(head.units.map((u) => u.unitId)).toEqual(['u0', 'u1', 'u2', 'u3', 'u4', 'u5']);
      expect(head.units.reduce((n, u) => n + u.rows, 0)).toBe(cutLanguage(snap.state).rows.length);
      expect(head.lines!.lines).toEqual([0, 1, 2, 3, 4, 5].map((i) => JSON.parse(JSON.stringify(languageLines(snap.state).get(`u${i}`)))));

      // A few events later the pass folds again: no new snapshot is due, but the lines move on.
      await lead.append('v1.ReviewRecorded', { reviewId: 'rv-late', takeId: 't2', kindId: 'peer', outcome: 'needs_changes', via: 'app' });
      await lead.append('v1.RecordingAdded', { recordingId: 'r-late', unitId: 'u2', kind: 'target', cards: [{ hash: 'h-late', durationMs: 9 }] });
      await lead.append('v1.TakeComposed', { takeId: 't-late', unitId: 'u2', cardHashes: ['h-late'], parentTakeId: null });
      await lead.sync();
      const later = fakeSupabase(server, { snapshotCreatedAt: new Date().toISOString() });
      const out = await runSnapshotWorker(later.client);
      expect(out[0]).toMatchObject({ updated: true, written: false });
      // Only the passage whose line changed is sent again (performance-audit-2026-10-26.md item 14).
      const sent = later.calls.find((c) => c.fn === 'put_passage_lines_delta')!.args;
      expect((sent['p_lines'] as { unitId: string }[]).map((l) => l.unitId)).toEqual(['u2']);
      expect(sent['p_removed']).toEqual([]);
      expect(server.lines.get('org1/a')!.seq).toBe(server.head('org1', 'a'));
      expect(server.snapshots.get('org1/a')!.serverSeq).toBeLessThan(server.head('org1', 'a'));

      // The pass read its snapshot back in pieces; the phone reads none.
      server.chunkCalls = 0;
      const phone = new SyncClient({
        orgId: 'org1', streamId: 'a', actorId: 'r1', deviceId: 'dP', store: new MemoryStore(), transport: server.transportFor(), keepOnDisk: true
      });
      await phone.load();
      for (let i = 0; i < 20; i++) {
        const r = await phone.sync();
        if (!r.more && !r.filling) break;
        if (!r.more) await phone.fillSome();
      }
      const store = (phone as unknown as { opts: { store: MemoryStore } }).opts.store;
      const whole = withOwnParts(structuredClone(phone.getState()) as LanguageState);
      for (const kind of PART_KINDS) for (const row of await store.keptAll('org1', 'a', kind)) putEntry(whole, PART_OF_KIND.get(kind)!, row.id, JSON.parse(row.json));
      const truth = foldLanguage([...server.stream('org1', 'a')], emptyLanguageState());
      expect({ ...whole, appliedEventIds: {}, blobs: {} }).toEqual({ ...truth, appliedEventIds: {}, blobs: {} });
      expect(server.chunkCalls).toBe(0);
    });

    it('sends every line when the database cannot say what it holds, and drops the lines of a passage that is gone', async () => {
      const server = new FakeServer();
      const lead = await worked(server, 3);
      const old = fakeSupabase(server);
      old.fail.set('passage_line_digests', 'function not found');
      await runSnapshotWorker(old.client);
      expect(old.calls.map((c) => c.fn)).toContain('put_passage_lines');
      expect(old.calls.map((c) => c.fn)).not.toContain('put_passage_lines_delta');
      expect([...server.lines.get('org1/a')!.byUnit.keys()]).toEqual(['u0', 'u1', 'u2']);

      // A pass that does know the digests, and a line the database holds that the fold no longer has.
      server.lines.get('org1/a')!.byUnit.set('gone', { unitId: 'gone' } as never);
      await lead.append('v1.ReviewRecorded', { reviewId: 'rv-x', takeId: 't0', kindId: 'peer', outcome: 'looks_good', via: 'app' });
      await lead.sync();
      const fresh = fakeSupabase(server, { snapshotCreatedAt: new Date().toISOString() });
      await runSnapshotWorker(fresh.client);
      const sent = fresh.calls.find((c) => c.fn === 'put_passage_lines_delta')!.args;
      expect(sent['p_removed']).toEqual(['gone']);
      // Lines written without a digest are sent once, with theirs; after that nothing is sent for them.
      expect(sent['p_lines']).toHaveLength(3);
      await lead.append('v1.ReviewRecorded', { reviewId: 'rv-y', takeId: 't0', kindId: 'peer', outcome: 'looks_good', via: 'app' });
      await lead.sync();
      const next = fakeSupabase(server, { snapshotCreatedAt: new Date().toISOString() });
      await runSnapshotWorker(next.client);
      expect(next.calls.find((c) => c.fn === 'put_passage_lines_delta')!.args['p_lines']).toEqual([]);
    });

    it('a cut is never out before its lines: a first download at any moment of a pass can fill', async () => {
      // Why: a phone falls back to the whole snapshot, 40 MB for a big language, when the newest cut is past the lines.
      // So the snapshot went first, a phone arriving before the lines did, or for as long as writing them kept failing.
      const server = new FakeServer();
      server.serverCut = true;
      const client = await language(server, 'a', 3);
      const first = fakeSupabase(server);
      await runSnapshotWorker(first.client);
      await client.append('v1.UnitAdded', unit(3));
      await client.sync();
      const fake = fakeSupabase(server, { snapshotCreatedAt: null });
      fake.fail.set('put_passage_lines_delta', 'boom');
      await expect(runSnapshotWorker(fake.client)).rejects.toThrow('put_passage_lines_delta org1/a: boom');
      expect(fake.puts()).toHaveLength(0);
      const head = await server.transportFor().snapshotHead!('org1', 'a', REDUCER_VERSION, LINES_VERSION, true);
      expect(head!.lines!.seq).toBeGreaterThanOrEqual(head!.serverSeq);
      fake.fail.delete('put_passage_lines_delta');
      await runSnapshotWorker(fake.client);
      const after = await server.transportFor().snapshotHead!('org1', 'a', REDUCER_VERSION, LINES_VERSION, true);
      expect(after!.serverSeq).toBe(4);
      expect(after!.lines!.seq).toBe(4);
    });

    it('gives a snapshot written before the cut its rows and lines on the next visit, though nothing new arrived', async () => {
      const server = new FakeServer();
      await worked(server, 3);
      server.makeSnapshot('org1', 'a');
      const snap = server.snapshots.get('org1/a')!;
      expect(server.hasCut(snap)).toBe(false);
      const fake = fakeSupabase(server);
      const out = await runSnapshotWorker(fake.client);
      expect(out[0]).toMatchObject({ updated: false, written: false });
      expect(server.hasCut(server.snapshots.get('org1/a')!)).toBe(true);
      expect(server.lines.get('org1/a')).toMatchObject({ version: LINES_VERSION, seq: snap.serverSeq });
      const order = fake.calls.map((c) => c.fn).filter((f) => f === 'put_snapshot' || f.startsWith('put_passage_lines'));
      expect(order.at(-1)).toBe('put_snapshot');
      // Once it has them, a visit with nothing new writes nothing.
      const again = fakeSupabase(server);
      await runSnapshotWorker(again.client);
      expect(again.calls.map((c) => c.fn).filter((f) => !f.startsWith('from:') && f !== 'list_streams_page' && f !== 'pull_events' && !f.startsWith('get_snapshot'))).toEqual([]);
    });
  });
});
