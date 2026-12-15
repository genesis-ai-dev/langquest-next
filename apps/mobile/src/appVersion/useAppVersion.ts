import * as Application from 'expo-application';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { appVersions } from '../server/appVersions';
import {
  afterAnswer, dayOf, daysBelow, dueToAsk, offerFor, showsUpdateLine, storeUrl, updateBy, versionsFromRows, type BelowDays, type Offer, type PlatformVersions
} from './appVersionModel';
import { setBelowMinimum } from './syncGate';
import { readVersionCache, saveBelowDays, saveDismissed, saveVersions } from './versionCache';

const PLATFORM = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;
const RUNNING = PLATFORM ? Application.nativeApplicationVersion : null;

/**
 * Whether this phone should be told to update (appVersionModel.ts,
 * decisions.md 154), from the server's app_versions(), asked for when
 * someone is signed in, on start and when the app comes back to the
 * foreground, at most once an hour. Below the minimum, sync stops
 * (syncGate.ts) on the third day the server says so (GRACE_DAYS), and the
 * days are kept on the phone. Once a coming minimum passes this version, a
 * bar says the day to update by (`updateBy`). A browser always has the
 * newest version, so it is never told.
 */
export function useAppVersion(signedIn: boolean) {
  const [versions, setVersions] = useState<PlatformVersions | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [below, setBelow] = useState<BelowDays | null>(null);
  const belowNow = useRef<BelowDays | null>(null);
  // An answer counts a day only after the saved days are read, so none is lost.
  const cacheRead = useRef<Promise<unknown>>(Promise.resolve());
  const running = RUNNING;

  useEffect(() => {
    if (!PLATFORM) return;
    let active = true;
    cacheRead.current = readVersionCache().then((cached) => {
      if (!active) return;
      if (cached.versions) setVersions((now) => now ?? cached.versions);
      setDismissed(cached.dismissed);
      belowNow.current = cached.belowDays;
      setBelow(cached.belowDays);
    }, (e: unknown) => noteExpected('app versions read', e));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!PLATFORM || !signedIn) return;
    let asked = 0;
    const ask = () => {
      if (!dueToAsk(asked, Date.now())) return;
      asked = Date.now();
      void Promise.resolve(appVersions()).then(async ({ data, error }) => {
        if (error) throw error;
        const next = versionsFromRows(data, PLATFORM);
        if (!next) return;
        setVersions(next);
        void saveVersions(next);
        // A day the server answered: one more toward GRACE_DAYS while this version is below the minimum.
        await cacheRead.current;
        const after = afterAnswer(belowNow.current, RUNNING, next, dayOf(Date.now()));
        belowNow.current = after;
        setBelow(after);
        void saveBelowDays(after);
      }).catch((e: unknown) => noteExpected('app versions', e));
    };
    ask();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') ask(); });
    return () => sub.remove();
  }, [signedIn]);

  const offer: Offer = PLATFORM ? offerFor({ running, versions, dismissed, now: Date.now(), daysBelow: daysBelow(below, running) }) : 'none';
  useEffect(() => { setBelowMinimum(offer === 'required'); }, [offer]);

  const dismiss = useCallback(() => {
    if (!versions?.version) return;
    setDismissed(versions.version);
    void saveDismissed(versions.version);
  }, [versions?.version]);
  const openStore = useCallback(() => {
    if (PLATFORM) void Linking.openURL(storeUrl(PLATFORM)).catch((e: unknown) => noteExpected('store page', e));
  }, []);

  const by = offer === 'due' || offer === 'available' ? updateBy(running, versions) : null;
  return { offer, updateBy: by, dismiss, openStore, platform: PLATFORM, showsUpdateLine: showsUpdateLine(offer) };
}
