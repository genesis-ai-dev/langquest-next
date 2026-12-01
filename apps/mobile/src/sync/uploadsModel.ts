// What waits to upload, as the upload bar over every screen, the sync icon and Me's line say it
// (decisions.md 166). Pure. What Sync's Uploads fold lists is uploadListsModel.ts.
import type { WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';

/**
 * What waits to upload on this device, as people count their work
 * (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): the open language's passages and
 * things done (`work`, waitingWork.ts in the sync package), the organization's things done, and
 * the organization's other languages', whose work waits on this device until each is next open.
 * The sync icon, the upload bar, Sync's Uploads fold and Me's line all count this.
 */
export function waitingHere(s: { work: WaitingWork; orgWork: number }, elsewhere: readonly { work: WaitingWork }[] = []): WaitingWork {
  let { passages, teammates, other } = s.work;
  other += s.orgWork;
  for (const e of elsewhere) { passages += e.work.passages; teammates += e.work.teammates; other += e.work.other; }
  return { passages, teammates, other };
}

/** How much waits in all: the sync icon's number. */
export const workCount = (w: WaitingWork): number => w.passages + w.teammates + w.other;

/** What the bar shows: something waiting, everything just went up, or nothing. */
export type BarState =
  | { kind: 'waiting'; work: WaitingWork; offline: boolean }
  | { kind: 'done' }
  | null;

/**
 * Waiting while anything is; "all uploaded" once the last of it went up,
 * until the screen changes (`justEmptied`, `DoneMark`); otherwise nothing.
 */
export function barState(work: WaitingWork, offline: boolean, justEmptied: boolean): BarState {
  if (workCount(work) > 0) return { kind: 'waiting', work, offline };
  return justEmptied ? { kind: 'done' } : null;
}

/** The least time "All uploaded" stays on the bar once the last thing went up; it goes at the next move to another screen. */
export const DONE_SHOWN_MS = 4000;

/**
 * What the bar does when the number waiting changes from `was` to `total`:
 * `show` the "done" mark (the last of it just went up), `hide` it (something
 * waits again), or `keep` it as it is.
 */
export function emptiedStep(was: number, total: number): 'show' | 'hide' | 'keep' {
  if (total > 0) return 'hide';
  return was > 0 ? 'show' : 'keep';
}

/**
 * "All uploaded" on the bar, from when the last of it went up (`at`) until
 * the first move to another screen at least DONE_SHOWN_MS later. The bar
 * sits above the screens, so as it goes every screen moves up by its height:
 * going as the screen changes, it never moves one someone is using, where a
 * tap aimed a moment before would land 52 pt low (decisions.md 166).
 *
 * `to` is the screen of the last move it stayed through. A move is said
 * twice: by the shell as it starts one, and by the stack's top a draw or two
 * later (useJustEmptied.ts). The mark answers a move once.
 */
export type DoneMark = { at: number; to?: string } | null;

/** The mark once what waits went from `was` to `total` at `now`. */
export function doneAfterCount(done: DoneMark, was: number, total: number, now: number): DoneMark {
  const step = emptiedStep(was, total);
  return step === 'show' ? { at: now } : step === 'hide' ? null : done;
}

/**
 * The mark once the person moved to the screen `to` (its key in the stack) at
 * `now`: gone if it has shown long enough, kept for the next move if not. A
 * move it has answered already changes nothing, however late it is said again.
 */
export function doneAfterMove(done: DoneMark, to: string, now: number): DoneMark {
  if (!done || done.to === to) return done;
  return now - done.at >= DONE_SHOWN_MS ? null : { at: done.at, to };
}

/**
 * What waits, as the bar, Sync's Uploads fold and Me's sync line say it, adding up to the sync
 * icon's number: "3 passages waiting to upload", "2 changes waiting to upload" for things done
 * about no passage, or both, "3 passages and 1 other change waiting to upload". Passages held
 * here for teammates are among the passages, and said after: "(1 for teammates)", or "(for
 * teammates)" when every passage waiting is theirs.
 */
export function waitingWords(w: WaitingWork): string {
  const passages = w.passages + w.teammates;
  const words = passages > 0 && w.other > 0 ? t('uploads.barBoth', { count: w.other, passages: t('reports.counts.passages', { count: passages }) })
    : passages > 0 ? t('uploads.barPassages', { count: passages })
    : t('uploads.barChanges', { count: w.other });
  if (w.teammates === 0) return words;
  return w.teammates === passages ? t('uploads.allForTeammates', { words }) : t('uploads.forTeammates', { words, count: w.teammates });
}

/**
 * The upload bar's height, kept at the tallest it has been on this screen until the person moves
 * to another (docs/decisions/2026-12-01-sync-counts-work-by-passage.md). The screens sit below the
 * bar, and its words can take a line less as some of what waits goes up ("3 passages and 1 other
 * change waiting to upload" as the change goes ahead of the recordings), which would move the
 * screen in use up under a tap aimed a moment before, as "All uploaded" going would (`DoneMark`).
 * Where the words never wrap it costs nothing. `to` is the move it last let go at: the shell and
 * the stack's top both say a move, and the hold answers it once.
 */
export type HeightHold = { tallest: number; to?: string };

/** The hold once the bar was laid out at `height`: taller is kept, shorter is not. */
export function holdAfterLayout(h: HeightHold, height: number): HeightHold {
  return height > h.tallest + 0.5 ? { ...h, tallest: height } : h;
}

/** The hold once the person moved to the screen `to`: let go, once a move. */
export function holdAfterMove(h: HeightHold, to: string): HeightHold {
  return h.to === to ? h : { tallest: 0, to };
}

/** A device is offline only when the language says so; unknown (null) is not offline. */
export function isOffline(online: boolean | null): boolean {
  return online === false;
}

/** The organization's other languages (decisions.md 166): pending streams of this person that are not the open language, the organization stream or another organization's. */
export function elsewhereStreams(streams: readonly { orgId: string; streamId: string }[], orgId: string, open: string | null, orgStream: string): string[] {
  return streams.filter((s) => s.orgId === orgId && s.streamId !== open && s.streamId !== orgStream).map((s) => s.streamId);
}
