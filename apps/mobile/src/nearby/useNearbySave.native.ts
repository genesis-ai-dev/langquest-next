import { NO_CHOICE, type ContentChoice, type LanguageState } from '@langquest-next/core';
import { nearbyLibraryKeyOf } from '@langquest-next/sync/nearby';
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { downloadSheetOpen, mayStartDownload } from '../sync/bookDownload';
import { contentChoices, keepChoiceFor } from '../sync/contentChoice';
import { fits, noRoomWords } from '../sync/offlineModel';
import { useKeptOffline } from '../sync/useKeptOffline';
import { useContentList } from '../study/useContentList';
import { nearbyLibraryOf, phoneIncludes } from './nearbyLibrary.native';
import { nearbyRadio } from './nearbyLink.native';
import { nearbyHolders, nearbySaveDismiss, nearbySaveStart, nearbySaveState, nearbySaveStop, nearbySaveTick, nearbyTransferFor, onNearbySave, type NearbySaveState } from './nearbySave.native';
import { saveTextOf } from './nearbyText.native';
import { bestTeammateVia } from './teammateList.native';
import {
  bestStocked, byStock, comingAlready, inRangeNow, nearestOf, saveComplete, saveProgressOf, type NearbyHolder, type NearbyInRange, type NearbySave, type TeammateHolds, type TeammateTransfer
} from './nearbySaveModel';

/**
 * The Map's side of saving from a teammate's phone
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md): who in range holds which
 * passages this phone lacks, starting and stopping a save, and where the save under way stands.
 * Only for the language the quiet room runs in (`ctx.language`): a book of another language offers
 * nothing.
 */

const NONE: ReadonlyMap<string, NearbyHolder> = new Map();
const NO_TEXT: readonly string[] = [];

function useSaveState(): NearbySaveState {
  return useSyncExternalStore(onNearbySave, nearbySaveState);
}

/**
 * Which teammate in range holds each passage of this language that this phone lacks; none for another language, and none
 * while the language fills in (decisions.md 147), when this phone cannot yet say which recordings a passage has: the
 * fill itself goes on at the next meeting, as a book's download waits for it.
 */
export function useNearbyHolders(ctx: Ctx, languageId: string): ReadonlyMap<string, NearbyHolder> {
  const s = useSaveState();
  const where = `${ctx.language.orgId}/${languageId}`;
  const filling = !!ctx.language.fill && ctx.language.fill.total > 0;
  return s.where === where && languageId === ctx.language.languageId && !filling ? nearbyHolders(Date.now()) : NONE;
}

/**
 * Save these passages from this teammate's phone: kept offline first, after the same room check a book's download
 * makes, then the room asked to meet them at once. Said in a toast, and nothing kept, when they would not fit. `choice`:
 * what the person included on the download's list (docs/offline-content-plan.md section 6), kept with every passage of
 * the save; without one (a chapter's or a passage's one tap) the passages newly kept take the remembered choice. `still`:
 * the text the save this one goes on from was waiting for. Answers whether it started: not while another download runs, or
 * with no room.
 */
export function useNearbySaveStart(
  ctx: Ctx
): (holder: NearbyHolder, what: string, unitIds: readonly string[], sheet?: boolean, choice?: ContentChoice, still?: readonly string[]) => Promise<boolean> {
  const { keptUnits, keepOffline, offlineCost, store } = ctx.language.blobs;
  const { orgId, languageId } = ctx.language;
  const toast = ctx.toast;
  const latest = useRef(ctx);
  latest.current = ctx;
  return useCallback(async (holder, what, unitIds, sheet = false, choice, still = NO_TEXT) => {
    // One download at a time (docs/book-download-plan.md): another book's under way is said, and this one waits.
    if (!mayStartDownload(ctx, what)) return false;
    const cost = await offlineCost(unitIds).catch((e: unknown) => { noteExpected('nearby save: cost', e); return null; });
    const free = store?.roomBytes() ?? null;
    const room = free === null ? null : free + (cost?.freeable ?? 0);
    if (cost && !fits(cost.bytes, room)) {
      toast(noRoomWords(cost.bytes, room ?? 0));
      return false;
    }
    const added = unitIds.filter((u) => !keptUnits.has(u));
    // What was included until now: the text of what this choice adds comes first, as it names that type's files (2026-12-22).
    const open = languageId ? ctx.language.nearby() : null;
    const orgNow = () => latest.current.org.state;
    const was = open && languageId ? await phoneIncludes(orgId, languageId, orgNow, () => open.client.getState() as LanguageState).catch(() => null) : null;
    // Before they are kept, so what fetches for them reads the choice they came with.
    if (languageId) keepChoiceFor(orgId, languageId, choice ? unitIds : added, choice ?? contentChoices(orgId, languageId)?.choice ?? NO_CHOICE);
    await keepOffline(unitIds, true);
    // The person's tap, as a card's on Share nearby: an iPhone that said no to joining a teammate's Wi-Fi is asked again.
    nearbyRadio()?.forgetDeclined();
    const text = open && languageId ? saveTextOf({ library: nearbyLibraryOf({ language: open.client, org: orgNow }), orgId, languageId, key: holder.key, was, still }) : null;
    text?.catch((e: unknown) => noteExpected('nearby save: text', e));
    nearbySaveStart({ orgId, languageId, holder, what, unitIds, added, ...(text ? { text } : {}) });
    // A book's save opens its sheet; a chapter's stays one tap, its button and the book's line saying how it goes.
    if (sheet) downloadSheetOpen(true);
    return true;
  }, [ctx, keptUnits, keepOffline, offlineCost, store, orgId, languageId, toast]);
}

/**
 * The save under way or just ended, where it touches these passages of this language, and how much of it is here.
 * Tells the store, as the count moves, whether every file has come, so the save ends done whatever brought them.
 */
export function useNearbySaveView(ctx: Ctx, languageId: string, unitIds: readonly string[]): {
  save: NearbySave | null; progress: { here: number; total: number } | 'checking'; stop: () => void; dismiss: () => void;
} {
  const { save } = useSaveState();
  const counted = useKeptOffline(ctx);
  const touches = useMemo(() => {
    if (!save || save.orgId !== ctx.language.orgId || save.languageId !== languageId) return false;
    const here = new Set(unitIds);
    return save.unitIds.some((u) => here.has(u));
  }, [save, ctx.language.orgId, languageId, unitIds]);
  const progress = save && touches ? saveProgressOf(save.unitIds, counted) : 'checking';
  const complete = touches && saveComplete(progress);
  useEffect(() => {
    if (touches) nearbySaveTick(Date.now(), complete);
  }, [touches, complete]);
  const { keepOffline } = ctx.language.blobs;
  const stop = useCallback(() => {
    const added = nearbySaveStop();
    if (added.length > 0) void keepOffline(added, false).catch((e: unknown) => noteExpected('nearby save: stop', e));
  }, [keepOffline]);
  return { save: touches ? save : null, progress, stop, dismiss: nearbySaveDismiss };
}

/**
 * What this phone knows a teammate's phone holds, by its install key, for a save from it: its sheet counts only what that
 * phone can bring (`partsFromTeammate`). Of a teammate the room no longer lists, nothing: what came is what it brought.
 */
export function useTeammateHolds(key: string): TeammateHolds {
  const { lists, libLists, libHeard, libLacking, libParts, libWorkedOut } = useSaveState();
  return useMemo(() => ({ units: lists.get(key), library: libLists.get(key), heardAt: libHeard.get(key), lacking: libLacking, parts: libParts, workedOut: libWorkedOut, prefix: nearbyLibraryKeyOf }), [
    lists, libLists, libHeard, libLacking, libParts, libWorkedOut, key
  ]);
}

/**
 * What the quiet room's sessions are doing for this phone's files in this language (2026-11-30): the session under way
 * with a teammate and when its last file came, or how the last ended short of done. Null for another language.
 */
export function useNearbyTransfer(ctx: Ctx, languageId: string): TeammateTransfer | null {
  useSaveState();
  return languageId === ctx.language.languageId ? nearbyTransferFor(ctx.language.orgId, languageId) : null;
}

/**
 * The teammate in range, in this language, that a waiting book's line names, and whether its phone has said what it holds
 * (`nearestOf`): the line says that phone is nearby but has none of what it waits for, or has not said
 * (docs/book-download-plan.md, section 4). Null for another language, or nobody.
 */
export function useNearbyInRange(ctx: Ctx, languageId: string): (NearbyInRange & { said: boolean }) | null {
  const s = useSaveState();
  if (s.where !== `${ctx.language.orgId}/${languageId}` || languageId !== ctx.language.languageId) return null;
  return nearestOf(inRangeNow(s.heard, Date.now()), s.lists, s.libLists);
}

/** Whether a teammate in range holds text this phone lacks and its person's choice includes: it comes at their next session. */
export function useNearbyHasText(ctx: Ctx, languageId: string): boolean {
  const s = useSaveState();
  if (s.textFrom.size === 0 || s.where !== `${ctx.language.orgId}/${languageId}` || languageId !== ctx.language.languageId) return false;
  return [...inRangeNow(s.heard, Date.now()).keys()].some((key) => s.textFrom.has(key));
}

/**
 * The teammate in range a kept book's list is added to from (`bestStocked`); null for another language, with nobody in range,
 * and while the language fills in, as for `useNearbyHolders`.
 */
export function useNearbyBestStocked(ctx: Ctx, languageId: string): NearbyHolder | null {
  const s = useSaveState();
  const filling = !!ctx.language.fill && ctx.language.fill.total > 0;
  if (s.where !== `${ctx.language.orgId}/${languageId}` || languageId !== ctx.language.languageId || filling) return null;
  return bestStocked(inRangeNow(s.heard, Date.now()), s.libLists);
}

/**
 * The teammate in range whose phone brings most of a book this phone has not downloaded (`bestTeammateVia`), worked out
 * while `look`, and again as teammates come into range or say what they hold. Null until it is known, with none, and
 * while the language fills in.
 */
export function useNearbyBringer(ctx: Ctx, languageId: string, unitIds: readonly string[], look: boolean): NearbyHolder | null {
  const s = useSaveState();
  const { orgId } = ctx.language;
  const filling = !!ctx.language.fill && ctx.language.fill.total > 0;
  const here = s.where === `${orgId}/${languageId}` && languageId === ctx.language.languageId && !filling;
  const near = here && look ? byStock(inRangeNow(s.heard, Date.now()), s.libLists).filter((h) => s.libLists.has(h.key)) : [];
  // In the same order whoever was heard last, so a teammate heard again does not read every guide again.
  const keys = near.map((h) => h.key).sort((a, b) => (s.libLists.get(b)?.size ?? 0) - (s.libLists.get(a)?.size ?? 0) || a.localeCompare(b)).join('\n');
  const { libLists } = s;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `libLists`: what they hold is read inside, and is worked out again when they say it again
  const via = useMemo(() => bestTeammateVia({ orgId, languageId, keys: keys ? keys.split('\n') : [] }), [orgId, languageId, keys, libLists]);
  const parts = useContentList(ctx, unitIds, keys !== '', via);
  const from = parts?.find((p) => p.from !== undefined)?.from;
  return near.find((h) => h.key === from) ?? null;
}

/** Whether these passages are coming already from a teammate's phone, so no download of them is offered (`comingAlready`). */
export function useComingAlready(ctx: Ctx, languageId: string, unitIds: readonly string[]): boolean {
  return comingAlready(unitIds, ctx.language.blobs.keptUnits, useNearbyTransfer(ctx, languageId));
}
