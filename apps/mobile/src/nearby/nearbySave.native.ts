import { nearbyKeepOf, type NearbyRoomEvent } from '@langquest-next/sync/nearby';
import type { NearbyLanguage } from '../sync/useLanguage';
import { askedUnitsOf, holdersOf, inRangeNow, saveAfter, saveAsks, saveNow, type NearbyHolder, type NearbyInRange, type NearbySave } from './nearbySaveModel';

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
 * passage's do.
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
  /** The passages this phone holds whole; null until known. */
  heldHere: ReadonlySet<string> | null;
  save: NearbySave | null;
}

const START: NearbySaveState = { where: null, heard: new Map(), lists: new Map(), heldHere: null, save: null };
let state: NearbySaveState = START;
let room: NearbySaveRoom | null = null;
const listeners = new Set<() => void>();
let holdersCache: { from: NearbySaveState; at: number; holders: Map<string, NearbyHolder> } | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

function set(next: NearbySaveState): void {
  if (next === state) return;
  const before = state.save;
  state = next;
  // The room's ask follows the save: held while it waits or moves, withdrawn once it ends.
  if (before && saveAsks(before) && !(next.save && saveAsks(next.save) && next.save.key === before.key)) room?.ask(null);
  watch();
  for (const hear of listeners) hear();
}

/** Every 15 seconds while anything can change with time alone: a teammate leaving range, a save waiting or showing its outcome. */
function watch(): void {
  const busy = state.heard.size > 0 || state.save !== null;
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
  const holders = holdersOf(state.lists, inRangeNow(state.heard, now), state.heldHere, saving);
  holdersCache = { from: state, at: now, holders };
  return holders;
}

/** The passages of a language the save under way asks for (`NearbyFilesPlatform.asked`). */
export function askedUnitsFor(orgId: string, languageId: string): ReadonlySet<string> {
  return askedUnitsOf(state.save, orgId, languageId);
}

async function readFacts(open: NearbyLanguage, orgId: string, languageId: string): Promise<void> {
  const where = `${orgId}/${languageId}`;
  const keep = nearbyKeepOf(open.client, { orgId, streamId: languageId });
  const [kept, held] = await Promise.all([keep.unitsHeld?.() ?? Promise.resolve([]), open.moves?.unitsHeld?.() ?? Promise.resolve(null)]);
  if (state.where !== where) return;
  set({ ...state, lists: new Map(kept.map((u) => [u.key, new Set(u.units)])), heldHere: held ? new Set(held) : null });
}

/**
 * The quiet room started in this language: it can be asked, and what teammates hold is read, which the answer waits on
 * (the caller notes its failure; this module stays light, since the phone's nearby files read it). A save waiting here
 * is asked for again.
 */
export function nearbySaveRoomStarted(r: NearbySaveRoom, open: NearbyLanguage, orgId: string, languageId: string): Promise<void> {
  room = r;
  const where = `${orgId}/${languageId}`;
  set({ ...state, where, ...(state.where === where ? {} : { heard: new Map(), lists: new Map(), heldHere: null }) });
  const { save } = state;
  if (save && saveAsks(save) && `${save.orgId}/${save.languageId}` === where) r.ask(save.key);
  return readFacts(open, orgId, languageId);
}

/** The quiet room stopped: nobody is heard, and nothing is offered, until it runs again. A save under way waits for it. */
export function nearbySaveRoomStopped(): void {
  room = null;
  const save = state.save ? saveAfter(state.save, { t: 'stopped' }, Date.now(), false) : null;
  set({ ...START, save });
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
  if (e.t === 'session' && state.save) {
    set({ ...state, save: saveAfter(state.save, { t: 'session', tag: e.tag }, now, false) });
    return DONE;
  }
  if (e.t === 'ended') {
    const peer = e.report.peer;
    const heard = new Map(state.heard);
    if (peer?.installKey && peer.tag) heard.set(peer.installKey, { tag: peer.tag, profileId: peer.profileId ?? heard.get(peer.installKey)?.profileId ?? null, at: now });
    const save = state.save
      ? saveAfter(state.save, { t: 'ended', key: peer?.installKey ?? null, how: e.report.ended.how, filesGot: e.report.files.got, noRoom: e.report.files.noRoom }, now, false)
      : null;
    set({ ...state, heard, save });
    return readFacts(open, orgId, languageId);
  }
  return DONE;
}

const DONE = Promise.resolve();

/**
 * Save these passages from this teammate's phone: the save under way, and the room asked to meet them at once. The
 * caller has kept the passages offline; `added` are those it kept that were not kept before, for Stop.
 */
export function nearbySaveStart(o: { orgId: string; languageId: string; holder: NearbyHolder; what: string; unitIds: readonly string[]; added: readonly string[] }): void {
  const { holder } = o;
  set({
    ...state,
    save: { orgId: o.orgId, languageId: o.languageId, key: holder.key, tag: holder.tag, profileId: holder.profileId, what: o.what, unitIds: [...o.unitIds], added: [...o.added], phase: 'waiting', at: Date.now() }
  });
  room?.ask(holder.key);
}

/** Stop: the ask goes, and a session with that teammate ends. Answers the passages the save kept, which the caller lets go. */
export function nearbySaveStop(): readonly string[] {
  const { save } = state;
  if (!save) return [];
  room?.letGo(save.key);
  set({ ...state, save: null });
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
  const next = save ? saveNow(save, now, complete, state.heard.get(save.key)?.at ?? null) : null;
  const heard = inRangeNow(state.heard, now);
  if (next === save && heard.size === state.heard.size) return;
  set({ ...state, save: next, heard: heard.size === state.heard.size ? state.heard : heard });
}
