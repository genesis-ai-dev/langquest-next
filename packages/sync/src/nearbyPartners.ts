/**
 * Which teammate to talk to next (docs/nearby-sync-plan.md 5.11, 5.12). Pure, with no
 * clock inside: `NearbyRoom` works out what depends on time and passes it in.
 */
export interface PartnerInRange {
  tag: string;
  key: string | null;
  summary: string;
  /** In `nearbyPeers`, oldest first. */
  position: number | null;
  /** Both final summaries from `nearbyPeers`. */
  finished: { mine: string; theirs: string } | null;
  /** From holdings; an unknown key counts as true. */
  hasWhatIWant: boolean;
  wantsWhatIHave: boolean;
  /** It has echoed this phone's salt; true for a phone that cannot advertise. */
  echoed: boolean;
  /** Heard under a generation below this phone's newest, so it cannot hear this phone. */
  older: boolean;
  /** Its key is on the revocation list. */
  listed: boolean;
  /** From the room's own timer: the two have not exchanged for a set time. */
  dueAnyway: boolean;
  /**
   * Share nearby, where this phone notes the day it meets each teammate (15.8): not met here for
   * a while, so worth a Hello with nothing to swap, and even when the two finished as they stand.
   */
  greet?: boolean;
  /**
   * This phone's last session with it ended `docsAgain` (review item 15): the events named documents no ask covered, or
   * the documents stopped at a bound. Worth another session in the same run, whatever the summaries say, a set number of
   * times a run (`NearbyRoomTunables.docsAgainMax`). The teammate counts the pair finished, so it waits to be connected to.
   */
  docsAgain?: boolean;
  /**
   * The files this phone holds changed since the two last finished (`NearbyPeerRecord.files`, 2026-11-25): a library
   * version's chapters filed under their hashes, say, or recordings downloaded online, which no summary says. Worth
   * another session, not a moment after the last; the teammate counts the pair finished, so it waits to be connected to.
   */
  filesChanged?: boolean;
  /** The two finished a session less than `partnerGapMs` ago (review P3): another waits unless files wait. */
  recent?: boolean;
  /**
   * The person asked to save passages from this teammate's phone now, on the Map (2026-11-30): worth a session whatever
   * else says, first of all, and this phone connects at once, since the teammate counts the pair finished.
   */
  asked?: boolean;
  /**
   * A share the person tapped is for it (`NearbyRoom`'s `callFor`), and the two have not finished a session in it, or
   * finished one that left recordings waiting for a Wi-Fi link (2026-12-21): worth one, whatever the two last finished with. Recordings that waited for Wi-Fi leave the pair finished,
   * and turning Wi-Fi on changes no summary. The teammate counts the pair finished, so it waits to be connected to; the
   * tags say who connects, as for `cutAgain`, since both people may have tapped.
   */
  shareDue?: boolean;
  /**
   * This phone's last session with it was cut partway (`cutPartway`, 2026-11-30): the link went or the teammate stopped
   * while their work was under way, files among it, which no summary says. Worth another session in the same run, after
   * the back-off, whatever the summaries say, until such sessions move nothing a few times running
   * (`NearbyRoomTunables.cutAgainMax`). Both phones saw the cut, so the tags say who connects.
   */
  cutAgain?: boolean;
  /**
   * Passages kept offline here, not held whole here, that the teammate said its phone holds whole (`units-held`,
   * 2026-11-30), or library files kept passages here need that it said it holds (`lib-held`, 2026-12-01): their files
   * are wanted, and it can bring them, which no summary or holdings entry says. Worth a session, a moment after the last
   * too, once a run for the same want unless one brings a file (`NearbyRoom` keeps the count).
   */
  wantedHeld?: boolean;
  /**
   * Its advert is one heard before the last session with it ended, which ended settled (2026-11-30): only this phone's
   * own reasons count (`filesChanged`, `unitsUnknown`, `wantedHeld`), never what the summaries say, since that advert
   * says how it stood before the session's work.
   */
  stale?: boolean;
  /**
   * This phone keeps no list of the passages the teammate holds whole (`units-held`, 2026-11-30): worth one session, so
   * the Map can say what it could save from that phone, unless the two met a moment ago. The room asks it once a run. Or
   * passages kept here lack library files, and it keeps no list of those the teammate holds (`lib-list`, 2026-12-29).
   */
  unitsUnknown?: boolean;
  /**
   * This phone calls it with its name (`NearbyRoom`'s `callFor`, 2026-12-16): an iPhone asked to save from an Android, or
   * sharing at full speed for one. The Android is to connect, so an ask does not make this phone connect at once: an
   * iPhone that connects to an Android 16 KB1004S is made to pair. After its wait, it connects itself, as for any Android.
   */
  called?: boolean;
  /**
   * Whether this phone connects first, where the tags cannot say (phase 5): an iPhone always to a phone
   * that cannot hear its advert's tag, and of two iPhones the lower salt. Left out, the lower tag.
   */
  connectsFirst?: boolean;
}

const lower = (a: PartnerInRange, b: PartnerInRange): number => {
  // The teammate the person asked to save from first (2026-11-30).
  if ((a.asked === true) !== (b.asked === true)) return a.asked === true ? -1 : 1;
  // Never met first, then the longest ago, then the lowest tag, so two phones with the same view pick the same order.
  const placeA = a.position ?? -1;
  const placeB = b.position ?? -1;
  if (placeA !== placeB) return placeA - placeB;
  return a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0;
};

/** Worth a session for what the two may swap or are due, a greeting aside. */
export function worthBesidesGreeting(me: { summary: string }, p: PartnerInRange): boolean {
  // The person asked for passages from this phone now (2026-11-30).
  if (p.asked === true) return true;
  // The person tapped a share for this teammate, and the two have not met in it (2026-12-21).
  if (p.shareDue === true) return true;
  // Documents still to ask for after the last session's events: the summaries cannot say so, and nor can a finished record.
  if (p.docsAgain === true) return true;
  // The last session was cut partway: its work, files among it, is not finished, and nothing else says so (2026-11-30).
  if (p.cutAgain === true) return true;
  // Passages kept here that it holds whole, or their library files: files waiting, as holdings would say of a recording the server lacks (2026-11-30).
  if (p.wantedHeld === true) return true;
  // Met a moment ago: only files waiting either way bring them together again so soon (review P3).
  if (p.recent === true && !p.hasWhatIWant && !p.wantsWhatIHave) return false;
  // Files gained or lost here since the two finished: the summaries cannot say so, and nor can a finished record (2026-11-25).
  if (p.filesChanged === true) return true;
  // What the teammate holds whole, never said here: once, so the Map knows what it could save from that phone (2026-11-30).
  if (p.unitsUnknown === true) return true;
  // An advert from before the last session says how the two stood before its work: nothing more counts (2026-11-30).
  if (p.stale === true) return false;
  // Finished with both summaries as they stand: nothing has changed since, even if the two differ, as they do when one phone has no room.
  if (p.finished && p.finished.mine === me.summary && p.finished.theirs === p.summary) return false;
  // `dueAnyway` overrides only this, because it alone rests on what others claim.
  return !(p.summary === me.summary && !p.hasWhatIWant && !p.wantsWhatIHave && !p.dueAnyway);
}

/**
 * Null means "Up to date". `waited` is the time-out for a phone that is not the lower tag:
 * the other may only be able to scan, so nobody would otherwise connect.
 */
export function choosePartner(
  me: { tag: string; summary: string },
  inRange: readonly PartnerInRange[],
  opts: { waited?: boolean } = {}
): { partner: string; connect: boolean } | null {
  const worthIt = inRange.filter((p) => !p.listed && (p.greet === true || worthBesidesGreeting(me, p)));
  const [best] = [...worthIt].sort(lower);
  if (!best) return null;
  // Asked for (2026-11-30): this phone connects at once, since the teammate counts the pair finished and waits to be connected
  // to; unless this phone calls it, and it comes (2026-12-16).
  const askedHere = best.asked === true && best.called !== true;
  return { partner: best.tag, connect: best.echoed && (best.older || opts.waited === true || askedHere || (best.connectsFirst ?? me.tag < best.tag)) };
}

/**
 * A short fingerprint of the files a phone holds, the same in any order (2026-11-25): how many,
 * and a sum and an exclusive-or of each hash's first eight hex digits. A pair's record keeps the
 * one this phone had when the two finished, and a different one now makes them worth another
 * session. Only a phone's own changes are compared with its own, so a rare collision costs only a
 * meeting not had, which the next change or the day's due meeting makes up.
 */
export function filesFingerprint(hashes: Iterable<string>): string {
  let count = 0;
  let sum = 0;
  let xor = 0;
  for (const hash of hashes) {
    const head = Number.parseInt(hash.slice(0, 8), 16) || 0;
    count += 1;
    sum = (sum + head) >>> 0;
    xor = (xor ^ head) >>> 0;
  }
  return `${count}:${sum.toString(16)}:${xor.toString(16)}`;
}
