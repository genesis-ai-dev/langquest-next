// The words and shapes behind notes on a check's work (decisions.md 149): who
// a reply is to, the sheet it opens, and how a note's anchor is looked up.
// Pure.
import type { NoteAnchor, PassageNote, PassageState, LanguageState } from '@langquest-next/core';
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { replyAnchor, summaryLine, type AnchorLook } from './capture';
import { verseLabel, type PartChoices } from './noteOnModel';

/**
 * A note about to be written: what it goes on, its sheet's title, the line that says where, and the line under the title
 * (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md). With `part`, the sheet offers the whole part or one of its
 * verses, and the line that says where ends with what is picked; `top` is what the sheet shows of the thing above the note.
 */
export interface Noting { anchor: NoteAnchor; title: string; where: string; sub?: string; part?: PartChoices; top?: ReactNode }

/** The first word of a name: "Tom" for "Tom Lee"; the whole name when it has no space. */
export function firstName(name: string): string {
  return name.split(' ')[0] ?? name;
}

/** The sheet for replying to `note`, written by `authorName`: `where` is the lines that say what it is about. */
export function replyNoting(note: PassageNote, authorName: string, where: (string | false | null | undefined)[]): Noting {
  return { anchor: replyAnchor(note), title: t('review.notesOn.replyTitle', { name: firstName(authorName) }), where: summaryLine(where) };
}

/** What a note's anchor lookups need, from the passage, its key terms and the helps of the check. */
export function anchorLookFor(input: {
  p: Pick<PassageState, 'versions' | 'notes'>;
  keyTerms: LanguageState['keyTerms'];
  helps: readonly { help: string; name: string }[];
  /** The full name of whoever wrote a note. */
  nameOf: (actorId: string) => string;
  /** The passage's verses in order ("15:20"). */
  verses?: readonly string[];
  /** The study guide's id and its steps. */
  guide?: { id: string; steps: readonly { id: string; title: string }[] } | null;
}): AnchorLook {
  const { p, helps } = input;
  const { keyTerms } = input;
  return {
    term: (id) => keyTerms[id]?.term,
    versionN: (id) => p.versions.find((x) => x.takeId === id)?.n,
    partN: (id, hash) => { const at = p.versions.find((x) => x.takeId === id)?.cardHashes.indexOf(hash) ?? -1; return at >= 0 ? at + 1 : undefined; },
    help: (key) => helps.find((h) => h.help === key)?.name,
    author: (id) => { const n = p.notes.find((x) => x.id === id); return n ? firstName(input.nameOf(n.by)) : undefined; },
    verse: (key) => verseLabel(input.verses ?? [], key),
    step: (guideId, stepId) => (input.guide?.id === guideId ? input.guide.steps.find((s) => s.id === stepId)?.title : undefined)
  };
}
