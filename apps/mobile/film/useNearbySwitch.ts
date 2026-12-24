// The filming build's stand-in for src/nearby/useNearbySwitch.native.ts (film/README.md): the header's button and Sync's
// row, by the app's own rules, from the film's room.
import { useRef, useSyncExternalStore } from 'react';
import { onRadios, radiosOnNow } from '../src/nearby/radiosNow';
import { nearbyButtonOf, sameNearbyButton, switchLineOf, type NearbyButtonState, type NearbySwitchHandle } from '../src/nearby/shareNearbyModel';
import { useSharingRun } from '../src/nearby/useSharingRun';
import type { Ctx } from '../src/shell/ctx';
import { isOffline } from '../src/sync/uploadsModel';
import { room, useFeature, useFilmRoom } from './nearbyRoom';

export function useNearbySwitch(ctx: Ctx): NearbySwitchHandle | null {
  const orgOn = useFeature(ctx, 'nearby');
  const { on, allowed } = room.use();
  const run = useSharingRun();
  const radiosOn = useSyncExternalStore(onRadios, radiosOnNow, radiosOnNow);
  if (!orgOn) return null;
  const line = switchLineOf({ on, offline: isOffline(ctx.language.online), permissions: allowed ? 'granted' : 'needed', radiosOff: [], localNet: null, run });
  return { on, sharing: false, needsYou: false, line, radiosOn };
}

export function useNearbyButton(ctx: Ctx, _again?: unknown): NearbyButtonState | null {
  const handle = useNearbySwitch(ctx);
  useFilmRoom(ctx, handle !== null);
  const next = nearbyButtonOf({ handle, known: true, orgOn: handle !== null, worn: false, radio: true, offered: true, whyNot: null });
  const shown = useRef(next);
  if (!sameNearbyButton(shown.current, next)) shown.current = next;
  return shown.current;
}
