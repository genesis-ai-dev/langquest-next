import { Platform } from 'react-native';
import { nearbyLinkNative } from '../../modules/nearby-link';
import { getStore } from '../storage/store';

/**
 * Whether this iPhone may use Apple's direct Wi-Fi (`awdl`) and join an Android's Wi-Fi under the switch, so the switch's
 * room offers it (`radiosFor`'s `quiet`): iOS's Local Network question, answered yes
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md). It is asked when the person turns Share nearby on
 * (`askLocalNetwork`), where before it waited for a link to come up on Share nearby
 * (docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md); a link that came up says yes too. The answer is
 * kept (`nearbyLocalNet`) and checked again as the switch's room starts once it was asked, which asks nothing, so an
 * answer changed in Settings is seen. A flag of this phone's own: no time, no teammate. A phone that is reinstalled
 * forgets it, as iOS forgets the answer.
 */

const AWDL_KEY = 'nearbyAwdl';
const LOCAL_NET_KEY = 'nearbyLocalNet';

/** How long the question may stay up when the switch is turned on: the person reads it. */
const ASK_MS = 60_000;
/** Once answered, the check answers at once; this bounds it where no network is up. */
const CHECK_MS = 5_000;

export type LocalNetAnswer = 'granted' | 'denied' | 'unknown';

/** Whether this iPhone may use Apple's direct Wi-Fi under the switch: Local Network allowed, or a link came up before. */
export async function awdlAnswered(): Promise<boolean> {
  const store = await getStore();
  return (await store.meta(AWDL_KEY)) === 'true' || (await store.meta(LOCAL_NET_KEY)) === 'granted';
}

/** A session's link was Apple's direct Wi-Fi: kept, once. */
export async function noteAwdlLink(linkKind: string | null): Promise<void> {
  if (linkKind !== 'awdl') return;
  const store = await getStore();
  if ((await store.meta(AWDL_KEY)) !== 'true') await store.setMeta(AWDL_KEY, 'true');
}

/** The answer as last heard: null on Android, and on an iPhone never asked. */
export async function localNetAnswer(): Promise<LocalNetAnswer | null> {
  if (Platform.OS !== 'ios') return null;
  const kept = await (await getStore()).meta(LOCAL_NET_KEY);
  return kept === 'granted' || kept === 'denied' || kept === 'unknown' ? kept : null;
}

let asking = false;

/** A Local Network question is up: iOS shows it over the app, which is not leaving it. */
export function askingLocalNetwork(): boolean {
  return asking;
}

/**
 * Asks iOS's Local Network question (when the switch is turned on), or checks the answer (`check`, as the room starts,
 * only once it was asked), and keeps what it heard. An answer not known by the deadline keeps the last one heard.
 * Nothing on Android, which has no such question.
 */
export async function askLocalNetwork(check = false): Promise<LocalNetAnswer | null> {
  const native = nearbyLinkNative();
  if (Platform.OS !== 'ios' || !native) return null;
  const before = await localNetAnswer();
  if (check && before === null) return null;
  asking = !check;
  try {
    const answer = await native.askLocalNetwork(check ? CHECK_MS : ASK_MS);
    const kept = answer === 'unknown' && before !== null ? before : answer;
    if (kept !== before) await (await getStore()).setMeta(LOCAL_NET_KEY, kept);
    return kept;
  } finally {
    asking = false;
  }
}
