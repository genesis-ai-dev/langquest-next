import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import type { RecentPassage } from './ctx';
import type { RecentPassages } from './stackContexts';

/** Passages this person opened lately (WORK-2), newest first, twelve at most, per organization on this device. */
export function useRecentPassages(actorId: string, orgId: string): { recent: RecentPassages; remember: (unitId: string, languageId: string) => void } {
  const recentKey = `recent:${actorId}:${orgId}`;
  const [recent, setRecent] = useState<RecentPassages>({ list: [] });
  useEffect(() => { AsyncStorage.getItem(recentKey).then((v) => setRecent({ list: v ? JSON.parse(v) as RecentPassage[] : [] })).catch(() => {}); }, [recentKey]);
  const now = useRef(recent);
  useInsertionEffect(() => { now.current = recent; });
  const remember = useCallback((unitId: string, inLanguage: string) => {
    const list = [{ unitId, languageId: inLanguage, at: Date.now() }, ...now.current.list.filter((r) => r.unitId !== unitId || r.languageId !== inLanguage)].slice(0, 12);
    now.current.list = list;
    AsyncStorage.setItem(recentKey, JSON.stringify(list)).catch(() => {});
  }, [recentKey]);
  return { recent, remember };
}
