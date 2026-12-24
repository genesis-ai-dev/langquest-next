// The film's sharing room (film/README.md): the Share nearby switch, Android's question, and a teammate's phone that comes
// near when the script says so. What the room hears goes through the app's own sharing state (src/nearby/sharingRunNow.ts,
// nearbyRunModel.ts), so the page, the header's button and Sync's row say what they would on a phone.
import { useEffect } from 'react';
import { nearbyFlag, onNearbyFlag } from '../src/nearby/nearbyFlag';
import type { SessionReportLike } from '../src/nearby/nearbyRunModel';
import { radiosReported } from '../src/nearby/radiosNow';
import { sharingDid, sharingNoted } from '../src/nearby/sharingRunNow';
import type { Ctx } from '../src/shell/ctx';
import { isOffline } from '../src/sync/uploadsModel';
import { AS_PHONE } from './asPhone';
import { keep, rest } from './kept';
import { addToStage } from './stage';
import type { Swapped } from './stageTypes';

/** `allowed`: Android's own question about devices nearby was answered; the film leaves its box out. */
export interface Room { on: boolean; allowed: boolean; lastWith: ReadonlyMap<string, number> }
export const room = keep<Room>({ on: false, allowed: false, lastWith: new Map() });

/** Whether staff turned a feature on for the open organization, as the server last said; kept, since a film goes offline. */
const features = keep<Record<string, readonly string[]>>({});
export function useFeature(ctx: Ctx, feature: 'nearby' | 'nearby_join'): boolean {
  const { actorId } = ctx.session;
  useEffect(() => {
    const read = () => { const said = nearbyFlag(actorId).features; if (said) features.set(said); };
    read();
    return onNearbyFlag(read);
  }, [actorId]);
  return AS_PHONE && (features.use()[ctx.language.orgId] ?? []).includes(feature);
}

/** Runs the room while the switch is on and there is no internet, as a phone's does. Mounted once, by the header's button. */
export function useFilmRoom(ctx: Ctx, orgOn: boolean): void {
  const { on, allowed } = room.use();
  const runs = orgOn && on && allowed && isOffline(ctx.language.online);
  useEffect(() => {
    if (!runs) return;
    sharingDid({ t: 'started' });
    radiosReported(true);
    return () => { sharingDid('stopped'); radiosReported(false); };
  }, [runs]);
}

const TAG = 'film-teammate';

/** A teammate's phone comes near: heard, connected, and what each lacks goes across in a few seconds. */
async function teammate(profileId: string, swapped: Swapped): Promise<void> {
  const report = (share: number, how: string): SessionReportLike => ({
    role: 'i', ended: { how }, peer: { profileId, tag: TAG, installKey: TAG }, newerAppNeeded: false, clockOff: false, linkKind: 'wifi-direct',
    got: { events: Math.round(swapped.changesIn * share), refused: 0 }, sent: { events: Math.round(swapped.changesOut * share) },
    files: { got: Math.floor(swapped.recordingsIn * share), served: Math.floor(swapped.recordingsOut * share), failed: 0, noRoom: false, cutBackups: false },
    libraryFiles: null, workDone: share === 1, older: false, farAhead: []
  });
  sharingDid({ t: 'room', report: { t: 'teammates', seen: [{ tag: TAG, key: TAG, older: false }] }, worn: false, names: new Map([[TAG, profileId]]) });
  await rest(1200);
  sharingDid({ t: 'room', report: { t: 'session', tag: TAG, role: 'i' }, worn: false });
  for (let i = 1; i <= 8; i++) {
    await rest(450);
    sharingDid({ t: 'progress', report: report(i / 8, '') });
  }
  await rest(500);
  sharingDid({ t: 'room', report: { t: 'ended', tag: TAG, report: report(1, 'done') }, worn: false });
  sharingDid({ t: 'room', report: { t: 'level' }, worn: false });
  room.set((r) => ({ ...r, lastWith: new Map([...r.lastWith, [profileId, Date.now()]]) }));
  sharingNoted();
}

addToStage({ teammate: (profileId, swapped) => { void teammate(profileId, swapped); } });
