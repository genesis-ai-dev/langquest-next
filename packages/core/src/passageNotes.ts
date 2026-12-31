import type { PassageState } from './passage';
import type { NoteAnchor, PassageNote } from './record';

/**
 * Notes on what a check shows (decisions.md 149): where a note is anchored
 * (a part of the recording, a moment in it, a verse, a help, a key word, a
 * reply) and the notes on each. Pure.
 */

/** "0:14", as the record writes a time (stored answers and note anchors); screens show their own clock. */
export function clockMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The part playing `ms` into a version whose parts last `lengths` (in order),
 * and how far into that part: where a note at a moment goes (decisions.md
 * 149). Past the end is the last part; lengths not known yet put it on the first.
 */
export function partAt(lengths: readonly number[], ms: number): { index: number; atMs: number } {
  if (lengths.length === 0 || lengths.every((l) => !(l > 0))) return { index: 0, atMs: Math.max(0, ms) };
  let start = 0;
  for (let i = 0; i < lengths.length; i++) {
    const end = start + Math.max(0, lengths[i] ?? 0);
    if (ms < end || i === lengths.length - 1) return { index: i, atMs: Math.max(0, Math.min(ms, end) - start) };
    start = end;
  }
  return { index: 0, atMs: 0 };
}

/**
 * The part of a recording a note is on, how far into it, and which of its
 * verses: from the anchor's `part`, `at` and `verse`, when they are strings
 * (the server checks only a note's kind and takeId, so anything else may
 * arrive and is ignored; docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
 */
export function notePart(anchor: NoteAnchor): { takeId: string; part: string; at?: string; verse?: string } | null {
  if (anchor.kind !== 'version' || typeof anchor.part !== 'string' || !anchor.part) return null;
  return {
    takeId: anchor.takeId, part: anchor.part,
    ...(typeof anchor.at === 'string' && anchor.at ? { at: anchor.at } : {}),
    ...(typeof anchor.verse === 'string' && anchor.verse ? { verse: anchor.verse } : {})
  };
}

/** The review a note was sent with, when it names one as a string (decisions.md 149). */
export function noteReview(n: { reviewId?: unknown }): string | null {
  return typeof n.reviewId === 'string' && n.reviewId ? n.reviewId : null;
}

/**
 * The notes sent with a review, oldest first, its replies to others' notes
 * among them; a reply to one of its own notes stays under that note.
 */
export function reviewNotesFor(s: PassageState, reviewId: string): PassageNote[] {
  const own = s.notes.filter((n) => noteReview(n) === reviewId);
  const ids = new Set(own.map((n) => n.id));
  return own.filter((n) => { const to = replyOf(n.anchor); return !to || !ids.has(to); });
}

/** The note a reply answers, when the anchor names one. */
export function replyOf(anchor: NoteAnchor): string | null {
  return typeof anchor.replyTo === 'string' && anchor.replyTo ? anchor.replyTo : null;
}

/** The check's help a note is about (`item:<id>` or `material:<id>`), when the anchor names one. */
export function noteHelp(anchor: NoteAnchor): string | null {
  return anchor.kind === 'passage' && typeof anchor.help === 'string' && anchor.help ? anchor.help : null;
}

/**
 * Notes on one part of the recording, oldest first: the part is its audio,
 * so a note stays with a part a later version kept and is not on one it
 * recorded again. Replies stay under their note (`repliesTo`).
 */
export function partNotesFor(s: PassageState, hash: string): PassageNote[] {
  return s.notes.filter((n) => !replyOf(n.anchor) && notePart(n.anchor)?.part === hash);
}

/** Notes on one of a check's helps, oldest first. */
export function helpNotesFor(s: PassageState, help: string): PassageNote[] {
  return s.notes.filter((n) => !replyOf(n.anchor) && noteHelp(n.anchor) === help);
}

/** Notes on a key word in this passage, oldest first. */
export function termNotesFor(s: PassageState, termId: string): PassageNote[] {
  return s.notes.filter((n) => !replyOf(n.anchor) && n.anchor.kind === 'term' && n.anchor.termId === termId);
}

/** Replies to a note, oldest first. A reply to a reply answers the note it sits under. */
export function repliesTo(s: PassageState, noteId: string): PassageNote[] {
  return s.notes.filter((n) => replyOf(n.anchor) === noteId);
}

/** Each reply among a passage's notes to a note someone else wrote, with who wrote that note: whom the reply is for (the Inbox, LAN-727). */
export function repliesToOthers(notes: readonly PassageNote[]): { reply: PassageNote; to: string }[] {
  const writer = new Map(notes.map((n) => [n.id, n.by]));
  return notes.flatMap((reply) => {
    const to = writer.get(replyOf(reply.anchor) ?? '');
    return to && to !== reply.by ? [{ reply, to }] : [];
  });
}
