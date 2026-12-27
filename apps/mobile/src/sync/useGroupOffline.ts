/**
 * A book's or an outline section's passages as one download, and whether a
 * passage's files are coming down: the hooks the download buttons share
 * (sync/offline.tsx), and the book screen's header and line (screens/map.tsx).
 */
import { useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { noteExpected } from '../diagnostics/report';
import { onStudyFiles, studyComing } from '../study/studyFiles';
import { onReferenceFiles, referenceComing } from './referenceCounts';
import { bibleTextComing, onBibleText } from './bibleTextCounts';
import { useSlowly } from '../ui/useSlowly';
import { keptOfflineMap, materialOf } from './offlineText';
import { useKeptCount } from './useKeptOffline';
import { fits, groupLook, groupOffline, groupProgress, keepAsk, keepAskAtOnce, letGoWords, noRoomWords, workKept, type GroupCost, type GroupLook, type KeepAsk } from './offlineModel';
import { useReferenceRevision } from './useOfflineSummary';
import { useSyncAnswer } from './useSyncStatus';
import { OFFERS_OFFLINE } from './offersOffline';
import { isOffline } from './uploadsModel';
import { useNearbyCanRun } from '../nearby/useNearbyCanRun';
import { useTeammateMoving } from '../nearby/useTeammateMoving';
import { eventualAdd, mayStartDownload, serverDownloadStart } from './bookDownload';
import type { WaitReason } from './bookDownloadModel';
import { NO_CHOICE, type ContentChoice } from '@langquest-next/core';
import { contentChoices, forgetChoiceFor, keepChoiceFor } from './contentChoice';

/**
 * Is a file of any of these passages coming down now: one of its recordings
 * (the session's transfers), its study guide's files (study/studyFiles.ts),
 * its reference audio (referenceCounts.ts) or its Bible text
 * (bibleTextCounts.ts)? Its button says "Downloading" only then (decisions.md
 * 166). Its reader redraws when the answer changes, not with
 * every file: a list shows a button for each passage.
 */
export function useComing(unitIds: readonly string[]): boolean {
  const recording = useSyncAnswer((s) => unitIds.some((id) => s.downloading.has(id)));
  const studyNow = () => unitIds.some(studyComing);
  const study = useSyncExternalStore(onStudyFiles, studyNow, studyNow);
  const referenceNow = () => unitIds.some(referenceComing);
  const reference = useSyncExternalStore(onReferenceFiles, referenceNow, referenceNow);
  const textNow = () => unitIds.some(bibleTextComing);
  const text = useSyncExternalStore(onBibleText, textNow, textNow);
  return recording || study || reference || text;
}

/**
 * A group's cost, asked a beat after its passages are known and again as the
 * language changes, at most every few seconds (a sync changes it many times
 * a second). `answer` is null until these passages have been answered for,
 * and stays while they are asked about again. `ask` asks now, as a tap does,
 * and the line then says what the tap learned. Only what a tap would keep is
 * asked about, and only while `shown`.
 */
function useGroupCost(ctx: Ctx, unitIds: readonly string[], shown: boolean): { answer: GroupCost | null; ask: () => Promise<GroupCost> } {
  const key = unitIds.join('\n');
  const [cost, setCost] = useState<(GroupCost & { key: string }) | null>(null);
  const { offlineCost, store } = ctx.language.blobs;
  const revision = useSlowly(ctx.language.revision, 5000);
  const current = useRef(key);
  useInsertionEffect(() => { current.current = key; });
  const ask = useCallback(async (): Promise<GroupCost> => {
    const c = key ? await offlineCost(key.split('\n')).catch((e: unknown) => { noteExpected('offline: group cost', e); return null; }) : null;
    const free = store?.roomBytes() ?? null;
    const found: GroupCost = { bytes: c ? c.bytes : null, files: c ? c.files : null, room: free === null ? null : free + (c?.freeable ?? 0), here: c ? c.here : null };
    // Kept only for the passages now asked about: an answer for an earlier set never replaces a later one's.
    if (current.current === key) setCost({ key, ...found });
    return found;
  }, [key, offlineCost, store]);
  useEffect(() => {
    if (!shown || !key) return;
    // A beat later, so passages kept one after another ask once.
    const timer = setTimeout(() => { void ask(); }, 300);
    return () => clearTimeout(timer);
  }, [shown, key, ask, revision]);
  return { answer: cost && cost.key === key ? cost : null, ask };
}

/**
 * A book's or an outline section's passages as one download (LAN-316,
 * docs/decisions/2026-11-20-a-book-has-its-own-download-button.md): what its
 * button says and what a tap does, from each passage's own count (decisions.md
 * 166). A tap keeps the passages not kept yet, with their reference material;
 * once every one is kept it lets go those the person chose, as a passage's
 * button does. `sized`: say how much audio would come before the tap.
 */
export interface GroupOffer {
  look: GroupLook; onPress: (() => void) | undefined;
  /**
   * Some passages the person chose are kept, all of the group or only some of
   * it: letting them go, which a screen asks to be sure of first
   * (`RemoveSheet`). A book partly downloaded could be let go only one passage
   * at a time (Carl, 2026-11-23).
   */
  remove: { run: () => void; stay: number } | null;
  /** How many passages the group has: none, and it shows nothing. */
  count: number;
  /** The passages a download would keep: those not kept yet. */
  toKeep: readonly string[];
  /**
   * For a screen that asks before it downloads (a book's, `KeepSheet`): what the download would bring, `now` from the
   * size worked out before the tap where it is known and fits (`keepAskAtOnce`), and `fresh` once the size and room are
   * asked again, as a tap does; `fresh` is null, with a toast that says why, when it would not fit (Carl, 2026-11-25).
   * Null, said in a toast, while another book downloads.
   */
  ask: (name: string) => { now: KeepAsk | null; fresh: Promise<KeepAsk | null> } | null;
  /** The kept passages the person chose: a kept book's list changes what these take along (sync/offline.tsx). */
  chosen: readonly string[];
  /**
   * Keeps the passages not kept yet, with the reference material `choice` includes (the remembered choice where none is
   * given), and starts no download to follow: the size sheet's "Keep for offline", where nothing would come now.
   */
  keep: (choice?: ContentChoice) => void;
  /** Once a download is asked for: how many of the files its kept passages need are here, or still counting (`groupProgress`). */
  progress: { here: number; total: number } | 'checking' | null;
  /**
   * What would deliver a download now (docs/book-download-plan.md, section 2): `server` online; `later` offline where
   * Share nearby runs, kept for a teammate or the connection to fill ("Get when possible"); null where none is offered.
   * A teammate in range who holds the files is the phone's to offer (map/NearbySave.native.tsx).
   */
  via: 'server' | 'later' | null;
  /**
   * The size sheet's Download, online: keeps the passages, with what the sheet's list included (`choice`; the
   * remembered choice where none is given), and starts the download its sheet follows.
   */
  startDownload: (name: string, choice?: ContentChoice) => void;
  /** "Get when possible": keeps the passages, after the room check, and says once when they finished. */
  getWhenPossible: (name: string) => void;
}

export function useGroupOffline(ctx: Ctx, unitIds: readonly string[], sized: boolean, wait?: WaitReason | null): GroupOffer {
  const keptOffline = useKeptCount(ctx);
  useReferenceRevision();
  const counted = keptOfflineMap(keptOffline);
  const { keptUnits, keepOffline } = ctx.language.blobs;
  const offline = isOffline(ctx.language.online);
  const coming = useComing(unitIds);
  const g = useMemo(() => groupOffline(unitIds, keptOffline ? counted : null, keptUnits), [unitIds, keptOffline, counted, keptUnits]);
  // While a first download fills the language in (decisions.md 147) the device does not know every
  // passage's files, so it could not tell whether they fit: no group is offered until it ends.
  const fill = ctx.language.fill;
  const filling = !!fill && fill.total > 0;
  // Offline, where Share nearby can run, keeping them is a want a teammate's phone fills: offered, under the same room rule
  // (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md).
  const nearby = useNearbyCanRun();
  // Files coming from a teammate's phone now: the passages waiting for them say so (2026-11-30).
  const teammateMoving = useTeammateMoving(ctx.language.orgId, ctx.language.languageId);
  const offering = !filling && !g.checking && (!offline || nearby) && g.toKeep.length > 0;
  // The size is said before the tap: until it is answered the line is still checking.
  const { answer, ask } = useGroupCost(ctx, g.toKeep, sized && offering);
  const cost = answer && answer.bytes !== null && answer.files !== null ? { bytes: answer.bytes, files: answer.files, here: answer.here ?? 0 } : null;
  const look = groupLook(g, {
    offline, filling, downloading: coming, cost, room: answer?.room ?? null, sizing: sized && offering && !answer, nearby, teammateMoving,
    ...(wait !== undefined ? { wait } : {})
  });
  // Asked again at the tap: a section's button says no size, and room changes. Null, and said, when it would not fit.
  const check = async (): Promise<GroupCost | null> => {
    const now = await ask();
    const bytes = now.bytes ?? 0;
    if (!fits(bytes, now.room)) { ctx.toast(noRoomWords(bytes, now.room ?? 0)); return null; }
    return now;
  };
  const { orgId, languageId } = ctx.language;
  // With the reference material their choice includes: the sheet's, or the one this phone remembers
  // (docs/offline-content-plan.md section 2). The choice is kept with the passages before they are, so what fetches
  // ahead reads it.
  const keepNow = (choice?: ContentChoice) => {
    if (languageId) keepChoiceFor(orgId, languageId, g.toKeep, choice ?? contentChoices(orgId, languageId)?.choice ?? NO_CHOICE);
    // Every passage, the person's own too: one of theirs that is finished may be cleared for room unless they chose it
    // (docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md).
    return keepOffline(unitIds, true);
  };
  // Let go, their choice goes with them, and nothing is freed at the tap: their files, Bible recordings too, go when
  // the device needs room, as the sheet says (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended
  // 2026-11-23). Freeing the recordings here made a book downloaded again fetch them again (Carl, 2026-12-16).
  const letGo = () => {
    if (languageId) forgetChoiceFor(orgId, languageId, g.chosen);
    void keepOffline(unitIds, false);
  };
  const keep = async () => { if (await check()) await keepNow(); };
  // A download that cannot run now says why at the tap (Carl, 2026-11-23): its button stays where it is, dimmed.
  const blocked = look.blocked;
  const onPress = look.tap === 'keep' ? () => { void keep(); }
    : look.tap === 'why' ? () => ctx.toast(look.help)
    : blocked ? () => ctx.toast(blocked)
    : undefined;
  const remove = g.chosen.length ? { run: () => { letGo(); ctx.toast(letGoWords(g)); }, stay: workKept(g) } : null;
  const fromTeammate = offline && nearby;
  const toKeep = g.toKeep;
  return {
    look, onPress, remove, count: unitIds.length, toKeep, chosen: g.chosen,
    ask: (name) => {
      if (!mayStartDownload(ctx, name)) return null;
      const count = g.toKeep.length;
      const fresh = check().then((now) => (now ? keepAsk(name, count, now, fromTeammate) : null));
      return { now: keepAskAtOnce(name, count, answer, fromTeammate), fresh };
    },
    keep: (choice) => { void keepNow(choice).catch((e: unknown) => noteExpected('book download: keep', e)); },
    progress: groupProgress(g, unitIds, counted, materialOf),
    via: look.tap !== 'keep' ? null : offline ? (nearby ? 'later' : null) : 'server',
    // The size sheet asked the room already; what it keeps is the download its sheet then follows (Carl, 2026-12-01).
    startDownload: (name, choice) => {
      if (!mayStartDownload(ctx, name)) return;
      // Only a phone follows a download in its sheet; on the web this does nothing (bookDownload.native.ts).
      serverDownloadStart({ orgId, languageId, what: name, unitIds: [...unitIds], added: unitIds.filter((u) => !keptUnits.has(u)) }, Date.now());
      void keepNow(choice).catch((e: unknown) => noteExpected('book download: keep', e));
    },
    getWhenPossible: (name) => {
      void (async () => {
        if (!(await check())) return;
        await keepNow();
        eventualAdd({ orgId, languageId, what: name, unitIds: [...unitIds] });
      })().catch((e: unknown) => noteExpected('book download: later', e));
    }
  };
}

const NONE: readonly string[] = [];

/**
 * A book's passages as one download, for a screen that says where they stand
 * in its header (`GroupStatusLine`) and offers the download over them
 * (`GroupOfflineBar`): both from one count, with the size said before the tap
 * and again in the sheet that asks before it starts.
 */
export function useBookOffline(ctx: Ctx, unitIds: readonly string[], wait?: WaitReason | null): GroupOffer {
  // A browser offers no download, so nothing is worked out for one.
  return useGroupOffline(ctx, OFFERS_OFFLINE ? unitIds : NONE, true, wait);
}
