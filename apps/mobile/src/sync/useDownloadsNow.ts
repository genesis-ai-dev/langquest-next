// What comes down to this device now, for Sync and offline and the sync icon (syncScreenModel.ts `downloadsNow`).
import { referenceComingCount } from '../sources/referenceCounts';
import { studyComingCount } from '../study/studyFiles';
import { downloadsNow } from './syncScreenModel';
import { useReferenceRevision } from './useOfflineSummary';
import type { SyncStatus } from './syncStatusStore';

/**
 * The recordings, study files and reference audio coming down now. It redraws as study files
 * and chapters of reference audio arrive (at most twice a second, `useReferenceRevision`);
 * `status` is the caller's `useSyncStatus()`, which redraws it for the recordings.
 */
export function useDownloadsNow(status: Pick<SyncStatus, 'pendingDown' | 'downloading'>, online: boolean): { recordings: number; files: number; moving: boolean } {
  useReferenceRevision();
  return downloadsNow({
    pendingDown: status.pendingDown,
    recordingsMoving: online && status.downloading.size > 0,
    study: studyComingCount(),
    reference: online ? referenceComingCount() : 0
  });
}
