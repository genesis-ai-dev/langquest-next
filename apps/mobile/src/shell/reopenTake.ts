// Gives back, once, the page kept before an update's restart (reopen.ts,
// reopenModel.ts). Loaded when the app starts, not with the first visit.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { SCREEN_IDS } from './flow';
import type { Route } from './nav';
import { REOPEN_KEY } from './reopen';
import { pageToReopen } from './reopenModel';
import { GUEST_SCREENS } from './session';

const KNOWN = new Set<string>(SCREEN_IDS);

/** The page kept before the restart, once: it is forgotten as it is read. */
export async function takeKeptPage(): Promise<Route[] | null> {
  try {
    const raw = await AsyncStorage.getItem(REOPEN_KEY);
    if (raw === null) return null;
    await AsyncStorage.removeItem(REOPEN_KEY);
    return pageToReopen(raw, Date.now(), KNOWN, GUEST_SCREENS);
  } catch (e) {
    noteExpected('reopen: read', e);
    return null;
  }
}
