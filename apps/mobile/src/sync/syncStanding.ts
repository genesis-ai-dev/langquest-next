// Where this phone stands with the server, as the sync indicator says it (sync/SyncIndicator.tsx).
import type { Ctx } from '../shell/ctx';
import type { WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';
import { C } from '../ui/theme';
import { workCount } from './uploadsModel';

/**
 * `connected`: the server answers, but its live channel is down, so changes are asked for every few minutes.
 * `checking`: nothing has said yet whether it answers. The two were one, which the Sync screen called "Connected"
 * and the icon's help "looking for a connection".
 */
export type SyncStanding = 'live' | 'connected' | 'checking' | 'offline' | 'refused' | 'tooOld' | 'signIn';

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
  if (p.live) return 'live';
  // Before an organization has a language no stream syncs, so none will answer: not said as a check that never ends.
  return p.online === null && p.languageId ? 'checking' : 'connected';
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
 * live, a plain cloud while connected without the live channel or still
 * checking, a struck-out one offline, one with a warning when the server
 * refused something, and one with a down arrow when the app must update to
 * download the team's changes.
 */
export function standingIcon(s: SyncStanding): 'onPhone' | 'cloud' | 'notOnPhone' | 'cloudAlert' | 'cloudDown' {
  return s === 'live' ? 'onPhone' : s === 'connected' || s === 'checking' ? 'cloud' : s === 'offline' ? 'notOnPhone' : s === 'tooOld' ? 'cloudDown' : 'cloudAlert';
}

/** The dot beside the state, on the icon and on Sync and offline: green live, grey connected or checking, amber where the person can act, red refused. */
export const STANDING_COLOR: Record<SyncStanding, string> = {
  live: C.green, connected: C.faint, checking: C.faint, offline: C.amber, refused: C.red, tooOld: C.amber, signIn: C.amber
};

/** The state in a word or two ("Live", "Offline"), the button's spoken name. */
export function standingTitle(s: SyncStanding): string {
  switch (s) {
    case 'live': return t('account.sync.standing.live');
    case 'connected': return t('account.sync.standing.connected');
    case 'checking': return t('account.sync.standing.checking');
    case 'offline': return t('account.sync.standing.offline');
    case 'signIn': return t('account.sync.standing.signIn');
    case 'tooOld': return t('account.sync.standing.tooOld');
    case 'refused': return t('account.sync.standing.refused');
  }
}

export let previewCount: number | null = null;

export const previewListeners = new Set<(n: number | null) => void>();

function setPreview(n: number | null) {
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
 * What the sync icon shows. Its number and name say what this device holds for the server as
 * people count their work (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): passages
 * with work waiting, a teammate's held here among them, since this phone would upload them
 * (docs/nearby-sync-plan.md 5.8), and things done about no passage, the language's and the
 * organization's, one each, and the organization's other languages' waiting here (waitingHere).
 * The sign-out check still counts events and the person's own recordings (`useUnsent`). Its ring
 * goes by all that is in flight, files coming down too, and turns only while some of it moves
 * (syncRing.ts).
 */
export function iconCounts(work: WaitingWork, down: { files: number }): { toUpload: number; inFlight: number } {
  const toUpload = workCount(work);
  return { toUpload, inFlight: toUpload + down.files };
}

/**
 * What comes down to this device now, for every kept passage: the recordings the transfer worker
 * still has to fetch (`pendingDown`), and the study files, chapters of reference audio and Bible
 * text coming down now (study/studyFiles.ts, referenceCounts.ts, bibleTextCounts.ts). A passage
 * kept by being asked to record it brings all of them (Caleb, 2026-12-03). `moving`: a file is
 * being fetched now, which every screen that says "Downloading" goes by. Offline nothing comes
 * down, so there is nothing to count: the icon read "Offline, receiving files" while recordings
 * were left to fetch (2026-12-23).
 */
export function downloadsNow(o: { online: boolean; pendingDown: number; recordingsMoving: boolean; study: number; reference: number; text: number }): { files: number; moving: boolean } {
  if (!o.online) return { files: 0, moving: false };
  const material = o.study + o.reference + o.text;
  return { files: o.pendingDown + material, moving: o.recordingsMoving || material > 0 };
}
