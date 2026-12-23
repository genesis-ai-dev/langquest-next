// Which passages of a list have a study guide, so a row can count its steps
// as the passage's page does (passage/pathCountModel.ts).
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import type { HasStudy } from '../passage/pathCountModel';
import { useSlowly } from '../ui/useSlowly';
import { useStudyGuideSet } from './useStudyGuides';

/** How far behind the language the looking up may run: a sync changes it many times a second (StudyPrefetch.tsx). */
const FOLLOW_MS = 3000;

/**
 * Has each passage a guide, chosen as its page chooses it? Only what offers
 * the guides is read, not the guides. Null while that is being read; a read
 * that failed (offline, not on this device) says no, as the page then shows
 * no Study either.
 */
export function useHasStudy(ctx: Ctx, unitIds: readonly string[]): (unitId: string) => HasStudy {
  // By their members: the rows are listed anew on every change of the language.
  const key = unitIds.join('\n');
  const ids = useMemo(() => (key ? key.split('\n') : []), [key]);
  const { languageId, state } = ctx.language;
  const now = useMemo(() => ({ languageId, state }), [languageId, state]);
  const slow = useSlowly(now, FOLLOW_MS);
  const { chosen, lookedUp, failed } = useStudyGuideSet(ctx, ids, {
    // Another language's state, or none yet, is never what these passages are looked up in.
    state: slow.languageId === languageId && slow.state ? slow.state : state, entries: false
  });
  return useMemo(() => (unitId: string) => (chosen.has(unitId) ? true : lookedUp.has(unitId) || failed ? false : null), [chosen, lookedUp, failed]);
}
