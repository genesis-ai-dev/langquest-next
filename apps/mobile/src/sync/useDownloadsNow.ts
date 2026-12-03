// What comes down to this device now, for Sync and offline and the sync icon (syncStanding.ts `downloadsNow`).
import { useSyncExternalStore } from 'react';
import { onReferenceFiles, referenceComingCount } from '../sources/referenceCounts';
import { onStudyFiles, studyComingCount } from '../study/studyFiles';
import { downloadsNow } from './syncStanding';
import type { SyncStatus } from './syncStatusStore';

/**
 * The recordings, study files and reference audio coming down now. It redraws as study files and
 * chapters of reference audio come and go (each told at most twice a second); `status` is the
 * caller's `useSyncStatus()`, which redraws it for the recordings.
 */
export function useDownloadsNow(status: Pick<SyncStatus, 'pendingDown' | 'downloading'>, online: boolean): { recordings: number; files: number; moving: boolean } {
  const study = useSyncExternalStore(onStudyFiles, studyComingCount, studyComingCount);
  const reference = useSyncExternalStore(onReferenceFiles, referenceComingCount, referenceComingCount);
  return downloadsNow({ pendingDown: status.pendingDown, recordingsMoving: online && status.downloading.size > 0, study, reference: online ? reference : 0 });
}
