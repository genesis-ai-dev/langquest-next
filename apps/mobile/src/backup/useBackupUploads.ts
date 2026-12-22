import { OfflineError } from '@langquest-next/sync';
import { useCallback, useEffect, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { BackupCallError, listBackupUploads, type BackupUpload } from '../server/backups';
import { packBackupFolders } from './backupFolderPack';
import { stillOpening, uploadErrorLine } from './backupUploadModel';
import { uploadBackups, type UploadProgress } from './uploadBackups';
import { t } from '../i18n';

/** How often the list is read again while the server is opening a backup. */
const READ_EVERY_MS = 15_000;

/**
 * The web app's Upload a backup (docs/backups.md): the person's uploads, read again while the
 * server opens one, and an upload of the files picked (uploadBackups.ts). A folder a phone kept
 * a backup in goes up packed into one file (backupFolderPack.ts).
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

  return { uploads, progress, problem, upload, uploadFolder };
}
