import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AnyEvent } from '@langquest-next/core';
import { newBackupId, newDataKey, wrapForPassword, wrapForServer, type BackupEvents, type BackupHeader } from '@langquest-next/core/backup';
import { base64urlEncode } from '@langquest-next/core/nearby';
import { openBackupFile, planPieces, writeBackupFile, type BackupFile, type BackupSeal, type OpenedBackup } from '@langquest-next/sync/backup';
import { openUploads, rangeReadable, Stopped, type BatchAnswer, type ClaimedUpload, type DeliverBody, type OpenDeps, type Verdict } from '../../../server/backupOpenJob';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../../../packages/sync/src/testing/backupCrypto';

/**
 * The backup job's work (server/backupOpenJob.ts, docs/backup-files-plan.md 6.2), on real backup
 * files written by the phone's writer and sealed for a test server key. Why: anyone can seal a
 * file for the server, since its key is public, so only the uploader's own unsigned work may go
 * as theirs, a teammate's goes only signed and through the relay, a file is stored only for an
 * event now on the server, and a damaged piece fails alone.
 */

const crypto = nodeBackupCrypto('job-backups');
const server = backupKeyPair('server');
const ORG = 'org1';
const LANG = 'L1';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

let serial = 0;
function event(actorId: string, type: string, payload: Record<string, unknown>): AnyEvent {
  serial += 1;
  return { id: `${actorId}:e${serial}`, type, orgId: ORG, streamId: LANG, actorId, deviceId: `d-${actorId}`, hlc: `0001-${serial}`, payload } as unknown as AnyEvent;
}
const recording = (actorId: string, hash: string) => event(actorId, 'v1.RecordingAdded', { recordingId: `r${serial}`, unitId: 'u1', cards: [{ hash, durationMs: 900, format: 'm4a' }] });
const note = (actorId: string) => event(actorId, 'v1.NoteAdded', { noteId: `n${serial}`, unitId: 'u1', anchor: { kind: 'passage' }, text: 'x' });

function audio(name: string, size: number): { bytes: Uint8Array; hash: string } {
  const bytes = new Uint8Array(size).map((_, i) => (i * 13 + name.charCodeAt(0)) & 0xff);
  return { bytes, hash: sha(bytes) };
}
const fileOf = (a: { bytes: Uint8Array; hash: string }): BackupFile => ({
  hash: a.hash, format: 'm4a', orgId: ORG, streamId: LANG, size: a.bytes.length, read: async (offset, length) => a.bytes.slice(offset, offset + length)
});
const unsigned = (events: AnyEvent[]): BackupEvents => ({ v: 1, orgId: ORG, streamId: LANG, rows: events.map((e) => ({ event: e, status: 'pending' as const })) });
const signed = (actorId: string, events: AnyEvent[]): BackupEvents => ({
  v: 1, orgId: ORG, streamId: LANG, rows: events.map((e) => ({ event: e, status: 'nearby' as const })),
  batch: { key: base64urlEncode(new Uint8Array(32).fill(7)), n: 3, deviceId: `d-${actorId}`, actorId, firstHlc: null, manifest: `manifest of ${actorId}`, sig: 'sig', chain: '[{"kind":"worker@1"}]' }
});

/** A backup saved by `savedBy`, written as the phone writes one: its parts' bytes, by number. */
async function backup(savedBy: string, events: BackupEvents[], files: BackupFile[], o: { partBytes?: number; key?: typeof server.key } = {}) {
  const id = newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  const header: BackupHeader = {
    v: 1, id, orgIds: [ORG], part: 1, server: await wrapForServer(crypto, dataKey, o.key ?? server.key, id), password: await wrapForPassword(crypto, dataKey, 'pw', id, TEST_SCRYPT)
  };
  const seal: BackupSeal = { crypto, dataKey, header, savedBy, savedAt: 1_700_000_000_000 };
  const parts = new Map<number, Uint8Array[]>();
  await writeBackupFile(seal, await planPieces(seal, events, files), {
    openPart: async (n) => {
      const chunks: Uint8Array[] = [];
      parts.set(n, chunks);
      return { write: async (b) => { chunks.push(b.slice()); }, close: async () => undefined };
    }
  }, o.partBytes ? { partBytes: o.partBytes } : {});
  const bytes = new Map([...parts].map(([n, chunks]) => [n, new Uint8Array(Buffer.concat(chunks))]));
  const upload = (n: number, uploadedBy: string): ClaimedUpload => ({ id: `${id}-${n}`, backupId: id, part: n, uploadedBy, orgIds: [ORG], sizeBytes: bytes.get(n)!.length });
  return { id, bytes, upload };
}

interface World {
  appended: { author: string; ids: string[]; clientVersion: number }[];
  delivered: { upload: string; body: DeliverBody }[];
  named: { name: string; profileId: string; eventId: string }[];
  asked: string[][];
  stored: Map<string, Uint8Array>;
  reads: number;
}

function job(files: Map<string, Uint8Array>, o: { answer?: (body: DeliverBody) => BatchAnswer; duplicate?: Set<string>; already?: Set<string>; before?: Map<string, string[]>; secrets?: OpenDeps['secrets'] } = {}) {
  const w: World = { appended: [], delivered: [], named: [], asked: [], stored: new Map(), reads: 0 };
  // `before`: the events on the server from before that name a file, by hash.
  const accepted = new Set<string>([...(o.before ?? new Map<string, string[]>()).values()].flat());
  const deps: OpenDeps = {
    crypto,
    secrets: o.secrets ?? [server.secret],
    file: (u) => {
      const bytes = files.get(u.id)!;
      return rangeReadable(bytes.length, async (offset, length) => { w.reads += 1; return bytes.slice(offset, offset + length); }, 64 * 1024);
    },
    deliver: async (u, body) => {
      w.delivered.push({ upload: u.id, body });
      const answer = o.answer?.(body) ?? { verdicts: body.batches[0]!.events.map((e): Verdict => ({ id: e.id, accepted: true, reason: null })) };
      for (const v of answer.verdicts ?? []) if (v.accepted) accepted.add(v.id);
      return answer;
    },
    append: async (author, events, clientVersion) => {
      w.appended.push({ author, ids: events.map((e) => e.id), clientVersion });
      return events.map((e) => {
        accepted.add(e.id);
        return { id: e.id, accepted: true, reason: o.duplicate?.has(e.id) ? 'duplicate' : null };
      });
    },
    // As blob_named_by: the event must be on the server.
    namedBy: async (name, profileId, eventId) => { w.named.push({ name, profileId, eventId }); return accepted.has(eventId); },
    eventsNaming: async (_org, _stream, hashes) => { w.asked.push(hashes); return hashes.flatMap((hash) => (o.before?.get(hash) ?? []).map((eventId) => ({ hash, eventId }))); },
    hasFile: async (name) => w.stored.has(name) || !!o.already?.has(name),
    putFile: async (name, bytes) => { w.stored.set(name, bytes); return true; },
    clientVersion: 7
  };
  return { deps, w };
}

const nameOf = (a: { hash: string }) => `${ORG}/${LANG}/${a.hash}.m4a`;
const filesFor = (uploads: ClaimedUpload[], bytes: Map<number, Uint8Array>) => new Map(uploads.map((u) => [u.id, bytes.get(u.part)!]));

describe('opening an uploaded backup', () => {
  it('delivers the uploader\'s own unsigned work as their push, leaves a teammate\'s waiting, and stores only files a delivered event names', async () => {
    const mine = audio('a', 3_000);
    const sams = audio('b', 2_000);
    const loose = audio('c', 1_000);
    const myRecording = recording('ana', mine.hash);
    const myNote = note('ana');
    const samRecording = recording('sam', sams.hash);
    // Saved by Sam on a shared phone, uploaded by Ana: savedBy is not who it goes as.
    const b = await backup('sam', [unsigned([myRecording, myNote, samRecording])], [fileOf(mine), fileOf(sams), fileOf(loose)]);
    const upload = b.upload(1, 'ana');
    const { deps, w } = job(filesFor([upload], b.bytes), { duplicate: new Set([myNote.id]) });
    const out = await openUploads([upload], deps);
    expect(out.get(upload.id)).toEqual({
      result: {
        byAuthor: [
          { orgId: ORG, streamId: LANG, actorId: 'ana', delivered: 1, already: 1, refused: {}, waiting: 0 },
          { orgId: ORG, streamId: LANG, actorId: 'sam', delivered: 0, already: 0, refused: {}, waiting: 1 }
        ],
        files: { stored: 1, already: 0, waiting: 2, damaged: 0 },
        damaged: 0
      }
    });
    expect(w.appended).toEqual([{ author: 'ana', ids: [myRecording.id, myNote.id], clientVersion: 7 }]);
    expect(w.delivered).toEqual([]);
    expect([...w.stored.keys()]).toEqual([nameOf(mine)]);
    expect(w.stored.get(nameOf(mine))).toEqual(mine.bytes);
    // Asked of the database for the uploader and the event that names it.
    expect(w.named).toEqual([{ name: nameOf(mine), profileId: 'ana', eventId: myRecording.id }]);
  });

  it('stores a recording whose change the server had before, and leaves waiting one no event there names', async () => {
    // Why: a phone sends a change before its recordings, so the backup held the recording alone; it was left out, and the file deleted.
    const before = audio('a', 3_000);
    const nobody = audio('b', 2_000);
    const b = await backup('ana', [unsigned([note('ana')])], [fileOf(before), fileOf(nobody)]);
    const upload = b.upload(1, 'ana');
    const { deps, w } = job(filesFor([upload], b.bytes), { before: new Map([[before.hash, ['sent-last-week']]]) });
    const out = await openUploads([upload], deps);
    expect(out.get(upload.id)).toMatchObject({ result: { files: { stored: 1, already: 0, waiting: 1, damaged: 0 } } });
    expect([...w.stored.keys()]).toEqual([nameOf(before)]);
    // The database still says whether the uploader may carry it for that event.
    expect(w.named).toEqual([{ name: nameOf(before), profileId: 'ana', eventId: 'sent-last-week' }]);
    expect(w.asked.map((h) => [...h].sort())).toEqual([[before.hash, nobody.hash].sort()]);
  });

  it('sends a teammate\'s signed batch through the relay whole, counts each answer, and stores the files its accepted events name', async () => {
    const sams = audio('s', 2_500);
    const samRecording = recording('sam', sams.hash);
    const samNote = note('sam');
    const samRefused = note('sam');
    const b = await backup('ana', [signed('sam', [samRecording, samNote, samRefused])], [fileOf(sams)]);
    const upload = b.upload(1, 'ana');
    const { deps, w } = job(filesFor([upload], b.bytes), {
      already: new Set([nameOf(sams)]),
      answer: (body) => ({ verdicts: [
        { id: body.batches[0]!.events[0]!.id, accepted: true, reason: null },
        { id: body.batches[0]!.events[1]!.id, accepted: true, reason: 'duplicate' },
        { id: body.batches[0]!.events[2]!.id, accepted: false, reason: 'may not emit v1.NoteAdded: a viewer' }
      ] })
    });
    const out = await openUploads([upload], deps);
    expect(w.delivered).toEqual([{
      upload: upload.id,
      body: { orgId: ORG, streamId: LANG, clientVersion: 7, batches: [{ manifest: 'manifest of sam', sig: 'sig', chain: [{ kind: 'worker@1' }], events: [samRecording, samNote, samRefused] }] }
    }]);
    expect(w.appended).toEqual([]);
    expect(out.get(upload.id)).toEqual({
      result: {
        byAuthor: [{ orgId: ORG, streamId: LANG, actorId: 'sam', delivered: 1, already: 1, refused: { NOT_ALLOWED: 1 }, waiting: 0 }],
        files: { stored: 0, already: 1, waiting: 0, damaged: 0 },
        damaged: 0
      }
    });
  });

  it('counts a batch the relay refused whole, by a code, and stores none of its files', async () => {
    const sams = audio('r', 1_500);
    const b = await backup('ana', [signed('sam', [recording('sam', sams.hash), note('sam')])], [fileOf(sams)]);
    const upload = b.upload(1, 'ana');
    const { deps, w } = job(filesFor([upload], b.bytes), { answer: () => ({ refused: 'you cannot read this language' }) });
    const out = await openUploads([upload], deps);
    expect(out.get(upload.id)).toMatchObject({ result: { byAuthor: [{ actorId: 'sam', delivered: 0, refused: { CANNOT_READ: 2 } }], files: { stored: 0, waiting: 1 } } });
    expect(w.stored.size).toBe(0);
  });

  it('fails a piece that was changed alone, and a file that was changed as damaged', async () => {
    const mine = audio('d', 4_000);
    const first = note('ana');
    const b = await backup('ana', [unsigned([first]), unsigned([recording('ana', mine.hash)])], [fileOf(mine)]);
    const bytes = b.bytes.get(1)!;
    const opened = await openBackupFile({ size: bytes.length, read: async (o, n) => bytes.slice(o, o + n) }, crypto, { secrets: [server.secret] }) as OpenedBackup;
    const [eventsA, , file] = opened.index.pieces;
    const changed = bytes.slice();
    for (const at of [eventsA!.at! + 60, file!.at! + 60]) changed[at] = changed[at]! ^ 1;
    const upload = b.upload(1, 'ana');
    const { deps, w } = job(new Map([[upload.id, changed]]));
    const out = await openUploads([upload], deps);
    expect(out.get(upload.id)).toMatchObject({ result: { damaged: 1, files: { stored: 0, damaged: 1 }, byAuthor: [{ actorId: 'ana', delivered: 1 }] } });
    expect(w.appended.flatMap((a) => a.ids)).not.toContain(first.id);
    expect(w.stored.size).toBe(0);
  });

  it('refuses a file sealed for a key the server lacks, and one that is not the file whose head was checked', async () => {
    const other = backupKeyPair('other', 'b9');
    const b = await backup('ana', [unsigned([note('ana')])], [], { key: other.key });
    const upload = b.upload(1, 'ana');
    expect((await openUploads([upload], job(filesFor([upload], b.bytes)).deps)).get(upload.id)).toEqual({ error: 'no-key' });

    const c = await backup('ana', [unsigned([note('ana')])], []);
    const forged = { ...c.upload(1, 'ana'), orgIds: ['org2'] };
    const { deps, w } = job(new Map([[forged.id, c.bytes.get(1)!]]));
    expect((await openUploads([forged], deps)).get(forged.id)).toEqual({ error: 'mismatch' });
    expect(w.appended).toEqual([]);
    const cut = c.upload(1, 'ana');
    expect((await openUploads([cut], job(new Map([[cut.id, c.bytes.get(1)!.subarray(0, 900)]])).deps)).get(cut.id)).toMatchObject({ error: expect.stringMatching(/unfinished|not-a-backup/) });
  });

  it('opens the parts of one backup together, so a later part\'s file is stored for an event in the first; alone, it waits', async () => {
    const a = audio('p', 4_000);
    const c = audio('q', 4_000);
    const b = await backup('ana', [unsigned([recording('ana', a.hash), recording('ana', c.hash)])], [fileOf(a), fileOf(c)], { partBytes: 6_000 });
    expect(b.bytes.size).toBe(3);
    const uploads = [1, 2, 3].map((n) => b.upload(n, 'ana'));
    const together = job(filesFor(uploads, b.bytes));
    const out = await openUploads([uploads[2]!, uploads[0]!, uploads[1]!], together.deps);
    expect(out.get(uploads[0]!.id)).toMatchObject({ result: { byAuthor: [{ actorId: 'ana', delivered: 2 }], files: { stored: 0 } } });
    expect(out.get(uploads[1]!.id)).toMatchObject({ result: { byAuthor: [], files: { stored: 1 } } });
    expect(out.get(uploads[2]!.id)).toMatchObject({ result: { byAuthor: [], files: { stored: 1 } } });
    expect([...together.w.stored.keys()].sort()).toEqual([nameOf(a), nameOf(c)].sort());

    const alone = job(filesFor([uploads[1]!], b.bytes));
    expect((await openUploads([uploads[1]!], alone.deps)).get(uploads[1]!.id)).toMatchObject({ result: { files: { stored: 0, waiting: 1 } } });
  });

  it('stops between pieces when told to, so the run can put the backup back in the queue', async () => {
    const b = await backup('ana', [unsigned([note('ana')])], []);
    const upload = b.upload(1, 'ana');
    const { deps } = job(filesFor([upload], b.bytes));
    await expect(openUploads([upload], { ...deps, shouldStop: () => true })).rejects.toBeInstanceOf(Stopped);
  });
});

describe('reading the file through the Worker', () => {
  it('reads a window at a time, so the reader\'s small reads cost one request each window', async () => {
    const bytes = new Uint8Array(10_000).map((_, i) => i & 0xff);
    const asked: [number, number][] = [];
    const r = rangeReadable(bytes.length, async (offset, length) => { asked.push([offset, length]); return bytes.slice(offset, offset + length); }, 4_000);
    expect(await r.read(0, 12)).toEqual(bytes.subarray(0, 12));
    expect(await r.read(100, 200)).toEqual(bytes.subarray(100, 300));
    expect(await r.read(9_990, 100)).toEqual(bytes.subarray(9_990));
    expect(await r.read(10_000, 5)).toEqual(new Uint8Array(0));
    expect(await r.read(2_000, 5_000)).toEqual(bytes.subarray(2_000, 7_000));
    expect(asked).toEqual([[0, 4_000], [9_990, 10], [2_000, 5_000]]);
    await expect(rangeReadable(100, async () => new Uint8Array(3)).read(0, 50)).rejects.toThrow('got 3');
  });
});
