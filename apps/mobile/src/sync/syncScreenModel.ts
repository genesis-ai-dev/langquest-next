// What Sync and offline says, as pure rules (docs/decisions/2026-11-18-sync-and-offline-one-screen.md):
// the strip's link, each fold's one line and whether it needs attention, and which folds open by
// themselves. No React, no I/O: test/syncScreenModel.test.ts. Me's line for the screen is in
// account/meModel.ts, so that a first visit to the web app does not load these rules.
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { offlineCount } from '../account/meModel';
import type { InstallItem } from '../nearby/carriedApkModel';
import type { SyncStanding } from './syncStanding';
import type { RejectCode } from '@langquest-next/sync';

/** Where the line between phone and server stands, as the strip draws it (transit.tsx). */
export type StripLink = 'live' | 'checking' | 'offline' | 'refused';

/** A fold's summary that needs attention: amber for something to do, red for something refused. */
type FoldTone = 'amber' | 'red' | null;

/** The folds a person can open. */
export type SyncFold = 'refused' | 'uploads' | 'ready' | 'backup';

/**
 * The strip's link for the screen's standing: a solid line while live, dashed while the live
 * channel is down or the connection is not known yet, broken while offline or while a sign-in waits to be renewed (nothing reaches
 * the server either way), and an alert on the server where it refuses this account.
 * An app too old to download the team's changes still uploads its own work, so its line is the dashed one.
 */
export function stripLink(s: SyncStanding): StripLink {
  return s === 'live' ? 'live' : s === 'offline' || s === 'signIn' ? 'offline' : s === 'refused' ? 'refused' : 'checking';
}

/** One summary line of two parts, in the order each language joins them. */
export function joined(a: string, b: string | null): string {
  return b ? t('account.sync.fold.join', { a, b }) : a;
}

/**
 * Uploads' line: everything uploaded and when it last went, or what waits and whether it is going
 * up (uploadsSummary), then how fast, while it goes (`rate`).
 */
export function uploadsLine(summary: { waiting: boolean; title: string; sub: string | null }, offline: boolean, rate: string | null = null): { line: string; tone: FoldTone } {
  return { line: joined(joined(summary.title, summary.sub), summary.waiting ? rate : null), tone: summary.waiting && offline ? 'amber' : null };
}

/**
 * Ready for offline's line, the one place that says it (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md):
 * how many kept passages are on this device, how much audio is still to download, then one thing more. While files
 * come down (`moving`), that they do and how fast (`rate`). Else, offline and short of any, to connect. Else, for
 * someone who can let a new person in, whether the install file is in hand (installFileItem), or, `newer`, that a newer
 * one is ready (keptBehind, which the caller passes only while online). During a language's first download (`fill`) it
 * counts the passages that have arrived: until that ends a passage may not be here at all (decisions.md 147), nor its
 * audio be known. Amber while any of them still needs doing, so a person packing for a trip sees it before leaving: a
 * newer file counts, since its app may hold fixes the newcomer needs offline (Carl, 2026-11-19).
 */
export function readyLine(s: { kept: number; ready: number; bytesToFetch: number } | null, install: InstallItem | null,
  o: { offline: boolean; moving: boolean; rate?: string | null; newer?: boolean; fill?: Fill | null }): { line: string; tone: FoldTone } {
  const filling = isFilling(o.fill) ? { kept: o.fill.total, ready: o.fill.filled } : null;
  const passages = filling ?? s;
  const short = !!passages && passages.kept > 0 && passages.ready < passages.kept;
  const left = short && !filling && s && s.bytesToFetch > 0 ? t('offline.summary.sizeLeft', { size: formatBytes(s.bytesToFetch) }) : null;
  const fresh = !!o.newer && install === 'ready';
  const file = install === null ? null : t(fresh ? 'nearby.installFile.newerShort' : INSTALL_LINE[install]);
  const next = o.offline ? (short ? t('offline.group.statusConnect') : file)
    : filling ? t('offline.fill.title')
    : o.moving ? joined(t('offline.downloading'), o.rate ?? null)
    : file;
  return { line: joined(joined(offlineCount(passages), left), next), tone: short || (install !== null && install !== 'ready') || fresh ? 'amber' : null };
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
