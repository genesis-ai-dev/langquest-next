import { countTogether } from '@langquest-next/core';
import { partsTotal, type DownloadParts, type WaitReason } from '../sync/bookDownloadModel';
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
/**
 * A save waiting for a teammate no longer heard ends this long after it was last heard, or after the ask or the session
 * that was cut, whichever is later: "went out of range".
 */
export const NEARBY_SAVE_WAIT_MS = 2 * 60_000;
/** How long a finished save's outcome stays on the book before it goes by itself. */
export const NEARBY_SAVE_SHOWN_MS = 10 * 60_000;
/**
 * The most a save holds its ask while this phone works out what its passages need (`saveAskDue`): their guides are looked
 * up at once and their reference audio a few seconds after they are kept. Past it the room is asked with what is known, so
 * a passage this phone cannot work out offline does not hold back the recordings and files of the rest.
 */
export const NEARBY_SAVE_SETTLE_MS = 30_000;
/**
 * The least a save waits, once a session brought text it needed, before it asks for the files that text names (Carl,
 * 2026-12-22): a Bible's chapters and a set of notes' pictures are worked out 5 and 6 seconds after their text comes
 * (`PASS_AFTER_MS` in sources/useSourceOffline.ts and helps/useHelpsAhead.ts), and a passage counts as worked out meanwhile.
 */
export const NEARBY_SAVE_TEXT_SETTLE_MS = 10_000;

/** How long the needs have to stand still before `needsSettled` takes them for worked out: a book's guides are read one after another. */
const NEEDS_QUIET_MS = 2_000;

/**
 * Documents a teammate's phone gave came `waitedMs` ago (2026-12-23): whether what this phone's kept passages need of them
 * is worked out by now, so the session may ask for those files before it ends. The times are those a save waits: the
 * passes that find a Bible's chapters and the notes' pictures begin a while after the text (`NEARBY_SAVE_TEXT_SETTLE_MS`),
 * and one guide no phone here holds does not hold back the rest (`NEARBY_SAVE_SETTLE_MS`). A phone that keeps no passage
 * needs nothing of them.
 */
export function needsSettled(o: { waitedMs: number; kept: number; workedOut: number; quietMs: number }): boolean {
  if (o.kept === 0 || o.waitedMs >= NEARBY_SAVE_SETTLE_MS) return true;
  return o.waitedMs >= NEARBY_SAVE_TEXT_SETTLE_MS && o.workedOut >= o.kept && o.quietMs >= NEEDS_QUIET_MS;
}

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
 * `gone` (they were not heard for `NEARBY_SAVE_WAIT_MS` while it waited), `noRoom` (this phone ran out of room).
 */
type NearbySavePhase = 'waiting' | 'moving' | 'done' | 'partial' | 'gone' | 'noRoom';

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
  /** When the person asked for it, or, once a session brought text it needed, when that session ended. */
  since: number;
  /**
   * When the room was asked to meet the teammate for it; null while it waits for this phone to work out what its passages
   * need (`saveAskDue`).
   */
  asked: number | null;
  /**
   * The last session with the teammate left its files waiting for a faster link than Bluetooth, and whose tap brings one
   * (2026-12-16): this phone's (`here`), a full-speed share with that teammate, which the save starts (`saveShareDue`), or
   * the teammate's (`there`), which its sheet asks for. Between an iPhone and an Android, under the switch.
   */
  tap?: 'here' | 'there';
  /** The teammate's phone answered that it is in a session with another: its sheet says so while it waits (2026-12-23). */
  busy?: true;
  /** The save started a full-speed share with its teammate (`saveShareDue`): only once. */
  shared?: true;
  /**
   * The text the save needs and this phone lacks (Carl, 2026-12-22), as after a type switched on in a kept book's list: the
   * documents that name a type's files, so what its passages need cannot be worked out without them. `working` until it is
   * known which; then those still to come (`left`), and whether a session has asked for them (`asked`). Absent, it needs none.
   */
  text?: 'working' | { left: readonly string[]; asked: boolean };
}

/**
 * What the room says, as far as a save reads it. `sinceAsk`: the session that ended began after the save asked the room,
 * so it asked the teammate for everything the save's passages need. `tap`: whose tap would bring a faster link up for the
 * files the session left waiting (sync's `NearbyTapNeed`), null where none waited. `text`: the documents it brought. `turn`:
 * it ended with files still to come, so that a phone that waits could go next (sync's `turnMs`).
 */
type NearbySaveRoomEvent =
  | { t: 'session'; tag: string | null }
  | { t: 'ended'; key: string | null; how: string; noRoom: boolean; sinceAsk: boolean; tap: 'here' | 'there' | 'either' | null; text: number; turn?: boolean }
  /** Turned away `busy` by the phone heard as `key`. */
  | { t: 'busy'; key: string | null }
  | { t: 'stopped' };

const waitingOrMoving = (s: NearbySave) => s.phase === 'waiting' || s.phase === 'moving';

/** Teammates heard within `NEARBY_IN_RANGE_MS`, by install key. */
export function inRangeNow(heard: ReadonlyMap<string, NearbyInRange>, now: number): Map<string, NearbyInRange> {
  const out = new Map<string, NearbyInRange>();
  for (const [key, h] of heard) if (now - h.at < NEARBY_IN_RANGE_MS) out.set(key, h);
  return out;
}

/**
 * The teammate in range a waiting line names, where no one in range is known to hold what waits: one whose phone has not
 * said what it holds first (`said` false), since it may have it; else the one heard last, whose phone has none of it. The
 * line said a phone did not have a book that phone had, when it had only never said so (Carl, 2026-12-29). Null with nobody.
 */
export function nearestOf(
  inRange: ReadonlyMap<string, NearbyInRange>, lists: ReadonlyMap<string, ReadonlySet<string>>, library: ReadonlyMap<string, ReadonlySet<string>>
): (NearbyInRange & { said: boolean }) | null {
  let best: (NearbyInRange & { said: boolean }) | null = null;
  for (const [key, h] of inRange) {
    const said = lists.has(key) && library.has(key);
    if (!best || (best.said && !said) || (best.said === said && h.at > best.at)) best = { ...h, said };
  }
  return best;
}

/** What a line says of the teammate `nearestOf` names, or that nobody is in range. */
export function nearWaitOf(near: { said: boolean } | null, name: string): WaitReason {
  return near ? { t: near.said ? 'near' : 'unsaid', name } : { t: 'nobody' };
}

/**
 * What a passage kept here lacks of the library (`nearbyLibraryNeeds.native.ts`), and each teammate's word for what its
 * phone holds (`nearbyLibHeld`, by the start of each key, `prefix`), for an offer that counts study files and reference
 * audio as well as recordings (docs/book-download-plan.md, 2026-12-01).
 */
interface LibraryHoldings {
  lists: ReadonlyMap<string, ReadonlySet<string>>;
  lacking: ReadonlyMap<string, readonly string[]>;
  prefix: (key: string) => string;
}

/**
 * Which teammate in range holds each passage this phone lacks: of the lists kept (`nearbyUnits`), only teammates in
 * range, and only passages not held whole here (`heldHere`) and not part of a save under way. The teammate heard most
 * lately first, when two hold one. Then, with `library`, a kept passage whose recordings may all be here but whose study
 * files or reference audio are not, where a teammate in range said its phone holds one of them: a newcomer whose
 * recordings had all come was offered nothing, and its book only waited (Carl, 2026-12-01).
 */
export function holdersOf(
  lists: ReadonlyMap<string, ReadonlySet<string>>, inRange: ReadonlyMap<string, NearbyInRange>, heldHere: ReadonlySet<string> | null, saving: ReadonlySet<string>,
  library: LibraryHoldings | null = null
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
  if (!library) return out;
  for (const [key, h] of byLatest) {
    const held = library.lists.get(key);
    if (!held || held.size === 0) continue;
    for (const [unitId, keys] of library.lacking) {
      if (saving.has(unitId) || out.has(unitId)) continue;
      if (keys.some((k) => held.has(library.prefix(k)))) out.set(unitId, { key, tag: h.tag, profileId: h.profileId });
    }
  }
  return out;
}

/** The teammates in range, the one who said their phone holds most of the library's files first, the one heard last where two hold as many. */
export function byStock(inRange: ReadonlyMap<string, NearbyInRange>, lists: ReadonlyMap<string, ReadonlySet<string>>): NearbyHolder[] {
  const files = (key: string) => lists.get(key)?.size ?? 0;
  return [...inRange].sort(([a, x], [b, y]) => files(b) - files(a) || y.at - x.at).map(([key, h]) => ({ key, tag: h.tag, profileId: h.profileId }));
}

/** The teammate in range a kept book's list is added to from, offline (Carl, 2026-12-22): the first by `byStock`. Null with nobody in range. */
export function bestStocked(inRange: ReadonlyMap<string, NearbyInRange>, lists: ReadonlyMap<string, ReadonlySet<string>>): NearbyHolder | null {
  return byStock(inRange, lists)[0] ?? null;
}

/** The rows of a download's sheet a library file counts in (sync/bookDownloadModel.ts): Bible text comes as documents, never as files. */
export type LibraryPart = 'bible-audio' | 'guides' | 'helps' | 'videos';

/**
 * What this phone knows a teammate's phone holds, for a save from it (`partsFromTeammate`): the passages it said it holds
 * whole (`units`), its library files by the start of each key (`library`, `prefix`), each undefined where it never said;
 * and what each kept passage here lacks of the library (`lacking`), with the row each key counts in (`parts`, key for key).
 * `heardAt`: when it said its library files, by this phone's clock. `workedOut`: the kept passages whose needs this phone
 * has worked out, so `lacking` says all of them.
 */
export interface TeammateHolds {
  units: ReadonlySet<string> | undefined;
  library: ReadonlySet<string> | undefined;
  heardAt: number | undefined;
  lacking: ReadonlyMap<string, readonly string[]>;
  parts: ReadonlyMap<string, readonly LibraryPart[]>;
  workedOut: ReadonlySet<string>;
  prefix: (key: string) => string;
}

/**
 * A save's parts as its teammate's phone can bring them: each row's files here, and of those still to come only the ones
 * that phone said it holds. Genesis counted 39 of 1,821 files, most of which Carl Sauder's phone never had, and the
 * sheet waited for them (Carl, 2026-12-16). Its recordings are those of the passages it holds whole; its library files,
 * those its last `lib-held` named; Bible text comes as documents, ahead of any file, so of that only what came counts. A
 * file it did not say it holds that comes all the same counts once here, in the row and in the whole; what can come to
 * this phone from nowhere now stays apart (`cannot`). Done or partial is still every file of the passages (`saveComplete`).
 */
export function partsFromTeammate(parts: DownloadParts, unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>, holds: TeammateHolds): DownloadParts {
  // Uploaded to the server or not: a teammate's phone may hold a recording no server has.
  const brings = countTogether(unitIds.flatMap((unitId) => (holds.units?.has(unitId) ? counted.get(unitId) ?? [] : [])));
  // Each file that phone did not say it holds, once, with the row it counts in: several passages may lack the same one.
  const lacks = new Map<string, LibraryPart>();
  for (const unitId of unitIds) {
    const rows = holds.parts.get(unitId) ?? [];
    (holds.lacking.get(unitId) ?? []).forEach((key, i) => { if (!holds.library?.has(holds.prefix(key))) lacks.set(key, rows[i] ?? 'guides'); });
  }
  const types = { ...parts.types, 'bible-text': { here: parts.types['bible-text'].here, total: parts.types['bible-text'].here } };
  for (const id of ['bible-audio', 'guides', 'helps', 'videos'] as const) {
    const { here, total } = types[id];
    types[id] = { here, total: Math.max(here, total - [...lacks.values()].filter((row) => row === id).length) };
  }
  const { here } = parts.recordings;
  return { ...parts, recordings: { here, total: here + brings.toFetch + brings.notSent }, notUploaded: 0, types };
}

/** What a save asks a session for of the library, first and outside its limit: the lacking keys of its passages. */
export function askedLibraryOf(unitIds: readonly string[], lacking: ReadonlyMap<string, readonly string[]>): ReadonlySet<string> {
  return new Set(unitIds.flatMap((u) => lacking.get(u) ?? []));
}

/**
 * A book's offer: the teammate holding the most of its passages this phone lacks, and the whole book to save, in its order.
 * The book's button is the book's download (docs/book-download-plan.md), so it keeps every passage and asks the teammate
 * for all of it: a save of only the passages whose recordings the teammate held said Matthew was on the phone, and its
 * other passages' study files and reference audio came only with a second tap (Carl, 2026-12-03). Null when no teammate in
 * range holds any of what it lacks.
 */
export function bookOfferOf(unitIds: readonly string[], holders: ReadonlyMap<string, NearbyHolder>): { holder: NearbyHolder; unitIds: string[] } | null {
  const by = new Map<string, { holder: NearbyHolder; count: number }>();
  for (const unitId of unitIds) {
    const holder = holders.get(unitId);
    if (!holder) continue;
    const got = by.get(holder.key) ?? { holder, count: 0 };
    got.count += 1;
    by.set(holder.key, got);
  }
  let best: { holder: NearbyHolder; count: number } | null = null;
  for (const o of by.values()) if (!best || o.count > best.count) best = o;
  return best ? { holder: best.holder, unitIds: [...unitIds] } : null;
}

/**
 * How much of a save is here: each passage's recordings, study files, reference audio and Bible text, as the book's download counts
 * them, but every recording, sent to the server or not, since a teammate's phone may hold one the server never had.
 * 'checking' while a passage just kept is not counted yet, or its guide not looked up or its reference audio not worked
 * out: until then it counts none of their files, and its recordings alone read as all of it (Carl, 2026-12-02).
 */
export function saveProgressOf(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>): { here: number; total: number } | 'checking' {
  let here = 0;
  let total = 0;
  for (const unitId of unitIds) {
    const u = counted.get(unitId);
    if (!u?.reason || u.studyUnknown || u.refUnknown || u.textUnknown) return 'checking';
    here += u.here + u.studyHere + u.refHere + u.textHere;
    total += u.audio + u.studyTotal + u.refTotal + u.textTotal;
  }
  return { here: Math.min(here, total), total };
}

export const saveComplete = (p: { here: number; total: number } | 'checking'): boolean => p !== 'checking' && p.here >= p.total;

/**
 * Whether the room is to be asked for this save now: it has not been, it waits or moves, and this phone has worked out what
 * each of its passages needs (`workedOut`: each guide looked up and its reference audio worked out, with the library files
 * they lack), or `NEARBY_SAVE_SETTLE_MS` has passed since it was asked for. A session asks for what the save names when it
 * begins, so one that met the teammate before then asked for the passages' recordings alone (Carl, 2026-12-02).
 *
 * A save that needs text this phone lacks asks at once: only that text says what its passages need, so waiting would work
 * nothing out. Once a session brought it (`saveAfter`), it asks again for the files, after `NEARBY_SAVE_TEXT_SETTLE_MS`.
 */
export function saveAskDue(save: NearbySave, workedOut: ReadonlySet<string>, now: number): boolean {
  if (save.asked !== null || !waitingOrMoving(save)) return false;
  const waited = now - save.since;
  if (waited >= NEARBY_SAVE_SETTLE_MS) return true;
  if (save.text === 'working') return false;
  if (save.text && !save.text.asked) return true;
  if (save.text && waited < NEARBY_SAVE_TEXT_SETTLE_MS) return false;
  return save.unitIds.every((u) => workedOut.has(u));
}

/**
 * The text a save from a teammate's phone waits for, of what this phone lacks: what that phone said it holds (`offered`),
 * and what the save it goes on from still waited for. Where it described nothing that the person's choice just added
 * (`added`), all of that: it may have it. Never the rest of what is lacking, which nobody here may hold: a save would end
 * short of done for it.
 */
export function saveTextFrom(o: { lacking: readonly string[]; added: readonly string[]; offered: Pick<ReadonlyMap<string, unknown>, 'has'>; still: readonly string[] }): string[] {
  const more = new Set(o.added.some((h) => o.offered.has(h)) ? o.still : [...o.still, ...o.added]);
  return o.lacking.filter((h) => o.offered.has(h) || more.has(h));
}

/**
 * The text a save still needs, once worked out and as it comes, whatever brings it: the same save where nothing changed. One
 * found to need none is as any other.
 */
export function saveTextAre(save: NearbySave, left: readonly string[]): NearbySave {
  const { text, ...rest } = save;
  if (text === undefined) return save;
  if (text === 'working') return left.length === 0 ? rest : { ...rest, text: { left, asked: false } };
  return left.length === text.left.length ? save : { ...rest, text: { ...text, left } };
}

/** Text the save needs was not asked for yet: the files its passages are known to need are not all of them. */
function saveTextWaits(save: NearbySave): boolean {
  return waitingOrMoving(save) && (save.text === 'working' || save.text?.asked === false);
}

/**
 * A save's parts as its sheet counts them (`partsFromTeammate`), or 'checking' while its total is not known. In Carl's test
 * of 2026-12-29 a phone that had just joined offline showed no total for a book of 442 files until the last had come. While
 * the save goes on, there is no total:
 * - until its teammate's phone has said what it holds, early in their first session over Wi-Fi: until then only what came
 *   counts, and "100 of 100" reads as all of it;
 * - while this phone works out what the passages need, `NEARBY_SAVE_SETTLE_MS` at most, since one may never be worked out;
 * - while every file known of is here, which would read as finished, and more may be named: text is to come
 *   (`saveTextWaits`), or what that phone holds was last heard before the save, as in an earlier session, and it may hold
 *   more since. Known files still to come are counted meanwhile: more only adds to them.
 */
export function saveCounts(save: NearbySave, parts: DownloadParts, holds: TeammateHolds, now: number): DownloadParts | 'checking' {
  if (!waitingOrMoving(save)) return parts;
  if (holds.library === undefined || saveNeedsWait(save, holds.workedOut, now)) return 'checking';
  const { here, total } = partsTotal(parts);
  const mayNameMore = saveTextWaits(save) || holds.heardAt === undefined || holds.heardAt < save.since;
  return here >= total && mayNameMore ? 'checking' : parts;
}

/** This phone is still working out what the save's passages need: time alone ends it, `NEARBY_SAVE_SETTLE_MS` on. */
export function saveNeedsWait(save: NearbySave, workedOut: ReadonlySet<string>, now: number): boolean {
  return waitingOrMoving(save) && now - save.since < NEARBY_SAVE_SETTLE_MS && !save.unitIds.every((u) => workedOut.has(u));
}

/**
 * Whether the save's text is no reason to hold back "done": it needs none, or all of it is here and, while the save goes on,
 * the room was asked since for the files it names.
 */
function textDone(save: NearbySave): boolean {
  if (save.text === undefined) return true;
  if (save.text === 'working' || save.text.left.length > 0) return false;
  return !waitingOrMoving(save) || (save.text.asked && save.asked !== null);
}

/** What Continue saves of a save that stopped: its passages still to come, or all of them while text no passage counts is missing. */
export function saveRest(save: NearbySave, counted: ReadonlyMap<string, KeptOffline>): readonly string[] {
  const short = save.text === 'working' || (save.text?.left.length ?? 0) > 0;
  return short ? save.unitIds : stillComing(save.unitIds, counted);
}

/**
 * A room's event, for the save under way. A session that begins with the teammate, or with a phone not yet named (a
 * responder learns who only at the end), is the save moving. A session with the teammate that ends: done when every file
 * is here, no room, or the rest missing after a whole session. One that ends short of done, whatever it moved (cut,
 * stalled, busy, a pipe that failed, either phone saying `bye`), waits on while the room meets the teammate again: the
 * teammate was there as it ended, and is out of range only once not heard for `NEARBY_SAVE_WAIT_MS` (`saveNow`). Every
 * such end read "went out of range" mid-way through Carl's offline save of Matthew, the phones inches apart, and the
 * transfer then went on and finished by itself (2026-12-02). A session that began before the save asked the room
 * (`sinceAsk` false) did not ask for all it needs, so short of done or no room it waits on too, for one that does.
 * Another teammate's session, or the room stopping, puts a moving save back to waiting.
 *
 * A save that needed text (`NearbySave.text`) has its first whole session for that text, and goes on after it, and after
 * each that brought more: a session brings text last, after the files, and asks for the files it names before it ends only
 * where both phones do (`files-after-docs`, 2026-12-23), as far as they were worked out by then. Each brings at least one
 * document, so it ends.
 */
export function saveAfter(held: NearbySave, e: NearbySaveRoomEvent, now: number, complete: boolean): NearbySave {
  if (!waitingOrMoving(held)) return held;
  if (e.t === 'busy') return e.key !== held.key ? held : { ...held, busy: true, ...(held.phase === 'waiting' ? {} : { phase: 'waiting' as const, at: now }) };
  // A session with that phone: it is busy with no other now.
  const { busy, ...rest } = held;
  const theirs = e.t === 'session' ? e.tag === held.tag || e.tag === null : e.t === 'ended' && e.key === held.key;
  const save: NearbySave = busy && theirs ? rest : held;
  const to = (phase: NearbySavePhase): NearbySave => (phase === save.phase ? save : { ...save, phase, at: now });
  switch (e.t) {
    case 'session':
      return e.tag === save.tag || e.tag === null ? to('moving') : save;
    case 'ended': {
      if (e.key !== save.key) return to('waiting');
      if (complete) return to('done');
      if (e.noRoom) return to('noRoom');
      // Its files waited for a faster link: never asked of that phone, so it waits for the tap that brings one, and is not
      // partial (2026-12-16).
      if (e.tap !== null) return withTap(to('waiting'), e.tap === 'there' ? 'there' : 'here');
      // Its turn was over: the rest comes from the same phone, once it has shared with the one that waited.
      if (e.turn) return withTap({ ...to('waiting'), busy: true }, undefined);
      const whole = e.sinceAsk && e.how === 'done';
      if (whole && save.text && save.text !== 'working' && (!save.text.asked || e.text > 0)) {
        return withTap({ ...save, phase: 'waiting', at: now, since: now, asked: null, text: { ...save.text, asked: true } }, undefined);
      }
      return withTap(to(whole ? 'partial' : 'waiting'), undefined);
    }
    case 'stopped':
      return to('waiting');
  }
}

/** The save with `tap` as given: the same save where it already is so. */
function withTap(save: NearbySave, tap: 'here' | 'there' | undefined): NearbySave {
  if (save.tap === tap) return save;
  if (tap !== undefined) return { ...save, tap };
  const { tap: _was, ...rest } = save;
  return rest;
}

/**
 * Whether the save starts a full-speed share with its teammate now (2026-12-16): its files wait for a faster link that this
 * phone's tap brings, and it has not started one. Only once: a share that brought no link leaves the save waiting, and
 * Stop, then the download again, starts another.
 */
export function saveShareDue(save: NearbySave): boolean {
  return waitingOrMoving(save) && save.tap === 'here' && save.shared !== true;
}

/**
 * As time passes: a save whose files are all here is done, whatever brought them (the server once online, another
 * teammate, the counts catching up after its session); one waiting while its teammate is out of range ends as gone once `NEARBY_SAVE_WAIT_MS` has passed since the
 * later of the ask and the last time the teammate was heard. Null once an outcome has been shown long enough.
 */
export function saveNow(save: NearbySave, now: number, complete: boolean, lastHeard: number | null): NearbySave | null {
  // Counts catch up a moment after a session ends, so a save said to be partial may turn out done.
  if (save.phase !== 'done' && complete && textDone(save)) return { ...save, phase: 'done', at: now };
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

/**
 * What the quiet room's sessions are doing for this phone's files, for a book whose kept passages still wait for them
 * (2026-11-30, Carl's offline test of Share nearby): the book said "Waiting for a teammate's phone" whether files were
 * coming that moment or had stopped long before, and nothing restarted them. A session with a teammate is `meeting`,
 * with how many files it brought and when the last came, so a link gone quiet shows as a last file minutes ago. One
 * that ended short of done says how, for a while: `cut` (the link went, or the teammate stopped; the room tries again
 * by itself), `capped` (the session's share while LangQuest is open was used, and the rest waits for the next
 * meeting), `turn` (another phone waited, so it goes next and the rest comes after), `noRoom`. A session that ended done says nothing here: the book's own counts say what came.
 */
type TransferPhase = 'meeting' | 'cut' | 'capped' | 'turn' | 'noRoom';

export interface TeammateTransfer {
  phase: TransferPhase;
  /** The teammate, as far as known: a responder learns who only as the session ends. */
  key: string | null;
  tag: string | null;
  profileId: string | null;
  /** Files this phone got in the session: recordings and library files. */
  got: number;
  /** When the last of them came; null before the first. */
  lastFileAt: number | null;
  /** When the phase began. */
  at: number;
}

/** What the room says, as far as the transfer reads it. `cut`: the session was cut partway (sync's `cutPartway`). */
export type TransferRoomEvent =
  | { t: 'session'; tag: string | null; key: string | null; profileId: string | null }
  | { t: 'progress'; got: number }
  | { t: 'ended'; tag: string | null; key: string | null; profileId: string | null; got: number; cut: boolean; capped: boolean; turn?: boolean; noRoom: boolean }
  | { t: 'stopped' };

/** A room's event, for what its sessions are doing for this phone's files. */
export function transferAfter(t: TeammateTransfer | null, e: TransferRoomEvent, now: number): TeammateTransfer | null {
  switch (e.t) {
    case 'session':
      return { phase: 'meeting', key: e.key, tag: e.tag, profileId: e.profileId, got: 0, lastFileAt: null, at: now };
    case 'progress':
      return t?.phase === 'meeting' && e.got > t.got ? { ...t, got: e.got, lastFileAt: now } : t;
    case 'ended': {
      const meeting = t?.phase === 'meeting' ? t : null;
      const phase: TransferPhase | null = e.noRoom ? 'noRoom' : e.cut ? 'cut' : e.turn ? 'turn' : e.capped ? 'capped' : null;
      if (!phase) return null;
      const got = Math.max(e.got, meeting?.got ?? 0);
      return {
        phase, key: e.key ?? meeting?.key ?? null, tag: e.tag ?? meeting?.tag ?? null, profileId: e.profileId ?? meeting?.profileId ?? null,
        got, lastFileAt: got > (meeting?.got ?? 0) ? now : meeting?.lastFileAt ?? null, at: now
      };
    }
    case 'stopped':
      // The room stopped: no session goes on, and nobody is heard to say more of it.
      return t?.phase === 'meeting' ? null : t;
  }
}

/** While files come, the Map hears of them this often (`nearbySaveProgress`). */
export const NEARBY_SAVE_PROGRESS_MS = 2_000;

/** As time passes: how a session ended is said for `NEARBY_SAVE_SHOWN_MS`, then goes. A session under way stays. */
export function transferNow(t: TeammateTransfer | null, now: number): TeammateTransfer | null {
  return t && t.phase !== 'meeting' && now - t.at >= NEARBY_SAVE_SHOWN_MS ? null : t;
}

/** Files are coming from a teammate's phone now: a session under way has brought at least one. */
export const transferMoving = (t: TeammateTransfer | null): boolean => t?.phase === 'meeting' && t.got > 0;

/**
 * These passages are coming already: every one is kept here, and a session is bringing files from a teammate's phone. A
 * download from a teammate would add nothing, since a session asks for all that kept passages lack, so none is offered
 * and the progress shows in its place (Carl's test of three phones, 2026-12-23: "Download from Sam's phone" stood beside
 * "Getting files from Sam's phone"). With a passage not kept, a download still adds it.
 */
export function comingAlready(unitIds: readonly string[], keptUnits: ReadonlySet<string>, t: TeammateTransfer | null): boolean {
  return transferMoving(t) && unitIds.length > 0 && unitIds.every((u) => keptUnits.has(u));
}

/**
 * A session under way with this teammate, as a save reads one (`saveAfter`): under its tag, or with a phone not named yet. A
 * save tapped while one moves files begins moving, not waiting for a session that already began (2026-12-02).
 */
export function meetingWith(t: TeammateTransfer | null, teammate: { key: string; tag: string }): boolean {
  return t?.phase === 'meeting' && (t.key === teammate.key || t.tag === teammate.tag || t.tag === null);
}

/**
 * Teammates heard, with the one in a session under way heard now (2026-12-02): the room stops scanning for a session and its
 * list goes quiet, so the last hearing would be the session's start, and a save waiting on that teammate read "went out of
 * range" two minutes on, the files still coming.
 */
export function heardWithSession(heard: ReadonlyMap<string, NearbyInRange>, t: TeammateTransfer | null, now: number): ReadonlyMap<string, NearbyInRange> {
  if (t?.phase !== 'meeting' || t.key === null || t.tag === null) return heard;
  const h = heard.get(t.key);
  if (h && h.at >= now) return heard;
  return new Map(heard).set(t.key, { tag: t.tag, profileId: h?.profileId ?? t.profileId, at: now });
}

/** How long a session that has brought no file goes before a book says it is under way. */
export const NEARBY_TRANSFER_QUIET_MS = 20_000;

/**
 * Whether a book shows the transfer now. A session that has brought no file shows only once it has gone on
 * `NEARBY_TRANSFER_QUIET_MS`, a first file slow or stuck: the quiet room meets teammates every few minutes, mostly for
 * seconds and no file, and a line that came and went with each moved the chapters under a thumb (LAN-253's rule).
 */
export function transferShown(t: TeammateTransfer | null, now: number): t is TeammateTransfer {
  return !!t && (t.phase !== 'meeting' || t.got > 0 || now - t.at >= NEARBY_TRANSFER_QUIET_MS);
}

/**
 * The passages of these that are kept and not all here: what the book still waits for, and what "Try again" asks a
 * teammate's phone for.
 */
export function stillComing(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>): string[] {
  return unitIds.filter((unitId) => {
    const u = counted.get(unitId);
    return !!u?.reason && !u.ready;
  });
}

/** The catalog keys of the transfer's line, by what it says: a title and a line under it, with `{{name}}`, and `{{ago}}` for the last file. */
const TRANSFER_WORDS = {
  meeting: { title: 'nearby.transfer.meetingTitle', sub: 'nearby.save.movingSub' },
  getting: { title: 'nearby.transfer.gettingTitle', sub: 'nearby.transfer.lastFile' },
  cut: { title: 'nearby.transfer.cutTitle', sub: 'nearby.transfer.cutSub' },
  capped: { title: 'nearby.transfer.cappedTitle', sub: 'nearby.transfer.cappedSub' },
  turn: { title: 'nearby.transfer.cappedTitle', sub: 'nearby.save.busySub' },
  noRoom: { title: 'nearby.save.noRoomTitle', sub: 'nearby.save.noRoomSub' }
} as const;

/**
 * What the transfer's line says (`TRANSFER_WORDS`), and whether it offers "Try again": a save from that teammate's phone
 * (`useNearbySaveStart`), which the room meets at once, past its back-off, and whose files have no limit. Not with no
 * room, which a try would not change, nor while a session is under way, nor for a teammate not known, nor after a turn:
 * a try would take the place of the phone that waited.
 */
export function transferWords(t: TeammateTransfer): (typeof TRANSFER_WORDS)[keyof typeof TRANSFER_WORDS] & { retry: boolean } {
  const retry = t.key !== null;
  switch (t.phase) {
    case 'meeting':
      return { ...(t.got > 0 ? TRANSFER_WORDS.getting : TRANSFER_WORDS.meeting), retry: false };
    case 'cut':
      return { ...TRANSFER_WORDS.cut, retry };
    case 'capped':
      return { ...TRANSFER_WORDS.capped, retry };
    case 'turn':
      return { ...TRANSFER_WORDS.turn, retry: false };
    case 'noRoom':
      return { ...TRANSFER_WORDS.noRoom, retry: false };
  }
}

/**
 * Whether Bible audio of these kept passages comes only once this phone is online: offline, a passage's reference audio
 * that cannot come now (`refUnavailable`) is Bible Brain's, whose license keeps it from moving between phones
 * (docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md). Online it is a link that
 * failed or a source that only streams, which a connection will not bring.
 */
export function bibleAudioLater(unitIds: readonly string[], counted: ReadonlyMap<string, KeptOffline>, offline: boolean): boolean {
  return offline && unitIds.some((unitId) => (counted.get(unitId)?.refUnavailable ?? 0) > 0);
}

/**
 * A save's words as a book's download (docs/book-download-plan.md, Carl, 2026-12-01): a title and a line under it, by
 * phase, with `{{name}}`, `{{what}}`, and `{{here}}` and `{{total}}`, the files here of all. Under way, what to do
 * meanwhile; ended, what is left and how it comes, so the line under a result says what the person can do.
 */
export const SAVE_DOWNLOAD_WORDS = {
  waiting: { title: 'nearby.save.waitingTitle', sub: 'nearby.save.keepClose' },
  moving: { title: 'nearby.save.movingTitle', sub: 'nearby.save.keepClose' },
  done: { title: 'nearby.save.doneTitle', sub: 'nearby.save.doneSub' },
  partial: { title: 'nearby.save.partialTitle', sub: 'nearby.save.partialSub' },
  gone: { title: 'nearby.save.goneTitle', sub: 'nearby.save.goneSub' },
  noRoom: { title: 'nearby.save.noRoomTitle', sub: 'nearby.save.noRoomCountSub' }
} as const satisfies Record<NearbySavePhase, { title: string; sub: string }>;

/**
 * A save's words (`SAVE_DOWNLOAD_WORDS`); where it ended done or partial while its Bible audio comes only online
 * (`bibleAudioLater`), a line under it that says so (Carl, 2026-12-03): Matthew said it was on the phone, and once online
 * the phone downloaded many of its files again, with nothing to say why.
 */
export function saveDownloadWords(phase: NearbySavePhase, bibleLater: boolean, tap?: NearbySave['tap'], busy = false): SaveWords {
  if (bibleLater && (phase === 'done' || phase === 'partial')) return BIBLE_LATER_WORDS[phase];
  // Its files wait for the teammate to tap Share recordings (2026-12-16).
  if (phase === 'waiting' && busy) return BUSY_WORDS;
  if (phase === 'waiting' && tap === 'there') return TAP_THERE_WORDS;
  return SAVE_DOWNLOAD_WORDS[phase];
}
const BUSY_WORDS = { title: 'nearby.save.waitingTitle', sub: 'nearby.save.busySub' } as const;
const TAP_THERE_WORDS = { title: 'nearby.save.waitingTitle', sub: 'nearby.save.tapThereSub' } as const;
const BIBLE_LATER_WORDS = {
  done: { title: 'nearby.save.doneTitle', sub: 'nearby.save.doneBibleLaterSub' },
  partial: { title: 'nearby.save.partialTitle', sub: 'nearby.save.partialBibleLaterSub' }
} as const;
type SaveWords = (typeof SAVE_DOWNLOAD_WORDS)[NearbySavePhase] | (typeof BIBLE_LATER_WORDS)[keyof typeof BIBLE_LATER_WORDS] | typeof TAP_THERE_WORDS | typeof BUSY_WORDS;
