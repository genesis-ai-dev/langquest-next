// The number in a passage's round badge on the Map ("2/6"): how many of the
// passage page's numbered steps are behind it, of all of them, so the badge
// and the page count alike (docs/decisions/2026-12-18-the-path-shows-its-order-by-number.md).
// A list has only each passage's line, not its record, so this counts what
// `pathSteps` and `teamRuns` (pathModel.ts) number without making them;
// pathModel.test.ts holds the two to each other. Pure.
import type { PassageGlance } from '@langquest-next/core';

/** Does the passage's page have a Study step: null while its guide is being looked up. */
export type HasStudy = boolean | null;

/** A recorded passage that is neither done nor waiting on feedback: the only one whose badge has a number. */
export function badgeCounts(s: Pick<PassageGlance, 'recorded' | 'done' | 'awaitingResponse'>): boolean {
  return s.recorded && !s.done && s.awaitingResponse.length === 0;
}

/**
 * Is a recorded passage's flow step behind it: complete, or a checkpoint moved
 * past. A line does not say a checkpoint was moved past (core `override`), but
 * `next` is the first step still open that was not: one before it that is not
 * complete was moved past.
 */
export function stepBehind(s: Pick<PassageGlance, 'steps' | 'next'>, index: number): boolean {
  return !!s.steps[index]?.complete || index < (s.next?.index ?? s.steps.length);
}

/**
 * A recorded passage's steps behind it, and all its steps: Study when it has
 * a guide, Record, then the flow's steps. A study nobody finished before
 * recording is behind it, as the page's dash says, and so are a check set
 * aside and a checkpoint moved past.
 */
export function pathCount(s: Pick<PassageGlance, 'steps' | 'next'>, study: boolean): { behind: number; total: number } {
  const own = study ? 2 : 1;
  const cleared = s.steps.filter((_, i) => stepBehind(s, i)).length;
  return { behind: own + cleared, total: own + s.steps.length };
}
