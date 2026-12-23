import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { RecentPassage } from './ctx';
import { savedValue, type Codec } from '../storage/savedValue';
import type { RecentPassages } from './stackContexts';

const LIST: Codec<readonly RecentPassage[]> = { read: (raw) => (raw ? JSON.parse(raw) as RecentPassage[] : []), write: (list) => JSON.stringify(list) };

/** Passages this person opened lately (WORK-2), newest first, twelve at most, per organization on this device. */
export function useRecentPassages(actorId: string, orgId: string): { recent: RecentPassages; remember: (unitId: string, languageId: string) => void } {
  const saved = useMemo(() => savedValue(`recent:${actorId}:${orgId}`, LIST), [actorId, orgId]);
  useEffect(() => saved.load(), [saved]);
  // Drawn again when the kept list is read, not when a passage is opened (RecentPassages).
  const isLoaded = () => saved.get().loaded;
  const loaded = useSyncExternalStore(saved.subscribe, isLoaded, isLoaded);
  const recent = useMemo(() => ({ loaded, list: () => saved.get().value }), [saved, loaded]);
  const remember = useCallback((unitId: string, inLanguage: string) => {
    const opened = { unitId, languageId: inLanguage, at: Date.now() };
    saved.change((list) => [opened, ...list.filter((r) => r.unitId !== unitId || r.languageId !== inLanguage)].slice(0, 12));
  }, [saved]);
  return { recent, remember };
}
