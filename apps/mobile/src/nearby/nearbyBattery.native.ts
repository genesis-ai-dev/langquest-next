import type { NearbyBattery } from '@langquest-next/sync/nearby';

/**
 * The phone's battery, for Share nearby's room records
 * (docs/decisions/2026-11-30-share-nearby-records-the-battery.md): its level and whether it is on
 * power, or null when it cannot say (an iPhone simulator, a phone that gives no level). The room
 * reads it as it starts and as it stops, so each run's record says what it cost. `expo-battery`
 * loads on first use: a phone whose build lacks its native half (a development client made before
 * it) records no battery rather than failing to share.
 *
 * Whether the phone is on power, and its level, are also kept as last heard (`nearbyBatteryLastHeard`), from each
 * reading and from the phone's own word when either changes, so the switch's room can set its limit of file bytes by the
 * battery's tier as each session opens and keep the screen on only above a low battery
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */

type BatteryModule = typeof import('expo-battery');

let module: Promise<BatteryModule | null> | null = null;
let plugged = false;
let level: number | null = null;

function loaded(): Promise<BatteryModule | null> {
  module ??= import('expo-battery').then((battery) => {
    // Told when it is plugged in or out, for the rest of the run.
    try {
      battery.addBatteryStateListener(({ batteryState }) => { plugged = pluggedOf(battery, batteryState); });
      battery.addBatteryLevelListener(({ batteryLevel }) => { level = batteryLevel >= 0 && batteryLevel <= 1 ? batteryLevel : null; });
    } catch {
      // A build whose native half has no events: each reading still says it.
    }
    return battery;
  }).catch(() => null);
  return module;
}

/** Charging, full, or on power and held (Android's "not charging"): only unplugged, or unknown, is on battery. */
function pluggedOf(battery: BatteryModule, state: number): boolean {
  return state !== battery.BatteryState.UNPLUGGED && state !== battery.BatteryState.UNKNOWN;
}

export async function nearbyBatteryNow(): Promise<NearbyBattery | null> {
  const battery = await loaded();
  if (!battery || !(await battery.isAvailableAsync())) return null;
  const { batteryLevel, batteryState } = await battery.getPowerStateAsync();
  plugged = pluggedOf(battery, batteryState);
  level = batteryLevel >= 0 && batteryLevel <= 1 ? batteryLevel : null;
  if (level === null || batteryState === battery.BatteryState.UNKNOWN) return null;
  return { level: batteryLevel, plugged };
}

/**
 * The battery as last heard: on power or not (false until a room has read the battery, or where it cannot say), and its
 * level, null until read or where it cannot say.
 */
export function nearbyBatteryLastHeard(): { level: number | null; plugged: boolean } {
  return { level, plugged };
}
