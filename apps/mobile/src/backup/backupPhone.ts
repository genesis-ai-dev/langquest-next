// i18n-ignore-file: no words shown to people.
import type { Directory, File } from 'expo-file-system';
import type { BackupLook, BackupRecords, BackupRestored, BackupSaved, BackupWaiting, PreparedSeal, SaveAsk } from './backupModel';

/**
 * Backups on a phone (backupPhone.native.ts, Android and iPhones). The web saves and restores
 * none, since a browser forgets everything on sign-out (decision 11): it uploads one instead
 * (BackupFold.web.tsx). A plain stub, so the web bundle carries none of the backup entries.
 */
export const BACKUPS_BUILT = false;

export interface KeptFolder { uri: string; on: boolean }
export interface OpenedParts { parts: unknown[]; look: BackupLook }

export async function backupSigner(_orgId: string, _actorId: string): Promise<null> { return null; }
export async function pickFolder(_startAt?: string): Promise<Directory | null> { return null; }
export async function pickBackupFiles(): Promise<File[]> { return []; }
export async function backupOrgsHere(_actorId: string, _heard: readonly string[] | null): Promise<string[]> { return []; }
export async function readRecords(_actorId: string): Promise<BackupRecords> { return { saved: null, folder: null }; }
export async function unsentHere(_ask: Pick<SaveAsk, 'orgIds' | 'moreFiles'>): Promise<BackupWaiting | null> { return null; }
export function startSeal(_ask: Pick<SaveAsk, 'actorId' | 'orgIds' | 'password' | 'now'>, _heard?: (done: number) => void): Promise<PreparedSeal> { return Promise.resolve({ kdfMs: 0 }); }
export async function saveBackup(_ask: SaveAsk, _dir: Directory, _sealed?: Promise<PreparedSeal>): Promise<BackupSaved> { return { outcome: 'no-key' }; }
export async function keptFolder(_actorId: string): Promise<KeptFolder | null> { return null; }
export async function keepFolder(_ask: SaveAsk, _dir: Directory, _sealed?: Promise<PreparedSeal>): Promise<BackupSaved> { return { outcome: 'no-key' }; }
export async function stopFolder(_actorId: string): Promise<void> {}
export async function rewrapFolder(_actorId: string, _password: string): Promise<boolean> { return false; }
export async function updateFolder(_ask: Omit<SaveAsk, 'plainNames'>, _picked?: Directory): Promise<BackupSaved> { return { outcome: 'nothing' }; }
export async function openPicked(_picked: { files?: File[]; folder?: Directory }, _password: string, _heard?: (done: number) => void): Promise<OpenedParts | { outcome: 'not-a-backup' }> {
  return { outcome: 'not-a-backup' };
}
export async function restoreParts(_opened: OpenedParts, _actorId: string, _refold: (orgId: string, streamId: string) => Promise<void>,
  _progress?: (done: number, total: number) => void): Promise<BackupRestored> {
  return { outcome: 'failed' };
}
