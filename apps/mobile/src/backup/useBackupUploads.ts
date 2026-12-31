import { OfflineError } from '@langquest-next/sync';
import { useCallback, useEffect, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { BackupCallError, listBackupUploads, type BackupUpload } from '../server/backups';
import { packBackupFolders } from './backupFolderPack';
import { readAgainMs, stillOpening, uploadErrorLine } from './backupUploadModel';
import { uploadBackups, type UploadProgress } from './uploadBackups';
import { t } from '../i18n';

/**
 * The web app's Upload a backup (docs/backups.md): the person's uploads, read again while the
 * server opens one, and an upload of the files picked (uploadBackups.ts). A folder a phone kept
 * a backup in goes up packed into one file (backupFolderPack.ts).
 */
export function useBackupUploads(on: boolean) {
  const [uploads, setUploads] = useState<BackupUpload[] | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Since when this page has waited for the server to open one; null when it waits for none. */
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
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

  const opening = on && !!uploads && stillOpening(uploads);
  useEffect(() => {
    if (!opening) return;
    const from = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    setWaitingSince(from);
    // The next reading waits for the last, answered or not: a slow or dropped connection piles none up and stops none.
    const again = () => {
      if (!left) timer = setTimeout(() => { void read().finally(again); }, readAgainMs(Date.now() - from));
    };
    again();
    return () => { left = true; clearTimeout(timer); setWaitingSince(null); };
  }, [opening, read]);

  const upload = useCallback(async (files: File[]) => {
    if (busy.current || !files.length) return;
    busy.current = true;
    setProblem(null);
    try {
      await uploadBackups(files.map((f) => ({ name: f.name, size: f.size, slice: (from, to) => f.slice(from, to) })), setProgress);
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

  return { uploads, progress, problem, waitingSince, upload, uploadFolder };
}
