// The filming build's stand-in for src/nearby/useNearby.native.ts (film/README.md): the page's view, made by the app's own
// `nearbyViewOf` from the film's room (nearbyRoom.ts).
import { encodeHlc, languagePeople } from '@langquest-next/core';
import { useMemo } from 'react';
import type { LastSession } from '../src/nearby/lastSessionModel';
import { nearbyViewOf, type NearbyActions, type NearbyHandle, type NearbyWhyNot } from '../src/nearby/nearbyRunModel';
import type { PermissionStep } from '../src/nearby/nearbyPermissionsModel';
import { quietLineOf, type QuietLine } from '../src/nearby/quietUntilModel';
import { readyToCarryOf } from '../src/nearby/readyToCarryModel';
import { useSharingRun } from '../src/nearby/useSharingRun';
import type { Ctx } from '../src/shell/ctx';
import { isOffline } from '../src/sync/uploadsModel';
import { rest } from './kept';
import { room, useFeature } from './nearbyRoom';

const NOTHING = (): void => undefined;
const DAY_MS = 86_400_000;
const EXPLAIN: PermissionStep = { t: 'explain', reason: 'nearby-devices', permissions: ['BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT', 'BLUETOOTH_ADVERTISE', 'NEARBY_WIFI_DEVICES'] };

const actions: NearbyActions = {
  press: NOTHING, lookAgain: NOTHING, tap: NOTHING, warned: NOTHING, share: NOTHING, stopShare: NOTHING, openSettings: async () => undefined,
  askPermissions: async () => { await rest(400); room.set((r) => ({ ...r, allowed: true })); },
  setSwitch: async (on) => { room.set((r) => ({ ...r, on })); }
};

export function useNearby(ctx: Ctx): NearbyHandle {
  const { offered, whyNot } = useNearbyOffered(ctx);
  const { on, allowed, lastWith } = room.use();
  const run = useSharingRun();
  const { actorId } = ctx.session;
  const { languageId } = ctx.language;
  const offline = isOffline(ctx.language.online);
  const members = useMemo(() => [...languagePeople(ctx.org.state, languageId).keys()], [ctx.org.state, languageId]);
  const view = useMemo(() => {
    const last = new Map([...lastWith].map(([profileId, okAt]): [string, LastSession] => [profileId, { profileId, okAt, failedAt: null }]));
    const carry = readyToCarryOf({
      me: actorId, myKey: null, members, names: new Map(), vectorKeys: [], holdings: new Map(), present: new Set(), batches: [...lastWith].map(([actorId, at]) => ({ key: actorId, actorId, firstHlc: encodeHlc(at, 0, 'film') })), inRange: [], hold: true, noRoom: false,
      pulledUnshared: false, olderFromServer: false, farAhead: [], lastOnlineMs: Date.now(), todayStartMs: new Date().setHours(0, 0, 0, 0)
    });
    return nearbyViewOf({
      offered, iphone: false, tapCoversAll: false, whyNot, radiosOff: [], permissions: allowed ? { state: 'granted', step: { t: 'ready' } } : { state: 'needed', step: EXPLAIN },
      worn: false, run, holding: 0, hold: true, switchOn: on, sharing: null, cards: [], localNet: null, offline, carry, last
    });
  }, [offered, whyNot, on, allowed, lastWith, run, actorId, members, offline]);
  return useMemo(() => ({ view, actions }), [view]);
}

export function useNearbyOffered(ctx: Ctx): { offered: boolean; whyNot: NearbyWhyNot | null } {
  const on = useFeature(ctx, 'nearby');
  return useMemo(() => ({ offered: on, whyNot: on ? null : 'not-in-build' }), [on]);
}

/** Every teammate was online today, so this phone goes on sharing with each for two weeks (`NEARBY_OPEN_FRESH_MS`). */
export function useQuietUntil(ctx: Ctx, usable: boolean): ReadonlyMap<string, QuietLine> | null {
  const { on } = room.use();
  const { languageId, online } = ctx.language;
  const { state } = ctx.org;
  return useMemo(() => {
    if (!usable || !on || !isOffline(online)) return null;
    const now = Date.now();
    return new Map([...languagePeople(state, languageId).keys()].flatMap((id) => { const line = quietLineOf(now + 14 * DAY_MS, now); return line ? [[id, line] as const] : []; }));
  }, [usable, on, online, state, languageId]);
}
