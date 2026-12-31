// What comes down to this device now, for Sync and offline and the sync icon (syncStanding.ts `downloadsNow`).
import { useSyncExternalStore } from 'react';
import { bibleTextComingCount, onBibleText } from './bibleTextCounts';
import { onReferenceFiles, referenceComingCount } from './referenceCounts';
import { onStudyFiles, studyComingCount } from '../study/studyFiles';
import { downloadsNow } from './syncStanding';
import type { SyncStatus } from './syncStatusStore';

/**
 * The recordings, study files, reference audio and Bible text coming down now. It redraws as files
 * of the last three come and go (each told at most twice a second); `status` is the caller's
 * `useSyncStatus()`, which redraws it for the recordings.
 */
export function useDownloadsNow(status: Pick<SyncStatus, 'pendingDown' | 'downloading'>, online: boolean): { files: number; moving: boolean } {
  const study = useSyncExternalStore(onStudyFiles, studyComingCount, studyComingCount);
  const reference = useSyncExternalStore(onReferenceFiles, referenceComingCount, referenceComingCount);
  const text = useSyncExternalStore(onBibleText, bibleTextComingCount, bibleTextComingCount);
  return downloadsNow({ online, pendingDown: status.pendingDown, recordingsMoving: status.downloading.size > 0, study, reference, text });
}
