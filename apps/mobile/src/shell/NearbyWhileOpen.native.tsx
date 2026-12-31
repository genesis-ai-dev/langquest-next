import { useEffect } from 'react';
import { forgetCards } from '../nearby/nearbyCards';
import { endShareRun } from '../nearby/shareRun';
import { forgetSharingRun } from '../nearby/sharingRunNow';
import { usePublishNearbyCanRun } from '../nearby/useNearbyCanRun';
import { useLibraryNeedsWatch } from '../nearby/useLibraryNeedsWatch.native';
import { useNearbyWhileOpen, useNoMetUnderCover, useWhileOpenWanted } from '../nearby/useNearbyWhileOpen.native';
import { useTellSavedHere } from '../sync/useTellSavedHere';
import type { Ctx } from './ctx';
import { useAppCovered } from './useAppCovered';

/**
 * Sharing nearby while LangQuest is open (docs/nearby-sync-plan.md 15.6, 15.23, 15.24), on an Android phone or an
 * iPhone: mounted once beside the screens, whatever screen is open, and drawing nothing. It runs the one sharing room,
 * which the Share nearby switch turns on (docs/decisions/2026-12-08-share-nearby-is-one-switch.md), at full speed for a
 * while when a person taps a card's button. It reads only what costs nothing (the organization's `nearby` as last heard,
 * the switch, a cover, the language offline); the room's own hook, which reads the radios and permissions, mounts only
 * when those say it may be wanted, and stops its room when it unmounts. Under a cover it forgets the days teammates were
 * met, and ends a tapped share; another person or language forgets what the room saw and its cards.
 */
export function NearbyWhileOpen(props: { ctx: Ctx }) {
  useNoMetUnderCover();
  const { worn } = useAppCovered();
  const { actorId } = props.ctx.session;
  const { orgId, languageId } = props.ctx.language;
  // A phone with a cover has no tapped share, nor does another person, nor another language.
  useEffect(() => { if (worn) endShareRun(); }, [worn]);
  useEffect(() => () => { endShareRun(); }, [actorId, orgId, languageId]);
  // What came across in one language is not the next one's, nor what waits.
  useEffect(() => { forgetSharingRun(); forgetCards(); }, [actorId, orgId, languageId]);
  // The copy on the memory card follows the work as it is saved (docs/backups.md); it listens from App.tsx.
  useTellSavedHere(props.ctx.language);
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
