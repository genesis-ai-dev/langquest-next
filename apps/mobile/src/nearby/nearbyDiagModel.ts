import type { PermissionsState, RadioOff } from './nearbyPermissionsModel';
import type { NearbyWhyNot } from './nearbyRunModel';

/** One of sync's `NEARBY_DIAG_BLOCKED` (apps/mobile/test/nearbyDiagModel.test.ts holds them equal). */
export type NearbyBlocked = Exclude<NearbyWhyNot, 'loading'> | `${RadioOff}-off` | 'permission-approximate' | 'permission-blocked';

/**
 * Why Share nearby cannot run, as diagnostics say it (packages/sync/src/nearbyDiag.ts): the
 * phone's or the identity's reason first, then a radio off, then permissions refused. Null while
 * it is being worked out, while a prompt is still to come, and when it can run. Only a phone's
 * files import this, so the web carries none of it; the type is spelt here, since only a phone's
 * own file (`.native`, `.android`, `.ios`) may import the nearby entry. An iPhone's reasons are
 * among Android's: it never says `android-too-old`, `no-wifi-direct`, `location-off` or
 * `permission-approximate`.
 */
export function nearbyBlockedOf(whyNot: NearbyWhyNot | null, radiosOff: readonly RadioOff[], permissions: PermissionsState): NearbyBlocked | null {
  if (whyNot === 'loading') return null;
  if (whyNot !== null) return whyNot;
  if (radiosOff[0]) return `${radiosOff[0]}-off`;
  if (permissions === 'blocked' || permissions === 'approximate') return `permission-${permissions}`;
  return null;
}

/**
 * How often sharing while LangQuest is open records Find failing with one code in one language, at most (decision 235 as
 * amended, 2026-12-04). Each failure rests the room a minute and it tries again, so a phone whose scan keeps failing
 * would write a record a minute, and a phone offline for weeks would fill its queue with them.
 */
export const NEARBY_FIND_RECORD_EVERY_MS = 60 * 60_000;

/**
 * Whether Find failing under `key` (the language and the code) is recorded now: the first time, and then once each
 * `NEARBY_FIND_RECORD_EVERY_MS`. When it is, `last` keeps the time.
 */
export function findRecordDue(last: Map<string, number>, key: string, now: number): boolean {
  const at = last.get(key);
  if (at !== undefined && now - at < NEARBY_FIND_RECORD_EVERY_MS) return false;
  last.set(key, now);
  return true;
}
