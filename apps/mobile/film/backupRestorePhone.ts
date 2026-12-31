// The filming build's stand-in for src/backup/backupRestorePhone.native.ts (film/README.md): the backup is a real one, made
// by the film's script, and it is opened with the password and restored into the browser's own log by the code a phone uses.
import { partsOf, type BackupCrypto } from '@langquest-next/core/backup';
import { emptyRestoreReport, openBackupFile, readBackupHeader, restoreBackupPart, type BackupReadable } from '@langquest-next/sync/backup';
import { backupSummaryOf } from '@langquest-next/core/backup';
import type { File } from 'expo-file-system';
import { backupCryptoOf, type BackupAes } from '../src/backup/backupCryptoModel';
import type { BackupOutcome, BackupRestored } from '../src/backup/backupModel';
import type { LeftOut, OpenedBackups, OpenedParts, PickedBackup, RestoreAsk } from '../src/backup/backupRestorePhone.native';
import { getStore } from '../src/storage/store';
import { hashOf } from '../src/storage/storedFile';
import { getBlobStore } from '../src/sync/blobs';
import type { PickedFile } from './phoneStorage';

export type { LeftOut, OpenedBackups, OpenedParts, PickedBackup, RestoreAsk };

type Bytes = Uint8Array<ArrayBuffer>;
const own = (b: Uint8Array) => new Uint8Array(b) as Bytes;
const aesKey = (key: Uint8Array) => crypto.subtle.importKey('raw', own(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
const aes: BackupAes = {
  seal: async (key, nonce, plain, aad) => new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: own(nonce), additionalData: own(aad) }, await aesKey(key), own(plain))),
  open: async (key, nonce, sealed, aad) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: own(nonce), additionalData: own(aad) }, await aesKey(key), own(sealed))
    .then((b) => new Uint8Array(b), () => null)
};
const cryptoOf = (heard?: (done: number) => void): BackupCrypto => backupCryptoOf((n) => crypto.getRandomValues(new Uint8Array(n)), aes, async (done) => {
  heard?.(done);
  await new Promise((r) => setTimeout(r, 0));
});

const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readable = (f: File): BackupReadable => {
  const { bytes } = f as unknown as PickedFile;
  return { size: bytes.length, read: async (at, length) => bytes.slice(at, at + length) };
};

export async function lookAtPicked(picked: Parameters<typeof import('../src/backup/backupRestorePhone.native').lookAtPicked>[0]): Promise<{ backups: PickedBackup[]; left: LeftOut | null } | { outcome: Exclude<BackupOutcome, 'ok'> }> {
  const backups: PickedBackup[] = [];
  for (const f of picked.files ?? []) {
    const got = await readBackupHeader(readable(f));
    if ('error' in got) return { outcome: got.error };
    backups.push({ id: got.header.id, files: [f] });
  }
  return backups.length ? { backups, left: null } : { outcome: 'not-a-backup' };
}

export async function openPicked(picked: readonly PickedBackup[], password: string, heard?: (done: number) => void): Promise<OpenedBackups> {
  // The film's backup is sealed with a light password cost, so its bar fills by itself, about as fast as on a phone.
  for (let i = 1; i <= 10; i++) { await rest(120); heard?.(i / 10); }
  const backups: OpenedParts[] = [];
  const shut: PickedBackup[] = [];
  let why: Exclude<BackupOutcome, 'ok'> | null = null;
  for (const b of picked) {
    const got = await openBackupFile(readable(b.files![0]!), cryptoOf(), { password });
    if ('error' in got) { shut.push(b); why ??= got.error; continue; }
    const { index } = got;
    const { recordings, changes, people, bytes } = backupSummaryOf([index]);
    backups.push({ id: b.id, parts: [got], look: { recordings, changes, people, bytes, savedBy: index.savedBy, savedAt: index.savedAt, ...partsOf([index]), orgIds: [...index.orgIds] } });
  }
  return { backups, shut, why };
}

export async function restoreBackups(opened: readonly OpenedParts[], ask: RestoreAsk): Promise<BackupRestored> {
  const blobs = await getBlobStore();
  const report = emptyRestoreReport();
  const files = {
    has: async (hash: string) => blobs.has(hash),
    begin: async (entry: { hash: string; format: string }) => {
      const chunks: Uint8Array[] = [];
      return {
        write: async (b: Uint8Array) => { chunks.push(b.slice()); },
        commit: async () => {
          const whole = new Uint8Array(await new Blob(chunks as Bytes[]).arrayBuffer());
          if ((await hashOf(whole)) !== entry.hash) return false;
          await blobs.putVerified({ hash: entry.hash, format: entry.format as 'm4a' }, whole);
          return true;
        },
        discard: async () => undefined
      };
    }
  };
  for (const part of opened.flatMap((o) => o.parts)) {
    const done = await restoreBackupPart(part, { store: await getStore(), me: ask.actorId, files, refold: ask.refold, ...(ask.progress ? { progress: ask.progress } : {}) }, report);
    if ('refusal' in done) return { outcome: done.refusal };
  }
  await rest(600);
  return { outcome: 'ok', report, notHere: 0 };
}

export async function filesToSend(picked: readonly PickedBackup[]): Promise<BackupReadable[]> {
  return picked.flatMap((b) => (b.files ?? []).map(readable));
}
