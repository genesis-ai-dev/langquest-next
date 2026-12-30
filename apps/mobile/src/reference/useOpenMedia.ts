// One small catalog per organization, shared by screens and offline reads.
// Versions come only from the authenticated server. A teammate can supply
// the documents and files by hash, never substitute a publisher's catalog.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openMediaOn } from '@langquest-next/core';
import { useEffect, useMemo, useState } from 'react';
import { useKnownLanguages } from '../account/useKnownLanguages';
import { noteExpected } from '../diagnostics/report';
import { openMedia } from '../server/library';
import type { LanguageHandle } from '../sync/useLanguage';
import type { OrgHandle } from '../sync/useOrg';
import { teamLanguages } from './languages';
import { defaultMedia, editionCodes, type MediaRow } from './openMediaModel';

const DAY = 86_400_000;
const NONE: MediaRow[] = [];

export function useOpenMedia(org: OrgHandle, language: LanguageHandle, actorId: string, connected: boolean) {
  const { orgId, languageId, online, state } = language;
  const { chosen, loaded } = useKnownLanguages(actorId);
  const enabled = !!org.state?.org && !!state && !!languageId && openMediaOn(org.state);
  const languages = [...chosen, ...teamLanguages(org.state, state, languageId)];
  const order = languages.join(',');
  const codes = editionCodes(languages).join(',');
  const key = enabled ? 'open-media:1:' + orgId + ':' + codes : '';
  const [cache, setCache] = useState<{ key: string; rows: MediaRow[] } | null>(null);
  const canRead = connected && loaded && org.pulled && online !== false;
  useEffect(() => {
    if (!key) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async (retry = 0) => {
      if (!active || !canRead) return;
      try {
        const { data, error } = await openMedia(orgId, codes.split(','));
        if (error) throw new Error(error.message);
        if (!active) return;
        if (!Array.isArray(data)) return;
        if (!data.length) {
          // An offline re-enable might not have reached the server yet.
          setCache({ key, rows: NONE });
          timer = setTimeout(() => void refresh(), 5 * 60_000);
          return;
        }
        const rows = data as MediaRow[];
        setCache({ key, rows });
        timer = setTimeout(() => void refresh(), DAY);
        await AsyncStorage.setItem(key, JSON.stringify({ at: Date.now(), rows }))
          .catch((e: unknown) => noteExpected('open media cache', e));
      } catch (e) {
        noteExpected('open media catalog', e);
        if (active) timer = setTimeout(() => void refresh(retry + 1), Math.min(60_000 * 2 ** retry, 3_600_000));
      }
    };
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(key);
        if (!active) return;
        if (raw) {
          const saved = JSON.parse(raw) as { at: number; rows: MediaRow[] };
          if (Array.isArray(saved.rows)) {
            setCache({ key, rows: saved.rows });
            const age = Date.now() - saved.at;
            if (age >= 0 && age < DAY) {
              timer = setTimeout(() => void refresh(), DAY - age);
              return;
            }
          }
        }
      } catch (e) { noteExpected('open media cache', e); }
      await refresh();
    })();
    return () => { active = false; clearTimeout(timer); };
  }, [key, canRead, orgId, codes]);
  return useMemo(() => key && cache?.key === key
    ? defaultMedia(cache.rows, order.split(',')) : NONE, [cache, key, order]);
}
