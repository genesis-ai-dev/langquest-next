// The small marks at the end of a passage's row (the Map, My Work's "Opened
// lately"): its recording, then one for each step of its flow, in the order
// the passage's page numbers them, so a mark turns green when the badge's
// count goes up (docs/decisions/2026-12-23-a-rows-marks-are-the-recording-and-each-step.md).
// Pure, from a passage's line.
import { isCompleteState, type KindState, type PassageGlance } from '@langquest-next/core';
import { t } from '../i18n';
import { wholeSentences } from '../i18n/format';
import { stepBehind } from './pathCountModel';

/** `partly`: some of the step's checks are done, not all. */
export type StepMarkState = KindState | 'partly';

export interface StepMark {
  state: StepMarkState;
  /** The steps after it wait until it passes. */
  checkpoint: boolean;
}

/** Does a passage's row have marks: something is recorded, and there are checks to pass. */
export function hasStepMarks(s: Pick<PassageGlance, 'recorded' | 'steps'>): boolean {
  return s.recorded && s.steps.length > 0;
}

/** One mark for each step of the flow. */
export function stepMarks(s: Pick<PassageGlance, 'steps' | 'next'>): StepMark[] {
  return s.steps.map((st, i) => ({ state: stepState(st, stepBehind(s, i)), checkpoint: st.step.checkpoint }));
}

/**
 * One state for all the checks of a step: feedback first, since someone has
 * to act on it, then what is done, then who is asked.
 */
function stepState(st: PassageGlance['steps'][number], behind: boolean): StepMarkState {
  const has = (state: KindState) => st.kinds.some((k) => k.state === state);
  if (st.complete) return st.kinds.length > 0 && st.kinds.every((k) => k.state === 'skipped') ? 'skipped' : 'approved';
  // A checkpoint moved past: behind the passage without its check, so it never looks as if it had passed.
  if (behind) return 'skipped';
  if (has('suggestions')) return 'suggestions';
  // Behind an open checkpoint: what was done early waits for it too.
  if (has('locked')) return 'locked';
  const done = st.kinds.filter((k) => isCompleteState(k.state)).length;
  if (done > 0 && done < st.kinds.length) return 'partly';
  if (has('asked')) return 'asked';
  // Every check looks done and the step is not: a checkpoint takes only approval given in the app, so it is still to do.
  return has('addressed') ? 'addressed' : 'todo';
}

/** What a check's round mark means (its colour and icon), as help mode says it. */
export function markHelp(state: KindState): string {
  switch (state) {
    case 'approved': return t('passage.page.marks.approved');
    case 'addressed': return t('passage.page.marks.addressed');
    case 'suggestions': return t('passage.page.marks.suggestions');
    case 'asked': return t('passage.page.marks.asked');
    case 'skipped': return t('passage.page.marks.skipped');
    case 'locked': return t('passage.page.marks.locked');
    case 'todo': return t('passage.page.marks.todo');
  }
}

/** What the marks on a row mean, for help mode: only the ones it shows (rule 3). */
export function stepMarksHelp(s: Pick<PassageGlance, 'steps' | 'next'>): string {
  const marks = stepMarks(s);
  const shown = [...new Set(marks.map((m) => m.state))];
  return wholeSentences(
    t('map.marks.stepsHelp'),
    ...shown.map((state) => (state === 'partly' ? t('map.marks.partlyHelp') : markHelp(state))),
    marks.some((m) => m.checkpoint) ? t('map.marks.mustPassHelp') : null
  );
}
