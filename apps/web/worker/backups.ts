import type { SupabaseClient } from '@supabase/supabase-js';
import { BACKUP_HEADER_MAX, BACKUP_TRAILER_BYTES, readBackupHead } from '@langquest-next/core/backup';
import { bytesToHex } from '@langquest-next/core/nearby';
import { fromService, resolveRange } from './blobs';
import { serviceClient, type Env } from './env';
import { subtleSha256 } from './nearbyKeys';
import { RELAY_MAX_BODY, relayAs, type RelayWork } from './relay';
import { bytesUpTo, textUpTo } from './requestBody';

/**
 * Backups uploaded through the web app (docs/backup-files-plan.md 6.2). A person signed in sends
 * a backup file someone saved on a phone; the Worker checks its head, in the clear, and that they
 * are a live member of an organization it names, then takes the file in parts straight into R2
 * (a Worker takes a request body of 100 MB at most, a part of a backup is up to about 2 GB, and
 * connections in town drop, so an upload resumes where it stopped). The job `backup-open` opens
 * it with the server's backup key and delivers its work (server/backupOpen.ts); it reads the file
 * and delivers through the service-key routes below, so the key never leaves its container and
 * the relay's checks stay in one place.
 *
 *   POST   /api/backups                     begin or resume (signed in); body: the file's first bytes, x-backup-size
 *   GET    /api/backups                     the caller's uploads, newest first (signed in)
 *   GET    /api/backups/:id                 one of them, with what was delivered (signed in)
 *   PUT    /api/backups/:id/parts/:n        one part of the file (the uploader)
 *   POST   /api/backups/:id/complete        the file is whole: the job opens it (the uploader)
 *   GET    /api/backup-files/:id            the file, range reads (the job, service key)
 *   POST   /api/backup-files/:id/deliver    one relay request as the uploader (the job, service key)
 *   DELETE /api/backup-files/:id            the file, once opened (the job, service key)
 *   POST   /api/backup-files/expire         every upload past its date (the job, service key)
 *
 * The file is deleted once the job has opened it, and after 7 days at most, as the organization
 * export's is; the row goes with it then (`expireBackups`, which the Worker's ten-minute tick also
 * runs, so nothing waits for someone to upload or look). The same tick starts the job again for an
 * upload left waiting, or left opening by a run that died (`backupTick`), so it is opened late, not
 * kept unopened until its week ends; one still not opened then expires. Deleting an account dates its rows now
 * (`_delete_account`, migration 20261221220500_backup_uploads_go.sql), so they go at the next tick.
 * The rows are private (`backup_uploads`, migration 20261218100000_backups.sql).
 */

export type UploadStatus = 'uploading' | 'queued' | 'opening' | 'done' | 'failed' | 'expired';

/** A part R2 holds, with the tag its completion needs. */
export interface UploadPart {
  partNumber: number;
  etag: string;
  /** How long each part of its upload is, but the last. Absent on one begun when parts were OLD_PART_BYTES long. */
  bytes?: number;
}

export interface UploadRow {
  id: string;
  /** The file's own id (its header's) and which part of the backup it is. */
  backupId: string;
  part: number;
  uploadedBy: string;
  orgIds: string[];
  sizeBytes: number;
  /** Of the first bytes sent to begin it; null for one begun before 2026-12-21. */
  headSha256: string | null;
  uploadId: string | null;
  parts: UploadPart[];
  status: UploadStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string;
  /** What was delivered: counts and fixed words (server/backupOpenJob.ts `BackupResult`). */
  result: unknown;
  /** A fixed code for a failed upload, never a message. */
  error: string | null;
}

/** What the person's browser sees of an upload. */
export interface BackupUploadView {
  id: string;
  backupId: string;
  part: number;
  orgIds: string[];
  sizeBytes: number;
  status: UploadStatus;
  /** The part numbers already uploaded, and how many the file takes, each the answer's `partBytes` long but the last. */
  partsDone: number[];
  partCount: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string;
  result: unknown;
  error: string | null;
}

export interface NewUpload {
  backupId: string;
  part: number;
  uploadedBy: string;
  orgIds: string[];
  sizeBytes: number;
  headSha256: string;
  uploadId: string;
}

export interface BackupStore {
  get(id: string): Promise<UploadRow | null>;
  find(uploadedBy: string, backupId: string, part: number): Promise<UploadRow | null>;
  /** A new row, uploading; null when one for the same uploader, backup and part was made meanwhile. */
  create(row: NewUpload): Promise<UploadRow | null>;
  /** The row begun again from `from`: a new multipart upload, no parts, no result, a new week; null when its status moved meanwhile. */
  restart(id: string, from: UploadStatus, row: Pick<NewUpload, 'orgIds' | 'sizeBytes' | 'headSha256' | 'uploadId'>, now: number): Promise<UploadRow | null>;
  /** Records a part (in place of one of the same number) while the row is uploading; null when it no longer is. */
  addPart(id: string, part: UploadPart): Promise<UploadRow | null>;
  /** Moves a row from one status to another, with a code when it failed; null when it was not in `from`. */
  move(id: string, from: UploadStatus, to: UploadStatus, error?: string): Promise<UploadRow | null>;
  /** The uploader's rows, newest first, at most 20. */
  list(uploadedBy: string): Promise<UploadRow[]>;
  /** The uploader's rows that hold a file in R2 now (uploading, queued or opening, not past their date): each one's id and size. */
  held(uploadedBy: string, now: number): Promise<{ id: string; sizeBytes: number }[]>;
  /**
   * Rows past their date, as they were before, now expired: the uploader's, or with null everyone's
   * (at most EXPIRE_BATCH at a time). A row being opened is left to the job, unless it was taken
   * longer than STALE_OPENING_MS ago: its run died. A row already expired whose file did not go
   * comes again, so its file and the row go at the next pass.
   */
  expire(uploadedBy: string | null, now: number): Promise<UploadRow[]>;
  /** Whether a row in its week waits for the job: queued, or opening since longer than STALE_OPENING_MS ago (its run died). */
  waiting(now: number): Promise<boolean>;
  /** Deletes expired rows, once their files are gone: no record of who uploaded what stays past the week. */
  remove(ids: readonly string[]): Promise<void>;
}

export interface BackupBucket {
  create(key: string): Promise<{ uploadId: string }>;
  part(key: string, uploadId: string, n: number, body: ReadableStream, length: number): Promise<{ etag: string }>;
  complete(key: string, uploadId: string, parts: UploadPart[]): Promise<{ size: number }>;
  abort(key: string, uploadId: string): Promise<void>;
  get(key: string, range?: { offset: number; length: number }): Promise<{ size: number; body: ReadableStream } | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
}

export interface BackupDeps {
  serviceKey: string;
  profileOf(token: string): Promise<string | null>;
  /** `backup_may_upload`: a live member, not suspended, of one of these organizations, where staff turned backups on. */
  mayUpload(profileId: string, orgIds: string[]): Promise<boolean>;
  /** The ids of the server's backup keys, when the Worker knows them; empty when it does not, and then any is taken. */
  keyIds(): readonly string[];
  store: BackupStore;
  bucket: BackupBucket;
  /** Starts the backup job, or has the run under way take this upload when it ends. */
  start(): Promise<'started' | 'running' | 'disabled'>;
  /** The relay's work, for the job's deliveries; without it they answer 503. */
  relay?: RelayWork;
  now(): number;
}

/**
 * Each part sent: the shortest R2 takes (the last may be shorter), since a part is what a dropped
 * connection loses and what the bar moves by, and backups are sent from places where 50 MB takes
 * a quarter of an hour. The largest file is then 820 parts, of the 10,000 R2 takes.
 */
export const PART_BYTES = 5 * 1024 * 1024;
/** How long parts were until 2026-12-21: an upload begun then goes on with them, since R2 needs every part but the last alike. */
export const OLD_PART_BYTES = 50 * 1024 * 1024;
/** The most a file may be: FAT32 takes 4 GB a file, and a part closes at 2 GB (core `BACKUP_PART_BYTES`). */
export const MAX_SIZE = 4 * 1024 ** 3 - 1;
/** The file's first bytes the browser sends to begin: the magic, the length and a header at its largest. */
export const HEAD_BYTES = 12 + BACKUP_HEADER_MAX;
export const KEEP_MS = 7 * 86_400_000;
/**
 * What one person may hold at once in uploads not yet opened (LAN-585): each holds its file for a
 * week, and the job opens the oldest first for everyone, so with no limit one member could grow the
 * bill and make a teammate's real backup wait behind filler. A backup is a few parts at most, and a
 * stick of several kept folders a few files; four files at the largest fit. One ends when the job
 * opens it (its file goes), fails, or passes its week.
 */
export const MAX_HELD_UPLOADS = 10;
export const MAX_HELD_BYTES = 16 * 1024 ** 3;
const HOLDS: readonly UploadStatus[] = ['uploading', 'queued', 'opening'];
/** Rows expired at once for everyone, so one call stays short; the job asks again while there are more. */
export const EXPIRE_BATCH = 200;

export const backupKey = (uploadedBy: string, backupId: string, part: number) => `backups/${uploadedBy}/${backupId}-${part}.lqb`;
const keyOf = (r: UploadRow) => backupKey(r.uploadedBy, r.backupId, r.part);
export const partBytesOf = (r: Pick<UploadRow, 'parts'>) => (r.parts[0] ? r.parts[0].bytes ?? OLD_PART_BYTES : PART_BYTES);
export const partCountOf = (size: number, each = PART_BYTES) => Math.max(1, Math.ceil(size / each));
/** Part n's length: `each`, the last what is left. */
export const partLengthOf = (size: number, n: number, each = PART_BYTES) => (n < partCountOf(size, each) ? each : size - each * (partCountOf(size, each) - 1));

export function viewOf(r: UploadRow): BackupUploadView {
  return {
    id: r.id, backupId: r.backupId, part: r.part, orgIds: r.orgIds, sizeBytes: r.sizeBytes, status: r.status,
    partsDone: [...new Set(r.parts.map((p) => p.partNumber))].sort((a, b) => a - b), partCount: partCountOf(r.sizeBytes, partBytesOf(r)),
    createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt, expiresAt: r.expiresAt, result: r.result, error: r.error
  };
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const bearer = (r: Request) => /^Bearer (.+)$/.exec(r.headers.get('authorization') ?? '')?.[1];
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MINE = new RegExp(`^/api/backups(?:/(${UUID})(?:/(complete)|/parts/(\\d{1,5}))?)?$`);
const FILE = new RegExp(`^/api/backup-files/(${UUID})(/deliver)?$`);
export const EXPIRE_PATH = '/api/backup-files/expire';

export const isBackupPath = (path: string) => path === '/api/backups' || path.startsWith('/api/backups/') || path.startsWith('/api/backup-files/');

export async function handleBackups(request: Request, deps: BackupDeps): Promise<Response> {
  try {
    return await answer(request, deps);
  } catch (e) {
    console.error('backups:', e);
    return json(502, { error: 'Backups are not available just now. Try again.' });
  }
}

async function answer(request: Request, deps: BackupDeps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/backup-files/')) return forTheJob(request, url, deps);
  const m = MINE.exec(url.pathname);
  if (!m) return json(404, { error: 'Not found.' });
  const token = bearer(request);
  const profileId = token ? await deps.profileOf(token) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  const [, id, complete, n] = m;
  const method = request.method;

  if (!id) {
    if (method === 'GET') {
      await expire(profileId, deps);
      const rows = await deps.store.list(profileId);
      await nudge(rows, deps);
      return json(200, { uploads: rows.map(viewOf) });
    }
    if (method === 'POST') return begin(request, profileId, deps);
    return json(405, { error: 'Only GET and POST are supported.' });
  }
  const row = await deps.store.get(id);
  // Someone else's upload answers as one that does not exist.
  if (!row || row.uploadedBy !== profileId) return json(404, { error: 'No such upload.' });
  if (n !== undefined) {
    if (method !== 'PUT') return json(405, { error: 'Only PUT is supported.' });
    return putPart(request, row, Number(n), deps);
  }
  if (complete) {
    if (method !== 'POST') return json(405, { error: 'Only POST is supported.' });
    return finish(row, profileId, deps);
  }
  if (method !== 'GET') return json(405, { error: 'Only GET is supported.' });
  await nudge([row], deps);
  return json(200, { upload: viewOf(row) });
}

/** How long a part may stay opening before the job takes it again (the job's time limit, jobsModel.ts). */
export const STALE_OPENING_MS = 120 * 60_000;

/**
 * The job runs when an upload is complete, and not on a schedule: a part left queued (the job was
 * off, or stopped part way and put it back) or opening by a run that died is taken when the person
 * who uploaded it looks at it, so it never waits for someone else's upload.
 */
async function nudge(rows: readonly UploadRow[], deps: BackupDeps): Promise<void> {
  const now = deps.now();
  const waiting = rows.some((r) => r.status === 'queued' || (r.status === 'opening' && r.startedAt !== null && Date.parse(r.startedAt) < now - STALE_OPENING_MS));
  if (waiting) await startJob(deps);
}

/**
 * Rows past their date expire, their files go (an unfinished upload is aborted, a whole file
 * deleted), and then the rows go. A row whose file could not be deleted stays expired, and the
 * next pass tries again, so no file is left with no row to find it.
 */
async function expire(uploadedBy: string | null, deps: Pick<BackupDeps, 'store' | 'bucket' | 'now'>): Promise<UploadRow[]> {
  const rows = await deps.store.expire(uploadedBy, deps.now());
  const gone: string[] = [];
  for (const r of rows) {
    if (r.status === 'uploading' && r.uploadId) await deps.bucket.abort(keyOf(r), r.uploadId).catch(() => undefined);
    const deleted = await deps.bucket.delete(keyOf(r)).then(() => true, (e: unknown) => {
      console.error(`backups: the file of ${r.id} was not deleted`, e);
      return false;
    });
    if (deleted) gone.push(r.id);
  }
  if (gone.length) await deps.store.remove(gone);
  return rows;
}

/** Everyone's uploads past their date, one batch (the job's route, and the Worker's ten-minute tick): how many expired, and whether more wait. */
export async function expireBackups(deps: Pick<BackupDeps, 'store' | 'bucket' | 'now'>): Promise<{ expired: number; more: boolean }> {
  const rows = await expire(null, deps);
  return { expired: rows.length, more: rows.length >= EXPIRE_BATCH };
}

/**
 * The Worker's ten-minute tick: everyone's uploads past their date expire, and the job starts when
 * an upload in its week waits for it. A run that died leaves its upload opening, and the job runs
 * only when an upload completes or its uploader looks, so without this a backup no one looks at
 * again would stay unopened, its work undelivered, until its week ends. The job takes such an
 * upload again after STALE_OPENING_MS (server/backupOpen.ts). Not the job's own expiry route: the
 * job would start itself.
 */
export async function backupTick(deps: Pick<BackupDeps, 'store' | 'bucket' | 'now' | 'start'>): Promise<{ expired: number; more: boolean; job: 'started' | 'running' | 'disabled' | 'later' | null }> {
  const expired = await expireBackups(deps);
  const job = (await deps.store.waiting(deps.now())) ? await startJob(deps) : null;
  return { ...expired, job };
}

/**
 * Begins an upload, or answers the one under way so the browser sends only the parts still
 * missing. The head is checked before any byte of the file is taken: a backup, of a format this
 * server reads, sealed for a key it holds, naming an organization the person is a live member of
 * with backups turned on. A queued, opening or done upload answers as it is; a failed or expired
 * one, or one under way or done for another file of the same id, begins again: a kept folder packed
 * again after it was updated (a saved file of one id never changes). Another size says it is
 * another file, and so do other first bytes, which name the folder's update: a folder can be
 * updated and keep its size.
 */
async function begin(request: Request, profileId: string, deps: BackupDeps): Promise<Response> {
  const size = Number(request.headers.get('x-backup-size'));
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_SIZE) {
    return json(400, { error: 'Send x-backup-size: the size of the file in bytes, at most 4 GB.', code: 'size' });
  }
  // Read only up to the head's size, with or without Content-Length (LAN-588): a chunked body has none, and arrayBuffer() would hold all of it.
  const bytes = await bytesUpTo(request, HEAD_BYTES);
  if (!bytes) return json(413, { error: 'Send only the first 64 KB of the file.', code: 'too-long' });
  const head = readBackupHead(bytes);
  if ('error' in head) {
    return json(400, head.error === 'newer'
      ? { error: 'A newer app saved this backup. Update the app, then try again.', code: 'newer' }
      : { error: 'This is not a LangQuest backup.', code: 'not-a-backup' });
  }
  if ('need' in head) {
    if (head.need > size) return json(400, { error: 'This is not a LangQuest backup.', code: 'not-a-backup' });
    return json(400, { error: 'Send more of the start of the file.', code: 'needs-more', need: head.need });
  }
  if (head.length + BACKUP_TRAILER_BYTES > size) return json(400, { error: 'This backup was cut short.', code: 'unfinished' });
  const { header } = head;
  const keyIds = deps.keyIds();
  if (keyIds.length > 0 && !keyIds.includes(header.server.kid)) {
    return json(400, { error: 'This server cannot open this backup: it was sealed for a key the server does not hold.', code: 'no-key' });
  }
  if (!(await deps.mayUpload(profileId, header.orgIds))) {
    return json(403, { error: 'Only a member of its organization may upload this backup, and only where backups are turned on.', code: 'not-allowed' });
  }

  const key = backupKey(profileId, header.id, header.part);
  const headSha256 = bytesToHex(await subtleSha256(bytes));
  // A newer update of a folder waits for the one before: answering with that one's upload would show its result as the new one's.
  const otherFile = (r: UploadRow) => r.sizeBytes !== size || (r.headSha256 !== null && r.headSha256 !== headSha256);
  // A new hold, checked before R2 makes it. One that takes the place of its own row counts that row's file as gone.
  const tooMuch = async (instead: string | null) => {
    const held = (await deps.store.held(profileId, deps.now())).filter((h) => h.id !== instead);
    return held.length >= MAX_HELD_UPLOADS || held.reduce((n, h) => n + h.sizeBytes, 0) + size > MAX_HELD_BYTES;
  };
  const refused = () => json(429, {
    error: 'You have too many backup uploads under way. Finish them, or wait for the server to open them, then try again.', code: 'too-many'
  });
  let row = await deps.store.find(profileId, header.id, header.part);
  if (!row) {
    if (await tooMuch(null)) return refused();
    const { uploadId } = await deps.bucket.create(key);
    row = await deps.store.create({ backupId: header.id, part: header.part, uploadedBy: profileId, orgIds: header.orgIds, sizeBytes: size, headSha256, uploadId });
    if (!row) {
      // Another request made the row first (two tabs): this upload goes, and theirs answers.
      await deps.bucket.abort(key, uploadId).catch(() => undefined);
      row = await deps.store.find(profileId, header.id, header.part);
      if (!row) throw new Error('backup_uploads: the row made meanwhile is gone');
    }
  } else if (row.status === 'failed' || row.status === 'expired' || (row.status === 'done' && otherFile(row))
    || (row.status === 'uploading' && (!row.uploadId || otherFile(row) || !sameIds(row.orgIds, header.orgIds)))) {
    if (await tooMuch(row.id)) return refused();
    // Begun again in a new multipart upload, so no part of another file is mixed in.
    if (row.status === 'uploading' && row.uploadId) await deps.bucket.abort(key, row.uploadId).catch(() => undefined);
    const { uploadId } = await deps.bucket.create(key);
    const again = await deps.store.restart(row.id, row.status, { orgIds: header.orgIds, sizeBytes: size, headSha256, uploadId }, deps.now());
    if (!again) await deps.bucket.abort(key, uploadId).catch(() => undefined);
    row = again ?? (await deps.store.get(row.id)) ?? row;
  }
  if ((row.status === 'queued' || row.status === 'opening') && otherFile(row)) {
    return json(409, { error: 'The server is still opening the backup sent before. Try again in a few minutes.', code: 'busy' });
  }
  return json(200, { upload: viewOf(row), partBytes: partBytesOf(row) });
}

/** One part, straight into R2: each exactly as long as the upload's others but the last, as R2 needs. Sending one again replaces it. */
async function putPart(request: Request, row: UploadRow, n: number, deps: BackupDeps): Promise<Response> {
  if (row.status !== 'uploading' || !row.uploadId) return json(409, { error: 'This upload takes no more parts.', upload: viewOf(row) });
  const each = partBytesOf(row);
  const count = partCountOf(row.sizeBytes, each);
  if (!Number.isInteger(n) || n < 1 || n > count) return json(400, { error: `Parts are numbered from 1 to ${count}.`, code: 'part-number' });
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!Number.isSafeInteger(length) || length < 0) return json(411, { error: 'Send the part with its length.' });
  const want = partLengthOf(row.sizeBytes, n, each);
  if (length > each) return json(413, { error: `A part is at most ${each} bytes.`, code: 'part-size', want });
  if (length !== want) return json(400, { error: `Part ${n} must be ${want} bytes.`, code: 'part-size', want });
  const { etag } = await deps.bucket.part(keyOf(row), row.uploadId, n, request.body ?? new ReadableStream(), length);
  const updated = await deps.store.addPart(row.id, { partNumber: n, etag, ...(each === OLD_PART_BYTES ? {} : { bytes: each }) });
  if (!updated) return json(409, { error: 'This upload takes no more parts.' });
  return json(200, { etag, partsDone: viewOf(updated).partsDone });
}

/**
 * The file is whole: R2 joins the parts, the size must be the one announced, and the job is
 * started. Asked again for an upload already queued, it starts the job again (in case it had not
 * started); for one past that it answers as it is.
 */
async function finish(row: UploadRow, profileId: string, deps: BackupDeps): Promise<Response> {
  if (row.status === 'queued') return json(200, { upload: viewOf(row), job: await startJob(deps) });
  if (row.status !== 'uploading' || !row.uploadId) return json(200, { upload: viewOf(row), job: null });
  // Asked again: someone removed while uploading does not hand the file to the job.
  if (!(await deps.mayUpload(profileId, row.orgIds))) {
    return json(403, { error: 'Only a member of its organization may upload this backup, and only where backups are turned on.', code: 'not-allowed' });
  }
  const count = partCountOf(row.sizeBytes, partBytesOf(row));
  const parts = new Map(row.parts.filter((p) => p.partNumber >= 1 && p.partNumber <= count).map((p) => [p.partNumber, p]));
  const missing = Array.from({ length: count }, (_, i) => i + 1).filter((k) => !parts.has(k));
  if (missing.length) return json(409, { error: 'Some parts are not uploaded yet.', code: 'missing-parts', missing });
  const { size } = await deps.bucket.complete(keyOf(row), row.uploadId, [...parts.values()].sort((a, b) => a.partNumber - b.partNumber).map(({ partNumber, etag }) => ({ partNumber, etag })));
  if (size !== row.sizeBytes) {
    await deps.bucket.delete(keyOf(row)).catch(() => undefined);
    const failed = await deps.store.move(row.id, 'uploading', 'failed', 'wrong-size');
    return json(400, { error: 'The file that arrived is not the size announced. Upload it again.', code: 'wrong-size', upload: viewOf(failed ?? row) });
  }
  const queued = await deps.store.move(row.id, 'uploading', 'queued');
  if (!queued) return json(409, { error: 'This upload changed meanwhile. Look at it again.' });
  return json(202, { upload: viewOf(queued), job: await startJob(deps) });
}

/** The job's start; a refusal leaves the upload queued, and asking to complete it again starts the job again. */
async function startJob(deps: Pick<BackupDeps, 'start'>): Promise<'started' | 'running' | 'disabled' | 'later'> {
  try {
    return await deps.start();
  } catch (e) {
    console.error('backups: the job did not start', e);
    return 'later';
  }
}

/** The routes only the backup job uses, with the service key. A file is read, and delivered from, only while it is being opened. */
async function forTheJob(request: Request, url: URL, deps: BackupDeps): Promise<Response> {
  const method = request.method;
  if (!(await fromService(request, deps.serviceKey))) return json(403, { error: 'Only the backup job may do this.' });
  if (url.pathname === EXPIRE_PATH) {
    if (method !== 'POST') return json(405, { error: 'Only POST is supported.' });
    return json(200, await expireBackups(deps));
  }
  const m = FILE.exec(url.pathname);
  if (!m) return json(404, { error: 'Not found.' });
  const row = await deps.store.get(m[1]!);
  if (!row) return json(404, { error: 'No such upload.' });

  if (m[2]) {
    if (method !== 'POST') return json(405, { error: 'Only POST is supported.' });
    if (row.status !== 'opening') return json(409, { error: 'That backup is not being opened.' });
    if (!deps.relay) return json(503, { error: 'Nearby sync is not set up here yet.' });
    const text = await textUpTo(request, RELAY_MAX_BODY).catch(() => '');
    if (text === null) return json(413, { error: 'Send fewer batches at a time.' });
    let body: unknown;
    try { body = JSON.parse(text); } catch { body = null; }
    // As if the uploader's own phone carried it: their language rule, their name on each refusal.
    return relayAs(row.uploadedBy, body, deps.relay);
  }
  if (method === 'DELETE') {
    if (row.status === 'uploading' || row.status === 'queued') return json(409, { error: 'That backup has not been opened.' });
    await deps.bucket.delete(keyOf(row));
    return new Response(null, { status: 204 });
  }
  if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'Only GET and DELETE are supported.' });
  if (row.status !== 'opening') return json(409, { error: 'That backup is not being opened.' });
  const head = await deps.bucket.head(keyOf(row));
  if (!head) return json(404, { error: 'This backup has been removed.' });
  const range = resolveRange(request.headers.get('range'), head.size);
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } });
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'content-length': String(range ? range.length : head.size),
    ...(range ? { 'content-range': `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}` } : {})
  };
  if (method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers });
  const object = await deps.bucket.get(keyOf(row), range ?? undefined);
  return object ? new Response(object.body, { status: range ? 206 : 200, headers }) : json(404, { error: 'This backup has been removed.' });
}

/** The R2 binding as the backup door uses it. A part is streamed: R2 needs its length up front. */
export function r2BackupBucket(r2: R2Bucket): BackupBucket {
  return {
    async create(key) { return { uploadId: (await r2.createMultipartUpload(key, { httpMetadata: { contentType: 'application/octet-stream' } })).uploadId }; },
    async part(key, uploadId, n, body, length) {
      return { etag: (await r2.resumeMultipartUpload(key, uploadId).uploadPart(n, body.pipeThrough(new FixedLengthStream(length)))).etag };
    },
    async complete(key, uploadId, parts) { return { size: (await r2.resumeMultipartUpload(key, uploadId).complete(parts)).size }; },
    async abort(key, uploadId) { await r2.resumeMultipartUpload(key, uploadId).abort(); },
    async get(key, range) {
      const o = await r2.get(key, range ? { range } : {});
      return o ? { size: o.size, body: o.body } : null;
    },
    async head(key) { const o = await r2.head(key); return o ? { size: o.size } : null; },
    async delete(key) { await r2.delete(key); }
  };
}

interface DbRow {
  id: string; backup_id: string; part: number; uploaded_by: string; org_ids: string[]; size_bytes: number | string; head_sha256: string | null; upload_id: string | null;
  parts: UploadPart[] | null; status: UploadStatus; created_at: string; started_at: string | null; finished_at: string | null; expires_at: string;
  result: unknown; error: string | null;
}

const toRow = (r: DbRow): UploadRow => ({
  id: r.id, backupId: r.backup_id, part: r.part, uploadedBy: r.uploaded_by, orgIds: r.org_ids, sizeBytes: Number(r.size_bytes), headSha256: r.head_sha256, uploadId: r.upload_id,
  parts: Array.isArray(r.parts) ? r.parts : [], status: r.status, createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at,
  expiresAt: r.expires_at, result: r.result ?? null, error: r.error
});

const iso = (ms: number) => new Date(ms).toISOString();

/** The `backup_uploads` table, read and written with the service role (migration 20261218100000_backups.sql). */
export function supabaseBackupStore(service: SupabaseClient): BackupStore {
  const fail = (what: string, e: { message: string }) => new Error(`${what}: ${e.message}`);
  const table = () => service.from('backup_uploads');
  const one = (data: unknown) => ((data as DbRow[] | null) ?? []).map(toRow)[0] ?? null;
  const store: BackupStore = {
    async get(id) {
      const { data, error } = await table().select().eq('id', id).maybeSingle();
      if (error) throw fail('backup_uploads get', error);
      return data ? toRow(data as DbRow) : null;
    },
    async find(uploadedBy, backupId, part) {
      const { data, error } = await table().select().eq('uploaded_by', uploadedBy).eq('backup_id', backupId).eq('part', part).maybeSingle();
      if (error) throw fail('backup_uploads find', error);
      return data ? toRow(data as DbRow) : null;
    },
    async create(r) {
      const { data, error } = await table().insert({
        backup_id: r.backupId, part: r.part, uploaded_by: r.uploadedBy, org_ids: r.orgIds, size_bytes: r.sizeBytes, head_sha256: r.headSha256, upload_id: r.uploadId
      }).select();
      if (error?.code === '23505') return null;
      if (error) throw fail('backup_uploads insert', error);
      return one(data);
    },
    async restart(id, from, r, now) {
      // Dated now, so it lists as the newest: to the person it is a new upload.
      const { data, error } = await table().update({
        status: 'uploading', org_ids: r.orgIds, size_bytes: r.sizeBytes, head_sha256: r.headSha256, upload_id: r.uploadId, parts: [], result: null, error: null,
        created_at: iso(now), started_at: null, finished_at: null, expires_at: iso(now + KEEP_MS)
      }).eq('id', id).eq('status', from).select();
      if (error) throw fail('backup_uploads restart', error);
      return one(data);
    },
    async addPart(id, part) {
      // In the database, whose lock on the row keeps parts that arrive together (migration 20261221200000_backup_files_and_parts.sql).
      const { data, error } = await service.rpc('backup_add_part', { p_id: id, p_part: part });
      if (error) throw fail('backup_add_part', error);
      return one(data);
    },
    async move(id, from, to, error) {
      const ended = to === 'failed' || to === 'done' ? { finished_at: new Date().toISOString() } : {};
      const { data, error: e } = await table().update({ status: to, ...ended, ...(error !== undefined ? { error } : {}) }).eq('id', id).eq('status', from).select();
      if (e) throw fail('backup_uploads move', e);
      return one(data);
    },
    async list(uploadedBy) {
      const { data, error } = await table().select().eq('uploaded_by', uploadedBy).order('created_at', { ascending: false }).limit(20);
      if (error) throw fail('backup_uploads list', error);
      return (data as DbRow[]).map(toRow);
    },
    async held(uploadedBy, now) {
      const { data, error } = await table().select('id, size_bytes').eq('uploaded_by', uploadedBy).in('status', [...HOLDS]).gt('expires_at', iso(now));
      if (error) throw fail('backup_uploads held', error);
      return (data as Pick<DbRow, 'id' | 'size_bytes'>[]).map((r) => ({ id: r.id, sizeBytes: Number(r.size_bytes) }));
    },
    async expire(uploadedBy, now) {
      // Already expired ones too: their file did not go at an earlier pass, or they expired before rows were deleted.
      // One opening is the job's while its run may still go; after the job's time limit its run died.
      const notOpening = `status.neq.opening,started_at.lt."${iso(now - STALE_OPENING_MS)}"`;
      let q = table().select().or(notOpening).lt('expires_at', iso(now));
      if (uploadedBy !== null) q = q.eq('uploaded_by', uploadedBy);
      const { data, error } = await q.order('expires_at', { ascending: true }).limit(EXPIRE_BATCH);
      if (error) throw fail('backup_uploads expiring', error);
      const due = (data as DbRow[]).map(toRow);
      const fresh = due.filter((r) => r.status !== 'expired');
      if (fresh.length === 0) return due;
      const done = await table().update({ status: 'expired' }).in('id', fresh.map((r) => r.id)).neq('status', 'expired').or(notOpening)
        .lt('expires_at', iso(now)).select('id');
      if (done.error) throw fail('backup_uploads expire', done.error);
      const ids = new Set((done.data as { id: string }[]).map((r) => r.id));
      return due.filter((r) => r.status === 'expired' || ids.has(r.id));
    },
    async remove(ids) {
      const { error } = await table().delete().in('id', [...ids]).eq('status', 'expired');
      if (error) throw fail('backup_uploads delete', error);
    },
    async waiting(now) {
      const inWeek = () => table().select('id').gt('expires_at', iso(now)).limit(1);
      const queued = await inWeek().eq('status', 'queued');
      if (queued.error) throw fail('backup_uploads waiting', queued.error);
      if ((queued.data ?? []).length > 0) return true;
      const stale = await inWeek().eq('status', 'opening').lt('started_at', iso(now - STALE_OPENING_MS));
      if (stale.error) throw fail('backup_uploads waiting', stale.error);
      return (stale.data ?? []).length > 0;
    }
  };
  return store;
}

/** The key ids of `BACKUP_SERVER_KEYS` (`kid:secret,...`), never the secrets. */
export const backupKeyIds = (text: string | undefined): string[] =>
  (text ?? '').split(',').map((e) => e.trim()).filter((e) => e !== '').map((e) => e.slice(0, Math.max(0, e.indexOf(':')))).filter((k) => k !== '');

/** Starts the backup job, or has the run under way take what waits when it ends. */
export const backupJobStart = (env: Env): BackupDeps['start'] => () => env.JOBS.get(env.JOBS.idFromName('backup-open')).run({ again: true });

/** The backup door with the service role: a member uploads, the job container opens it (index.ts). */
export function backupDeps(env: Env, profileOf: BackupDeps['profileOf'], relay?: RelayWork): BackupDeps {
  const keyIds = backupKeyIds(env.BACKUP_SERVER_KEYS);
  return {
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
    profileOf,
    mayUpload: async (profileId, orgIds) => {
      const { data, error } = await serviceClient(env).rpc('backup_may_upload', { p_profile: profileId, p_org_ids: orgIds });
      if (error) throw new Error(`backup_may_upload: ${error.message}`);
      return data === true;
    },
    keyIds: () => keyIds,
    store: supabaseBackupStore(serviceClient(env)),
    bucket: r2BackupBucket(env.BLOBS),
    start: backupJobStart(env),
    ...(relay ? { relay } : {}),
    now: () => Date.now()
  };
}
