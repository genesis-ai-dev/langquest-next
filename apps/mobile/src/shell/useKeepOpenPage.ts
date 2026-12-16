// Phones keep the open page on each move and when the app goes to the
// background, so any restart opens it again: a store update, an app update, a
// crash, the phone turned off (reopen.ts, reopenModel.ts). A browser keeps its
// page in the address instead (useKeepOpenPage.web.ts).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { flushDrafts } from '../drafts/flushDrafts';
import { appBuild } from './appBuild';
import type { Route } from './nav';
import { keepOpenPage, REOPEN_KEY, setKeptPageOwner } from './reopen';

/**
 * Once the start's look for a kept page is done (`looked`), keep the open
 * page for `actorId` after each move and each time the app goes to the
 * background. A first-time person keeps none. Signing out forgets it: a
 * restart opens no page of the person who left.
 */
export function useKeepOpenPage(o: { looked: boolean; signedIn: boolean; firstTime: boolean; actorId: string; stack: readonly Route[] }): void {
  const on = o.looked && o.signedIn && !o.firstTime;
  const { actorId, stack, signedIn } = o;
  useEffect(() => {
    if (!on) return;
    setKeptPageOwner({ actor: actorId, build: appBuild() });
    void keepOpenPage();
  }, [on, actorId, stack]);
  useEffect(() => {
    if (!on) return;
    // Leaving the screen (the store's Update, the home button) writes the drafts still waiting, and
    // stamps the time again: the wait is from the last use. The phone may stop the app at any time after.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void flushDrafts().then(keepOpenPage);
    });
    return () => sub.remove();
  }, [on]);
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (signedIn) { wasSignedIn.current = true; return; }
    if (!wasSignedIn.current) return;
    wasSignedIn.current = false;
    setKeptPageOwner({ actor: '', build: null });
    void AsyncStorage.removeItem(REOPEN_KEY).catch((e: unknown) => noteExpected('reopen: forget', e, 'write'));
  }, [signedIn]);
}
