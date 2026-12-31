// Which part of a study step a note or an answer is on
// (docs/decisions/2026-12-28-an-answer-stays-with-its-question.md). A guide is
// published again with a paragraph added, taken out or moved, and its notes
// carry over; a part's id is only its place (text.ts), so by itself it would
// put an answer under another question. So a note keeps the words of the part
// it is on, and it is found by them. Pure: no I/O.
import type { NoteAnchor, PassageNote } from '@langquest-next/core';
import { plainText, type StudySection } from './text';

type StudyAnchor = Extract<NoteAnchor, { kind: 'study' }>;
type OnSection = Pick<StudyAnchor, 'sectionId' | 'sectionText' | 'sectionAfter'>;

/** How much of a part's words a note keeps, in characters: enough to tell parts apart and to show. */
const KEPT = 300;

/** A part's words as a note keeps them. Cut by character, so no emoji is cut in half. */
function wordsOf(s: StudySection | undefined): string {
  return s ? [...plainText(s.text).trim()].slice(0, KEPT).join('') : '';
}

/** Letters and digits only, so a comma or a capital corrected later is the same part. */
function same(a: string, b: string): boolean {
  const bare = (x: string) => x.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return a === b || (bare(a) !== '' && bare(a) === bare(b));
}

/**
 * What a new note on part `id` says it is on: its place, which an app from
 * before the words reads; its words; and, when the step says those words more
 * than once ("Stop here and discuss."), the words of the part before it.
 */
export function sectionAnchor(sections: readonly StudySection[], id: string): OnSection {
  const i = sections.findIndex((s) => s.id === id);
  const text = wordsOf(sections[i]);
  if (!text) return { sectionId: id };
  const again = sections.some((s, j) => j !== i && same(wordsOf(s), text));
  return { sectionId: id, sectionText: text, ...(again ? { sectionAfter: wordsOf(sections[i - 1]) } : {}) };
}

/** The id of the part a note is on now, or null when the step no longer has it. */
function sectionOf(sections: readonly StudySection[], a: OnSection): string | null {
  const place = sections.findIndex((s) => s.id === a.sectionId);
  // A note from before notes kept the words has only its place.
  if (typeof a.sectionText !== 'string') return sections[place]?.id ?? null;
  let best = -1;
  sections.forEach((s, i) => {
    if (!same(wordsOf(s), a.sectionText!)) return;
    if (typeof a.sectionAfter === 'string' && !same(wordsOf(sections[i - 1]), a.sectionAfter)) return;
    if (best < 0 || (place >= 0 && Math.abs(i - place) < Math.abs(best - place))) best = i;
  });
  return sections[best]?.id ?? null;
}

export interface PlacedNotes {
  /** By part id. */
  bySection: Record<string, PassageNote[]>;
  /** On a part the step no longer has, with that part's words when the note kept them. */
  gone: { note: PassageNote; was?: string }[];
}

/** A step's notes on its parts; those on the whole step or on a moment of its recording are not here. */
export function placeNotes(sections: readonly StudySection[], notes: readonly PassageNote[]): PlacedNotes {
  const out: PlacedNotes = { bySection: {}, gone: [] };
  for (const note of notes) {
    const a = note.anchor;
    if (a.kind !== 'study' || !a.sectionId) continue;
    const id = sectionOf(sections, a);
    if (id) (out.bySection[id] ??= []).push(note);
    else out.gone.push({ note, ...(typeof a.sectionText === 'string' ? { was: a.sectionText } : {}) });
  }
  return out;
}

/** Where a draft on a part is kept: by its words, so it too stays with its question. */
export function sectionDraftAt(on: OnSection): string {
  return on.sectionText ? [on.sectionText, on.sectionAfter].filter((x) => x !== undefined).join('|') : on.sectionId!;
}
