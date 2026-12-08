import { useEffect } from 'react';
import { setMeeting } from '../nearby/nearbyMeeting';
import { forgetSharingRun } from '../nearby/sharingRunNow';
import { usePublishNearbyCanRun } from '../nearby/useNearbyCanRun';
import { useLibraryNeedsWatch } from '../nearby/useLibraryNeedsWatch.native';
import { useNearbyWhileOpen, useNoMetUnderCover, useWhileOpenWanted } from '../nearby/useNearbyWhileOpen.native';
import type { Ctx } from './ctx';
import { useAppCovered } from './useAppCovered';

/**
 * Sharing nearby while LangQuest is open (docs/nearby-sync-plan.md 15.6, 15.23), on an Android phone or an iPhone:
 * mounted once beside the screens, whatever screen is open, and drawing nothing. It runs the one sharing room, which the
 * Automatically switch and a meeting turn on (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
 * docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md). It reads only what costs nothing (the
 * organization's `nearby` as last heard, the switch, a meeting, a cover, the language offline); the room's own hook,
 * which reads the radios and permissions, mounts only when those say it may be wanted, and stops its room when it
 * unmounts. Under a cover it forgets the days teammates were met in a meeting, which only Automatically reads, and ends
 * a meeting; another person or language forgets what the room saw.
 */
export function NearbyWhileOpen(props: { ctx: Ctx }) {
  useNoMetUnderCover();
  const { worn } = useAppCovered();
  const { actorId } = props.ctx.session;
  const { orgId, languageId } = props.ctx.language;
  // A phone with a cover has no meeting, nor does another person.
  useEffect(() => { if (worn) setMeeting(false); }, [worn]);
  useEffect(() => () => { setMeeting(false); }, [actorId]);
  // What came across in one language is not the next one's.
  useEffect(() => { forgetSharingRun(); }, [actorId, orgId, languageId]);
  // Whether Share nearby can run here, for every download button: offline they offer keeping a passage, which a teammate fills (2026-11-25).
  usePublishNearbyCanRun(props.ctx);
  // What kept passages lack of the library, for the Map's offer from a teammate's phone and a save's asks (docs/book-download-plan.md).
  useLibraryNeedsWatch(props.ctx);
  return useWhileOpenWanted(props.ctx) ? <QuietRoom ctx={props.ctx} /> : null;
}

function QuietRoom(props: { ctx: Ctx }) {
  useNearbyWhileOpen(props.ctx);
  return null;
}
