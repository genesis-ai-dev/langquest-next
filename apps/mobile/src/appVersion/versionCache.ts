import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseBelowDays, parseCachedVersions, type BelowDays, type PlatformVersions } from './appVersionModel';

/** The last answer from the server, kept so a phone offline for months still knows its minimum. */
const LAST_KEY = 'app-versions:last';
/** The newest version that the person dismissed "New version available" for. */
const DISMISSED_KEY = 'app-versions:dismissed';
/** The days the server told this version it is below the minimum (appVersionModel.ts, GRACE_DAYS). */
const BELOW_KEY = 'app-versions:below-days';

/** What this phone kept: the server's last answer, the newest version dismissed, and the days below the minimum. */
export async function readVersionCache(): Promise<{ versions: PlatformVersions | null; dismissed: string | null; belowDays: BelowDays | null }> {
  const [[, last], [, gone], [, below]] = await AsyncStorage.multiGet([LAST_KEY, DISMISSED_KEY, BELOW_KEY]);
  return { versions: parseCachedVersions(last ?? null), dismissed: gone ?? null, belowDays: parseBelowDays(below ?? null) };
}

export function saveBelowDays(record: BelowDays | null): Promise<void> {
  return record ? AsyncStorage.setItem(BELOW_KEY, JSON.stringify(record)) : AsyncStorage.removeItem(BELOW_KEY);
}

export function saveVersions(versions: PlatformVersions): Promise<void> {
  return AsyncStorage.setItem(LAST_KEY, JSON.stringify({ versions }));
}

export function saveDismissed(version: string): Promise<void> {
  return AsyncStorage.setItem(DISMISSED_KEY, version);
}
