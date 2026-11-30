import type { KeptOffline } from '../sync/offlineText';

/**
 * Saving passages from a teammate's phone on the Map
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md): while the Share nearby
 * switch is on and the phone is offline, the quiet room hears teammates, and each session's
 * `units-held` says which passages a teammate's phone holds whole. Where a teammate in range holds
 * passages this phone lacks, a book offers "Save from Sam's phone" and a chapter a button that does
 * the same. A tap keeps the passages offline and asks the room to meet that teammate at once; their
 * files come first, outside the 100 MB limit. Pure: the store (nearbySave.native.ts) feeds it the
 * room's events, and the Map draws what it says.
 */

/** A teammate heard lately, by install key: how long one stays "in range" after it was last heard, so a pause at "Up to date" does not hide it. */
export const NEARBY_IN_RANGE_MS = 2 * 60_000;
/** A save waiting for a teammate no longer heard ends this long after it was last heard, or after the ask, whichever is later: "went out of range". */
export const NEARBY_SAVE_WAIT_MS = 2 * 60_000;
/** How long a finished save's outcome stays on the book before it goes by itself. */
export const NEARBY_SAVE_SHOWN_MS = 10 * 60_000;

export interface NearbyInRange {
  tag: string;
  profileId: string | null;
  /** When the room last heard it. */
  at: number;
}

/** A teammate in range who holds a passage, as the Map names them. */
export interface NearbyHolder {
  key: string;
  tag: string;
  profileId: string | null;
}

/**
 * `waiting` for a session with the teammate, `moving` in one; then `done` (every file of the passages is here),
 * `partial` (a session with them ended and some are still missing: they did not hold them all, or a file failed),
 * `gone` (they went out of range first), `noRoom` (this phone ran out of room).
 */
export type NearbySavePhase = 'waiting' | 'moving' | 'done' | 'partial' | 'gone' | 'noRoom';

export interface NearbySave {
  orgId: string;
  languageId: string;
  key: string;
  tag: string;
  profileId: string | null;
  /** What is being saved, as the Map names it: a book's name, or a chapter's. */
  what: string;
  unitIds: readonly string[];
  /** The passages this save kept offline that were not kept before: Stop lets these go again. */
  added: readonly string[];
  phase: NearbySavePhase;
  /** When the phase began. */
  at: number;
}

/** What the room says, as far as a save reads it. */
export type NearbySaveRoomEvent =
  | { t: 'session'; tag: string | null }
  | { t: 'ended'; key: string | null; how: string; filesGot: number; noRoom: boolean }
  | { t: 'stopped' };

const waitingOrMoving = (s: NearbySave) => s.phase === 'waiting' || s.phase === 'moving';

/** Teammates heard within `NEARBY_IN_RANGE_MS`, by install key. */
export function inRangeNow(heard: ReadonlyMap<string, NearbyInRange>, now: number): Map<string, NearbyInRange> {
  const out = new Map<string, NearbyInRange>();
  for (const [key, h] of heard) if (now - h.at < NEARBY_IN_RANGE_MS) out.set(key, h);
  return out;
}

/**
 * Which teammate in range holds each passage this phone lacks: of the lists kept (`nearbyUnits`), only teammates in
 * range, and only passages not held whole here (`heldHere`) and not part of a save under way. The teammate heard most
 * lately first, when two hold one.
 */
export function holdersOf(
  lists: ReadonlyMap<string, ReadonlySet<string>>, inRange: ReadonlyMap<string, NearbyInRange>, heldHere: ReadonlySet<string> | null, saving: ReadonlySet<string>
): Map<string, NearbyHolder> {
  const out = new Map<string, NearbyHolder>();
  // Until this phone knows what it holds, it offers nothing: it could offer what is already here.
  if (heldHere === null) return out;
  const byLatest = [...inRange].sort((a, b) => b[1].at - a[1].at);
  for (const [key, h] of byLatest) {
    const units = lists.get(key);
    if (!units) continue;
    for (const unitId of units) {
      if (heldHere.has(unitId) || saving.has(unitId) || out.has(unitId)) continue;
      out.set(unitId, { key, tag: h.tag, profileId: h.profileId });
    }
  }
  return out;
}

/** A book's offer: the teammate holding the most of its passages this phone lacks, and those passages, in the book's order. */
export function bookOfferOf(unitIds: readonly string[], holders: ReadonlyMap<string, NearbyHolder>): { holder: NearbyHolder; unitIds: string[] } | null {
  const by = new Map<string, { holder: NearbyHolder; unitIds: string[] }>();
  for (const unitId of unitIds) {
    const holder = holders.get(unitId);
    if (!holder) continue;
    const got = by.get(holder.key) ?? { holder, unitIds: [] };
    got.unitIds.push(unitId);
    by.set(holder.key, got);
  }
  let best: { holder: NearbyHolder; unitIds: string[] } | null = null;
  for (const o of by.values()) if (!best || o.unitIds.length > best.unitIds.length) best = o;
  return best;
}

/**
 * How much of a save is here: each passage's recordings, study files and reference audio, as the book's download counts
 * them, but every recording, sent to the server or not, since a teammate's phone may hold one the server never had.
 * 'checking' while a passage just kept is not counted yet.
 */
export function saveProgressOf(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>): { here: number; total: number } | 'checking' {
  let here = 0;
  let total = 0;
  for (const unitId of unitIds) {
    const u = counted.get(unitId);
    if (!u?.reason) return 'checking';
    here += u.here + u.studyHere + u.refHere;
    total += u.audio + u.studyTotal + u.refTotal;
  }
  return { here: Math.min(here, total), total };
}

export const saveComplete = (p: { here: number; total: number } | 'checking'): boolean => p !== 'checking' && p.here >= p.total;

/**
 * A room's event, for the save under way. A session that begins with the teammate, or with a phone not yet named (a
 * responder learns who only at the end), is the save moving. A session with the teammate that ends: done when every file
 * is here, no room, the rest missing after a whole session, or gone mid-way after moving something; with nothing moved and
 * not done (busy, a pipe that failed), the room tries again and the save waits on. Another teammate's session, or the
 * room stopping, puts a moving save back to waiting.
 */
export function saveAfter(save: NearbySave, e: NearbySaveRoomEvent, now: number, complete: boolean): NearbySave {
  if (!waitingOrMoving(save)) return save;
  const to = (phase: NearbySavePhase): NearbySave => (phase === save.phase ? save : { ...save, phase, at: now });
  switch (e.t) {
    case 'session':
      return e.tag === save.tag || e.tag === null ? to('moving') : save;
    case 'ended':
      if (e.key !== save.key) return to('waiting');
      if (complete) return to('done');
      if (e.noRoom) return to('noRoom');
      if (e.how === 'done') return to('partial');
      return e.filesGot > 0 ? to('gone') : to('waiting');
    case 'stopped':
      return to('waiting');
  }
}

/**
 * As time passes: a save whose files are all here is done, whatever brought them (the server once online, another
 * teammate, the counts catching up after its session); one waiting while its teammate is out of range ends as gone once `NEARBY_SAVE_WAIT_MS` has passed since the
 * later of the ask and the last time the teammate was heard. Null once an outcome has been shown long enough.
 */
export function saveNow(save: NearbySave, now: number, complete: boolean, lastHeard: number | null): NearbySave | null {
  // Counts catch up a moment after a session ends, so a save said to be partial may turn out done.
  if (save.phase !== 'done' && complete) return { ...save, phase: 'done', at: now };
  if (save.phase === 'waiting' && now - Math.max(save.at, lastHeard ?? 0) >= NEARBY_SAVE_WAIT_MS) return { ...save, phase: 'gone', at: now };
  if (!waitingOrMoving(save) && now - save.at >= NEARBY_SAVE_SHOWN_MS) return null;
  return save;
}

/** Whether the room should hold an ask for this save: only while it waits or moves. */
export const saveAsks = waitingOrMoving;

/** The passages a save asks the room for in a language now, for `NearbyFilesPlatform.asked`. */
export function askedUnitsOf(save: NearbySave | null, orgId: string, languageId: string): ReadonlySet<string> {
  return save && saveAsks(save) && save.orgId === orgId && save.languageId === languageId ? new Set(save.unitIds) : NONE;
}
const NONE: ReadonlySet<string> = new Set();

/** The catalog keys of a save's line, by phase: a title and a line under it, with `{{name}}` and `{{what}}`. The count of files goes under them. */
export const SAVE_WORDS = {
  waiting: { title: 'nearby.save.waitingTitle', sub: 'nearby.save.waitingSub' },
  moving: { title: 'nearby.save.movingTitle', sub: 'nearby.save.movingSub' },
  done: { title: 'nearby.save.doneTitle', sub: 'nearby.save.doneSub' },
  partial: { title: 'nearby.save.partialTitle', sub: 'nearby.save.rest' },
  gone: { title: 'nearby.save.goneTitle', sub: 'nearby.save.rest' },
  noRoom: { title: 'nearby.save.noRoomTitle', sub: 'nearby.save.noRoomSub' }
} as const satisfies Record<NearbySavePhase, { title: string; sub: string }>;
