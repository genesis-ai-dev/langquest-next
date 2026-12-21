// What Sync and offline says, as pure rules (docs/decisions/2026-11-18-sync-and-offline-one-screen.md):
// the strip's link, each fold's one line and whether it needs attention, which folds open by
// themselves, and Me's line for the screen. No React, no I/O: test/syncScreenModel.test.ts.
import { t } from '../i18n';
import { offlineCount } from '../account/meModel';
import { syncSummary } from '../account/model';
import type { InstallItem } from '../nearby/carriedApkModel';
import type { SyncStanding } from './syncStanding';
import type { RejectCode, WaitingWork } from '@langquest-next/sync';
import { workCount } from './uploadsModel';

/** Where the line between phone and server stands, as the strip draws it (transit.tsx). */
export type StripLink = 'live' | 'checking' | 'offline' | 'refused';

/** A fold's summary that needs attention: amber for something to do, red for something refused. */
type FoldTone = 'amber' | 'red' | null;

/** The folds a person can open. */
export type SyncFold = 'refused' | 'uploads' | 'ready' | 'backup';

/**
 * The strip's link for the screen's standing: a solid line while live, dashed while the live
 * channel is down, broken while offline or while a sign-in waits to be renewed (nothing reaches
 * the server either way), and an alert on the server where it refuses this account.
 * Too old to receive still sends its own work, so its line is the dashed one.
 */
export function stripLink(s: SyncStanding): StripLink {
  return s === 'live' ? 'live' : s === 'offline' || s === 'signIn' ? 'offline' : s === 'refused' ? 'refused' : 'checking';
}

/** One summary line of two parts, in the order each language joins them. */
export function joined(a: string, b: string | null): string {
  return b ? t('account.sync.fold.join', { a, b }) : a;
}

/**
 * What is still coming down, or null when this device knows of nothing: online it has it all, and
 * offline what is new on the server cannot be known, so nothing is said of it (decisions.md 166).
 * The speed shows while something comes down. Only recordings: "recordings to receive"; with study
 * files or reference audio among them, "files to receive", the word a book's download counter uses.
 */
export function comingLine(down: { recordings: number; files: number }, rate: string | null): string | null {
  const { recordings, files } = down;
  if (files === 0) return null;
  return joined(files === recordings ? t('account.sync.down.count', { count: files }) : t('account.sync.down.files', { count: files }), rate);
}

/**
 * Uploads' line: everything uploaded and when it last went, or what waits and whether it is going
 * up (uploadsSummary), then how fast, while it goes (`rate`).
 */
export function uploadsLine(summary: { waiting: boolean; title: string; sub: string | null }, offline: boolean, rate: string | null = null): { line: string; tone: FoldTone } {
  return { line: joined(joined(summary.title, summary.sub), summary.waiting ? rate : null), tone: summary.waiting && offline ? 'amber' : null };
}

/**
 * Ready for offline's line: how many kept passages are on this device, then one thing more. While
 * files come down, how many and how fast (`coming`, comingLine). Else, for someone who can let a
 * new person in, whether the install file is in hand (installFileItem), or, `newer`, that a newer
 * one is ready (keptBehind, which the caller passes only while online). During a language's first
 * download (`fill`) it counts the passages that have arrived: until that ends a passage may not be
 * here at all (decisions.md 147). Amber while any of them still needs doing, so a person packing
 * for a trip sees it before leaving: a newer file counts, since its app may hold fixes the
 * newcomer needs offline (Carl, 2026-11-19).
 */
export function readyLine(s: { kept: number; ready: number } | null, install: InstallItem | null,
  o: { newer?: boolean; coming?: string | null; fill?: Fill | null } = {}): { line: string; tone: FoldTone } {
  const filling = isFilling(o.fill) ? { kept: o.fill.total, ready: o.fill.filled } : null;
  const passages = filling ?? s;
  const passagesShort = !!passages && passages.kept > 0 && passages.ready < passages.kept;
  const fresh = !!o.newer && install === 'ready';
  const file = install === null ? null : t(fresh ? 'nearby.installFile.newerShort' : INSTALL_LINE[install]);
  return { line: joined(offlineCount(passages), o.coming ?? file), tone: passagesShort || (install !== null && install !== 'ready') || fresh ? 'amber' : null };
}

/** A language's first download: how many of its passages have reached this device (decisions.md 147). */
export interface Fill { filled: number; total: number }

/** Is that download still under way? */
export function isFilling(fill: Fill | null | undefined): fill is Fill {
  return !!fill && fill.total > 0 && fill.filled < fill.total;
}

const INSTALL_LINE = {
  ready: 'nearby.installFile.readyShort', 'not-got': 'nearby.installFile.notGot', older: 'nearby.installFile.older', downloaded: 'nearby.installFile.notChosen'
} as const satisfies Record<InstallItem, string>;

/**
 * The install file's item inside Ready for offline: whether it is done, what it says, and the one
 * way on. Getting the file needs the internet, so offline that way is a line saying so; choosing a
 * file already downloaded needs none. Ready says when to delete the file only on a phone that
 * keeps no copy (`keeps` false), where the file in Downloads is the only one (Carl, 2026-11-19),
 * and, online and in amber, that a newer file is ready when the kept copy is `behind` this phone's app.
 */
export function installBlock(install: InstallItem, keeps: boolean, offline: boolean, behind = false): {
  good: boolean; body: string; way: 'get' | 'choose' | 'newer' | 'offline' | null;
} {
  if (install === 'ready') {
    const ready = t('nearby.installFile.ready');
    // A kept copy behind this phone's app still works, but the newer app may hold fixes the newcomer
    // needs, so while online it is amber and says a newer file is there to download (keptBehind;
    // docs/decisions/2026-11-19-carried-build-refreshed-daily.md, amended 2026-11-19).
    // Two whole sentences, joined as offlineText's `sentences` joins them (not imported: it brings React Native into this model).
    if (behind && !offline) return { good: false, body: `${ready} ${t('nearby.installFile.newer')}`, way: 'newer' };
    return { good: true, body: keeps ? ready : `${ready} ${t('nearby.letIn.fileHelp')}`, way: null };
  }
  if (install === 'downloaded') return { good: false, body: t('nearby.installFile.downloaded'), way: 'choose' };
  return { good: false, body: t(install === 'older' ? 'nearby.installFile.old' : 'nearby.installFile.lineHelp'), way: offline ? 'offline' : 'get' };
}

/** Refused's line: how many changes the server would not take, then whose work it would not take from this phone. */
export function refusedLine(count: number, teammates: string | null = null): string {
  return count > 0 ? joined(t('account.sync.fold.refusedCount', { count }), teammates) : teammates ?? '';
}

/** Why the server would not take a change, in the reader's words: its own reason is English, for the log. */
export function refusedWhy(code: RejectCode): string {
  return code === 'NOT_MEMBER' || code === 'NOT_ALLOWED' ? t('account.sync.refusedWhy.role') : t('account.sync.refusedWhy.other');
}

/** One line of what the server refused: a passage, or (null) what is about none, with how many changes and why. */
export interface RefusedRow { unitId: string | null; count: number; why: string }

/** What the server refused, by passage and by why, in the order it was made; what is about no passage comes last. */
export function refusedRows(rejected: readonly { eventId: string; code: RejectCode }[], passageOf: (eventId: string) => string | null): RefusedRow[] {
  const rows = new Map<string, RefusedRow>();
  for (const l of rejected) {
    const unitId = passageOf(l.eventId);
    const why = refusedWhy(l.code);
    const key = JSON.stringify([unitId, why]);
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { unitId, count: 1, why });
  }
  const all = [...rows.values()];
  return [...all.filter((r) => r.unitId !== null), ...all.filter((r) => r.unitId === null)];
}

/**
 * Which folds are open as the screen arrives: Refused whenever there is something refused, since
 * it is the one thing to act on, and the fold a link asked for (Sign out's
 * "See what is waiting" ask for Uploads). Nothing else: the screen starts short.
 */
export function foldsOpenAtFirst(asked: unknown): Set<SyncFold> {
  const open = new Set<SyncFold>(['refused']);
  if (asked === 'uploads' || asked === 'ready' || asked === 'backup') open.add(asked);
  return open;
}

/**
 * Me's line for Sync and offline: what needs noticing first (refused, or work waiting to send,
 * the sync icon's own count), else how ready this device is for offline. Live or offline with
 * nothing waiting is the screen's to say, not Me's. On a phone that shares nearby, recordings no
 * teammate's phone holds come before what waits (useOnlyHereNote, docs/nearby-sync-plan.md 15.5).
 */
export function meSyncLine(p: {
  refused: string | null; refusedEvents: number; work: WaitingWork; live: boolean; online: boolean | null; lastSync: string;
  offline: { kept: number; ready: number } | null;
}): string {
  if (p.refused) return syncSummary(p);
  if (p.refusedEvents > 0) return t('account.sync.refusedCount', { n: p.refusedEvents });
  if (workCount(p.work) > 0) return syncSummary(p);
  return offlineCount(p.offline);
}
