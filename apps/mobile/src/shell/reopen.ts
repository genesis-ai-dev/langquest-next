// Keeps the page that is open, so a restart opens it again (reopenModel.ts
// says what is reopened). Phones keep it on each move and when the app leaves
// the screen (useKeepOpenPage.ts); the update line keeps it just before its
// restart, in a browser too. Reading it back is reopenTake.ts, loaded only
// when the app starts, so a first visit does not carry it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { navRef } from './nav';
import { keptValue } from './reopenKept';

export const REOPEN_KEY = 'reopen:v1';

let owner: { actor?: string; build?: string | null } = {};

/** Who the kept page belongs to, and the store build that keeps it (useKeepOpenPage.ts sets it on phones). */
export function setKeptPageOwner(o: { actor: string; build: string | null }): void {
  owner = o;
}

/** Keep the screens open now: each one and its text params, oldest first. Never throws. */
export async function keepOpenPage(): Promise<void> {
  if (!navRef.isReady()) return;
  const raw = keptValue(navRef.getRootState()?.routes ?? [], Date.now(), owner);
  if (raw === null) return;
  await AsyncStorage.setItem(REOPEN_KEY, raw).catch((e: unknown) => noteExpected('reopen: keep', e, 'write'));
}
