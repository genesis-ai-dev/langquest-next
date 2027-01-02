import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { backupHeadBytes, newBackupId, newDataKey, wrapForPassword, wrapForServer, type BackupHeader } from '@langquest-next/core/backup';
import { handleApi } from '../worker/api';
import {
  backupKey, backupKeyIds, backupTick, expireBackups, handleBackups, HEAD_BYTES, MAX_HELD_BYTES, MAX_HELD_UPLOADS, MAX_SIZE, OLD_PART_BYTES, PART_BYTES, STALE_OPENING_MS, type BackupBucket, type BackupDeps, type BackupStore, type BackupUploadView,
  type UploadPart, type UploadRow, type UploadStatus
} from '../worker/backups';
import type { RpcAnswer } from '../worker/nearby';
import { subtleSha256, subtleVerify } from '../worker/nearbyKeys';
import { RELAY_MAX_BODY } from '../worker/relay';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../../../packages/sync/src/testing/backupCrypto';

/**
 * Backups uploaded through the web app, at the Worker (docs/backup-files-plan.md 6.2). Why: a
 * backup can hold a whole team's unsent work, and anyone may seal a file for the server, so the
 * Worker takes bytes only from a live member of an organization the file names, resumes an
 * upload where a dropped connection left it, keeps each file for its uploader alone, and lets
 * only the job read it and deliver from it, as the person who uploaded it.
 */

const crypto = nodeBackupCrypto('worker-backups');
const server = backupKeyPair('server');
const SERVICE = 'service-key';
const TOKENS: Record<string, string> = { 'token-ana': 'ana', 'token-ben': 'ben' };
const ORG = 'org1';
const SIZE = 5000;
const NOW = Date.UTC(2026, 11, 18, 12);

async function headerOf(over: Partial<BackupHeader> = {}): Promise<BackupHeader> {
  const id = over.id ?? newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  return {
    v: 1, id, orgIds: [ORG], part: 1, server: await wrapForServer(crypto, dataKey, server.key, id),
    password: await wrapForPassword(crypto, dataKey, 'pw', id, TEST_SCRYPT), ...over
  };
}

function memoryStore(now: () => number): BackupStore & { rows: Map<string, UploadRow> } {
  const rows = new Map<string, UploadRow>();
  let serial = 0;
  const iso = (ms: number) => new Date(ms).toISOString();
  const copy = (r: UploadRow | undefined) => (r ? structuredClone(r) : null);
  // As the table's filter: opening, and taken by a run that may still go (no start time is never older).
  const takenNow = (r: UploadRow, at: number) => r.status === 'opening' && !(r.startedAt !== null && Date.parse(r.startedAt) < at - STALE_OPENING_MS);
  const set = (id: string, from: UploadStatus | null, change: Partial<UploadRow>) => {
    const r = rows.get(id);
    if (!r || (from !== null && r.status !== from)) return null;
    Object.assign(r, change);
    return copy(r);
  };
  return {
    rows,
    async get(id) { return copy(rows.get(id)); },
    async find(by, backupId, part) { return copy([...rows.values()].find((r) => r.uploadedBy === by && r.backupId === backupId && r.part === part)); },
    async create(n) {
      if ([...rows.values()].some((r) => r.uploadedBy === n.uploadedBy && r.backupId === n.backupId && r.part === n.part)) return null;
      serial += 1;
      const id = `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`;
      rows.set(id, {
        id, backupId: n.backupId, part: n.part, uploadedBy: n.uploadedBy, orgIds: n.orgIds, sizeBytes: n.sizeBytes, headSha256: n.headSha256, uploadId: n.uploadId, parts: [], status: 'uploading',
        createdAt: iso(now() + serial), startedAt: null, finishedAt: null, expiresAt: iso(now() + 7 * 86_400_000), result: null, error: null
      });
      return copy(rows.get(id));
    },
    async restart(id, from, n, at) {
      return set(id, from, { ...n, parts: [], status: 'uploading', result: null, error: null, createdAt: iso(at), startedAt: null, finishedAt: null, expiresAt: iso(at + 7 * 86_400_000) });
    },
    async addPart(id, part) {
      const r = rows.get(id);
      if (!r || r.status !== 'uploading') return null;
      return set(id, 'uploading', { parts: [...r.parts.filter((p) => p.partNumber !== part.partNumber), part] });
    },
    async move(id, from, to, error) { return set(id, from, { status: to, ...(error !== undefined ? { error } : {}) }); },
    async list(by) { return [...rows.values()].filter((r) => r.uploadedBy === by).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20).map((r) => copy(r)!); },
    async held(by, at) {
      return [...rows.values()].filter((r) => r.uploadedBy === by && ['uploading', 'queued', 'opening'].includes(r.status) && Date.parse(r.expiresAt) > at)
        .map((r) => ({ id: r.id, sizeBytes: r.sizeBytes }));
    },
    async expire(by, at) {
      // As the table's: already expired ones come again, so a file that did not go is tried again.
      const due = [...rows.values()].filter((r) => (by === null || r.uploadedBy === by) && !takenNow(r, at) && Date.parse(r.expiresAt) < at);
      const before = due.map((r) => copy(r)!);
      for (const r of due) r.status = 'expired';
      return before;
    },
    async remove(ids) {
      for (const id of ids) if (rows.get(id)?.status === 'expired') rows.delete(id);
    },
    async waiting(at) {
      return [...rows.values()].some((r) => Date.parse(r.expiresAt) > at && (r.status === 'queued' || (r.status === 'opening' && !takenNow(r, at))));
    }
  };
}

async function bytesOf(body: ReadableStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(body).arrayBuffer());
}

function memoryBucket() {
  const uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  const objects = new Map<string, Uint8Array>();
  const aborted: string[] = [];
  let serial = 0;
  const bucket: BackupBucket & { completeSize?: number } = {
    async create(key) {
      serial += 1;
      uploads.set(`u${serial}`, { key, parts: new Map() });
      return { uploadId: `u${serial}` };
    },
    async part(key, uploadId, n, body, length) {
      const u = uploads.get(uploadId);
      if (!u || u.key !== key) throw new Error('no such upload');
      const bytes = await bytesOf(body);
      expect(bytes.length).toBe(length);
      u.parts.set(n, bytes);
      return { etag: `e${n}-${bytes.length}` };
    },
    async complete(key, uploadId, parts) {
      const u = uploads.get(uploadId)!;
      const whole = Buffer.concat(parts.map((p: UploadPart) => {
        expect(p.etag).toBe(`e${p.partNumber}-${u.parts.get(p.partNumber)!.length}`);
        return u.parts.get(p.partNumber)!;
      }));
      uploads.delete(uploadId);
      objects.set(key, new Uint8Array(whole));
      return { size: bucket.completeSize ?? whole.length };
    },
    async abort(_key, uploadId) { aborted.push(uploadId); uploads.delete(uploadId); },
    async get(key, range) {
      const o = objects.get(key);
      if (!o) return null;
      const bytes = range ? o.slice(range.offset, range.offset + range.length) : o;
      return { size: o.length, body: new Response(bytes).body! };
    },
    async head(key) { const o = objects.get(key); return o ? { size: o.length } : null; },
    async delete(key) { objects.delete(key); }
  };
  return { bucket, uploads, objects, aborted };
}

function setup(over: Partial<BackupDeps> = {}) {
  let now = NOW;
  const store = memoryStore(() => now);
  const b = memoryBucket();
  const starts: number[] = [];
  const may: { profileId: string; orgIds: string[] }[] = [];
  const reads: { orgId: string; streamId: string; profileId: string }[] = [];
  const deps: BackupDeps = {
    serviceKey: SERVICE,
    profileOf: async (token) => TOKENS[token] ?? null,
    mayUpload: async (profileId, orgIds) => { may.push({ profileId, orgIds }); return profileId === 'ana' && orgIds.includes(ORG); },
    keyIds: () => [],
    store,
    bucket: b.bucket,
    start: async () => { starts.push(now); return 'started'; },
    relay: {
      rootKeys: () => new Map([['k1', 'AAAA']]),
      mayRead: async (orgId, streamId, profileId): Promise<RpcAnswer> => { reads.push({ orgId, streamId, profileId }); return { data: false, error: null }; },
      append: async () => { throw new Error('nothing is appended when the language cannot be read'); },
      verify: subtleVerify,
      sha256: subtleSha256
    },
    now: () => now,
    ...over
  };
  return { deps, store, ...b, starts, may, reads, later: (ms: number) => { now += ms; } };
}

const at = (path: string) => `https://next.langquest.org${path}`;
const begin = (head: Uint8Array, size: number, token: string | null = 'token-ana') => new Request(at('/api/backups'), {
  method: 'POST', body: head, headers: { 'x-backup-size': String(size), 'content-length': String(head.length), ...(token ? { authorization: `Bearer ${token}` } : {}) }
});
const putPart = (id: string, n: number, bytes: Uint8Array, token = 'token-ana') => new Request(at(`/api/backups/${id}/parts/${n}`), {
  method: 'PUT', body: bytes, headers: { authorization: `Bearer ${token}`, 'content-length': String(bytes.length) }
});
const call = (path: string, method = 'GET', token = 'token-ana') => new Request(at(path), { method, headers: { authorization: `Bearer ${token}` } });
const service = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  new Request(at(path), { ...init, headers: { authorization: `Bearer ${SERVICE}`, ...(init.headers ?? {}) } });

type Began = { upload: BackupUploadView; partBytes: number };

/** A file of `size` bytes that starts with the header, as a phone writes one. */
function fileOf(head: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size).map((_, i) => (i * 7) & 0xff);
  out.set(head, 0);
  return out;
}

describe('beginning a backup upload', () => {
  it('takes no byte before it has checked the head and that the person is a member where backups are on', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    expect((await handleBackups(begin(head, SIZE, null), s.deps)).status).toBe(401);
    const ben = await handleBackups(begin(head, SIZE, 'token-ben'), s.deps);
    expect(ben.status).toBe(403);
    expect(await ben.json()).toMatchObject({ code: 'not-allowed' });
    expect(s.may).toEqual([{ profileId: 'ben', orgIds: [ORG] }]);
    expect(s.uploads.size).toBe(0);
    expect(s.store.rows.size).toBe(0);

    const ok = await handleBackups(begin(head, SIZE), s.deps);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    const { upload, partBytes } = await ok.json() as Began;
    expect(partBytes).toBe(PART_BYTES);
    expect(upload).toMatchObject({ part: 1, orgIds: [ORG], sizeBytes: SIZE, status: 'uploading', partsDone: [], partCount: 1 });
    expect(s.uploads.size).toBe(1);
    expect([...s.uploads.values()][0]!.key).toBe(backupKey('ana', upload.backupId, 1));
  });

  it('refuses what is not a backup, one a newer app saved, one sealed for a key the server lacks, and asks for more of a head cut short', async () => {
    const s = setup({ keyIds: () => backupKeyIds('b1:abc,b2:def') });
    const header = await headerOf();
    const head = backupHeadBytes(header);
    const code = async (r: Request) => {
      const res = await handleBackups(r, s.deps);
      return { status: res.status, ...(await res.json() as object) };
    };
    expect(await code(begin(new TextEncoder().encode('PK\u0003\u0004 a zip, not a backup'), SIZE))).toMatchObject({ status: 400, code: 'not-a-backup' });
    const newer = backupHeadBytes({ ...header, v: 2 as 1 });
    expect(await code(begin(newer, SIZE))).toMatchObject({ status: 400, code: 'newer' });
    expect(await code(begin(head.subarray(0, 40), 100_000))).toMatchObject({ status: 400, code: 'needs-more', need: head.length });
    expect(await code(begin(head, 0))).toMatchObject({ status: 400, code: 'size' });
    expect(await code(begin(head, head.length + 3))).toMatchObject({ status: 400, code: 'unfinished' });
    expect(await code(begin(new Uint8Array(HEAD_BYTES + 1), 1_000_000))).toMatchObject({ status: 413 });
    const otherKey = backupHeadBytes({ ...header, server: { ...header.server, kid: 'b9' } });
    expect(await code(begin(otherKey, SIZE))).toMatchObject({ status: 400, code: 'no-key' });
    expect(await code(begin(head, SIZE))).toMatchObject({ status: 200 });
    expect(backupKeyIds(undefined)).toEqual([]);
  });

  it('stops reading a head sent with no Content-Length at 64 KB, so one member cannot fill the Worker\'s memory (LAN-588)', async () => {
    const s = setup();
    const piece = 64 * 1024;
    let taken = 0;
    let left = 640; // 40 MB, chunked: no Content-Length for the first check to read
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left-- === 0) return controller.close();
        taken += piece;
        controller.enqueue(new Uint8Array(piece));
      }
    }, { highWaterMark: 0 });
    const r = new Request(at('/api/backups'), {
      method: 'POST', body: stream, duplex: 'half', headers: { 'x-backup-size': String(SIZE), authorization: 'Bearer token-ana' }
    } as RequestInit);
    expect(r.headers.get('content-length')).toBeNull();
    const res = await handleBackups(r, s.deps);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: 'too-long' });
    expect(taken).toBeLessThanOrEqual(HEAD_BYTES + piece);
    expect(s.store.rows.size).toBe(0);
  });

  it('resumes an upload where it stopped, and begins again for another file of the same id or one that failed', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const size = PART_BYTES + 10;
    const first = await (await handleBackups(begin(head, size), s.deps)).json() as Began;
    expect(first.upload.partCount).toBe(2);
    const file = fileOf(head, size);
    expect((await handleBackups(putPart(first.upload.id, 2, file.subarray(PART_BYTES)), s.deps)).status).toBe(200);

    // The connection dropped: asked again, the same upload, with what it holds.
    const again = await (await handleBackups(begin(head, size), s.deps)).json() as Began;
    expect(again.upload).toMatchObject({ id: first.upload.id, partsDone: [2], status: 'uploading' });
    expect(s.uploads.size).toBe(1);

    // Another file under the same id and part (saved again at another size): the old parts go.
    const other = await (await handleBackups(begin(head, SIZE + 1000), s.deps)).json() as Began;
    expect(other.upload).toMatchObject({ id: first.upload.id, partsDone: [], sizeBytes: SIZE + 1000, partCount: 1 });
    expect(s.aborted).toEqual(['u1']);

    await s.store.move(first.upload.id, 'uploading', 'failed', 'damaged');
    const retried = await (await handleBackups(begin(head, SIZE + 1000), s.deps)).json() as Began;
    expect(retried.upload).toMatchObject({ id: first.upload.id, status: 'uploading', error: null, partsDone: [] });
  });

  it('goes on with the parts an upload began with, when they were 50 MB', async () => {
    // Why: R2 needs every part but the last alike, so an upload half way when parts got smaller must keep its own size.
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const size = OLD_PART_BYTES + 10;
    const { upload } = await (await handleBackups(begin(head, size), s.deps)).json() as Began;
    expect(upload.partCount).toBe(11);
    s.store.rows.get(upload.id)!.parts = [{ partNumber: 1, etag: 'old' }];
    const again = await (await handleBackups(begin(head, size), s.deps)).json() as Began;
    expect(again).toMatchObject({ partBytes: OLD_PART_BYTES, upload: { partsDone: [1], partCount: 2 } });
    expect((await handleBackups(putPart(upload.id, 2, new Uint8Array(10)), s.deps)).status).toBe(200);
    expect(s.store.rows.get(upload.id)!.parts).toEqual([{ partNumber: 1, etag: 'old' }, { partNumber: 2, etag: expect.any(String) }]);
  });

  it('begins again for a folder updated and packed to the same size, and never mixes the parts of two', async () => {
    // Why: only the size said it was another file. A folder where one change took the place of another was "already uploaded", or went up half old and half new.
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const packed = (seq: number) => { const b = new Uint8Array(head.length + 40).fill(seq); b.set(head); return b; };
    const { upload } = await (await handleBackups(begin(packed(1), SIZE), s.deps)).json() as Began;
    for (const status of ['uploading', 'done'] as const) {
      s.store.rows.get(upload.id)!.status = status;
      s.store.rows.get(upload.id)!.parts = [{ partNumber: 1, etag: 'old', bytes: PART_BYTES }];
      const same = await (await handleBackups(begin(packed(1), SIZE), s.deps)).json() as Began;
      expect(same.upload).toMatchObject({ status, partsDone: [1] });
      const other = await (await handleBackups(begin(packed(2), SIZE), s.deps)).json() as Began;
      expect(other.upload).toMatchObject({ id: upload.id, status: 'uploading', partsDone: [] });
      s.store.rows.get(upload.id)!.headSha256 = null;
      // One begun before the first bytes were kept goes on.
      s.store.rows.get(upload.id)!.parts = [{ partNumber: 1, etag: 'old', bytes: PART_BYTES }];
      expect((await (await handleBackups(begin(packed(3), SIZE), s.deps)).json() as Began).upload.partsDone).toEqual([1]);
      await s.store.restart(upload.id, 'uploading', { orgIds: [ORG], sizeBytes: SIZE, headSha256: createHash('sha256').update(packed(1)).digest('hex'), uploadId: 'u9' }, 0);
    }
  });

  it('answers an upload already queued, being opened or done as it is', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const { upload } = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
    for (const status of ['queued', 'opening', 'done'] as const) {
      s.store.rows.get(upload.id)!.status = status;
      const got = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
      expect(got.upload).toMatchObject({ id: upload.id, status });
    }
    expect(s.uploads.size).toBe(1);
  });

  it('begins a done upload again for another size: a kept folder packed again after an update', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const { upload } = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
    s.store.rows.get(upload.id)!.status = 'done';
    const again = await (await handleBackups(begin(head, SIZE + 5_000), s.deps)).json() as Began;
    expect(again.upload).toMatchObject({ id: upload.id, status: 'uploading', sizeBytes: SIZE + 5_000, partsDone: [], result: null });
    for (const status of ['queued', 'opening'] as const) {
      s.store.rows.get(upload.id)!.status = status;
      // Why: answered with the earlier one, the sender read that one's result as this one's.
      const got = await handleBackups(begin(head, SIZE + 9_000), s.deps);
      expect(got.status).toBe(409);
      expect(await got.json()).toMatchObject({ code: 'busy' });
      expect(s.store.rows.get(upload.id)).toMatchObject({ status, sizeBytes: SIZE + 5_000 });
    }
  });
});

describe('how much one person may hold at once', () => {
  // Why (LAN-585): each upload holds its file for a week and the job opens the oldest first for
  // everyone, so one member could fill the bill and make a teammate's real backup wait behind filler.
  const beginOne = async (s: ReturnType<typeof setup>, size: number) => handleBackups(begin(backupHeadBytes(await headerOf()), size), s.deps);

  it('refuses a new upload past the open uploads one person may hold, before R2 makes it, and takes one again when one ends', async () => {
    const s = setup();
    const ids: string[] = [];
    for (let i = 0; i < MAX_HELD_UPLOADS; i += 1) {
      const res = await beginOne(s, SIZE);
      expect(res.status).toBe(200);
      ids.push((await res.json() as Began).upload.id);
    }
    const created = s.uploads.size;
    const refused = await beginOne(s, SIZE);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: 'too-many' });
    expect(s.uploads.size).toBe(created);
    expect(s.store.rows.size).toBe(MAX_HELD_UPLOADS);

    // Queued and being opened still hold their files; done, failed and expired ones do not.
    s.store.rows.get(ids[0]!)!.status = 'queued';
    s.store.rows.get(ids[1]!)!.status = 'opening';
    expect((await beginOne(s, SIZE)).status).toBe(429);
    s.store.rows.get(ids[2]!)!.status = 'done';
    expect((await beginOne(s, SIZE)).status).toBe(200);
  });

  it('refuses a new upload that would take one person past the bytes they may hold, but not a teammate', async () => {
    const s = setup({ mayUpload: async (_p, orgIds) => orgIds.includes(ORG) });
    const big = 3 * 1024 ** 3;
    for (let i = 0; i < 5; i += 1) expect((await beginOne(s, big)).status).toBe(200);
    const left = MAX_HELD_BYTES - 5 * big;
    const over = await beginOne(s, left + 1);
    expect(over.status).toBe(429);
    expect(await over.json()).toMatchObject({ code: 'too-many' });
    expect((await beginOne(s, left)).status).toBe(200);
    expect((await handleBackups(begin(backupHeadBytes(await headerOf()), MAX_SIZE, 'token-ben'), s.deps)).status).toBe(200);
  });

  it('still resumes an upload under way, and begins the same file again in its place, at the limit', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const { upload } = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
    for (let i = 1; i < MAX_HELD_UPLOADS; i += 1) expect((await beginOne(s, SIZE)).status).toBe(200);
    const again = await handleBackups(begin(head, SIZE), s.deps);
    expect(again.status).toBe(200);
    expect((await again.json() as Began).upload.id).toBe(upload.id);
    // Another size under the same id replaces its own row, so it holds no more than before.
    const replaced = await handleBackups(begin(head, SIZE + 1000), s.deps);
    expect(replaced.status).toBe(200);
    expect((await replaced.json() as Began).upload).toMatchObject({ id: upload.id, sizeBytes: SIZE + 1000 });
    // A failed one begun again is a new hold, and the limit counts it.
    s.store.rows.get(upload.id)!.status = 'failed';
    expect((await beginOne(s, SIZE)).status).toBe(200);
    expect((await handleBackups(begin(head, SIZE + 1000), s.deps)).status).toBe(429);
  });

  it('counts an upload past its week as gone', async () => {
    const s = setup();
    for (let i = 0; i < MAX_HELD_UPLOADS; i += 1) expect((await beginOne(s, SIZE)).status).toBe(200);
    s.later(7 * 86_400_000 + 1);
    expect((await beginOne(s, SIZE)).status).toBe(200);
  });
});

describe('the parts and the end of an upload', () => {
  it('takes each part at the length R2 needs, only from the uploader, and replaces a part sent again', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const size = PART_BYTES + 10;
    const file = fileOf(head, size);
    const { upload } = await (await handleBackups(begin(head, size), s.deps)).json() as Began;
    const answer = async (r: Request) => { const res = await handleBackups(r, s.deps); return { status: res.status, body: await res.json() as Record<string, unknown> }; };
    expect(await answer(putPart(upload.id, 2, file.subarray(PART_BYTES - 1)))).toMatchObject({ status: 400, body: { code: 'part-size', want: 10 } });
    expect(await answer(putPart(upload.id, 3, file.subarray(PART_BYTES)))).toMatchObject({ status: 400, body: { code: 'part-number' } });
    expect(await answer(putPart(upload.id, 1, file.subarray(0, 10)))).toMatchObject({ status: 400, body: { code: 'part-size', want: PART_BYTES } });
    // Someone else's upload answers as one that does not exist.
    expect((await answer(putPart(upload.id, 2, file.subarray(PART_BYTES), 'token-ben'))).status).toBe(404);
    expect((await answer(call(`/api/backups/${upload.id}`, 'GET', 'token-ben'))).status).toBe(404);

    expect(await answer(putPart(upload.id, 2, new Uint8Array(10)))).toMatchObject({ status: 200, body: { etag: 'e2-10', partsDone: [2] } });
    expect(await answer(putPart(upload.id, 2, file.subarray(PART_BYTES)))).toMatchObject({ status: 200, body: { partsDone: [2] } });

    // Not every part: nothing is completed.
    expect(await answer(call(`/api/backups/${upload.id}/complete`, 'POST'))).toMatchObject({ status: 409, body: { code: 'missing-parts', missing: [1] } });
    expect(s.starts).toEqual([]);
    expect(await answer(putPart(upload.id, 1, file.subarray(0, PART_BYTES)))).toMatchObject({ status: 200, body: { partsDone: [1, 2] } });

    const done = await answer(call(`/api/backups/${upload.id}/complete`, 'POST'));
    expect(done).toMatchObject({ status: 202, body: { upload: { status: 'queued' }, job: 'started' } });
    // Buffer.compare, not toEqual: on these 50 MB toEqual takes 5 to 30 seconds, and the test ran out of time in CI.
    expect(Buffer.compare(s.objects.get(backupKey('ana', upload.backupId, 1))!, file)).toBe(0);
    expect(s.starts).toHaveLength(1);
    // No more parts once queued; completing again starts the job again, in case it had not.
    expect((await answer(putPart(upload.id, 2, file.subarray(PART_BYTES)))).status).toBe(409);
    expect(await answer(call(`/api/backups/${upload.id}/complete`, 'POST'))).toMatchObject({ status: 200, body: { upload: { status: 'queued' }, job: 'started' } });
    s.store.rows.get(upload.id)!.status = 'opening';
    expect(await answer(call(`/api/backups/${upload.id}/complete`, 'POST'))).toMatchObject({ status: 200, body: { job: null } });
    expect(s.starts).toHaveLength(2);
  });

  it('fails a file whose whole is not the size announced, deletes it, and lets it be uploaded again', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const file = fileOf(head, SIZE);
    const { upload } = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
    await handleBackups(putPart(upload.id, 1, file), s.deps);
    s.bucket.completeSize = SIZE - 1;
    const res = await handleBackups(call(`/api/backups/${upload.id}/complete`, 'POST'), s.deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'wrong-size', upload: { status: 'failed', error: 'wrong-size' } });
    expect(s.objects.size).toBe(0);
    expect(s.starts).toEqual([]);
    expect((await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload).toMatchObject({ status: 'uploading', error: null });
  });

  it('asks again at the end whether the uploader may: someone removed meanwhile hands nothing to the job', async () => {
    let member = true;
    const s = setup({ mayUpload: async () => member });
    const head = backupHeadBytes(await headerOf());
    const { upload } = await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began;
    await handleBackups(putPart(upload.id, 1, fileOf(head, SIZE)), s.deps);
    member = false;
    expect((await handleBackups(call(`/api/backups/${upload.id}/complete`, 'POST'), s.deps)).status).toBe(403);
    expect(s.store.rows.get(upload.id)!.status).toBe('uploading');
  });
});

describe('the uploader\'s list, and expiry', () => {
  it('lists only the caller\'s uploads, expires those past their week with their files, and starts the job for one queued', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const head2 = backupHeadBytes(await headerOf());
    const a = (await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload;
    const b = (await (await handleBackups(begin(head2, SIZE), s.deps)).json() as Began).upload;
    await handleBackups(putPart(b.id, 1, fileOf(head2, SIZE)), s.deps);
    await handleBackups(call(`/api/backups/${b.id}/complete`, 'POST'), s.deps);
    expect(s.starts).toHaveLength(1);

    const list = await (await handleBackups(call('/api/backups'), s.deps)).json() as { uploads: BackupUploadView[] };
    expect(list.uploads.map((u) => u.id)).toEqual([b.id, a.id]);
    // One queued: looking starts the job, so it never waits for someone else's upload.
    expect(s.starts).toHaveLength(2);
    expect(await (await handleBackups(call('/api/backups', 'GET', 'token-ben'), s.deps)).json()).toEqual({ uploads: [] });

    s.later(8 * 86_400_000);
    const after = await (await handleBackups(call('/api/backups'), s.deps)).json() as { uploads: BackupUploadView[] };
    // Past the week the file and the row go: nothing says any more who uploaded it or whose work it held.
    expect(after.uploads).toEqual([]);
    expect(s.store.rows.size).toBe(0);
    expect(s.aborted).toContain('u1');
    expect(s.objects.size).toBe(0);
  });

  it('removes everyone\'s past their week on the Worker\'s timer, with no upload and no one looking, and a row a deleted account dated now', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const head2 = backupHeadBytes(await headerOf());
    // A reviewer begins a teammate's backup and stops halfway; another finishes one, which the job opened.
    const half = (await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload;
    await handleBackups(putPart(half.id, 1, fileOf(head, SIZE)), s.deps);
    const whole = (await (await handleBackups(begin(head2, SIZE), s.deps)).json() as Began).upload;
    Object.assign(s.store.rows.get(whole.id)!, { status: 'done', result: { byAuthor: [{ actorId: 'ben', delivered: 3 }] } });
    expect(await expireBackups(s.deps)).toEqual({ expired: 0, more: false });
    expect(s.store.rows.size).toBe(2);
    // The uploader of the whole one deletes the account: its row is dated now (_delete_account), and the next tick takes it.
    s.store.rows.get(whole.id)!.expiresAt = new Date(NOW).toISOString();
    s.later(10 * 60_000);
    expect(await expireBackups(s.deps)).toEqual({ expired: 1, more: false });
    expect([...s.store.rows.keys()]).toEqual([half.id]);
    s.later(7 * 86_400_000);
    expect(await expireBackups(s.deps)).toEqual({ expired: 1, more: false });
    expect(s.store.rows.size).toBe(0);
    expect(s.aborted).toContain('u1');
  });

  it('keeps an expired row while its file stays, and removes both at the next pass', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const up = (await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload;
    await handleBackups(putPart(up.id, 1, fileOf(head, SIZE)), s.deps);
    await handleBackups(call(`/api/backups/${up.id}/complete`, 'POST'), s.deps);
    const store = s.deps.bucket.delete;
    s.deps.bucket.delete = async () => { throw new Error('R2 is not answering'); };
    s.later(8 * 86_400_000);
    expect(await expireBackups(s.deps)).toEqual({ expired: 1, more: false });
    expect(s.store.rows.get(up.id)!.status).toBe('expired');
    expect(s.objects.size).toBe(1);
    s.deps.bucket.delete = store;
    expect(await expireBackups(s.deps)).toEqual({ expired: 1, more: false });
    expect(s.store.rows.size).toBe(0);
    expect(s.objects.size).toBe(0);
  });

  it('expires everyone\'s for the job, but never one being opened', async () => {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const head2 = backupHeadBytes(await headerOf());
    const a = (await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload;
    const b = (await (await handleBackups(begin(head2, SIZE), s.deps)).json() as Began).upload;
    s.store.rows.get(b.id)!.status = 'opening';
    s.later(8 * 86_400_000);
    expect((await handleBackups(new Request(at('/api/backup-files/expire'), { method: 'POST' }), s.deps)).status).toBe(403);
    const res = await handleBackups(service('/api/backup-files/expire', { method: 'POST' }), s.deps);
    expect(await res.json()).toEqual({ expired: 1, more: false });
    expect(s.store.rows.has(a.id)).toBe(false);
    expect(s.store.rows.get(b.id)!.status).toBe('opening');
  });
});

describe('a backup a run of the job left opening', () => {
  /** A translator uploads a backup and leaves; the job takes it, and its run dies part way (the Worker's tick only from here). */
  async function leftOpening() {
    const s = setup();
    const head = backupHeadBytes(await headerOf());
    const up = (await (await handleBackups(begin(head, SIZE), s.deps)).json() as Began).upload;
    await handleBackups(putPart(up.id, 1, fileOf(head, SIZE)), s.deps);
    await handleBackups(call(`/api/backups/${up.id}/complete`, 'POST'), s.deps);
    expect(s.starts).toHaveLength(1);
    // The job claims it as server/backupOpen.ts does, and the run dies: nothing settles it.
    Object.assign(s.store.rows.get(up.id)!, { status: 'opening', startedAt: new Date(NOW).toISOString() });
    return { s, up };
  }

  it('starts the job again on the Worker\'s timer, with no one looking, once the run is past its time limit', async () => {
    const { s, up } = await leftOpening();
    s.later(10 * 60_000);
    // The run may still go: the timer leaves it alone.
    expect(await backupTick(s.deps)).toEqual({ expired: 0, more: false, job: null });
    s.later(STALE_OPENING_MS);
    expect(await backupTick(s.deps)).toEqual({ expired: 0, more: false, job: 'started' });
    expect(s.starts).toHaveLength(2);
    // The new run takes it again (stale, back to queued); the timer starts the job until a run takes it.
    Object.assign(s.store.rows.get(up.id)!, { status: 'queued', startedAt: null });
    s.later(10 * 60_000);
    expect((await backupTick(s.deps)).job).toBe('started');
    // Opened and done: the timer starts nothing more.
    Object.assign(s.store.rows.get(up.id)!, { status: 'done', startedAt: new Date(NOW).toISOString() });
    s.later(10 * 60_000);
    expect((await backupTick(s.deps)).job).toBe(null);
    expect(s.starts).toHaveLength(3);
  });

  it('never keeps the backup past its week: one still not opened then expires, with its file', async () => {
    const { s, up } = await leftOpening();
    s.deps.start = async () => 'disabled';
    s.later(8 * 86_400_000);
    expect(await backupTick(s.deps)).toEqual({ expired: 1, more: false, job: null });
    expect(s.store.rows.has(up.id)).toBe(false);
    expect(s.objects.size).toBe(0);
  });

  it('is not started by the job\'s own expiry, which would start itself', async () => {
    const { s } = await leftOpening();
    s.later(STALE_OPENING_MS + 10 * 60_000);
    const res = await handleBackups(service('/api/backup-files/expire', { method: 'POST' }), s.deps);
    expect(await res.json()).toEqual({ expired: 0, more: false });
    expect(s.starts).toHaveLength(1);
  });
});

describe('the routes only the job uses', () => {
  async function opening(s: ReturnType<typeof setup>) {
    const head = backupHeadBytes(await headerOf());
    const file = fileOf(head, SIZE + 2000);
    const { upload } = await (await handleBackups(begin(head, SIZE + 2000), s.deps)).json() as Began;
    await handleBackups(putPart(upload.id, 1, file), s.deps);
    await handleBackups(call(`/api/backups/${upload.id}/complete`, 'POST'), s.deps);
    return { upload, file };
  }

  it('lets only the service key read the file, in ranges, and only while it is being opened', async () => {
    const s = setup();
    const { upload, file } = await opening(s);
    const path = `/api/backup-files/${upload.id}`;
    expect((await handleBackups(call(path), s.deps)).status).toBe(403);
    expect((await handleBackups(service(path), s.deps)).status).toBe(409);
    s.store.rows.get(upload.id)!.status = 'opening';
    const part = await handleBackups(service(path, { headers: { range: 'bytes=100-199' } }), s.deps);
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 100-199/${SIZE + 2000}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(file.subarray(100, 200));
    expect(new Uint8Array(await (await handleBackups(service(path), s.deps)).arrayBuffer())).toEqual(file);
    expect((await handleBackups(service(path, { headers: { range: `bytes=${SIZE + 2000}-` } }), s.deps)).status).toBe(416);
  });

  it('delivers through the relay as the person who uploaded it, and only while the file is being opened', async () => {
    const s = setup();
    const { upload } = await opening(s);
    const path = `/api/backup-files/${upload.id}/deliver`;
    const body = JSON.stringify({ orgId: ORG, streamId: 'L1', clientVersion: 1, batches: [{ manifest: '{}', sig: 'x', chain: [], events: [] }] });
    expect((await handleBackups(new Request(at(path), { method: 'POST', body, headers: { authorization: 'Bearer token-ana' } }), s.deps)).status).toBe(403);
    expect((await handleBackups(service(path, { method: 'POST', body }), s.deps)).status).toBe(409);
    s.store.rows.get(upload.id)!.status = 'opening';
    const res = await handleBackups(service(path, { method: 'POST', body }), s.deps);
    expect(res.status).toBe(200);
    // The relay asked whether the uploader, not the job, may read the language.
    expect(s.reads).toEqual([{ orgId: ORG, streamId: 'L1', profileId: 'ana' }]);
    expect(await res.json()).toEqual({ batches: [{ key: '', n: 0, refused: 'you cannot read this language' }] });
    expect((await handleBackups(service(path, { method: 'POST', body: '{"batches":[]}' }), s.deps)).status).toBe(400);
    const { relay: _relay, ...withoutRelay } = s.deps;
    expect((await handleBackups(service(path, { method: 'POST', body }), withoutRelay)).status).toBe(503);
  });

  it('stops reading a delivery sent with no Content-Length at the relay\'s size (LAN-752)', async () => {
    const s = setup();
    const { upload } = await opening(s);
    s.store.rows.get(upload.id)!.status = 'opening';
    const piece = 64 * 1024;
    let taken = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (taken === 640 * piece) return controller.close();
        taken += piece;
        controller.enqueue(new Uint8Array(piece));
      }
    }, { highWaterMark: 0 });
    const res = await handleBackups(service(`/api/backup-files/${upload.id}/deliver`, { method: 'POST', body: stream, duplex: 'half' } as { method: string; body: ReadableStream }), s.deps);
    expect(res.status).toBe(413);
    expect(taken).toBeLessThanOrEqual(RELAY_MAX_BODY + piece);
    expect(s.reads).toEqual([]);
  });

  it('deletes the file once opened, never one still waiting for the job', async () => {
    const s = setup();
    const { upload } = await opening(s);
    const path = `/api/backup-files/${upload.id}`;
    expect((await handleBackups(service(path, { method: 'DELETE' }), s.deps)).status).toBe(409);
    expect(s.objects.size).toBe(1);
    s.store.rows.get(upload.id)!.status = 'done';
    expect((await handleBackups(service(path, { method: 'DELETE' }), s.deps)).status).toBe(204);
    expect(s.objects.size).toBe(0);
  });

  it('is reached through the API, which answers 503 where backups are not set up', async () => {
    const base = { profileOf: async () => 'ana', orgsOf: async () => [], reports: async () => null };
    expect((await handleApi(call('/api/backups'), base)).status).toBe(503);
    expect((await handleApi(service('/api/backup-files/expire', { method: 'POST' }), base)).status).toBe(503);
    const s = setup();
    expect((await handleApi(call('/api/backups'), { ...base, backups: s.deps })).status).toBe(200);
  });
});
