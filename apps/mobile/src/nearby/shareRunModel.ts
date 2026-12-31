import type { SessionReportLike } from './nearbyRunModel';

/**
 * A share a person tapped for (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, docs/nearby-sync-plan.md 15.24):
 * Share nearby at full speed for a while, started by a card's button, under the one switch. It runs the one room for the
 * open language with what only a person who tapped should have: the hotspot, an iPhone joining an Android's Wi-Fi, no
 * limit on files, the screen kept on and looking all the time, and Hello takes the teammates it was tapped for whatever
 * their certificate's age, and notes the day (`keys`). Every other teammate is held to the switch's window still.
 *
 * It ends itself (`runUntil`): `NEARBY_RUN_LEVEL_MS` after it is up to date with the teammates it was for, or
 * `NEARBY_RUN_QUIET_MS` after the last session that moved anything (or after it began, if none has), and at most
 * `NEARBY_RUN_MAX_MS` after it began, and once the phone has internet (`runEndsOnline`); never while a session is under way. Locking the phone stops the radios as it stops
 * every room; the time goes on. Kept in memory only: LangQuest closed ends it. Starting guesses, to tune from the field
 * records (`mode` `run`).
 */
export const NEARBY_RUN_MAX_MS = 30 * 60_000;
export const NEARBY_RUN_QUIET_MS = 10 * 60_000;
export const NEARBY_RUN_LEVEL_MS = 2 * 60_000;

/** Which card's button started a share: recordings waiting, or Keep sharing for one teammate or everyone here. Connect starts none. */
export type ShareCardKind = 'recordings' | 'keep' | 'all';

export interface ShareRun {
  card: ShareCardKind;
  /** The install keys of the teammates it was tapped for: Hello takes them whatever their certificate's age. */
  keys: readonly string[];
  started: number;
  /** The last session that moved anything ended then; null before one has. */
  lastMoved: number | null;
  /** Up to date with the teammates it was for since then; null while it is not. */
  levelSince: number | null;
  /** A session is under way: it waits for it to end. */
  sharing: boolean;
  /** The teammates it was for whose session ended with all the work across. */
  done: readonly string[];
}

/** A card's button pressed now. */
export function runStarted(card: ShareCardKind, keys: readonly string[], now: number): ShareRun {
  return { card, keys: [...new Set(keys)], started: now, lastMoved: null, levelSince: null, sharing: false, done: [] };
}

/**
 * What a run hears of its room: a session begun; one ended, with whom, whether it moved anything and whether all the
 * work went across; the room up to date with everyone in range; or the room stopped.
 */
export type ShareRunHeard =
  | { t: 'session' }
  | { t: 'ended'; key: string | null; moved: boolean; workDone: boolean }
  | { t: 'level' }
  | { t: 'stopped' };

export function runAfter(r: ShareRun, e: ShareRunHeard, now: number): ShareRun {
  switch (e.t) {
    case 'session':
      return r.sharing && r.levelSince === null ? r : { ...r, sharing: true, levelSince: null };
    case 'ended': {
      const done = e.workDone && e.key !== null && r.keys.includes(e.key) && !r.done.includes(e.key) ? [...r.done, e.key] : r.done;
      // Up to date with everyone it was for: the short wait begins.
      const level = r.keys.length > 0 && r.keys.every((k) => done.includes(k));
      return { ...r, sharing: false, done, lastMoved: e.moved ? now : r.lastMoved, levelSince: level ? r.levelSince ?? now : r.levelSince };
    }
    case 'level':
      return r.levelSince === null ? { ...r, levelSince: now } : r;
    case 'stopped':
      return r.sharing ? { ...r, sharing: false } : r;
  }
}

/** When a run ends itself, unless a session is under way then. */
export function runUntil(r: ShareRun): number {
  const quiet = (r.lastMoved ?? r.started) + NEARBY_RUN_QUIET_MS;
  const level = r.levelSince === null ? Number.POSITIVE_INFINITY : r.levelSince + NEARBY_RUN_LEVEL_MS;
  return Math.min(r.started + NEARBY_RUN_MAX_MS, quiet, level);
}

/** Whether a run is over now: its time is up and no session is under way. */
export function runOver(r: ShareRun | null, now: number): boolean {
  return r !== null && !r.sharing && now >= runUntil(r);
}

/**
 * Whether a run ends because the phone has internet (2026-12-21): the room no longer counts as offline (`offline`,
 * `offlineForSharing`: a minute online, or the room stopped) and no session is under way. Its work goes through the
 * internet then, and without this the share stood on screen until its quiet time ran out, with the radios off.
 */
export function runEndsOnline(r: ShareRun | null, f: { offline: boolean }): boolean {
  return r !== null && !r.sharing && !f.offline;
}

/**
 * Whether Share nearby and the header show the share as under way: offline, or a session finishing. In the first minute
 * online it goes on unseen, so a phone that flips between online and offline keeps the share the person tapped for.
 */
export function runShown(r: ShareRun | null, f: { offline: boolean }): r is ShareRun {
  return r !== null && (f.offline || r.sharing);
}

/** Whether a session moved anything either way: events, recordings or the library's files. */
export function movedAnything(report: Pick<SessionReportLike, 'got' | 'sent' | 'files' | 'libraryFiles'>): boolean {
  return report.got.events + report.sent.events + report.files.got + report.files.served + (report.libraryFiles?.got ?? 0) > 0;
}

/** Whether a run takes this teammate whatever their certificate's age: one it was tapped for. */
export function runTakes(r: ShareRun | null, key: string): boolean {
  return r !== null && r.keys.includes(key);
}
