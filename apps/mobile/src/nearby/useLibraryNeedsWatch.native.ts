import { useEffect } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { keptOfflineMap } from '../sync/offlineText';
import { useReferenceRevision } from '../sync/useOfflineSummary';
import { libraryNeedsOf } from './nearbyLibraryNeeds.native';
import { nearbyLibraryNeedsAre } from './nearbySave.native';

/** How long after the last change the needs are worked out again: a book's files arrive many a second. */
const SETTLE_MS = 1_000;

/**
 * What each kept passage lacks of the library, worked out again a beat after the kept passages, the study folder, the
 * guide files or the reference audio change (nearbyLibraryNeeds.native.ts, docs/book-download-plan.md). Mounted once with
 * sharing nearby; draws nothing.
 */
export function useLibraryNeedsWatch(ctx: Ctx): void {
  const counted = keptOfflineMap(ctx);
  // The study folder's and the reference audio's news together.
  const files = useReferenceRevision();
  useEffect(() => {
    const timer = setTimeout(() => {
      void libraryNeedsOf(counted.keys()).then(nearbyLibraryNeedsAre).catch((e: unknown) => noteExpected('nearby: library needs', e));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [counted, files]);
}
