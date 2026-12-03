// Keeps the page open before an update's restart (reopenModel.ts says what
// is reopened). Only an update's restart keeps one: an app opened by the
// person starts on its home as before. Reading it back is reopenTake.ts,
// loaded only when the app starts, so a first visit does not carry it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { navRef } from './nav';

export const REOPEN_KEY = 'reopen:v1';

/** Keep the screens open now, for the restart that follows: each one and its text params, oldest first. Never throws. */
export async function keepPageForRestart(): Promise<void> {
  if (!navRef.isReady()) return;
  const routes = (navRef.getRootState()?.routes ?? []).map((r) => {
    const params = Object.entries((r.params ?? {}) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string');
    return params.length ? { screen: r.name, params: Object.fromEntries(params) } : { screen: r.name };
  });
  if (routes.length === 0) return;
  await AsyncStorage.setItem(REOPEN_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), routes }))
    .catch((e: unknown) => noteExpected('reopen: keep', e, 'write'));
}
