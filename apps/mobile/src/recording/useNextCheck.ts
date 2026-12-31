// The check that comes after a recording or a back translation is done, and
// who usually does it (decision 127): Done asks for it in the same tap.
import { useMemo } from 'react';
import type { PassageView } from '../passage/passageView';
import { nextAfterDone, recordCan, usualTargets } from '../passage/recordModel';
import { nobodyElseReviews } from '../passage/recordTextModel';
import type { Ctx } from '../shell/ctx';

/** `madeKindId` is the check a back translation is recorded for; without one, a version is published. */
export function useNextCheck(ctx: Ctx, v: PassageView, madeKindId?: string) {
  const { state, languageId, p } = v;
  const me = ctx.session.actorId;
  const { ask, review } = recordCan(ctx.session);
  const orgState = ctx.org.state;
  const { lines } = ctx.language;
  const nextUp = useMemo(() => (ask ? nextAfterDone(p, madeKindId === undefined ? { publishing: true } : { recordedKindId: madeKindId }) : undefined), [p, ask, madeKindId]);
  const targets = useMemo(() => (nextUp ? usualTargets(state, orgState, { p, languageId, me, asker: true, lines }) : {}), [nextUp, state, orgState, p, languageId, me, lines]);
  // Nobody else here could check it: Done does the next check now (decisions.md 178).
  const selfCheck = useMemo(() => !!nextUp && review && nobodyElseReviews(state, orgState, { languageId, me, lines }), [nextUp, review, state, orgState, languageId, me, lines]);
  return { nextUp, targets, selfCheck };
}
