/**
 * Telling people to update (decisions.md 154). The server records each
 * store version once it is live (app_versions(), storeReleases.ts), and
 * keeps the lowest version that may still sync, which rises by itself three
 * weeks after a version goes live
 * (docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md). This
 * says what a phone running some version should show:
 * - `required`: below the minimum, on the third day this phone has reached
 *   the server since it learned so (`GRACE_DAYS`). The app stops downloading
 *   and keeps sending the person's work until they update.
 * - `grace`: below the minimum, on fewer days with a connection than that. A
 *   bar says to update now, and downloads go on, so a phone at the edge of
 *   coverage is not cut off by its first short contact.
 * - `due`: below the version that becomes the minimum within a week. A bar
 *   says to update by that day, and it cannot be dismissed.
 * - `available`: an older version than the newest live one, and the person
 *   has not dismissed that newest one. When a coming minimum passes this
 *   version, the bar says the day (`updateBy`), from the first time the phone
 *   hears of it.
 * - `none`: up to date, or nothing known yet.
 */

import { compareVersions, versionParts } from '@langquest-next/core';

export { compareVersions, versionParts };

type Platform = 'ios' | 'android';

/** What the server says about one platform (app_versions()). */
export interface PlatformVersions {
  platform: Platform;
  /** The newest version live in the store, or null before any is recorded. */
  version: string | null;
  /** The lowest version that may still sync; '0' lets every version sync. */
  minVersion: string;
  /** The version that becomes the minimum next, and when (ms); both null when none is coming. */
  nextMinVersion: string | null;
  nextMinAt: number | null;
}

export type Offer = 'none' | 'available' | 'due' | 'grace' | 'required';

/** How long before the minimum rises past a phone's version the bar with the day cannot be dismissed. */
export const DUE_NOTICE_MS = 7 * 24 * 60 * 60_000;

/** On how many days a phone below the minimum reaches the server before its downloads stop. */
export const GRACE_DAYS = 3;

/** The days (the phone's own dates, 'YYYY-MM-DD') on which the server told this version it is below the minimum. */
export interface BelowDays {
  running: string;
  days: string[];
}

/** The phone's own date at `ms`, as BelowDays keeps it. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether `running` is below the minimum `versions` gives. A version that cannot be read never is. */
export function belowMinimum(running: string | null, versions: PlatformVersions | null): boolean {
  return !!versions && !!versionParts(running) && !!versionParts(versions.minVersion) && compareVersions(running!, versions.minVersion) < 0;
}

/**
 * The record after the server answered on `day`: the day added while `running` is below the minimum, and
 * nothing once it is not. A record for another version (before an update) starts again.
 */
export function afterAnswer(record: BelowDays | null, running: string | null, versions: PlatformVersions, day: string): BelowDays | null {
  if (!running || !belowMinimum(running, versions)) return null;
  const days = record?.running === running ? record.days : [];
  return { running, days: days.includes(day) ? days : [...days, day] };
}

/** How many days the server told `running` it is below the minimum (0 for a record of another version). */
export function daysBelow(record: BelowDays | null, running: string | null): number {
  return record && record.running === running ? record.days.length : 0;
}

/** The saved record, or null when it is missing or not what was saved. */
export function parseBelowDays(raw: string | null): BelowDays | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<BelowDays> | null;
    if (!v || typeof v.running !== 'string' || !Array.isArray(v.days) || !v.days.every((d) => typeof d === 'string')) return null;
    return { running: v.running, days: v.days };
  } catch {
    return null;
  }
}

/** When `running` falls below the minimum next, or null when the next minimum is not above it. */
export function updateBy(running: string | null, versions: PlatformVersions | null): number | null {
  if (!versions?.nextMinVersion || versions.nextMinAt === null || !versionParts(running)) return null;
  return compareVersions(running!, versions.nextMinVersion) < 0 ? versions.nextMinAt : null;
}

/**
 * What a phone running `running` should show at `now`, having been told it is below the minimum on `daysBelow`
 * days. A version it cannot read is never stopped.
 */
export function offerFor(input: { running: string | null; versions: PlatformVersions | null; dismissed: string | null; now: number; daysBelow: number }): Offer {
  const { running, versions, dismissed, now } = input;
  if (!versions || !versionParts(running)) return 'none';
  if (belowMinimum(running, versions)) return input.daysBelow >= GRACE_DAYS ? 'required' : 'grace';
  const by = updateBy(running, versions);
  if (by !== null && by - now <= DUE_NOTICE_MS) return 'due';
  if (!versions.version || !versionParts(versions.version)) return 'none';
  if (compareVersions(running!, versions.version) >= 0) return 'none';
  if (dismissed && compareVersions(dismissed, versions.version) >= 0) return 'none';
  return 'available';
}

/**
 * Whether the small update inside the app (UpdateBanner.tsx) shows its line beside this bar. Not
 * while the "new version available" bar shows: two bars about updates, one above the other,
 * confuse people, and the store version is the one that brings everything. Once the person
 * closes that bar, the line shows again, for a person who cannot install the store version yet.
 * The bars with no close button (`due`, `grace`, `required`) leave the line, so a person who
 * cannot install the store version still gets the small update
 * (docs/decisions/2026-12-15-one-update-bar-at-a-time.md).
 */
export function showsUpdateLine(offer: Offer): boolean {
  return offer !== 'available';
}

/** The store page where the person gets the newest version. */
export function storeUrl(platform: Platform): string {
  return platform === 'ios'
    ? 'https://apps.apple.com/app/id6812492008'
    : 'https://play.google.com/store/apps/details?id=com.frontierrnd.langquestnext';
}

/** How often a phone asks the server, at most. */
export const ASK_EVERY_MS = 60 * 60_000;

/** Whether enough time has passed since the phone last asked (`askedAt` 0 before the first). */
export function dueToAsk(askedAt: number, now: number): boolean {
  return now - askedAt >= ASK_EVERY_MS;
}

/** The next minimum as the app keeps it: both a readable version and a time, or neither. */
function nextMinimum(version: unknown, at: unknown): Pick<PlatformVersions, 'nextMinVersion' | 'nextMinAt'> {
  const ms = typeof at === 'number' ? at : typeof at === 'string' ? Date.parse(at) : NaN;
  return typeof version === 'string' && versionParts(version) && Number.isFinite(ms)
    ? { nextMinVersion: version, nextMinAt: ms }
    : { nextMinVersion: null, nextMinAt: null };
}

/** This platform's row of app_versions(), as the app names it; null when the server has none (or sent something else). */
export function versionsFromRows(data: unknown, platform: Platform): PlatformVersions | null {
  if (!Array.isArray(data)) return null;
  const row = (data as { platform?: unknown; version?: unknown; min_version?: unknown; next_min_version?: unknown; next_min_at?: unknown }[])
    .find((r) => r?.platform === platform);
  if (!row || typeof row.min_version !== 'string') return null;
  return {
    platform,
    version: typeof row.version === 'string' ? row.version : null,
    minVersion: row.min_version,
    ...nextMinimum(row.next_min_version, row.next_min_at)
  };
}

/**
 * The saved last answer, or null when it is missing or not what was saved (a damaged cache is ignored, never
 * trusted). One saved before the next minimum was known has none.
 */
export function parseCachedVersions(raw: string | null): PlatformVersions | null {
  if (!raw) return null;
  try {
    const v = (JSON.parse(raw) as { versions?: Partial<PlatformVersions> | null } | null)?.versions;
    if (!v || (v.platform !== 'ios' && v.platform !== 'android') || typeof v.minVersion !== 'string') return null;
    if (v.version !== null && typeof v.version !== 'string') return null;
    return { platform: v.platform, version: v.version, minVersion: v.minVersion, ...nextMinimum(v.nextMinVersion, v.nextMinAt) };
  } catch {
    return null;
  }
}
