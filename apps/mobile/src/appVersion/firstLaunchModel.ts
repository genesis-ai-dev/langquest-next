/**
 * The first launch after install waits a few seconds for the latest OTA
 * update (decisions.md 153), so a new install opens on today's code instead
 * of the code built into the store build, which may be weeks older. Only that
 * one launch waits, and never for long: people often open the app with no
 * connection, where the check fails at once, and on a slow one the wait ends
 * at FIRST_LAUNCH_WAIT_MS whatever happened. Later launches never wait;
 * expo-updates' fallbackToCacheTimeout stays 0 (app.json).
 *
 * The first launch of each new store version waits the same way, so an app
 * updated from the store opens on today's code and does not ask the person to
 * tap the update line again: the mark names the store version that looked
 * (`lookedOnThisBuild`, docs/decisions/2026-12-15-one-update-bar-at-a-time.md).
 */

/** The longest the first launch waits for the latest OTA update. */
export const FIRST_LAUNCH_WAIT_MS = 5000;

/** Set on the phone when the first launch of a store version has looked, so no later launch of it waits. Its value names that version. */
export const FIRST_LAUNCH_KEY = 'first-launch-update:looked';

/** Whether this launch waits: the first on a phone with OTA updates, running the code built into the app. */
export function waitsForUpdate(launch: { web: boolean; dev: boolean; updatesEnabled: boolean; embedded: boolean; looked: boolean }): boolean {
  return !launch.web && !launch.dev && launch.updatesEnabled && launch.embedded && !launch.looked;
}

/** What the wait ended with: restart into the update that arrived, or open the app as it is. */
export function afterWait(result: 'fetched' | 'none' | 'failed' | 'timeout'): 'restart' | 'open' {
  return result === 'fetched' ? 'restart' : 'open';
}

/**
 * Whether the first launch of the running store version has looked already, from the saved mark.
 * A mark from before marks named the version (a time) is another version's, so the next store
 * version looks once. A phone that cannot name its version looks once after install, as before.
 */
export function lookedOnThisBuild(mark: string | null, storeBuild: string | null): boolean {
  if (mark === null) return false;
  return storeBuild === null || mark === storeBuild;
}

/** The store version a mark names: version and build number, as the phone's settings show them; null when the phone cannot say. */
export function storeBuildOf(version: string | null, build: string | null): string | null {
  return version ? `${version} (${build ?? ''})` : null;
}
