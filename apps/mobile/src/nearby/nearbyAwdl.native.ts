import { AppState, Platform } from 'react-native';
import { nearbyLinkNative } from '../../modules/nearby-link';
import { getStore } from '../storage/store';
import { askUntilAnswered, localNetOf, type LocalNetAnswer } from './localNetModel';

/**
 * iOS's Local Network question on this iPhone, asked and kept (localNetModel.ts,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md): what lets two iPhones use Apple's direct Wi-Fi (`awdl`)
 * under the switch. It is asked as soon as the switch is on and Bluetooth is allowed, on Share nearby's page
 * (useNearby.native.ts), and by the switch's room as it starts where the page never got to ask: Bluetooth allowed from
 * the phone's settings, or LangQuest closed under the question. The room waits for the answer, since what a session
 * leaves behind for want of a link is not tried again by itself (2026-12-22). The answer is looked at again as each room
 * starts, which asks nothing once answered, so a change in Settings is seen. A flag of this phone's own: no time, no
 * teammate. A phone that is reinstalled forgets it, as iOS forgets the answer.
 */

const AWDL_KEY = 'nearbyAwdl';
const LOCAL_NET_KEY = 'nearbyLocalNet';

/** The answer as last heard: null on Android, and on an iPhone never asked. */
export async function localNetAnswer(): Promise<LocalNetAnswer | null> {
  if (Platform.OS !== 'ios') return null;
  const store = await getStore();
  return localNetOf(await store.meta(LOCAL_NET_KEY), (await store.meta(AWDL_KEY)) === 'true');
}

/** A session's link was Apple's direct Wi-Fi, which needs Local Network: kept, once, as a yes. */
export async function noteAwdlLink(linkKind: string | null): Promise<LocalNetAnswer | null> {
  if (linkKind !== 'awdl') return null;
  const store = await getStore();
  if ((await store.meta(LOCAL_NET_KEY)) !== 'granted') await store.setMeta(LOCAL_NET_KEY, 'granted');
  return 'granted';
}

let asking = false;

/** A Local Network question may be up: iOS shows it over the app, which is not leaving it. */
export function askingLocalNetwork(): boolean {
  return asking;
}

let settling: Promise<LocalNetAnswer | null> | null = null;

/**
 * Asks the question where it was never asked, or looks at the answer again, and keeps what it heard; a look that finds
 * nothing keeps the last answer. `recheck` looks even where the last answer was yes. Nothing on Android. One at a time:
 * the page and the room that ask together hear the same answer.
 */
export function settleLocalNetwork(o: { recheck: boolean }): Promise<LocalNetAnswer | null> {
  settling ??= settle(o.recheck).finally(() => { settling = null; });
  return settling;
}

async function settle(recheck: boolean): Promise<LocalNetAnswer | null> {
  const native = nearbyLinkNative();
  if (Platform.OS !== 'ios' || !native) return null;
  const before = await localNetAnswer();
  if (before === 'granted' && !recheck) return before;
  asking = before === null;
  try {
    const answer = await askUntilAnswered({
      look: (ms) => native.askLocalNetwork(ms).catch(() => 'unknown' as const),
      // iOS's question leaves the app `inactive` under it.
      questionUp: () => AppState.currentState !== 'active', now: Date.now, first: before === null
    });
    const kept = answer === 'unknown' && before !== null ? before : answer;
    if (kept !== before) await (await getStore()).setMeta(LOCAL_NET_KEY, kept);
    return kept;
  } finally {
    asking = false;
  }
}
