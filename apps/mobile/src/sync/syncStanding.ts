// Where this phone stands with the server, as the sync indicator says it (sync/SyncIndicator.tsx).
import type { Ctx } from '../shell/ctx';
import type { WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';
import { waitingHere, workCount } from './uploadsModel';

export type SyncStanding = 'live' | 'checking' | 'offline' | 'refused' | 'tooOld' | 'signIn';

/**
 * An app below the minimum version is its own standing, not "refused" (UI
 * audit, finding 119): its own work still goes out, nothing new comes in,
 * and Update is the way on. An account the server refused outranks it.
 * "Refused" is the account's alone: a change the server would not take says
 * nothing of the rest, which still syncs
 * (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
 */
export function syncStanding(p: Ctx['language'], signInBlocked = false): SyncStanding {
  if (p.refused) return 'refused';
  if (p.tooOld) return 'tooOld';
  if (p.online === false) return signInBlocked ? 'signIn' : 'offline';
  return p.live ? 'live' : 'checking';
}

/**
 * What the header's icon shows: where this phone stands, or the red warning
 * while the server has refused some of its changes, since nothing else
 * outside the Sync screen says so on every screen (PLAN.md invariant 1). Its
 * name still says where the phone stands, then how many were refused.
 */
export function iconStanding(p: Ctx['language'], signInBlocked = false): SyncStanding {
  const standing = syncStanding(p, signInBlocked);
  return p.refusedEvents > 0 && standing !== 'tooOld' ? 'refused' : standing;
}

/**
 * Each state's own glyph, so none rests on the dot's colour alone (PLAN
 * section 12, WCAG 1.4.1; UI audit, finding 83): a cloud with a tick when
 * live, a plain cloud while checking, a struck-out one offline, one with
 * a warning when the server refused something, and one with a down arrow
 * when the app must update to receive.
 */
export function standingIcon(s: SyncStanding): 'onPhone' | 'cloud' | 'notOnPhone' | 'cloudAlert' | 'cloudDown' {
  return s === 'live' ? 'onPhone' : s === 'checking' ? 'cloud' : s === 'offline' ? 'notOnPhone' : s === 'tooOld' ? 'cloudDown' : 'cloudAlert';
}

/** The state in a word or two ("Live", "Offline"), the button's spoken name. */
export function standingTitle(s: SyncStanding): string {
  return s === 'live' ? t('account.sync.standing.live') : s === 'offline' ? t('account.sync.standing.offline')
    : s === 'signIn' ? t('account.sync.standing.signIn') : s === 'checking' ? t('account.sync.standing.checking') : s === 'tooOld' ? t('account.sync.standing.tooOld') : t('account.sync.standing.refused');
}

export let previewCount: number | null = null;

export const previewListeners = new Set<(n: number | null) => void>();

export function setPreview(n: number | null) {
  previewCount = n;
  previewListeners.forEach((l) => l(n));
}

/** Developer menu: a slow drain, a burst that lands at once, then a long stall that shows the heavier laps. */
export function previewSyncRing() {
  const steps: [number, number | null][] = [
    [0, 12], [900, 11], [1600, 9], [2400, 8], [3000, 5], [3800, 3], [4500, 1], [5200, 0],
    [7500, 200], [9000, 0],
    [11500, 6], [32000, 2], [34000, 0], [36000, null]
  ];
  for (const [at, n] of steps) setTimeout(() => setPreview(n), at);
}

/**
 * What the sync icon counts. Its number and name say what this device holds for the server as
 * people count their work (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): passages
 * with work waiting, a teammate's held here among them, since this phone would upload them
 * (docs/nearby-sync-plan.md 5.8), and things done about no passage, the language's and the
 * organization's, one each, and the organization's other languages' waiting here; the upload
 * bar says the same (waitingHere). The sign-out check still counts
 * events and the person's own recordings (`useUnsent`). Its ring turns for anything in flight,
 * recordings still coming down too, so a phone that is still receiving never looks done. The
 * Sync screen splits the two ("To send", "To receive").
 */
export function iconCounts(s: { work: WaitingWork; orgWork: number; pendingDown: number }, elsewhere: readonly { work: WaitingWork }[] = []): { toSend: number; inFlight: number } {
  const toSend = workCount(waitingHere(s, elsewhere));
  return { toSend, inFlight: toSend + s.pendingDown };
}

/**
 * What comes down to this device now, counted as a book's download counts its files
 * (offlineModel.ts `groupProgress`): the language's recordings the transfer worker still has to
 * fetch (`pendingDown`), and the kept passages' study files and chapters of reference audio coming
 * down now (study/studyFiles.ts, sources/referenceCounts.ts). A passage kept by being asked to
 * record it brings all three, and the screen showed only the first: its recordings came in a few
 * seconds, and the Downloads line said "Up to date" while its book counted the rest coming
 * (Caleb, 2026-12-03). `moving`: a file is being fetched now, so the scene's packages come down.
 */
export function downloadsNow(o: { pendingDown: number; recordingsMoving: boolean; study: number; reference: number }): { recordings: number; files: number; moving: boolean } {
  const files = o.pendingDown + o.study + o.reference;
  return { recordings: o.pendingDown, files, moving: o.recordingsMoving || o.study + o.reference > 0 };
}
