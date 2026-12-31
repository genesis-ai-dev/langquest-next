import { BACKUP_HEAD_BYTES, beginBackupUpload, completeBackupUpload, putBackupPart, type BackupUpload } from '../server/backups';

/** One file to upload, read a slice at a time: a browser's File, or one a phone's picker granted. */
export interface UploadSource { name: string; size: number; slice(from: number, to: number): BodyInit | Promise<BodyInit> }

export interface UploadProgress { name: string; done: number; total: number }

/**
 * Uploads backups to the server (docs/backups.md), from the web app and from a phone. Every file
 * goes up whole first, part by part, and only then is each handed to the server's job, one right
 * after another, since the job opens every part of one backup together. The same files again go
 * on where an upload stopped: the Worker says which parts it already has. `progress` is told after
 * each part, and may throw to stop between two. Answers the uploads' ids.
 */
export async function uploadBackups(files: readonly UploadSource[], progress: (p: UploadProgress) => void): Promise<string[]> {
  const begun: BackupUpload[] = [];
  for (const file of files) {
    const { size, name } = file;
    const { upload, partBytes } = await beginBackupUpload(size, await file.slice(0, Math.min(size, BACKUP_HEAD_BYTES)));
    if (upload.status === 'uploading') {
      const have = new Set(upload.partsDone);
      const lengthOf = (n: number) => Math.min(partBytes, size - (n - 1) * partBytes);
      let done = upload.partsDone.reduce((sum, n) => sum + lengthOf(n), 0);
      progress({ name, done, total: size });
      for (let n = 1; n <= upload.partCount; n++) {
        if (have.has(n)) continue;
        const from = (n - 1) * partBytes;
        await putBackupPart(upload.id, n, await file.slice(from, from + lengthOf(n)), lengthOf(n));
        done += lengthOf(n);
        progress({ name, done, total: size });
      }
    }
    begun.push(upload);
  }
  for (const u of begun) if (u.status === 'uploading' || u.status === 'queued') await completeBackupUpload(u.id);
  return begun.map((u) => u.id);
}
