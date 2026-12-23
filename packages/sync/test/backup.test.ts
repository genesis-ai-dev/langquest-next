import { createHash } from 'node:crypto';
import { ORG_STREAM } from '@langquest-next/core';
import { backupPackListBytes, newDataKey, newBackupId, parseBackupEvents, utf8Decode, wrapForPassword, wrapForServer, type BackupHeader } from '@langquest-next/core/backup';
import { backupContentsOf, unsentFilesHere, unsentOrgsHere } from '../src/backupContents';
import { updateKeptFolder, type PhoneHolds } from '../src/backupKeep';
import { openBackupFile, openBackupFolder, openBackupUpload, readBackupHeader, type BackupFolderReadable, type BackupReadable, type OpenedBackup } from '../src/backupRead';
import { signUnsent, unsignedWork } from '../src/backupSign';
import { emptyRestoreReport, restoreBackupPart, type BackupRestoreTarget } from '../src/backupRestore';
import { BackupFolderHeld, planPieces, updateBackupFolder, writeBackupFile, type BackupFile, type BackupFolder, type BackupSeal, type BackupTarget } from '../src/backupWrite';
import type { NearbySigner } from '../src/nearbyIntake';
import { MemoryNearbyMarks } from '../src/nearbyMarks';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../src/testing/backupCrypto';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, fakeVerify } from '../src/testing/memoryNearbyLink';
import type { EventStore } from '../src/types';
import { intakeFor, LANG, ORG, pageOf, phone, rowOf, signerOf, STORES, teammate, unitBy, worker, type Teammate } from './nearbyFixtures';

const crypto = nodeBackupCrypto('sync-backup');
const server = backupKeyPair('server');
const PASSWORD = 'river stone';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

const unit = (i: number | string) => ({ unitId: `u${i}`, parentUnitId: null, kind: 'passage' as const, label: `P${i}`, order: `a${i}` });

function audio(name: string, size: number): { bytes: Uint8Array; hash: string } {
  const bytes = new Uint8Array(size).map((_, i) => (i * 31 + [...name].reduce((n, c) => n * 7 + c.charCodeAt(0), 0)) & 0xff);
  return { bytes, hash: sha(bytes) };
}

const fileOf = (a: { bytes: Uint8Array; hash: string }, o: Partial<BackupFile> = {}): BackupFile => ({
  hash: a.hash, format: 'm4a', orgId: ORG, streamId: LANG, size: a.bytes.length, read: async (offset, length) => a.bytes.slice(offset, offset + length), ...o
});

async function sealFor(savedBy: string): Promise<BackupSeal> {
  const id = newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  const header: BackupHeader = {
    v: 1, id, orgIds: [ORG], part: 1, server: await wrapForServer(crypto, dataKey, server.key, id), password: await wrapForPassword(crypto, dataKey, PASSWORD, id, TEST_SCRYPT)
  };
  return { crypto, dataKey, header, savedBy, savedAt: 1_700_000_000_000 };
}

/** Parts written to memory, each read back as a file. */
function memoryTarget() {
  const parts = new Map<number, Uint8Array[]>();
  const target: BackupTarget = {
    openPart: async (n) => {
      const chunks: Uint8Array[] = [];
      parts.set(n, chunks);
      return { write: async (b) => { chunks.push(b.slice()); }, close: async () => undefined };
    }
  };
  const file = (n: number) => Buffer.concat(parts.get(n) ?? []);
  return { parts, target, file };
}

const readable = (bytes: Uint8Array): BackupReadable => ({ size: bytes.length, read: async (o, n) => bytes.slice(o, o + n) });

function memoryFolder() {
  const files = new Map<string, Uint8Array>();
  const folder: BackupFolder & BackupFolderReadable = {
    list: async () => new Map([...files].map(([name, b]) => [name, b.length])),
    create: async (name) => {
      const chunks: Uint8Array[] = [];
      files.set(name, new Uint8Array(0));
      return { write: async (b) => { chunks.push(b.slice()); files.set(name, Buffer.concat(chunks)); }, close: async () => undefined };
    },
    remove: async (name) => { files.delete(name); },
    read: async (name, o, n) => (files.get(name) ?? new Uint8Array(0)).slice(o, o + n)
  };
  return { files, folder };
}

/** A phone's file store in memory: what a restore writes recordings into. */
function memoryFiles(have: Map<string, Uint8Array> = new Map()): BackupRestoreTarget['files'] & { have: Map<string, Uint8Array> } {
  return {
    have,
    has: async (hash, size) => have.get(hash)?.length === size,
    begin: async ({ hash }) => {
      const chunks: Uint8Array[] = [];
      return {
        write: async (b) => { chunks.push(b.slice()); },
        commit: async () => {
          const bytes = Buffer.concat(chunks);
          if (sha(bytes) !== hash) return false;
          have.set(hash, new Uint8Array(bytes));
          return true;
        },
        discard: async () => undefined
      };
    }
  };
}

const check = { rootKeys: worker.rootKeys, verify: fakeVerify, sha256: fakeSha256 };

describe.each(STORES)('backups on the %s store', (_name, make) => {
  let me: Teammate;
  let sam: Teammate;
  beforeEach(async () => {
    me = await teammate('me');
    sam = await teammate('sam');
  });

  /** An old phone: two of my own rows signed, one unsigned, one refused; Sam's batch from Share nearby; a row a claim brought. */
  async function oldPhone(store: EventStore = make()) {
    const client = phone(new FakeServer(), store, me);
    await client.load();
    const a = await client.append('v1.UnitAdded', unit(1));
    const b = await client.append('v1.UnitAdded', unit(2));
    await client.signUnsigned(signerOf(me));
    const c = await client.append('v1.UnitAdded', unit(3));
    const samEvents = [unitBy(sam, 'u5'), unitBy(sam, 'u6')];
    expect(await client.receiveNearby(await pageOf(sam, 1, samEvents), intakeFor())).toMatchObject({ outcome: 'taken', kept: 2 });
    await store.put({ event: { ...(await rowOf(store, c.id))!.event, id: `${c.id}-refused` }, status: 'rejected', rejectReason: 'not allowed' });
    await store.put({ event: { ...(await rowOf(store, a.id))!.event, id: 'claimed', streamId: LANG }, status: 'nearby', via: { claim: { key: sam.key, seq: 4 } } });
    return { client, store, a, b, c, samEvents };
  }

  it('holds only what the server lacks: signed batches with their rows, the rest unsigned, nothing a claim brought, nothing of another organization', async () => {
    const { store, a, b, c, samEvents } = await oldPhone();
    await store.put({ event: { ...(await rowOf(store, a.id))!.event, id: 'other-org', orgId: 'org2' }, status: 'pending' });
    const { pieces } = await backupContentsOf(store, new Set([ORG]));
    const signedMine = pieces.find((p) => p.batch?.actorId === 'me')!;
    expect(signedMine.rows.map((r) => r.event.id).sort()).toEqual([a.id, b.id].sort());
    expect(pieces.find((p) => p.batch?.actorId === 'sam')!.rows.map((r) => [r.event.id, r.status])).toEqual(samEvents.map((e) => [e.id, 'nearby']));
    const unsigned = pieces.filter((p) => !p.batch).flatMap((p) => p.rows.map((r) => r.event.id));
    expect(unsigned).toContain(c.id);
    expect(unsigned).toContain(`${c.id}-refused`);
    expect(unsigned).not.toContain('claimed');
    expect(pieces.every((p) => p.orgId === ORG)).toBe(true);
    // Each piece reads back as it was written.
    for (const p of pieces) expect(parseBackupEvents(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('writes each signed batch once however many its signer made, so the file and the kept folder open', async () => {
    const store = make();
    const client = phone(new FakeServer(), store, me);
    await client.load();
    const mine: string[] = [];
    // Work signed as it is done, a batch each time: the everyday case. One batch alone hid that each was written once for every batch there was.
    for (const i of [1, 2, 3]) {
      mine.push((await client.append('v1.UnitAdded', unit(i))).id);
      await client.signUnsigned(signerOf(me));
    }
    const { pieces } = await backupContentsOf(store, new Set([ORG]));
    expect(pieces.map((p) => p.batch?.n)).toEqual([1, 2, 3]);
    expect(pieces.flatMap((p) => p.rows.map((r) => r.event.id))).toEqual(mine);

    const seal = await sealFor('me');
    const planned = await planPieces(seal, pieces, []);
    const { target, file } = memoryTarget();
    await writeBackupFile(seal, planned, target);
    const { folder } = memoryFolder();
    await updateBackupFolder(seal, planned, folder);
    for (const opened of [
      await openBackupFile(readable(file(1)), crypto, { password: PASSWORD }), await openBackupUpload(readable(file(1)), crypto, { secrets: [server.secret] }),
      await openBackupFolder(folder, crypto, { password: PASSWORD })
    ]) expect('error' in opened ? opened.error : opened.index.pieces.length).toBe(3);
  });

  it('signs what is unsigned with no language open, in every language, and leaves the organization\'s own stream alone', async () => {
    const store = make();
    // Work left in the store by an app that was closed, or is left again before a language opened: no client at all.
    const ids: Record<string, string> = {};
    for (const streamId of [LANG, 'lang2']) {
      const event = { ...unitBy(me, `u-${streamId}`), streamId };
      ids[streamId] = event.id;
      await store.put({ event, status: 'pending' });
    }
    await store.put({ event: { ...unitBy(me, 'u-org'), id: 'of-the-org', streamId: ORG_STREAM }, status: 'pending' });

    const signed = await signUnsent(store, new Set([ORG]), { actorId: 'me', deviceId: async () => me.deviceId, signerFor: async () => signerOf(me) });
    expect(signed).toEqual({ events: 2, signing: 'ok' });
    const { pieces } = await backupContentsOf(store, new Set([ORG]));
    expect(pieces.filter((p) => p.batch).map((p) => [p.streamId, p.batch!.n, p.rows.map((r) => r.event.id)]).sort()).toEqual([[LANG, 1, [ids[LANG]]], ['lang2', 1, [ids['lang2']]]].sort());
    expect(unsignedWork(pieces)).toBe(0);
    expect((await rowOf(store, 'of-the-org'))!.via).toBeUndefined();
  });

  it('takes turns with the open language: one counter, whoever signs', async () => {
    const store = make();
    const client = phone(new FakeServer(), store, me);
    await client.load();
    const sign = () => signUnsent(store, new Set([ORG]), { actorId: 'me', deviceId: async () => me.deviceId, signerFor: async () => signerOf(me) });
    await client.append('v1.UnitAdded', unit(1));
    // At once: whichever has the first turn signs it, and the other finds nothing left.
    const [byClient, byBackup] = await Promise.all([client.signUnsigned(signerOf(me)), sign()]);
    expect(byClient.events + byBackup.events).toBe(1);
    await client.append('v1.UnitAdded', unit(2));
    expect(await sign()).toEqual({ events: 1, signing: 'ok' });
    await client.append('v1.UnitAdded', unit(3));
    expect(await client.signUnsigned(signerOf(me))).toMatchObject({ batches: 1, events: 1 });
    const { pieces } = await backupContentsOf(store, new Set([ORG]));
    expect(pieces.map((p) => p.batch?.n)).toEqual([1, 2, 3]);
    // The signed work is still this phone's to send.
    expect(await client.pendingCount()).toBe(3);
  });

  it('says why work stays unsigned: no key, no certificate, or signing that failed', async () => {
    const store = make();
    const client = phone(new FakeServer(), store, me);
    await client.load();
    await client.append('v1.UnitAdded', unit(1));
    const sign = (signerFor: () => Promise<NearbySigner | null>) => signUnsent(store, new Set([ORG]), { actorId: 'me', deviceId: async () => me.deviceId, signerFor });
    expect(await sign(async () => null)).toEqual({ events: 0, signing: 'no-key' });
    expect(await sign(async () => signerOf(sam))).toEqual({ events: 0, signing: 'no-certificate' });
    expect(await sign(async () => { throw new RangeError('locked'); })).toEqual({ events: 0, signing: 'failed', error: 'RangeError' });
    expect(unsignedWork((await backupContentsOf(store, new Set([ORG]))).pieces)).toBe(1);
  });

  it('opens a backup saved when a batch could be written more than once, each piece once', async () => {
    const { store } = await oldPhone();
    const seal = await sealFor('me');
    const planned = await planPieces(seal, (await backupContentsOf(store, new Set([ORG]))).pieces, []);
    const { target, file } = memoryTarget();
    await writeBackupFile(seal, [planned[0]!, planned[0]!, ...planned], target);
    const opened = await openBackupUpload(readable(file(1)), crypto, { secrets: [server.secret] });
    if ('error' in opened) throw new Error(opened.error);
    expect(opened.index.pieces.map((p) => p.id)).toEqual(planned.map((p) => p.entry.id));
    for (const p of opened.index.pieces) expect(await opened.piece(p)).not.toBeNull();
  });

  it('holds the recordings still to upload in every language, though their changes went up', async () => {
    const store = make();
    const [open, closed, sent, gone, other] = ['1', '2', '3', '4', '5'].map((n) => n.repeat(64)) as [string, string, string, string, string];
    await store.setMeta('files-waiting:org1/luke', '1');
    await store.setMeta('files-unsent:org1/luke', JSON.stringify([[open, 'm4a'], [gone, 'm4a'], ['../x', 'm4a']]));
    await store.setMeta('files-unsent:org2/luke', JSON.stringify([[other, 'm4a']]));
    // Last open in a build that kept only the count: its log says which.
    await store.setMeta('files-waiting:org1/mark', '1');
    const at = (n: number, type: string, payload: unknown) => ({
      status: 'confirmed' as const,
      event: { id: `m${n}`, type, orgId: ORG, streamId: 'mark', actorId: 'me', deviceId: 'd', hlc: `00000000000000${n}:000000:d`, serverSeq: n, payload } as never
    });
    await store.putMany([
      at(1, 'v1.RecordingAdded', { recordingId: 'r1', unitId: 'u', kind: 'target', cards: [{ hash: closed, durationMs: 1, format: 'wav' }, { hash: sent, durationMs: 1, format: 'wav' }] }),
      at(2, 'v1.BlobStored', { hash: sent, size: 1 })
    ]);
    const { files } = await backupContentsOf(store, new Set([ORG]), new Set([open, closed, sent, other]));
    expect(files).toEqual([
      { hash: open, format: 'm4a', orgId: ORG, streamId: 'luke' },
      { hash: closed, format: 'wav', orgId: ORG, streamId: 'mark' }
    ]);
    // A list that does not read (a later build's) is worked out from the log too, not taken for none.
    await store.setMeta('files-unsent:org1/mark', '{"v":2}');
    expect((await backupContentsOf(store, new Set([ORG]), new Set([open, closed, sent, other]))).files).toEqual(files);
  });

  it('restores onto a new phone: my rows to push, Sam\'s as nearby rows with their batch, refused rows still refused, and the same fold', async () => {
    const old = await oldPhone();
    const { pieces, files } = await backupContentsOf(old.store, new Set([ORG]));
    expect(files).toEqual([]);
    const seal = await sealFor('me');
    const rec = audio('take', 3_000);
    const out = memoryTarget();
    const written = await writeBackupFile(seal, await planPieces(seal, pieces, [fileOf(rec, { mark: { group: 'needed' } })]), out.target);
    expect(written.parts).toBe(1);

    const opened = await openBackupFile(readable(out.file(1)), crypto, { password: PASSWORD }) as OpenedBackup;
    expect(opened.index.savedBy).toBe('me');
    const fresh = make();
    const marks = new MemoryNearbyMarks();
    const filesHere = memoryFiles();
    const report = await restoreBackupPart(opened, { store: fresh, me: 'me', check, files: filesHere, marks });
    expect(report).toMatchObject({ own: 3, teammates: 2, rejected: 1, already: 0, waiting: 0, refused: 0, files: 1, damaged: { events: 0, files: 0, changes: 0 }, streams: [{ orgId: ORG, streamId: LANG }] });
    expect(filesHere.have.get(rec.hash)).toEqual(rec.bytes);
    expect(await marks.all()).toEqual([{ hash: rec.hash, format: 'm4a', languageId: LANG, group: 'needed', copies: 0 }]);
    expect(await rowOf(fresh, old.a.id)).toMatchObject({ status: 'pending', via: { batch: 1, key: me.key } });
    expect(await rowOf(fresh, old.c.id)).toEqual({ event: old.c, status: 'pending' });
    expect(await rowOf(fresh, old.samEvents[0]!.id)).toMatchObject({ status: 'nearby', via: { batch: 1, key: sam.key } });
    expect(await rowOf(fresh, `${old.c.id}-refused`)).toMatchObject({ status: 'rejected', rejectReason: 'not allowed' });
    expect(await fresh.batchesAfter(ORG, LANG, sam.key, 0, 5)).toHaveLength(1);
    expect(await fresh.meta('nearbyHeld')).toBe('1');

    // A new phone, a new device: the fold is the old phone's.
    const restored = phone(new FakeServer(), fresh, { profileId: 'me', deviceId: 'd-new' });
    expect(Object.keys((await restored.load()).units).sort()).toEqual(Object.keys((await old.client.load()).units).sort());
    expect(await restored.pendingCount()).toBe(3);

    // Twice changes nothing.
    expect(await restoreBackupPart(opened, { store: fresh, me: 'me', check, files: filesHere, marks })).toMatchObject({ own: 0, teammates: 0, already: 6, files: 0, filesAlready: 1 });
  });

  it('takes no teammate\'s row it cannot check, and no teammate\'s unsigned row: only their author can deliver those', async () => {
    const old = await oldPhone();
    const { pieces } = await backupContentsOf(old.store, new Set([ORG]));
    const unsigned = { v: 1 as const, orgId: ORG, streamId: LANG, rows: [{ event: { ...old.samEvents[0] as object, id: 'sam:loose' } as never, status: 'pending' as const }] };
    const seal = await sealFor('me');
    const out = memoryTarget();
    await writeBackupFile(seal, await planPieces(seal, [...pieces, unsigned], []), out.target);
    const opened = await openBackupFile(readable(out.file(1)), crypto, { password: PASSWORD }) as OpenedBackup;
    const fresh = make();
    // No root keys: Sam's batch cannot be checked, but my own signed rows are still mine.
    expect(await restoreBackupPart(opened, { store: fresh, me: 'me', files: memoryFiles() })).toMatchObject({ own: 3, teammates: 0, refused: 2, waiting: 1 });
    expect(await rowOf(fresh, old.a.id)).toEqual({ event: old.a, status: 'pending' });
    expect(await rowOf(fresh, 'sam:loose')).toBeUndefined();
    // A root key that signed nothing here: the chain fails.
    const stranger = { ...check, rootKeys: new Map([['k1', sam.key]]) };
    expect(await restoreBackupPart(opened, { store: make(), me: 'me', check: stranger, files: memoryFiles() })).toMatchObject({ teammates: 0, refused: 2 });
  });

  it('comes back only on its owner\'s phone, and opens with the password or the server\'s key alone', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const out = memoryTarget();
    await writeBackupFile(seal, await planPieces(seal, (await backupContentsOf(old.store, new Set([ORG]))).pieces, []), out.target);
    const file = readable(out.file(1));
    expect(await readBackupHeader(file)).toEqual({ header: seal.header });
    expect(await openBackupFile(file, crypto, { password: 'wrong' })).toEqual({ error: 'wrong-password' });
    expect(await openBackupFile(file, crypto, { secrets: [backupKeyPair('other', 'b9').secret] })).toEqual({ error: 'no-key' });
    const byServer = await openBackupFile(file, crypto, { secrets: [server.secret] }) as OpenedBackup;
    expect(byServer.index.pieces.length).toBeGreaterThan(0);
    expect(await restoreBackupPart(byServer, { store: make(), me: 'sam', files: memoryFiles() })).toEqual({ refusal: 'someone-else' });
  });

  it('refuses a file cut short, and one piece changed fails alone, by name', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const rec = audio('a', 2_500);
    const out = memoryTarget();
    await writeBackupFile(seal, await planPieces(seal, (await backupContentsOf(old.store, new Set([ORG]))).pieces, [fileOf(rec)]), out.target);
    const bytes = out.file(1);
    expect(await openBackupFile(readable(bytes.subarray(0, bytes.length - 40)), crypto, { password: PASSWORD })).toEqual({ error: 'unfinished' });
    expect(await openBackupFile(readable(bytes.subarray(0, 200)), crypto, { password: PASSWORD })).toEqual({ error: 'unfinished' });
    expect(await openBackupFile(readable(new Uint8Array(5)), crypto, { password: PASSWORD })).toEqual({ error: 'not-a-backup' });

    const opened = await openBackupFile(readable(bytes), crypto, { password: PASSWORD }) as OpenedBackup;
    const file = opened.index.pieces.find((p) => p.kind === 'file')!;
    const events = opened.index.pieces.find((p) => p.kind === 'events')!;
    const changed = bytes.slice();
    const flip = (b: Uint8Array, at: number) => { b[at] = b[at]! ^ 1; };
    flip(changed, file.at! + 60);
    flip(changed, events.at! + 60);
    const damaged = await openBackupFile(readable(changed), crypto, { password: PASSWORD }) as OpenedBackup;
    const report = await restoreBackupPart(damaged, { store: make(), me: 'me', check, files: memoryFiles() });
    // The damaged piece is counted as the changes it held, from the sealed index, so the restore says what was lost.
    expect(events.rows).toBeGreaterThan(1);
    expect(report).toMatchObject({ damaged: { events: 1, files: 1, changes: events.rows }, files: 0 });
    expect((report as { own: number }).own + (report as { teammates: number }).teammates).toBeGreaterThan(0);
    // The index itself changed: nothing opens.
    const index = bytes.slice();
    flip(index, index.length - 30);
    expect(await openBackupFile(readable(index), crypto, { password: PASSWORD })).toEqual({ error: 'damaged' });
  });

  it('splits into parts that each restore what they hold, and says which parts are missing', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const recs = [audio('a', 4_000), audio('b', 4_000), audio('c', 4_000)];
    const out = memoryTarget();
    const written = await writeBackupFile(seal, await planPieces(seal, (await backupContentsOf(old.store, new Set([ORG]))).pieces, recs.map((r) => fileOf(r))), out.target, { partBytes: 6_000 });
    expect(written.parts).toBeGreaterThan(2);
    expect(written.index.map((i) => i.last)).toEqual([...new Array(written.parts - 1).fill(false), true]);
    const fresh = make();
    const files = memoryFiles();
    let report = emptyRestoreReport();
    let key: { dataKey: Uint8Array; id: string } | null = null;
    for (const n of [...out.parts.keys()].reverse()) {
      const opened = await openBackupFile(readable(out.file(n)), crypto, key ?? { password: PASSWORD }) as OpenedBackup;
      expect(opened.index.part).toBe(n);
      key = { dataKey: opened.dataKey, id: opened.header.id };
      report = await restoreBackupPart(opened, { store: fresh, me: 'me', check, files }, report) as typeof report;
    }
    expect(report).toMatchObject({ own: 3, teammates: 2, files: 3, damaged: { events: 0, files: 0, changes: 0 } });
    expect(await openBackupFile(readable(out.file(1)), crypto, { dataKey: key!.dataKey, id: 'f'.repeat(32) })).toEqual({ error: 'damaged' });
  });

  it('keeps a folder up to date: only new pieces are written, confirmed ones removed, a piece cut short written again', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const { files, folder } = memoryFolder();
    const recA = audio('a', 3_000);
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    const first = await updateBackupFolder(seal, await planPieces(seal, contents.pieces, [fileOf(recA)]), folder);
    expect(first).toMatchObject({ seq: 1, kept: 0, removed: 0 });
    expect(first.wrote).toBe(contents.pieces.length + 1);
    expect([...files.keys()].every((n) => /^(header|index-\d+|[0-9a-f]{32})\.bin$/.test(n))).toBe(true);

    // Sam's batch is confirmed and gone from the phone's unsent work; a new recording waits.
    const recB = audio('b', 1_000);
    const second = await updateBackupFolder(seal, await planPieces(seal, contents.pieces.filter((p) => p.batch?.actorId !== 'sam'), [fileOf(recA), fileOf(recB)]), folder);
    expect(second).toMatchObject({ seq: 2, wrote: 1, removed: 1 });
    expect([...files.keys()].filter((n) => n.startsWith('index-'))).toEqual(['index-2.bin']);

    // A card pulled out mid-write leaves a piece short: the next update writes it again.
    const piece = [...files.keys()].find((n) => /^[0-9a-f]{32}\.bin$/.test(n) && files.get(n)!.length > 2_000)!;
    files.set(piece, files.get(piece)!.subarray(0, 100));
    expect((await updateBackupFolder(seal, await planPieces(seal, contents.pieces.filter((p) => p.batch?.actorId !== 'sam'), [fileOf(recA), fileOf(recB)]), folder)).wrote).toBe(1);

    const opened = await openBackupFolder(folder, crypto, { password: PASSWORD }) as OpenedBackup;
    expect(opened.index.seq).toBe(3);
    const here = memoryFiles();
    expect(await restoreBackupPart(opened, { store: make(), me: 'me', check, files: here })).toMatchObject({ own: 3, teammates: 0, files: 2 });
    expect(await openBackupFolder({ ...folder, list: async () => new Map() }, crypto, { password: PASSWORD })).toEqual({ error: 'not-a-backup' });
  });

  it('leaves in the folder what neither this phone nor the server is known to have, until one of them does', async () => {
    // Why: an update removed every piece the phone could not account for: the last copy of a recording whose file the
    // phone had lost, and whatever another phone of the same person had written there.
    const old = await oldPhone();
    const seal = await sealFor('me');
    const { folder } = memoryFolder();
    const [lost, freed, here] = [audio('lost', 900), audio('freed', 800), audio('here', 700)];
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    await updateBackupFolder(seal, await planPieces(seal, contents.pieces, [fileOf(lost), fileOf(freed), fileOf(here)]), folder);

    // Another phone of mine, with none of those changes. Its server says it has one of the recordings, and it holds another.
    const store = make();
    await store.commit({ kept: { orgId: ORG, streamId: LANG, upsert: [{ kind: 'file', id: freed.hash, unitId: '', ref: '', json: JSON.stringify({ size: 800, stored: true }) }] } });
    const holds: PhoneHolds = { store, hasFile: (f) => f.hash === here.hash, wasUnsent: (kind) => kind === 'file' };
    const first = await updateKeptFolder(seal, [], folder, holds);
    expect(first).toMatchObject({ wrote: 0, kept: contents.pieces.length + 1, removed: 2 });
    expect(first.index.pieces.filter((p) => p.kind === 'file').map((p) => p.hash)).toEqual([lost.hash]);
    // What it left there still restores.
    const opened = await openBackupFolder(folder, crypto, { password: PASSWORD }) as OpenedBackup;
    expect(await restoreBackupPart(opened, { store: make(), me: 'me', check, files: memoryFiles() })).toMatchObject({ own: 3, teammates: 2, files: 1, damaged: { events: 0, files: 0 } });

    // A copy the server holds at another size did not land whole: the card's stays.
    const stored = (size: number, serverSeq: number) => store.putMany([{ status: 'confirmed', event: { id: `b${serverSeq}`, type: 'v1.BlobStored', orgId: ORG, streamId: LANG, actorId: 'me', deviceId: 'd', hlc: `00000000000000${serverSeq}:000000:d`, serverSeq, payload: { hash: lost.hash, size } } as never }]);
    await stored(899, 1);
    expect(await updateKeptFolder(seal, [], folder, holds)).toMatchObject({ kept: contents.pieces.length + 1, removed: 0 });
    await stored(900, 2);
    expect(await updateKeptFolder(seal, [], folder, holds)).toMatchObject({ kept: contents.pieces.length, removed: 1 });

    // A header the card spoiled is written again from the key this phone keeps, and what is there still counts.
    const { files: spoiled, folder: other } = memoryFolder();
    for (const name of (await folder.list()).keys()) spoiled.set(name, await folder.read(name, 0, 1 << 20));
    spoiled.set('header.bin', spoiled.get('header.bin')!.subarray(0, 40));
    expect(await updateKeptFolder(seal, [], other, holds)).toMatchObject({ kept: contents.pieces.length, removed: 0 });

    // The phone the changes are of: a change of its log, or one it held unsent and holds no more, is the server's or in its own pieces.
    const ids = contents.pieces.flatMap((p) => p.rows.map((r) => r.event.id));
    const mine: PhoneHolds = { store: old.store, hasFile: () => false, wasUnsent: () => false };
    expect(await updateKeptFolder(seal, [], { ...folder, remove: async () => undefined, create: async () => ({ write: async () => undefined, close: async () => undefined }) }, mine)).toMatchObject({ kept: 0 });
    expect(await updateKeptFolder(seal, [], folder, { ...holds, wasUnsent: (_, id) => id !== ids[0] })).toMatchObject({ kept: 1, only: { changes: 1, recordings: 0 }, removed: contents.pieces.length - 1 });
    expect(await updateKeptFolder(seal, [], folder, { ...holds, wasUnsent: (_, id) => ids.includes(id) })).toMatchObject({ kept: 0, only: { changes: 0, recordings: 0 }, removed: 1 });
  });

  it('never writes a file cut short on the phone over the whole one in the folder', async () => {
    // Why: only the sizes were compared, so a file the phone had lost part of replaced the last whole copy.
    const seal = await sealFor('me');
    const { folder } = memoryFolder();
    const [a, b] = [audio('a', 5_000), audio('b', 600)];
    const holds: PhoneHolds = { store: make(), hasFile: () => true, wasUnsent: () => true };
    await updateKeptFolder(seal, await planPieces(seal, [], [fileOf(a), fileOf(b)]), folder, holds);
    for (const cut of [a.bytes.slice(0, 0), a.bytes.slice(0, 100)]) {
      const next = await updateKeptFolder(seal, await planPieces(seal, [], [fileOf({ bytes: cut, hash: a.hash }), fileOf(b)]), folder, holds);
      expect(next).toMatchObject({ wrote: 0, removed: 0 });
      const files = memoryFiles();
      expect(await restoreBackupPart(await openBackupFolder(folder, crypto, { password: PASSWORD }) as OpenedBackup, { store: make(), me: 'me', files })).toMatchObject({ files: 2, damaged: { files: 0 } });
      expect(files.have.get(a.hash)).toEqual(a.bytes);
    }
    // The other way round, the phone's whole file replaces one the folder has short.
    const short = memoryFolder();
    await updateKeptFolder(seal, await planPieces(seal, [], [fileOf({ bytes: a.bytes.slice(0, 100), hash: a.hash })]), short.folder, holds);
    expect(await updateKeptFolder(seal, await planPieces(seal, [], [fileOf(a)]), short.folder, holds)).toMatchObject({ wrote: 1 });
  });

  it('leaves a recording there that a change left there names, though the phone has it and lists it no more', async () => {
    // Why: a teammate's unsigned change is not restored, so nothing here names its recording, and its language stops listing it.
    const seal = await sealFor('me');
    const { folder } = memoryFolder();
    const a = audio('a', 900);
    const event = { id: 'sams', type: 'v1.RecordingAdded', orgId: ORG, streamId: LANG, actorId: 'sam', deviceId: 'd', hlc: '000000000000001:000000:d',
      payload: { recordingId: 'r1', unitId: 'u1', kind: 'target', cards: [{ hash: a.hash, durationMs: 1000, format: 'm4a' }] } } as never;
    await updateBackupFolder(seal, await planPieces(seal, [{ v: 1, orgId: ORG, streamId: LANG, rows: [{ event, status: 'nearby' }] }], [fileOf(a)]), folder);
    const holds: PhoneHolds = { store: make(), hasFile: () => true, wasUnsent: (kind) => kind === 'file' };
    expect(await updateKeptFolder(seal, [], folder, holds)).toMatchObject({ kept: 2, removed: 0, only: { changes: 1, recordings: 0 } });
    expect(await updateKeptFolder(seal, [], folder, { ...holds, wasUnsent: () => true })).toMatchObject({ kept: 0, removed: 2 });
  });

  it('says how much is only in the folder, and writes what is new before it reads what to leave', async () => {
    const seal = await sealFor('me');
    const { files, folder } = memoryFolder();
    const [a, b] = [audio('a', 900), audio('b', 800)];
    await updateBackupFolder(seal, await planPieces(seal, [], [fileOf(a)]), folder);
    const holds: PhoneHolds = { store: make(), hasFile: (f) => f.hash !== a.hash, wasUnsent: () => true };
    // Why: a phone stops an app in the background; stopped as it read the card, each update began again and wrote nothing.
    const stops = { ...folder, read: async (name: string, o: number, n: number) => { if (name.startsWith('index-')) throw new Error('stopped'); return folder.read(name, o, n); } };
    await expect(updateKeptFolder(seal, await planPieces(seal, [], [fileOf(b)]), stops, holds)).rejects.toThrow('stopped');
    expect([...files.keys()].filter((n) => /^[0-9a-f]{32}\.bin$/.test(n))).toHaveLength(2);
    expect(await updateKeptFolder(seal, await planPieces(seal, [], [fileOf(b)]), folder, holds)).toMatchObject({ wrote: 0, kept: 2, removed: 0, only: { changes: 0, recordings: 1 } });
  });

  it('opens as it was before an update cut off at any moment, with the old password or organizations or the new', async () => {
    // Why: a card pulled out as the index was written left a short one, and only the newest was read: the whole folder was "damaged".
    const old = await oldPhone();
    const seal = await sealFor('me');
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    const { files, folder } = memoryFolder();
    await updateBackupFolder(seal, await planPieces(seal, contents.pieces, []), folder);
    const start = new Map(files);
    const wider: BackupSeal = { ...seal, header: { ...seal.header, orgIds: [ORG, 'org2'] } };
    const planned = await planPieces(wider, contents.pieces, [fileOf(audio('a', 3_000))]);

    let steps = Number.POSITIVE_INFINITY;
    let done = 0;
    const step = () => { if (done++ >= steps) throw new Error('the card is out'); };
    const cut: typeof folder = {
      ...folder,
      create: async (name) => {
        step();
        const out = await folder.create(name);
        return { write: async (b) => { await out.write(b.subarray(0, b.length >> 1)); step(); await out.write(b.subarray(b.length >> 1)); }, close: out.close };
      },
      remove: async (name) => { step(); await folder.remove(name); }
    };
    await updateBackupFolder(wider, planned, cut);
    const all = done;
    expect(all).toBeGreaterThan(5);
    const seqs: (number | string)[] = [];
    for (steps = 0; steps < all; steps++) {
      files.clear();
      for (const [n, b] of start) files.set(n, b);
      done = 0;
      await expect(updateBackupFolder(wider, planned, cut)).rejects.toThrow('the card is out');
      const opened = await openBackupFolder(folder, crypto, { password: PASSWORD });
      seqs.push('error' in opened ? opened.error : opened.index.seq);
      if ('error' in opened) continue;
      expect(await restoreBackupPart(opened, { store: make(), me: 'me', check, files: memoryFiles() })).toMatchObject({ own: 3, teammates: 2, damaged: { events: 0, files: 0 } });
    }
    // The header itself, rewritten only for new organizations or a new password, is the one file with no older copy beside it.
    expect(seqs.filter((s) => typeof s === 'string')).toEqual(['unfinished']);
    expect(seqs.filter((s) => typeof s === 'number')).toEqual([...seqs.filter((s) => s === 1), ...seqs.filter((s) => s === 2)]);
    // And the next update puts that right.
    steps = Number.POSITIVE_INFINITY;
    await updateBackupFolder(wider, planned, folder);
    expect(await openBackupFolder(folder, crypto, { password: PASSWORD })).toMatchObject({ header: { orgIds: [ORG, 'org2'] } });
  });

  it('lists a restored recording as still to upload in its language, unless the server has it', async () => {
    // Why: with its change on the server and its language closed, nothing said it was here: it was in no count, no backup, and left the card.
    const seal = await sealFor('me');
    const [a, b, c] = [audio('a', 300), audio('b', 400), audio('c', 500)];
    const { folder } = memoryFolder();
    await updateBackupFolder(seal, await planPieces(seal, [], [fileOf(a), fileOf(b), fileOf(c, { streamId: 'mark' })]), folder);
    const opened = await openBackupFolder(folder, crypto, { password: PASSWORD }) as OpenedBackup;
    const store = make();
    const had = 'e'.repeat(64);
    await store.setMeta(`files-unsent:${ORG}/${LANG}`, JSON.stringify([[had, 'wav']]));
    await store.setMeta(`files-waiting:${ORG}/${LANG}`, '1');
    // An older build kept only the count of this one: which they are is worked out from its tables.
    await store.setMeta(`files-waiting:${ORG}/mark`, '2');
    await store.commit({ kept: { orgId: ORG, streamId: LANG, upsert: [{ kind: 'file', id: b.hash, unitId: '', ref: '', json: JSON.stringify({ size: 400, stored: true }) }] } });
    const files = memoryFiles();
    expect(await restoreBackupPart(opened, { store, me: 'me', files })).toMatchObject({ files: 3 });
    expect(JSON.parse((await store.meta(`files-unsent:${ORG}/${LANG}`))!)).toEqual([[had, 'wav'], [a.hash, 'm4a']]);
    expect(await store.meta(`files-waiting:${ORG}/${LANG}`)).toBe('2');
    expect(await store.meta(`files-unsent:${ORG}/mark`)).toBeUndefined();
    expect(await store.meta(`files-waiting:${ORG}/mark`)).toBe('3');
    // So a backup made now holds it. Restored again, nothing is listed twice.
    expect((await backupContentsOf(store, new Set([ORG]), new Set(files.have.keys()))).files.map((f) => f.hash)).toEqual([a.hash]);
    await restoreBackupPart(opened, { store, me: 'me', files });
    expect(await store.meta(`files-waiting:${ORG}/${LANG}`)).toBe('2');
    expect([...(await unsentOrgsHere(store))]).toEqual([ORG]);
  });

  it('lists what a restore the phone stopped brought back, when it is restored again, and one the server has only part of', async () => {
    // Why: an app killed between a recording and its listing left it in no list; the second restore found it "already here" and listed nothing.
    const seal = await sealFor('me');
    const [a, b] = [audio('a', 300), audio('b', 400)];
    const { folder } = memoryFolder();
    await updateBackupFolder(seal, await planPieces(seal, [], [fileOf(a), fileOf(b)]), folder);
    const opened = await openBackupFolder(folder, crypto, { password: PASSWORD }) as OpenedBackup;
    const store = make();
    await store.commit({ kept: { orgId: ORG, streamId: LANG, upsert: [{ kind: 'file', id: b.hash, unitId: '', ref: '', json: JSON.stringify({ size: 399, stored: true }) }] } });
    const files = memoryFiles(new Map([[a.hash, a.bytes]]));
    expect(await restoreBackupPart(opened, { store, me: 'me', files })).toMatchObject({ files: 1, filesAlready: 1 });
    expect(JSON.parse((await store.meta(`files-unsent:${ORG}/${LANG}`))!)).toEqual(expect.arrayContaining([[a.hash, 'm4a'], [b.hash, 'm4a']]));
    expect(await store.meta(`files-waiting:${ORG}/${LANG}`)).toBe('2');
  });

  it('works out from the tables that a file the server has at another size is still to upload', async () => {
    const store = make();
    const a = audio('a', 300);
    const of = async (size: number) => (await unsentFilesHere(store, new Set([ORG]), new Set([a.hash]), () => size)).map((f) => f.hash);
    await store.setMeta(`files-waiting:${ORG}/${LANG}`, '1');
    await store.commit({ kept: { orgId: ORG, streamId: LANG, upsert: [
      { kind: 'audio', id: a.hash, unitId: 'u1', ref: '', json: '{}' }, { kind: 'file', id: a.hash, unitId: '', ref: '', json: JSON.stringify({ size: 300, stored: true }) }
    ] } });
    expect(await of(300)).toEqual([]);
    expect(await of(299)).toEqual([a.hash]);
  });

  it('takes a header rewrapped for a new password when told to, and writes no piece again', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const { files, folder } = memoryFolder();
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    const planned = async (s: BackupSeal) => planPieces(s, contents.pieces, [fileOf(audio('a', 3_000))]);
    await updateBackupFolder(seal, await planned(seal), folder);

    const NEW = 'lake reed';
    const rewrapped: BackupSeal = { ...seal, header: { ...seal.header, password: await wrapForPassword(crypto, seal.dataKey, NEW, seal.header.id, TEST_SCRYPT) } };
    // The same size as the old header, so an update not told keeps the old one.
    await updateBackupFolder(rewrapped, await planned(rewrapped), folder);
    expect(await openBackupFolder(folder, crypto, { password: NEW })).toEqual({ error: 'wrong-password' });

    const before = new Map(files);
    const told = await updateBackupFolder(rewrapped, await planned(rewrapped), folder, { newHeader: true });
    expect(told).toMatchObject({ wrote: 0, removed: 0 });
    expect([...files].filter(([n, b]) => /^[0-9a-f]{32}\.bin$/.test(n) && b !== before.get(n))).toEqual([]);
    expect((await openBackupFolder(folder, crypto, { password: NEW }) as OpenedBackup).index.seq).toBe(3);
    expect(await openBackupFolder(folder, crypto, { password: PASSWORD })).toEqual({ error: 'wrong-password' });
    expect((await openBackupFolder(folder, crypto, { secrets: [server.secret] }) as OpenedBackup).index.seq).toBe(3);
  });

  it('writes nothing into a folder that holds another backup, and writes again a header cut short', async () => {
    const old = await oldPhone();
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    const theirs = await sealFor('sam');
    const { files, folder } = memoryFolder();
    await updateBackupFolder(theirs, await planPieces(theirs, contents.pieces, []), folder);
    const before = new Map(files);

    const mine = await sealFor('me');
    await expect(updateBackupFolder(mine, await planPieces(mine, contents.pieces, []), folder)).rejects.toBeInstanceOf(BackupFolderHeld);
    expect(files).toEqual(before);

    files.set('header.bin', files.get('header.bin')!.subarray(0, 20));
    await updateBackupFolder(mine, await planPieces(mine, contents.pieces, []), folder);
    expect(await openBackupFolder(folder, crypto, { password: PASSWORD })).toMatchObject({ header: { id: mine.header.id } });
  });

  it('opens an upload as a file, or as a folder packed into one; a pack cut short or grown is refused', async () => {
    const old = await oldPhone();
    const seal = await sealFor('me');
    const contents = await backupContentsOf(old.store, new Set([ORG]));
    const { files, folder } = memoryFolder();
    const rec = audio('a', 3_000);
    await updateBackupFolder(seal, await planPieces(seal, contents.pieces, [fileOf(rec)]), folder);
    await updateBackupFolder(seal, await planPieces(seal, contents.pieces, [fileOf(rec)]), folder);
    const others = [...files.keys()].filter((n) => n !== 'header.bin').sort();
    const pack = Buffer.concat([files.get('header.bin')!, backupPackListBytes(others.map((name) => ({ name, size: files.get(name)!.length }))), ...others.map((n) => files.get(n)!)]);

    const opened = await openBackupUpload(readable(pack), crypto, { secrets: [server.secret] }) as OpenedBackup;
    expect(opened.index.seq).toBe(2);
    expect(await restoreBackupPart(opened, { store: make(), me: 'me', check, files: memoryFiles() })).toMatchObject({ own: 3, files: 1 });
    expect(await openBackupUpload(readable(pack.subarray(0, pack.length - 1)), crypto, { password: PASSWORD })).toEqual({ error: 'unfinished' });
    expect(await openBackupUpload(readable(Buffer.concat([pack, Buffer.from([0])])), crypto, { password: PASSWORD })).toEqual({ error: 'damaged' });

    const out = memoryTarget();
    await writeBackupFile(seal, await planPieces(seal, contents.pieces, []), out.target);
    expect(await openBackupUpload(readable(out.file(1)), crypto, { password: PASSWORD })).toMatchObject({ index: { seq: 0 } });
  });

  it('writes a recording a chunk at a time, and refuses one whose bytes are not its size', async () => {
    const seal = await sealFor('me');
    const big = audio('big', (1 << 20) * 2 + 3);
    const out = memoryTarget();
    const seen: number[] = [];
    await writeBackupFile(seal, await planPieces(seal, [], [fileOf(big)]), out.target, { progress: (done) => seen.push(done) });
    expect(seen.at(-1)).toBe(big.bytes.length);
    const opened = await openBackupFile(readable(out.file(1)), crypto, { password: PASSWORD }) as OpenedBackup;
    const chunks: number[] = [];
    expect(await opened.file(opened.index.pieces[0]!, async (b) => { chunks.push(b.length); })).toBe(true);
    expect(chunks).toEqual([1 << 20, 1 << 20, 3]);
    const short = { ...fileOf(big), read: async () => new Uint8Array(10) };
    await expect(writeBackupFile(seal, await planPieces(seal, [], [short]), memoryTarget().target)).rejects.toThrow('gave 10 bytes');
    // An events piece reads back as its text.
    const events = { v: 1 as const, orgId: ORG, streamId: LANG, rows: [] };
    const out2 = memoryTarget();
    await writeBackupFile(seal, await planPieces(seal, [events], []), out2.target);
    const again = await openBackupFile(readable(out2.file(1)), crypto, { password: PASSWORD }) as OpenedBackup;
    expect(JSON.parse(utf8Decode((await again.piece(again.index.pieces[0]!))!)!)).toEqual(events);
  });
});
