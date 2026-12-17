// Gives back, once, the page kept before the app stopped (reopen.ts,
// reopenModel.ts). Loaded when the app starts, not with the first visit.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { SCREEN_IDS, type ScreenId } from './flow';
import type { Route } from './nav';
import { appBuild } from './appBuild';
import { REOPEN_KEY } from './reopen';
import { pageToReopen } from './reopenModel';
import { GUEST_SCREENS } from './session';

const KNOWN = new Set<string>(SCREEN_IDS);

/**
 * Never opened again by a restart: what a signed-out person sees, a
 * question that confirms (sign out, delete the account), the welcome a
 * person sees once, and Share nearby's screens, which start the radios.
 */
const NEVER: readonly ScreenId[] = [
  ...GUEST_SCREENS,
  'sign_out_confirm', 'delete_account', 'welcome', 'welcome_back', 'vision',
  'share_nearby', 'let_someone_in', 'get_install_file', 'give_app'
];

/** The page kept before the restart for `actorId`, once: it is forgotten as it is read. */
export async function takeKeptPage(actorId: string): Promise<Route[] | null> {
  try {
    const raw = await AsyncStorage.getItem(REOPEN_KEY);
    if (raw === null) return null;
    await AsyncStorage.removeItem(REOPEN_KEY);
    return pageToReopen(raw, Date.now(), KNOWN, NEVER, { actor: actorId, build: appBuild() });
  } catch (e) {
    noteExpected('reopen: read', e);
    return null;
  }
}
