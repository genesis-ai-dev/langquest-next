import { cutPartway, nearbyKeepOf, nearbyLibraryKeyOf, type NearbyKeep, type NearbyLibraryHeld, type NearbyRoomEvent, type NearbySessionReport } from '@langquest-next/sync/nearby';
import { teammateDownloadIs } from '../sync/bookDownload';
import type { NearbyLanguage } from '../sync/useLanguage';
import { cardsNow } from './nearbyCards';
import {
  askedLibraryOf, askedUnitsOf, heardWithSession, holdersOf, inRangeNow, meetingWith, needsSettled, NEARBY_SAVE_PROGRESS_MS, NEARBY_SAVE_SETTLE_MS, NEARBY_SAVE_TEXT_SETTLE_MS, saveAfter, saveAskDue, saveAsks, saveNow, saveShareDue, saveTextAre,
  transferAfter, transferNow, type LibraryPart, type NearbyHolder, type NearbyInRange, type NearbySave, type TeammateTransfer
} from './nearbySaveModel';
import { answeredBusy } from './nearbyRunModel';
import { startShareRun } from './shareRun';

/**
 * Saving passages from a teammate's phone on the Map
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md): what the quiet room
 * (useNearbyWhileOpen.native.ts) has heard, kept for the Map, and the one save under way. The room
 * tells this store who it hears and how each session ended; the store reads, at the room's start
 * and after each session, the lists of passages teammates hold whole (`nearbyUnits`) and the
 * passages this phone holds whole, and the Map reads it (useNearbySave.native.ts). One save at a
 * time: its passages are what `NearbyFilesPlatform.asked` gives a session, first and outside the
 * 100 MB limit, and its teammate is the room's ask. Nothing here outlives the app: a save cut by a
 * restart has kept its passages offline, which bring their files at the next meeting as any kept
 * passage's do. And what the room's sessions are doing for this phone's files (`transfer`), so a
 * book still waiting for them says whether they are coming now, or how they stopped (2026-11-30).
 * A save asks the room only once this phone has worked out what its passages need, or after
 * `NEARBY_SAVE_SETTLE_MS` (`saveAskDue`, Carl, 2026-12-02), since a session asks for what the save
 * names when it begins. A save that needs text this phone lacks asks for that first, and once a session brought it asks
 * again for the files it names (`NearbySave.text`, Carl, 2026-12-22). Where its files wait for a faster link that this phone's tap brings (an iPhone saving from an
 * Android), it starts the full-speed share with that teammate, once, as Share recordings would (`saveShareDue`, 2026-12-16).
 */

/** What the room can be asked: meet this teammate now, or no longer. */
export interface NearbySaveRoom {
  ask(key: string | null): void;
  letGo(key: string): void;
}

export interface NearbySaveState {
  /** `<org>/<language>` of the running room, which the lists and `heldHere` are for; null while no room runs. */
  where: string | null;
  /** Teammates heard this run, by install key, with when they were last heard. */
  heard: ReadonlyMap<string, NearbyInRange>;
  /** Each teammate's passages held whole, as it last said them. */
  lists: ReadonlyMap<string, ReadonlySet<string>>;
  /** Each teammate's library files, by the start of each key, as it last said them (`nearbyLibHeld`, 2026-12-01). */
  libLists: ReadonlyMap<string, ReadonlySet<string>>;
  /** Of those, the sizes each teammate's phone said, by the same start of each key, where it said (`lib-held-sizes`, 2026-12-16). */
  libSizes: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** When each said them, by this phone's clock: a save's count waits for a list heard since it began (`saveCounts`). */
  libHeard: ReadonlyMap<string, number>;
  /** What each kept passage lacks of the library, by key (`nearbyLibraryNeeds.native.ts`), as last worked out. */
  libLacking: ReadonlyMap<string, readonly string[]>;
  /** The row of a download's sheet each of `libLacking`'s keys counts in, key for key (`libraryNeedsOf`). */
  libParts: ReadonlyMap<string, readonly LibraryPart[]>;
  /** The kept passages whose guide was looked up and reference audio worked out when `libLacking` was: it is whole for these. */
  libWorkedOut: ReadonlySet<string>;
  /** Teammates whose phone holds text this phone lacks and its person's choice includes (`nearbyText.native.ts`), by install key. */
  textFrom: ReadonlySet<string>;
  /** The passages this phone holds whole; null until known. */
  heldHere: ReadonlySet<string> | null;
  save: NearbySave | null;
  /** The session under way with a teammate, or how the last ended short of done (`transferAfter`), in `transferWhere`'s language. */
  transfer: TeammateTransfer | null;
  /** `<org>/<language>` of the room whose session `transfer` is: it outlives the room's stop, as an outcome is shown a while. */
  transferWhere: string | null;
}

const START: NearbySaveState = {
  where: null, heard: new Map(), lists: new Map(), libLists: new Map(), libSizes: new Map(), libHeard: new Map(), libLacking: new Map(), libParts: new Map(), libWorkedOut: new Set(), textFrom: new Set(), heldHere: null,
  save: null, transfer: null, transferWhere: null
};
let state: NearbySaveState = START;
let room: NearbySaveRoom | null = null;
/** When the session under way began, so its end says whether it began after the save asked the room. */
let sessionBegan: number | null = null;
/** Asks the room for a save held until `NEARBY_SAVE_SETTLE_MS` or `NEARBY_SAVE_TEXT_SETTLE_MS`, whatever else happens meanwhile. */
let settleTimer: ReturnType<typeof setTimeout> | null = null;
/** Counts the saves started: the text worked out for one that has ended is not another's. */
let started = 0;
const listeners = new Set<() => void>();
let holdersCache: { from: NearbySaveState; at: number; holders: Map<string, NearbyHolder> } | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

function set(next: NearbySaveState): void {
  if (next === state) return;
  const before = state.save;
  state = next;
  // The room's ask follows the save: held while it waits or moves, withdrawn once it ends.
  if (before && saveAsks(before) && !(next.save && saveAsks(next.save) && next.save.key === before.key)) room?.ask(null);
  // One download at a time, whether from the server or a teammate's phone (docs/book-download-plan.md).
  const s = next.save;
  teammateDownloadIs(s && saveAsks(s) ? { orgId: s.orgId, languageId: s.languageId, what: s.what } : null);
  watch();
  for (const hear of listeners) hear();
}

/**
 * Every 15 seconds while anything can change with time alone: a teammate leaving range, a save waiting or showing its outcome,
 * how a transfer ended going.
 */
function watch(): void {
  const busy = state.heard.size > 0 || state.save !== null || state.transfer !== null;
  if (busy && !ticker) ticker = setInterval(() => nearbySaveTick(Date.now(), false), 15_000);
  if (!busy && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

export function onNearbySave(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

export function nearbySaveState(): NearbySaveState {
  return state;
}

/** Which teammate in range holds each passage this phone lacks, worked out once per change and as teammates leave range. */
export function nearbyHolders(now: number): ReadonlyMap<string, NearbyHolder> {
  const c = holdersCache;
  if (c && c.from === state && now - c.at < 15_000) return c.holders;
  const saving = state.save && saveAsks(state.save) ? new Set(state.save.unitIds) : new Set<string>();
  const holders = holdersOf(state.lists, inRangeNow(state.heard, now), state.heldHere, saving, { lists: state.libLists, lacking: state.libLacking, prefix: nearbyLibraryKeyOf });
  holdersCache = { from: state, at: now, holders };
  return holders;
}

/** The passages of a language the save under way asks for (`NearbyFilesPlatform.asked`). */
export function askedUnitsFor(orgId: string, languageId: string): ReadonlySet<string> {
  return askedUnitsOf(state.save, orgId, languageId);
}

/** The library files the save under way asks for, by key (`NearbyFilesPlatform.askedLibrary`, 2026-12-01). */
export function askedLibraryFor(orgId: string, languageId: string): ReadonlySet<string> {
  const units = askedUnitsOf(state.save, orgId, languageId);
  return units.size === 0 ? NO_KEYS : askedLibraryOf([...units], state.libLacking);
}
const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * What each kept passage lacks of the library, worked out again (`useLibraryNeedsWatch`), and the passages it is whole for:
 * the offers follow it, and a save holding its ask asks once its passages are all worked out.
 */
export function nearbyLibraryNeedsAre(
  next: ReadonlyMap<string, readonly string[]>, workedOut: ReadonlySet<string>, parts: ReadonlyMap<string, readonly LibraryPart[]> = new Map(), kept = 0
): void {
  keptCounted = kept;
  if (!sameNeeds(state.libLacking, next) || !sameNeeds(state.libParts, parts) || !sameSet(state.libWorkedOut, workedOut)) {
    needsMoved = Date.now();
    set({ ...state, libLacking: next, libParts: parts, libWorkedOut: workedOut });
  }
  askWhenDue(Date.now());
}

/** How many passages this phone keeps, as the needs were last worked out, and when what they need last changed. */
let keptCounted = 0;
let needsMoved = 0;

/** A session's documents came this long ago: whether what the kept passages need of them is worked out (`needsSettled`, sync's `settled`). */
export function libraryNeedsSettled(waitedMs: number): boolean {
  return needsSettled({ waitedMs, kept: keptCounted, workedOut: state.libWorkedOut.size, quietMs: Date.now() - needsMoved });
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

/** The save's ask goes to the room once it is due (`saveAskDue`), once. */
function askWhenDue(now: number): void {
  const { save } = state;
  if (!save || !saveAskDue(save, state.libWorkedOut, now)) return;
  set({ ...state, save: { ...save, asked: now } });
  room?.ask(save.key);
}

/** While the save holds its ask, a timer for the next moment that time alone makes it due. */
function askLater(): void {
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = null;
  const { save } = state;
  if (!save || !saveAsks(save) || save.asked !== null) return;
  const now = Date.now();
  const next = [NEARBY_SAVE_TEXT_SETTLE_MS, NEARBY_SAVE_SETTLE_MS].map((ms) => save.since + ms).find((at) => at > now);
  if (next !== undefined) settleTimer = setTimeout(() => { askWhenDue(Date.now()); askLater(); }, next - now);
}

/** The text the save under way still needs, as worked out or as it comes: known, it may ask the room now. */
export function nearbySaveTextAre(left: readonly string[]): void {
  const { save } = state;
  if (!save) return;
  const next = saveTextAre(save, left);
  if (next !== save) set({ ...state, save: next });
  askWhenDue(Date.now());
}

/** The teammates whose phone holds text this phone lacks, as the room of this language last worked it out. */
export function nearbyTextFromAre(where: string, keys: readonly string[]): void {
  const next = new Set(keys);
  if (state.where === where && !sameSet(state.textFrom, next)) set({ ...state, textFrom: next });
}

function sameNeeds(a: ReadonlyMap<string, readonly string[]>, b: ReadonlyMap<string, readonly string[]>): boolean {
  if (a.size !== b.size) return false;
  for (const [unitId, keys] of a) {
    const other = b.get(unitId);
    if (!other || other.length !== keys.length || keys.some((k, i) => k !== other[i])) return false;
  }
  return true;
}

async function readFacts(open: NearbyLanguage, orgId: string, languageId: string): Promise<void> {
  const where = `${orgId}/${languageId}`;
  const keep = nearbyKeepOf(open.client, { orgId, streamId: languageId });
  const [kept, held, library] = await Promise.all([
    keep.unitsHeld?.() ?? Promise.resolve([]), open.moves?.unitsHeld?.() ?? Promise.resolve(null), keep.libraryHeld?.() ?? Promise.resolve([])
  ]);
  if (state.where !== where) return;
  set({ ...state, lists: new Map(kept.map((u) => [u.key, new Set(u.units)])), ...libraryFacts(library), heldHere: held ? new Set(held) : null });
}

/**
 * What teammates' phones said they hold of the library, as the store keeps it: by install key, the files, their sizes and
 * when it said so. Every session says it now (`lib-list`, 2026-12-29), mostly unchanged: the same lists stay the same maps,
 * so the Map's offers, which read every guide of a book, are not worked out again for nothing.
 */
function libraryFacts(library: readonly NearbyLibraryHeld[]): Pick<NearbySaveState, 'libLists' | 'libSizes' | 'libHeard'> {
  const { libLists, libSizes } = state;
  const lists = new Map<string, ReadonlySet<string>>();
  const sizes = new Map<string, ReadonlyMap<string, number>>();
  for (const l of library) {
    const files = new Set(l.files);
    const sized = new Map(l.files.flatMap((f, i): [string, number][] => ((l.sizes?.[i] ?? 0) > 0 ? [[f, l.sizes![i]!]] : [])));
    const [was, wasSized] = [libLists.get(l.key), libSizes.get(l.key)];
    const same = !!was && sameSet(was, files) && !!wasSized && wasSized.size === sized.size && [...sized].every(([f, n]) => wasSized.get(f) === n);
    lists.set(l.key, same ? was : files);
    sizes.set(l.key, same ? wasSized : sized);
  }
  const unchanged = lists.size === libLists.size && [...lists].every(([key, files]) => libLists.get(key) === files);
  return { libLists: unchanged ? libLists : lists, libSizes: unchanged ? libSizes : sizes, libHeard: new Map(library.map((l) => [l.key, l.at])) };
}

/**
 * A room's `keep` that says so here as soon as a teammate's phone has said what it holds of the library, early in a
 * session (`lib-held`), and again once text that came names more. Read only as the session ended, a save from a phone met
 * for the first time had no total until its last file (Carl, 2026-12-29). `failed` notes a list that could not be read again:
 * it is kept, so that costs the sheet its total until the session ends, and never the session.
 */
export function keepTellingSave(keep: NearbyKeep, orgId: string, languageId: string, failed: (e: unknown) => void): NearbyKeep {
  const { noteLibraryHeld, libraryHeld } = keep;
  if (!noteLibraryHeld || !libraryHeld) return keep;
  return {
    ...keep,
    noteLibraryHeld: async (record) => {
      await noteLibraryHeld.call(keep, record);
      const library = await libraryHeld.call(keep).catch((e: unknown) => { failed(e); return null; });
      if (library && state.where === `${orgId}/${languageId}`) set({ ...state, ...libraryFacts(library) });
    }
  };
}

/**
 * The quiet room started in this language: it can be asked, and what teammates hold is read, which the answer waits on
 * (the caller notes its failure; this module stays light, since the phone's nearby files read it). A save waiting here
 * is asked for again.
 */
export function nearbySaveRoomStarted(r: NearbySaveRoom, open: NearbyLanguage, orgId: string, languageId: string): Promise<void> {
  room = r;
  const where = `${orgId}/${languageId}`;
  set({ ...state, where, ...(state.where === where ? {} : { heard: new Map(), lists: new Map(), libLists: new Map(), libSizes: new Map(), libHeard: new Map(), textFrom: new Set(), heldHere: null }) });
  const { save } = state;
  if (save && saveAsks(save) && save.asked !== null && `${save.orgId}/${save.languageId}` === where) r.ask(save.key);
  else askWhenDue(Date.now());
  return readFacts(open, orgId, languageId);
}

/** The quiet room stopped: nobody is heard, and nothing is offered, until it runs again. A save under way waits for it. */
export function nearbySaveRoomStopped(): void {
  room = null;
  sessionBegan = null;
  const now = Date.now();
  const save = state.save ? saveAfter(state.save, { t: 'stopped' }, now, false) : null;
  // How the last session ended stays a while, for the language it was in; a session under way ends with the room.
  const transfer = transferAfter(state.transfer, { t: 'stopped' }, now);
  set({ ...START, save, libLacking: state.libLacking, libParts: state.libParts, libWorkedOut: state.libWorkedOut, ...(transfer ? { transfer, transferWhere: state.transferWhere } : {}) });
}

/**
 * What the room said, with who is who (`nearbyNames`: install key to person). After a session, what teammates hold is read
 * again, which the answer waits on.
 */
export function nearbySaveHeard(e: NearbyRoomEvent, names: ReadonlyMap<string, string>, open: NearbyLanguage, orgId: string, languageId: string): Promise<void> {
  const now = Date.now();
  if (e.t === 'teammates') {
    const heard = new Map(state.heard);
    for (const seen of e.seen) if (seen.key) heard.set(seen.key, { tag: seen.tag, profileId: names.get(seen.key) ?? heard.get(seen.key)?.profileId ?? null, at: now });
    set({ ...state, heard });
    return DONE;
  }
  if (e.t === 'session') {
    sessionBegan = now;
    // Who it is with, where the tag is one heard: a responder learns who only as the session ends.
    const key = e.tag === null ? null : [...state.heard].find(([, h]) => h.tag === e.tag)?.[0] ?? null;
    const transfer = transferAfter(state.transfer, { t: 'session', tag: e.tag, key, profileId: key ? state.heard.get(key)?.profileId ?? null : null }, now);
    set({ ...state, transfer, transferWhere: state.where, ...(state.save ? { save: saveAfter(state.save, { t: 'session', tag: e.tag }, now, false) } : {}) });
    return DONE;
  }
  if (e.t === 'ended') {
    const { report } = e;
    const peer = report.peer;
    const heard = new Map(state.heard);
    if (peer?.installKey && peer.tag) heard.set(peer.installKey, { tag: peer.tag, profileId: peer.profileId ?? heard.get(peer.installKey)?.profileId ?? null, at: now });
    const asked = state.save?.asked ?? null;
    const sinceAsk = asked !== null && sessionBegan !== null && sessionBegan >= asked;
    sessionBegan = null;
    const key = peer?.installKey ?? null;
    // Turned away before Hello, so only its tag says who: the save waits, and says that phone is busy.
    const turnedAway = answeredBusy(report) ? [...state.heard].find(([, h]) => h.tag === e.tag)?.[0] ?? null : null;
    const save = state.save && turnedAway !== null ? saveAfter(state.save, { t: 'busy', key: turnedAway }, now, false) : state.save
      ? saveAfter(state.save, { t: 'ended', key, how: report.ended.how, noRoom: report.files.noRoom, sinceAsk, tap: report.files.waiting?.tap ?? null, text: report.topUp?.kept ?? 0, turn: report.files.turn === true }, now, false)
      : null;
    const transfer = transferAfter(state.transfer, {
      t: 'ended', tag: peer?.tag || e.tag, key: peer?.installKey ?? null, profileId: peer?.profileId ?? null, got: filesGot(report),
      cut: cutPartway(report), capped: report.files.capped, turn: report.files.turn === true, noRoom: report.files.noRoom
    }, now);
    set({ ...state, heard, save, transfer, transferWhere: state.where });
    // The room lets its ask go once a session with that teammate ends done or moves a recording (`NearbyRoom.ask`). A save
    // still standing after one (cut short, or begun before the save asked) asks again, past the back-off of the cut, as
    // "Try again" would (2026-12-02).
    if (save && saveAsks(save) && save.asked !== null && key === save.key && (report.ended.how === 'done' || report.files.got > 0)) room?.ask(save.key);
    // One whose text came holds its ask again, until the files that text names are worked out.
    askLater();
    shareWhenDue();
    return readFacts(open, orgId, languageId);
  }
  return DONE;
}

const DONE = Promise.resolve();

/**
 * The save's files wait for a faster link that this phone's tap brings: the full-speed share with its teammate starts,
 * once, as Share recordings would (2026-12-16). Its room calls the teammate (`NearbyRoom`'s `callFor`), and the save asks
 * it again as it starts.
 */
function shareWhenDue(): void {
  const { save } = state;
  if (!save || !saveShareDue(save)) return;
  set({ ...state, save: { ...save, shared: true } });
  startShareRun('recordings', [save.key]);
}

/** Files this phone got in a session: recordings and library files. */
const filesGot = (report: Readonly<NearbySessionReport>): number => report.files.got + (report.libraryFiles?.got ?? 0);

/**
 * A session's progress, as the room reports it: a file that came is the transfer moving, and when. The first at once, and
 * then at most every `NEARBY_SAVE_PROGRESS_MS`: each telling redraws the book's map and works its counts out again, which
 * on an Android took longer than the file did (docs/nearby-stability-plan.md). The session's end says the whole count.
 */
export function nearbySaveProgress(report: Readonly<NearbySessionReport>): void {
  const now = Date.now();
  const last = state.transfer?.phase === 'meeting' ? state.transfer.lastFileAt : null;
  if (last !== null && now >= last && now - last < NEARBY_SAVE_PROGRESS_MS) return;
  const transfer = transferAfter(state.transfer, { t: 'progress', got: filesGot(report) }, now);
  if (transfer !== state.transfer) set({ ...state, transfer });
}

/** The session under way with a teammate, or how the last ended short of done, where the running room is in this language. */
export function nearbyTransferFor(orgId: string, languageId: string): TeammateTransfer | null {
  return state.transferWhere === `${orgId}/${languageId}` ? state.transfer : null;
}

/**
 * Save these passages from this teammate's phone: the save under way, and the room asked to meet them at once. The
 * caller has kept the passages offline; `added` are those it kept that were not kept before, for Stop. `text`: the text
 * it needs from that phone, still being worked out (`saveTextOf`); left out, none.
 */
export function nearbySaveStart(o: {
  orgId: string; languageId: string; holder: NearbyHolder; what: string; unitIds: readonly string[]; added: readonly string[]; text?: Promise<readonly string[]>;
}): void {
  const { holder } = o;
  const now = Date.now();
  // Tapped while a session with that teammate moves files: it is moving now, and no 'session' will say so (2026-12-02).
  const meeting = state.transferWhere === `${o.orgId}/${o.languageId}` && meetingWith(state.transfer, holder);
  // A session with that teammate already left files waiting for a faster link (Share nearby's card): whose tap brings it.
  const waited = cardsNow().state.waiting.get(holder.key)?.tap ?? null;
  set({
    ...state,
    save: {
      orgId: o.orgId, languageId: o.languageId, key: holder.key, tag: holder.tag, profileId: holder.profileId, what: o.what, unitIds: [...o.unitIds], added: [...o.added],
      phase: meeting ? 'moving' : 'waiting', at: now, since: now, asked: null, ...(o.text ? { text: 'working' as const } : {}),
      ...(waited ? { tap: waited === 'there' ? 'there' : 'here' } : {})
    }
  });
  const mine = ++started;
  const textAre = (left: readonly string[]) => { if (mine === started) nearbySaveTextAre(left); };
  // Text that could not be worked out (the caller notes why) holds nothing back: the session asks for all this phone lacks anyway.
  void o.text?.then(textAre, () => textAre([]));
  askWhenDue(now);
  askLater();
  shareWhenDue();
}

/** Stop: the ask goes, and a session with that teammate ends. Answers the passages the save kept, which the caller lets go. */
export function nearbySaveStop(): readonly string[] {
  const { save } = state;
  if (!save) return [];
  started += 1;
  room?.letGo(save.key);
  set({ ...state, save: null });
  askLater();
  return saveAsks(save) ? save.added : [];
}

/** The outcome read: it goes. */
export function nearbySaveDismiss(): void {
  if (state.save && !saveAsks(state.save)) set({ ...state, save: null });
}

/**
 * Time passes, and the Map says whether every file of the save is here now (`complete`, false where it cannot tell): a
 * save done, gone or shown long enough moves on (`saveNow`), and teammates heard too long ago leave the offers.
 */
export function nearbySaveTick(now: number, complete: boolean): void {
  const { save } = state;
  // The teammate of a session under way is heard now, though the room's list goes quiet while it runs.
  const during = heardWithSession(state.heard, state.transfer, now);
  const next = save ? saveNow(save, now, complete, during.get(save.key)?.at ?? null) : null;
  const pruned = inRangeNow(during, now);
  const heard = pruned.size === during.size ? during : pruned;
  const transfer = transferNow(state.transfer, now);
  if (next !== save || heard !== state.heard || transfer !== state.transfer) set({ ...state, save: next, heard, transfer });
  askWhenDue(now);
}
