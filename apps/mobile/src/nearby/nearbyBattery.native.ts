import type { NearbyBattery } from '@langquest-next/sync/nearby';

/**
 * The phone's battery, for Share nearby's room records
 * (docs/decisions/2026-11-30-share-nearby-records-the-battery.md): its level and whether it is on
 * power, or null when it cannot say (an iPhone simulator, a phone that gives no level). The room
 * reads it as it starts and as it stops, so each run's record says what it cost. `expo-battery`
 * loads on first use: a phone whose build lacks its native half (a development client made before
 * it) records no battery rather than failing to share.
 */

let module: Promise<typeof import('expo-battery') | null> | null = null;

export async function nearbyBatteryNow(): Promise<NearbyBattery | null> {
  module ??= import('expo-battery').catch(() => null);
  const battery = await module;
  if (!battery || !(await battery.isAvailableAsync())) return null;
  const { batteryLevel, batteryState } = await battery.getPowerStateAsync();
  if (!(batteryLevel >= 0 && batteryLevel <= 1) || batteryState === battery.BatteryState.UNKNOWN) return null;
  // Charging, full, or on power and held (Android's "not charging"): only unplugged is on battery.
  return { level: batteryLevel, plugged: batteryState !== battery.BatteryState.UNPLUGGED };
}
