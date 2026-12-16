import { emptyLanguageState, type Snapshot } from '@langquest-next/core';
import { describe, expect, it, vi } from 'vitest';
import {
  Checkpoints, CopyMark, KEPT_CHECKPOINT_FORMAT, keptCheckpointVersion, SnapshotPieces, startingCopyHeldIn, startingCopyKey
} from '../src/checkpoints';
import type { KeptFill } from '../src/keptFill';
import { MemoryStore } from '../src/memoryStore';
import { OfflineError, type WriteBatch } from '../src/types';

const ORG = 'org-1';
const STREAM = 'lang-1';

function checkpoints(store: MemoryStore, o: { reducerVersion?: number; keptOnDisk?: boolean; keptFormat?: number } = {}) {
  return new Checkpoints({
    store, orgId: ORG, streamId: STREAM, reducerVersion: o.reducerVersion ?? 12, keptOnDisk: o.keptOnDisk ?? false, keptFormat: o.keptFormat,
    commit: (b) => store.commit(b)
  });
}

const snapshot = (reducerVersion: number, serverSeq: number): Snapshot => ({ orgId: ORG, streamId: STREAM, reducerVersion, serverSeq, state: emptyLanguageState() });

describe('the keys a phone already keeps', () => {
  // Renaming one would leave every phone's row behind: its checkpoint, its pieces, its marks.
  it('keep their names', () => {
    const store = new MemoryStore();
    const c = checkpoints(store);
    const p = new SnapshotPieces({ store, orgId: ORG, streamId: STREAM, write: (b) => store.commit(b) });
    const m = new CopyMark({ store, orgId: ORG, streamId: STREAM, fill: null, claimedKey: 'nearbyClaimed:org-1/lang-1' });
    expect([c.snapshotKey(), c.snapshotSeqKey(), c.minSnapshotKey()]).toEqual(['snapshot:org-1/lang-1', 'snapshotSeq:org-1/lang-1', 'snapshotMinSeq:org-1/lang-1']);
    expect([p.chunkKey(), p.chunkPieceKey(40, 3), p.incomingStream()]).toEqual(['snapchunks:org-1/lang-1', 'snapchunks:org-1/lang-1:40:3', 'lang-1#incoming']);
    expect([m.copyKey(), m.downloadedKey(), m.copyLostKey(), startingCopyKey(ORG, STREAM)])
      .toEqual(['startingCopy:org-1/lang-1', 'downloaded:org-1/lang-1', 'copyLost:org-1/lang-1', 'startingCopy:org-1/lang-1']);
  });
});

describe('a kept checkpoint’s version', () => {
  it('is the reducer version times 100 plus the format', () => {
    expect(keptCheckpointVersion(12)).toBe(1200 + KEPT_CHECKPOINT_FORMAT);
    expect(keptCheckpointVersion(12, 1)).toBe(1201);
    expect(checkpoints(new MemoryStore(), { keptOnDisk: true }).version).toBe(1200 + KEPT_CHECKPOINT_FORMAT);
    expect(checkpoints(new MemoryStore(), { keptOnDisk: true, keptFormat: 1 }).version).toBe(1201);
    expect(checkpoints(new MemoryStore()).version).toBe(12);
  });
});

describe('startingCopyHeldIn', () => {
  it('says whether the store holds a teammate’s starting copy, as true or false', async () => {
    const store = new MemoryStore();
    expect(await startingCopyHeldIn(store, ORG, STREAM)).toBe(false);
    await store.commit({ meta: { [startingCopyKey(ORG, STREAM)]: '1' } });
    expect(await startingCopyHeldIn(store, ORG, STREAM)).toBe(true);
    expect(await startingCopyHeldIn(store, ORG, 'lang-2')).toBe(false);
    await store.commit({ meta: { [startingCopyKey(ORG, STREAM)]: '' } });
    expect(await startingCopyHeldIn(store, ORG, STREAM)).toBe(false);
  });
});

describe('Checkpoints', () => {
  it('reads its own tag; a client that keeps the language on disk also reads a whole one and each format it knows', () => {
    const plain = checkpoints(new MemoryStore());
    expect([12, 11, 1202, 1201].map((v) => plain.readable(v))).toEqual([true, false, false, false]);
    const kept = checkpoints(new MemoryStore(), { keptOnDisk: true });
    expect([1202, 12, 1201, 1203, 1102, 11, 0].map((v) => kept.readable(v))).toEqual([true, true, true, false, false, false, false]);
    // A build of format 1 cannot read format 2, which may leave passages on the server.
    const formatOne = checkpoints(new MemoryStore(), { keptOnDisk: true, keptFormat: 1 });
    expect([1201, 12, 1202].map((v) => formatOne.readable(v))).toEqual([true, true, false]);
  });

  it('writes a checkpoint under its own tag, with its seq beside it, the same text with or without the state’s own', () => {
    const c = checkpoints(new MemoryStore(), { keptOnDisk: true });
    const snap = snapshot(12, 40);
    const whole = c.snapshotMeta(snap);
    const given = c.snapshotMeta(snap, JSON.stringify(snap.state));
    expect(whole.meta['snapshotSeq:org-1/lang-1']).toBe('1202:40');
    expect(JSON.parse(whole.meta['snapshot:org-1/lang-1']!)).toMatchObject({ reducerVersion: 1202, serverSeq: 40 });
    expect(given).toEqual(whole);
    expect(whole.chars).toBe(whole.meta['snapshot:org-1/lang-1']!.length);
    expect(snap.reducerVersion, 'the given snapshot is left as it was').toBe(12);
  });

  it('reads the seq kept beside the checkpoint, and none for a reducer it cannot read', async () => {
    const store = new MemoryStore();
    const c = checkpoints(store);
    await store.commit({ meta: { 'snapshotSeq:org-1/lang-1': '12:40' } });
    expect(await c.checkpointSeq()).toBe(40);
    await store.commit({ meta: { 'snapshotSeq:org-1/lang-1': '11:40' } });
    expect(await c.checkpointSeq()).toBeNull();
    await store.commit({ meta: { 'snapshotSeq:org-1/lang-1': '' } });
    expect(await c.checkpointSeq()).toBeNull();
    // An emptied row is no checkpoint even where '' would read as a tag this client knows.
    expect(await checkpoints(store, { reducerVersion: 0 }).checkpointSeq()).toBeNull();
  });

  it('keeps the seq of a checkpoint from an app that did not, once, and answers by its reducer', async () => {
    const store = new MemoryStore();
    const c = checkpoints(store);
    expect(await c.checkpointSeq(), 'no checkpoint at all').toBeNull();
    expect(await store.meta('snapshotSeq:org-1/lang-1')).toBeUndefined();

    await store.commit({ meta: { 'snapshot:org-1/lang-1': JSON.stringify(snapshot(12, 40)) } });
    expect(await c.checkpointSeq()).toBe(40);
    expect(await store.meta('snapshotSeq:org-1/lang-1')).toBe('12:40');

    const other = new MemoryStore();
    await other.commit({ meta: { 'snapshot:org-1/lang-1': JSON.stringify(snapshot(11, 40)) } });
    expect(await checkpoints(other).checkpointSeq()).toBeNull();
    expect(await other.meta('snapshotSeq:org-1/lang-1')).toBe('11:40');
  });

  it('gives back the stored checkpoint whichever reducer wrote it, and as the local one only when it can read it', async () => {
    const store = new MemoryStore();
    const c = checkpoints(store);
    expect(await c.storedCheckpoint()).toBeNull();
    expect(await c.localSnapshot()).toBeNull();
    await store.commit({ meta: { 'snapshot:org-1/lang-1': JSON.stringify(snapshot(11, 40)) } });
    expect(await c.storedCheckpoint()).toMatchObject({ reducerVersion: 11, serverSeq: 40 });
    expect(await c.localSnapshot()).toBeNull();
    await store.commit({ meta: { 'snapshot:org-1/lang-1': JSON.stringify(snapshot(12, 41)) } });
    expect(await c.localSnapshot()).toMatchObject({ reducerVersion: 12, serverSeq: 41 });
  });
});

/** A snapshot's pieces in a store, and every write the pieces made. */
function pieces(meta: Record<string, string> = {}) {
  const store = new MemoryStore();
  const writes: WriteBatch[] = [];
  const p = new SnapshotPieces({ store, orgId: ORG, streamId: STREAM, write: async (b) => { writes.push(b); await store.commit(b); } });
  return { store, writes, p, ready: store.commit({ meta }) };
}

const verdict = (i: number) => `"h${i}":{"size":${i},"hlc":"x","eventId":"e${i}","stored":true}`;
const verdicts = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => verdict(from + i)).join(',');
const upserts = (writes: WriteBatch[]) => writes.filter((w) => w.kept?.upsert).map((w) => w.kept!.upsert!.length);

describe('SnapshotPieces', () => {
  it('drops the pieces its index names, then the index', async () => {
    const { store, writes, p, ready } = pieces({ 'snapchunks:org-1/lang-1': '{"seq":40,"chunks":2}', 'snapchunks:org-1/lang-1:40:0': 'a', 'snapchunks:org-1/lang-1:40:1': 'b' });
    await ready;
    await p.dropChunks();
    expect(writes).toEqual([
      { meta: { 'snapchunks:org-1/lang-1:40:0': '', 'snapchunks:org-1/lang-1:40:1': '' } },
      { meta: { 'snapchunks:org-1/lang-1': '' } }
    ]);
    expect(await store.meta('snapchunks:org-1/lang-1:40:1')).toBe('');
  });

  it.each([
    ['no index', undefined],
    ['an emptied index', ''],
    ['an index with no seq', '{"chunks":2}'],
    ['an index with no count', '{"seq":40}'],
    ['an index that is not JSON', '{"seq":'],
    ['an index of no pieces', '{"seq":40,"chunks":0}']
  ])('with %s, clears only the index', async (_, index) => {
    const { writes, p, ready } = pieces(index === undefined ? {} : { 'snapchunks:org-1/lang-1': index });
    await ready;
    await p.dropChunks();
    expect(writes).toEqual([{ meta: { 'snapchunks:org-1/lang-1': '' } }]);
  });

  it('clears exactly the pieces it is given, and writes nothing for none', async () => {
    const { writes, p } = pieces();
    await p.clearChunks({ seq: 7, chunks: 0 });
    expect(writes).toEqual([]);
    await p.clearChunks({ seq: 7, chunks: 1 });
    expect(writes).toEqual([{ meta: { 'snapchunks:org-1/lang-1:7:0': '' } }]);
  });

  it('reads a snapshot back into kept records under the stream it is given, the old ones cleared first', async () => {
    const text = `{"blobs":{${verdicts(0, 3)}},"name":"Koro"}`;
    const { writes, p, ready } = pieces({ 'snapchunks:org-1/lang-1:40:0': text.slice(0, 20), 'snapchunks:org-1/lang-1:40:1': text.slice(20) });
    await ready;
    const lite = await p.readKept(40, 2, 'lang-1#incoming');
    expect(lite).toEqual({ blobs: {}, name: 'Koro' });
    expect(writes).toEqual([
      { kept: { orgId: ORG, streamId: 'lang-1#incoming', clear: true } },
      { kept: { orgId: ORG, streamId: 'lang-1#incoming', upsert: [0, 1, 2].map((i) => expect.objectContaining({ kind: 'file', id: `h${i}` })) } }
    ]);
  });

  it('writes nothing but the clear for a language with no records', async () => {
    const { writes, p, ready } = pieces({ 'snapchunks:org-1/lang-1:40:0': '{"blobs":{}}' });
    await ready;
    await p.readKept(40, 1, 'in');
    expect(writes).toEqual([{ kept: { orgId: ORG, streamId: 'in', clear: true } }]);
  });

  it('writes the records as they pass, 2,000 at a time, so a piece that is missing leaves those written', async () => {
    const head = `{"blobs":{${verdicts(0, 2000)},`;
    const { writes, p, ready } = pieces({ 'snapchunks:org-1/lang-1:40:0': head });
    await ready;
    await expect(p.readKept(40, 2, 'in')).rejects.toThrow('snapshot piece 1 of 2 is missing');
    expect(upserts(writes)).toEqual([2000]);

    const whole = pieces({ 'snapchunks:org-1/lang-1:40:0': head, 'snapchunks:org-1/lang-1:40:1': `${verdicts(2000, 2010)}}}` });
    await whole.ready;
    await whole.p.readKept(40, 2, 'in');
    expect(upserts(whole.writes)).toEqual([2000, 10]);
  });

  it('writes what waited for its passage 2,000 at a time too', async () => {
    // A submission hangs on its take; these come before their takes, so they wait to the end.
    const ids = Array.from({ length: 2500 }, (_, i) => `t${i}`);
    const text = `{"submissions":{${ids.map((t) => `"${t}":{}`).join(',')}},"takes":{${ids.map((t) => `"${t}":{"unitId":"u1","actorId":"a1"}`).join(',')}}}`;
    const { writes, p, ready } = pieces({ 'snapchunks:org-1/lang-1:40:0': text });
    await ready;
    await p.readKept(40, 1, 'in');
    expect(upserts(writes)).toEqual([2500, 2000, 500]);
  });
});

describe('CopyMark', () => {
  function mark(store = new MemoryStore()) {
    const fill = { rowsFrom: vi.fn() };
    return { store, fill, m: new CopyMark({ store, orgId: ORG, streamId: STREAM, fill: fill as unknown as KeptFill, claimedKey: 'claimed' }) };
  }

  it('reads the starting copy’s marker once, and what it holds then stands until it is set', async () => {
    const { store, fill, m } = mark();
    expect(m.held).toBeNull();
    await store.commit({ meta: { 'startingCopy:org-1/lang-1': '1' } });
    expect(await m.holdsStartingCopy()).toBe(true);
    expect(m.held).toBe(true);
    await store.commit({ meta: { 'startingCopy:org-1/lang-1': '' } });
    expect(await m.holdsStartingCopy(), 'read once').toBe(true);
    m.heldCopy(false);
    expect(m.held).toBe(false);
    expect(await m.holdsStartingCopy()).toBe(false);
    expect(fill.rowsFrom.mock.calls.map(([source]) => source)).toEqual([m.noCopyRows, null]);
  });

  it('lets a fill read only a teammate’s link while a copy is held', async () => {
    const { m } = mark();
    const refused = m.noCopyRows(ORG, STREAM, 12, 0, [], null, 10);
    await expect(refused).rejects.toBeInstanceOf(OfflineError);
    await expect(refused).rejects.toThrow('a starting copy fills only from a teammate');
  });

  it('says what replacing a checkpoint writes about a starting copy', async () => {
    const held = mark();
    await held.store.commit({ meta: { 'startingCopy:org-1/lang-1': '1' } });
    expect(await held.m.copyGone(7)).toEqual({ 'startingCopy:org-1/lang-1': '', claimed: '7' });
    expect(await mark().m.copyGone(7)).toEqual({ 'startingCopy:org-1/lang-1': '' });
  });

  it.each([
    ['1', 0, true],
    ['0', 5, false],
    [undefined, 5, true],
    [undefined, 0, false]
  ])('with the downloaded mark %s and the cursor at %i, says downloaded is %s', async (value, cursor, want) => {
    const { store, m } = mark();
    if (value !== undefined) await store.commit({ meta: { 'downloaded:org-1/lang-1': value } });
    await store.setCursor(ORG, STREAM, cursor);
    expect(await m.downloadedHere()).toBe(want);
  });
});
