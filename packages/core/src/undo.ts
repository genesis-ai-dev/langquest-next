import type { AnyEvent } from './events';
import type { LanguageState } from './state';

/**
 * The events that undo another, each with the payload field naming what it undoes, the
 * kind of kept row that target is read from, the event that records the target, and the
 * fold's map of targets already undone. The nearby door (step 10), the nearby client's
 * slot check and both event stores read this one table, so a new undo is added here.
 */
export const UNDO_TARGETS = {
  'v1.ReviewWithdrawn': { field: 'reviewId', kind: 'review', recordedBy: 'v1.ReviewRecorded', held: 'withdrawnReviews' },
  'v1.NoteWithdrawn': { field: 'noteId', kind: 'note', recordedBy: 'v1.NoteAdded', held: 'withdrawnNotes' },
  'v1.DepartureUndone': { field: 'departureId', kind: 'departure', recordedBy: 'v1.DepartureRecorded', held: 'undoneDepartures' }
} as const satisfies Record<string, { field: string; kind: string; recordedBy: AnyEvent['type']; held: keyof LanguageState }>;

export type UndoType = keyof typeof UNDO_TARGETS;

export const UNDO_TYPES = Object.keys(UNDO_TARGETS) as UndoType[];

export function isUndoType(type: string): type is UndoType {
  return Object.prototype.hasOwnProperty.call(UNDO_TARGETS, type);
}

/** The id an undo event names, or null for any other event or a payload without one. */
export function undoTargetOf(e: Pick<AnyEvent, 'type' | 'payload'>): string | null {
  if (!isUndoType(e.type)) return null;
  const named = (e.payload as Record<string, unknown>)[UNDO_TARGETS[e.type].field];
  return typeof named === 'string' ? named : null;
}
