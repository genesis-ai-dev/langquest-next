import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseBelowDays, parseCachedVersions, type BelowDays, type PlatformVersions } from './appVersionModel';

/** The last answer from the server, kept so a phone offline for months still knows its minimum. */
const LAST_KEY = 'app-versions:last';
/** The days the server told this version it is below the minimum (appVersionModel.ts, GRACE_DAYS). */
const BELOW_KEY = 'app-versions:below-days';

/**
 * What this phone kept: the server's last answer and the days below the minimum. A version the person
 * closed the bar for, kept before the bar lost its close button ('app-versions:dismissed'), is not
 * read (docs/decisions/2026-12-15-one-update-bar-at-a-time.md).
 */
export async function readVersionCache(): Promise<{ versions: PlatformVersions | null; belowDays: BelowDays | null }> {
  const [[, last], [, below]] = await AsyncStorage.multiGet([LAST_KEY, BELOW_KEY]);
  return { versions: parseCachedVersions(last ?? null), belowDays: parseBelowDays(below ?? null) };
}

export function saveBelowDays(record: BelowDays | null): Promise<void> {
  return record ? AsyncStorage.setItem(BELOW_KEY, JSON.stringify(record)) : AsyncStorage.removeItem(BELOW_KEY);
}

export function saveVersions(versions: PlatformVersions): Promise<void> {
  return AsyncStorage.setItem(LAST_KEY, JSON.stringify({ versions }));
}
