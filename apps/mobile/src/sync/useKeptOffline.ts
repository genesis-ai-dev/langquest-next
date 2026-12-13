// How much of each kept passage is on this device, for what shows it. The
// counts move all through a download, so they are not on `ctx.language`,
// which every screen reads: only what is drawn from them is drawn again.
import { useCallback, useSyncExternalStore } from 'react';
import type { UnitOffline } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { keptOfflineMap, offlineWords, withStudy, type KeptOffline } from './offlineText';
import { onReferenceOrStudy } from './referenceNews';

type Counted = ReadonlyMap<string, UnitOffline> | null;

/** Something read off the counts, null until first counted: drawn again only when it changes. */
function useKept<T>(ctx: Ctx, read: (counted: Counted) => T): T {
  const { syncStatus } = ctx.language;
  const get = () => read(syncStatus.get().keptOffline);
  return useSyncExternalStore(syncStatus.subscribe, get, get);
}

/** The language's own count of each kept passage's audio; null until first counted. */
export const useKeptCount = (ctx: Ctx): Counted => useKept(ctx, (counted) => counted);

/** Has the language counted what it keeps? */
export const useKeptCounted = (ctx: Ctx): boolean => useKept(ctx, (counted) => counted !== null);

/** Every kept passage's count, its reference material folded in (`keptOfflineMap`). */
export const useKeptOffline = (ctx: Ctx): Map<string, KeptOffline> => keptOfflineMap(useKeptCount(ctx));

/** One passage's count: null until the language has counted, undefined when it is not among those kept. */
export const useKeptCountOf = (ctx: Ctx, unitId: string): UnitOffline | null | undefined =>
  useKept(ctx, (counted) => counted && counted.get(unitId));

/** Words for a passage's row (`offlineWords`), drawn again only when they change. */
export function useOfflineWords(ctx: Ctx, unitId: string): string {
  const { syncStatus } = ctx.language;
  const get = () => {
    const counted = syncStatus.get().keptOffline?.get(unitId);
    return offlineWords(counted && withStudy(counted, unitId));
  };
  const subscribe = useCallback((heard: () => void) => {
    const stops = [syncStatus.subscribe(heard), onReferenceOrStudy(heard)];
    return () => { for (const stop of stops) stop(); };
  }, [syncStatus]);
  return useSyncExternalStore(subscribe, get, get);
}
