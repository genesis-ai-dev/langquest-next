// The Feedback section at the bottom of Listen and Decide (Caleb, 2026-12-03;
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): every note made in the review, grouped by what it
// is on, each saying what in its group, and how many notes each row on Listen has. Pure.
import { notePart, noteHelp, replyOf, type NoteAnchor } from '@langquest-next/core';
import { t } from '../i18n';
import { noteAnchorText, type AnchorLook } from './capture';

/** What a note is on, as Feedback groups it, in the order the groups show. */
export const FEEDBACK_GROUPS = ['recording', 'terms', 'study', 'change', 'helps', 'passage', 'replies'] as const;
export type FeedbackGroup = (typeof FEEDBACK_GROUPS)[number];

export function feedbackGroupOf(anchor: NoteAnchor): FeedbackGroup {
  if (replyOf(anchor)) return 'replies';
  if (noteHelp(anchor)) return 'helps';
  switch (anchor.kind) {
    case 'version': return anchor.role === 'change' ? 'change' : 'recording';
    case 'term': return 'terms';
    case 'study': return 'study';
    default: return 'passage';
  }
}

/** The notes in their groups, groups in order and notes in the order they were made; empty groups left out. */
export function feedbackGroups<N extends { anchor: NoteAnchor }>(notes: readonly N[]): { group: FeedbackGroup; notes: N[] }[] {
  return FEEDBACK_GROUPS.map((group) => ({ group, notes: notes.filter((n) => feedbackGroupOf(n.anchor) === group) })).filter((g) => g.notes.length > 0);
}

/**
 * The row on Listen a note belongs to, as one key: a part of the version under review, a key word, a study
 * step, what changed in that version, or a help; null for what has no row of its own (a reply, a verse of the Bible).
 */
export function rowKeyOf(anchor: NoteAnchor, takeId: string): string | null {
  if (replyOf(anchor)) return null;
  const help = noteHelp(anchor);
  if (help) return `help:${help}`;
  const part = notePart(anchor);
  if (part) return part.takeId === takeId ? `part:${part.part}` : null;
  if (anchor.kind === 'version') return anchor.role === 'change' && anchor.takeId === takeId ? 'change' : null;
  if (anchor.kind === 'term') return `term:${anchor.termId}`;
  if (anchor.kind === 'study') return `study:${anchor.guideId}:${anchor.stepId}`;
  return null;
}

/** How many notes are on each row (rowKeyOf). */
export function rowCounts(notes: readonly { anchor: NoteAnchor }[], takeId: string): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const n of notes) {
    const key = rowKeyOf(n.anchor, takeId);
    if (key) out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/**
 * What a note is on, said inside its group, so the group's name is not said again: "Part 3 · Verse 20" under
 * Recording, "compassion" under Key words, "Step 1" under Study, a help's name under the check's helps.
 */
export function itemLabel(anchor: NoteAnchor, look: AnchorLook): string {
  if (replyOf(anchor)) return noteAnchorText(anchor, look);
  const help = noteHelp(anchor);
  if (help) return look.help?.(help) ?? t('review.capture.anchor.aHelp');
  if (anchor.kind === 'term') return look.term(anchor.termId) ?? t('review.capture.anchor.someTerm');
  if (anchor.kind === 'study') return look.step?.(anchor.guideId, anchor.stepId) ?? t('review.capture.anchor.study');
  return noteAnchorText(anchor, look);
}
