import { OfflineError } from '@langquest-next/sync';
import { useCallback, useEffect, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { BackupCallError, beginBackupUpload, completeBackupUpload, listBackupUploads, putBackupPart, type BackupUpload } from '../server/backups';
import { packBackupFolders } from './backupFolderPack';
import { stillOpening, uploadErrorLine } from './backupUploadModel';
import { t } from '../i18n';

/** How often the list is read again while the server is opening a backup. */
const READ_EVERY_MS = 15_000;

export interface UploadProgress { name: string; done: number; total: number }

/**
 * The web app's Upload a backup (docs/backups.md): the person's uploads, read again while the
 * server opens one, and an upload of the files picked. Every file goes up whole first, part by
 * part, and only then is each handed to the server's job, one right after another, since the job
 * opens every part of one backup together. Choosing the same files again goes on where an
 * upload stopped: the Worker says which parts it already has. A folder a phone kept a backup in
 * goes up packed into one file (backupFolderPack.ts).
 */
export function useBackupUploads(on: boolean) {
  const [uploads, setUploads] = useState<BackupUpload[] | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  const read = useCallback(async () => {
    try {
      setUploads(await listBackupUploads());
    } catch (e) {
      if (!(e instanceof OfflineError)) reportError('backup uploads: list', e);
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    void read();
  }, [on, read]);

  useEffect(() => {
    if (!on || !uploads || !stillOpening(uploads)) return;
    const timer = setInterval(() => { void read(); }, READ_EVERY_MS);
    return () => clearInterval(timer);
  }, [on, uploads, read]);

  const upload = useCallback(async (files: File[]) => {
    if (busy.current || !files.length) return;
    busy.current = true;
    setProblem(null);
    const begun: BackupUpload[] = [];
    try {
      for (const file of files) {
        const { upload: u, partBytes } = await beginBackupUpload(file);
        if (u.status === 'uploading') {
          const have = new Set(u.partsDone);
          let done = u.partsDone.reduce((n, p) => n + Math.min(partBytes, file.size - (p - 1) * partBytes), 0);
          setProgress({ name: file.name, done, total: file.size });
          for (let n = 1; n <= u.partCount; n++) {
            if (have.has(n)) continue;
            const body = file.slice((n - 1) * partBytes, Math.min(file.size, n * partBytes));
            await putBackupPart(u.id, n, body);
            done += body.size;
            setProgress({ name: file.name, done, total: file.size });
          }
        }
        begun.push(u);
      }
      for (const u of begun) if (u.status === 'uploading' || u.status === 'queued') await completeBackupUpload(u.id);
    } catch (e) {
      if (e instanceof OfflineError) setProblem(t('backup.upload.offline'));
      else if (e instanceof BackupCallError) setProblem(uploadErrorLine(e.code));
      else { reportError('backup uploads: upload', e); setProblem(uploadErrorLine(undefined)); }
    } finally {
      busy.current = false;
      setProgress(null);
      await read();
    }
  }, [read]);

  /** A folder the person chose: each backup kept in it, packed into one file, goes up as a file does. */
  const uploadFolder = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const packs = packBackupFolders(files);
    if (!packs.length) { setProblem(t('backup.outcome.not-a-backup')); return; }
    await upload(packs);
  }, [upload]);

  return { uploads, progress, problem, upload, uploadFolder };
}
