/**
 * Telling people to update (decisions.md 154). The server records each
 * store version once it is live (app_versions(), storeReleases.ts), and
 * keeps the lowest version that may still sync, which rises by itself three
 * weeks after a version goes live
 * (docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md). This
 * says what a phone running some version should show:
 * - `required`: below the minimum. The app stops syncing and keeps the
 *   person's work on the phone until they update.
 * - `due`: below the version that becomes the minimum within a week. A bar
 *   says to update by that day, and it cannot be dismissed.
 * - `available`: an older version than the newest live one, and the person
 *   has not dismissed that newest one.
 * - `none`: up to date, or nothing known yet.
 */

import { compareVersions, versionParts } from '@langquest-next/core';

export { compareVersions, versionParts };

export type Platform = 'ios' | 'android';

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

export type Offer = 'none' | 'available' | 'due' | 'required';

/** How long before the minimum rises past a phone's version the phone says to update by that day. */
export const DUE_NOTICE_MS = 7 * 24 * 60 * 60_000;

/** When `running` falls below the minimum next, or null when the next minimum is not above it. */
export function updateBy(running: string | null, versions: PlatformVersions | null): number | null {
  if (!versions?.nextMinVersion || versions.nextMinAt === null || !versionParts(running)) return null;
  return compareVersions(running!, versions.nextMinVersion) < 0 ? versions.nextMinAt : null;
}

/** What a phone running `running` should show at `now`. A version it cannot read is never stopped. */
export function offerFor(input: { running: string | null; versions: PlatformVersions | null; dismissed: string | null; now: number }): Offer {
  const { running, versions, dismissed, now } = input;
  if (!versions || !versionParts(running)) return 'none';
  if (versionParts(versions.minVersion) && compareVersions(running!, versions.minVersion) < 0) return 'required';
  const by = updateBy(running, versions);
  if (by !== null && by - now <= DUE_NOTICE_MS) return 'due';
  if (!versions.version || !versionParts(versions.version)) return 'none';
  if (compareVersions(running!, versions.version) >= 0) return 'none';
  if (dismissed && compareVersions(dismissed, versions.version) >= 0) return 'none';
  return 'available';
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
