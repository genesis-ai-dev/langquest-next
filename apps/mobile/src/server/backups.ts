import { OfflineError } from '@langquest-next/sync';
import { Platform } from 'react-native';
import { accessToken } from './accessToken';
import { answerWithin, limitedFetch, transferLimitMs } from './sessionSafeFetch';
import { hasSavedSignIn, supabase } from './supabase';

/**
 * Uploading a backup to the server, from the web app or from a phone (docs/backups.md): the Worker's
 * `/api/backups` routes (apps/web/worker/backups.ts). The file goes in parts straight to storage,
 * so a connection that drops loses one part at most; the server's job opens it, delivers what
 * the uploader may deliver, and deletes it.
 */

/** The Worker's address, as blobTransport.ts reads it. */
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

/** The most of a file's start the Worker reads to check its header (`POST /api/backups`). */
export const BACKUP_HEAD_BYTES = 65_548;

export type BackupUploadStatus = 'uploading' | 'queued' | 'opening' | 'done' | 'failed' | 'expired';

export interface BackupUploadResult {
  byAuthor: { orgId: string; streamId: string; actorId: string; delivered: number; already: number; refused: Record<string, number>; waiting: number }[];
  files: { stored: number; already: number; waiting: number; damaged: number };
  damaged: number;
}

export interface BackupUpload {
  id: string;
  backupId: string;
  part: number;
  orgIds: string[];
  sizeBytes: number;
  status: BackupUploadStatus;
  partsDone: number[];
  partCount: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string;
  result: BackupUploadResult | null;
  error: string | null;
}

/** A refusal the Worker named (`code`), or its status when it named none. */
export class BackupCallError extends Error {
  override name = 'BackupCallError';
  // i18n-ignore: the error's message, for logs and diagnostics; the screen says the code in words
  constructor(readonly status: number, readonly code?: string) { super(`The backup call failed (${status}${code ? ` ${code}` : ''}).`); }
}

async function call(path: string, init: RequestInit, limitMs?: number): Promise<unknown> {
  if (apiUrl === null) throw new Error('No Worker is set up for this build (EXPO_PUBLIC_API_URL).');
  const token = await accessToken(supabase, () => hasSavedSignIn(supabase));
  let res: Response;
  try {
    const go = limitMs ? answerWithin((i, n) => fetch(i, n), limitMs) : limitedFetch;
    res = await go(`${apiUrl}${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  } catch (e) {
    // i18n-ignore: the error's message, for diagnostics
    throw new OfflineError(e instanceof Error ? e.message : 'The Worker could not be reached.');
  }
  const body = await res.json().catch(() => null) as { code?: string } | null;
  if (!res.ok) throw new BackupCallError(res.status, body?.code);
  return body;
}

/**
 * Starts an upload, or finds the one already begun for this file: the Worker checks the header
 * and that the uploader may upload for its organizations before taking any bytes. `head`: the
 * file's first BACKUP_HEAD_BYTES, or all of a shorter one.
 */
export async function beginBackupUpload(size: number, head: BodyInit): Promise<{ upload: BackupUpload; partBytes: number }> {
  return await call('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'x-backup-size': String(size) },
    body: head
  }) as { upload: BackupUpload; partBytes: number };
}

/** Sends one part of the file, `size` bytes of it; given time for its size on a slow link. */
export async function putBackupPart(id: string, n: number, body: BodyInit, size: number): Promise<number[]> {
  const answer = await call(`/api/backups/${encodeURIComponent(id)}/parts/${n}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body
  }, transferLimitMs(size)) as { partsDone: number[] };
  return answer.partsDone;
}

/** Hands the whole file to the server's job. */
export async function completeBackupUpload(id: string): Promise<BackupUpload> {
  return (await call(`/api/backups/${encodeURIComponent(id)}/complete`, { method: 'POST' }) as { upload: BackupUpload }).upload;
}

/** The person's uploads, newest first, at most 20. */
export async function listBackupUploads(): Promise<BackupUpload[]> {
  return (await call('/api/backups', { method: 'GET' }) as { uploads: BackupUpload[] }).uploads;
}
