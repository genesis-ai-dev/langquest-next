/**
 * An iPhone's Local Network question (docs/decisions/2026-12-08-share-nearby-is-one-switch.md as amended 2026-12-22,
 * docs/nearby-sync-plan.md 15.30). Every Wi-Fi link an iPhone makes needs it, iOS asks it once, and no app can read the
 * answer, so the app looks for itself (`LocalNetwork.swift`) and keeps what it found. Pure; nearbyAwdl.native.ts asks
 * and keeps.
 */

/** `unknown`: asked, and the look found neither a yes nor a no, as when Wi-Fi is off. */
export type LocalNetAnswer = 'granted' | 'denied' | 'unknown';

/** What the phone keeps, as an answer; null when never asked. A direct Wi-Fi link that came up says yes where no look did. */
export function localNetOf(kept: string | undefined, linked: boolean): LocalNetAnswer | null {
  if (kept === 'granted' || kept === 'denied') return kept;
  if (linked) return 'granted';
  return kept === 'unknown' ? 'unknown' : null;
}

/**
 * Whether two iPhones may use Apple's direct Wi-Fi under the switch: once the question was asked, unless it was refused.
 * Not known counts as yes (2026-12-22): iOS has nothing more to ask, a try that cannot work ends by itself, and holding
 * back left recordings waiting for a tap on both phones.
 */
export function directWifiMayRun(answer: LocalNetAnswer | null): boolean {
  return answer === 'granted' || answer === 'unknown';
}

/** One look: long enough for a phone to hear its own service. */
export const LOCAL_NET_LOOK_MS = 5_000;
/** How long the looks go on while iOS's question is up: the person reads it. */
export const LOCAL_NET_ASK_MS = 60_000;

/**
 * Looks until there is an answer: again while iOS's question is up, and, the first time, once more after it went, since
 * the person may have allowed it as a look ended. Otherwise one look that finds nothing is not known.
 */
export async function askUntilAnswered(d: {
  look: (ms: number) => Promise<LocalNetAnswer>;
  questionUp: () => boolean;
  now: () => number;
  first: boolean;
}): Promise<LocalNetAnswer> {
  const until = d.now() + LOCAL_NET_ASK_MS;
  let lastLook = !d.first;
  for (;;) {
    const answer = await d.look(LOCAL_NET_LOOK_MS);
    if (answer !== 'unknown' || d.now() >= until) return answer;
    if (d.questionUp()) continue;
    if (lastLook) return answer;
    lastLook = true;
  }
}
