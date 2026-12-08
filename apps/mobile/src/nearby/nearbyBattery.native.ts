import type { NearbyBattery } from '@langquest-next/sync/nearby';

/**
 * The phone's battery, for Share nearby's room records
 * (docs/decisions/2026-11-30-share-nearby-records-the-battery.md): its level and whether it is on
 * power, or null when it cannot say (an iPhone simulator, a phone that gives no level). The room
 * reads it as it starts and as it stops, so each run's record says what it cost. `expo-battery`
 * loads on first use: a phone whose build lacks its native half (a development client made before
 * it) records no battery rather than failing to share.
 *
 * Whether the phone is on power is also kept as last heard (`nearbyPluggedNow`), from each reading
 * and from the phone's own word when it changes, so the switch's room can lift its limit of file
 * bytes on power as each session opens (docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md).
 */

type BatteryModule = typeof import('expo-battery');

let module: Promise<BatteryModule | null> | null = null;
let plugged = false;

function loaded(): Promise<BatteryModule | null> {
  module ??= import('expo-battery').then((battery) => {
    // Told when it is plugged in or out, for the rest of the run.
    try {
      battery.addBatteryStateListener(({ batteryState }) => { plugged = pluggedOf(battery, batteryState); });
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
  if (!(batteryLevel >= 0 && batteryLevel <= 1) || batteryState === battery.BatteryState.UNKNOWN) return null;
  return { level: batteryLevel, plugged };
}

/** Whether the phone was on power as last heard: false until a room has read the battery, or where it cannot say. */
export function nearbyPluggedNow(): boolean {
  return plugged;
}
