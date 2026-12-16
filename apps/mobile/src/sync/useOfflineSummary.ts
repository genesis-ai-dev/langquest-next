// What is kept on this phone, for screens to follow (sync/offline.tsx).
import { useMemo, useSyncExternalStore } from 'react';
import { keptOfflineMap, referenceStanding, type OfflineOverview } from './offlineText';
import { useSyncStatus } from './useSyncStatus';
import { onStudyFiles, studyRevision } from '../study/studyFiles';
import { onReferenceFiles, referenceRevision } from './referenceCounts';
import { bibleTextRevision, onBibleText } from './bibleTextCounts';
import { onReferenceOrStudy } from './referenceNews';

/**
 * The whole scope: the audio counts worked out from the phone's table after
 * changes (decisions.md 143), with passages counted ready only once their
 * study files are here too. Null until first counted.
 */
export function useOfflineSummary(): OfflineOverview | null {
  const { offlineSummary: audio, keptOffline } = useSyncStatus();
  const rev = useReferenceRevision();
  return useMemo(() => {
    if (!audio) return null;
    const kept = [...keptOfflineMap(keptOffline).values()];
    return { ...audio, ready: kept.filter((u) => u.ready).length, studyToFetch: kept.reduce((n, u) => n + u.studyTotal - u.studyHere, 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rev is the reference material's news, which keptOfflineMap reads
  }, [audio, keptOffline, rev]);
}

/**
 * Re-render when a kept passage's reference material changes: a study file
 * arrives or the prefetcher learns a guide, or a chapter of reference audio
 * or Bible text arrives or what is wanted of it is worked out.
 */
export function useReferenceRevision(): number {
  const study = useSyncExternalStore(onStudyFiles, studyRevision, studyRevision);
  const text = useSyncExternalStore(onBibleText, bibleTextRevision, bibleTextRevision);
  // Each only grows, so the sum changes whenever any of them does.
  return study * 1_000_000 + useSyncExternalStore(onReferenceFiles, referenceRevision, referenceRevision) + text;
}

/** Re-render when one passage's reference material changes, for a button on each row of a list. */
export function useReferenceOf(unitId: string): void {
  const get = () => referenceStanding(unitId);
  useSyncExternalStore(onReferenceOrStudy, get, get);
}
