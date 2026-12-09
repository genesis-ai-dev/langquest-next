import type { Ctx } from '../shell/ctx';
import type { NearbyButtonState, NearbySwitchHandle } from './shareNearbyModel';

/**
 * The Share nearby switch (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md). Only a
 * phone shares nearby (useNearbySwitch.native.ts); on the web there is no switch.
 */
export function useNearbySwitch(_ctx: Ctx): NearbySwitchHandle | null {
  return null;
}

/** The header's Share nearby button: none on the web, which does not share nearby. */
export function useNearbyButton(_ctx: Ctx, _again?: unknown): NearbyButtonState | null {
  return null;
}
