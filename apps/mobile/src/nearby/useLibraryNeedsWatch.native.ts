import { useEffect } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { keptOfflineMap } from '../sync/offlineText';
import { useKeptCount } from '../sync/useKeptOffline';
import { useReferenceRevision } from '../sync/useOfflineSummary';
import { libraryNeedsOf } from './nearbyLibraryNeeds.native';
import { nearbyLibraryNeedsAre } from './nearbySave.native';
import { followSaveText } from './nearbyText.native';

/** How long after the last change the needs are worked out again: a book's files arrive many a second. */
const SETTLE_MS = 1_000;

/**
 * What each kept passage lacks of the library, worked out again a beat after the kept passages, the study folder, the
 * guide files or the reference audio change (nearbyLibraryNeeds.native.ts, docs/book-download-plan.md), with the kept
 * passages it is whole for: those whose guide is looked up and reference audio worked out, which a save from a teammate's
 * phone waits for before it asks (Carl, 2026-12-02), and the text such a save waits for (2026-12-22). Mounted once with sharing nearby; draws nothing.
 */
export function useLibraryNeedsWatch(ctx: Ctx): void {
  useEffect(() => followSaveText(), []);
  const audio = useKeptCount(ctx);
  // The study folder's and the reference audio's news together.
  const files = useReferenceRevision();
  useEffect(() => {
    const timer = setTimeout(() => {
      const counted = keptOfflineMap(audio);
      const workedOut = new Set([...counted].filter(([, u]) => u.reason && !u.studyUnknown && !u.refUnknown).map(([unitId]) => unitId));
      const kept = [...counted.values()].filter((u) => u.reason).length;
      void libraryNeedsOf(counted.keys()).then((needs) => nearbyLibraryNeedsAre(needs.keys, workedOut, needs.parts, kept)).catch((e: unknown) => noteExpected('nearby: library needs', e));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [audio, files]);
}
