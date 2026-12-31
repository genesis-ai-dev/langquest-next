import { OfflineError } from '@langquest-next/sync';
import { t } from '../i18n';
import { reportError } from '../diagnostics/report';
import { BackupCallError, listBackupUploads } from '../server/backups';
import { BackupStopped, outcomeLine } from './backupModel';
import { filesToSend, type PickedBackup } from './backupRestorePhone.native';
import { resultLines, stillOpening, uploadErrorLine } from './backupUploadModel';
import { uploadBackups } from './uploadBackups';

/**
 * Sending a picked backup to the server from a phone (docs/backups.md): what the web app's Upload a
 * backup does, for a backup this phone cannot open, since its password is forgotten or
 * someone else saved it. The server opens it with its own key and delivers what the
 * sender may deliver. Phones only (RestoreSheet.tsx).
 */

/** How long the sheet waits for the server to open what was sent; its job starts within a minute. */
const WAIT_MS = 90_000;
const LOOK_EVERY_MS = 5_000;

export type BackupSent = { sent: string[] } | { problem: string } | { stopped: true };

/** Sends these backups, going on where an earlier try stopped, then waits a while for what the server did with them. */
export async function sendBackups(
  picked: readonly PickedBackup[], o: { progress: (done: number, total: number) => void; sent: () => void; stopped: () => boolean }
): Promise<BackupSent> {
  try {
    const files = await filesToSend(picked).catch(() => null);
    if (!files) return { problem: outcomeLine('gone') };
    const total = files.reduce((n, f) => n + f.size, 0);
    const before = new Map<string, number>();
    let sum = 0;
    files.forEach((f, i) => { before.set(String(i), sum); sum += f.size; });
    const ids = await uploadBackups(files.map((f, i) => ({ name: String(i), size: f.size, slice: (from, to) => f.read(from, to - from) as Promise<Uint8Array<ArrayBuffer>> })), (p) => {
      if (o.stopped()) throw new BackupStopped();
      o.progress(before.get(p.name)! + p.done, total);
    });
    o.sent();
    return { sent: await linesOf(new Set(ids), o.stopped) };
  } catch (e) {
    if (e instanceof BackupStopped) return { stopped: true };
    if (e instanceof OfflineError) return { problem: t('backup.send.offline') };
    if (e instanceof BackupCallError) return { problem: uploadErrorLine(e.code) };
    reportError('backup: send', e);
    return { problem: outcomeLine('gone') };
  }
}

/** What the server did with the uploads, in words; that it will, when it has not within the wait. It has the files by now, so nothing here is a failure to send. */
async function linesOf(ids: ReadonlySet<string>, stopped: () => boolean): Promise<string[]> {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until && !stopped()) {
    const mine = (await listBackupUploads().catch(() => [])).filter((u) => ids.has(u.id));
    if (mine.length === ids.size && !stillOpening(mine)) {
      return [...new Set(mine.flatMap((u) => (u.status === 'failed' ? [uploadErrorLine(u.error ?? undefined)] : u.result ? resultLines(u.result) : [t('backup.upload.done')])))];
    }
    await new Promise((r) => setTimeout(r, LOOK_EVERY_MS));
  }
  return [t('backup.send.later')];
}
