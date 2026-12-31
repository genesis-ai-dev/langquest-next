// Notes on what a check shows while it is being reviewed (decisions.md 149;
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the sheet each hold
// opens, the note being written or changed, and how many notes each row has.
// Every note is part of the review being made, sent with its verdict.
import { clockMs, partAt, type NoteAnchor, type PassageNote } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import type { HelpRow as CheckHelpRow } from '../checks/useCheckHelpRows';
import { t } from '../i18n';
import { versionTitle } from '../passage/passageView';
import { partLabel } from '../recording/model';
import { spanName } from '../recording/verseModel';
import { cardDurations } from '../recording/workspaceModel';
import type { Ctx } from '../shell/ctx';
import type { StudyStepStatus } from '../study/progress';
import { noteAnchorText, summaryLine } from './capture';
import { rowCounts } from './feedbackModel';
import { partVerseChoices, type PartChoices } from './noteOnModel';
import { anchorLookFor, replyNoting, type Noting } from './notesModel';
import type { Reviewing } from './useReviewing';

/** How long a sheet takes to close. */
const SHEET_GAP_MS = 400;

type Context = NonNullable<Reviewing['context']>;
/** What a hold was on, for the top of its note's sheet (ReviewingSheets.tsx draws it). */
export type HeldOn = { link: Context['links'][number] } | { step: StudyStepStatus } | { change: true };

export type ReviewNotes = ReturnType<typeof useReviewNotes>;

export function useReviewNotes(ctx: Ctx, r: Reviewing) {
  const { v, version, context, guide, guideItem, usage, hint, partVerses, change, mine, translator } = r;
  const { notes } = r.said;
  /** The note being written, on a part, a help or another note. */
  const [noting, setNoting] = useState<(Noting & { on?: HeldOn }) | null>(null);
  /** The note in Feedback being changed. */
  const [editing, setEditing] = useState<string | null>(null);
  /** Feedback at the bottom of Listen and Decide, open or closed on both. */
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const passage = { unitId: v.unitId, languageId: v.languageId };
  const look = anchorLookFor({ p: v.p, keyTerms: v.state.keyTerms, helps: r.helps, nameOf: ctx.name, verses: partVerses.verses, guide });
  const noteLabel = (n: PassageNote) => noteAnchorText(n.anchor, look);
  // The sheet says the note goes with the review, as the moment's sheet always has.
  const sub = mine ? t('review.screen.noteAtSubMine') : t('review.screen.noteAtSub', { name: translator });
  // A hold on anything puts the first-time hint away for good.
  const held = () => { if (hint.show) hint.done(); };
  const noteOn = (anchor: NoteAnchor, title: string, where: string, on?: HeldOn) => {
    held();
    setNoting({ anchor, title, where: summaryLine([v.title, where]), sub, ...(on ? { on } : {}) });
  };
  /** Close the note's sheet, then go: a screen opened under a closing sheet is hidden on some phones. */
  const fromSheet = (go: () => void) => { setNoting(null); setTimeout(go, SHEET_GAP_MS); };
  const openStep = (stepId: string) => { if (guideItem) usage.open(guideItem); ctx.go('study_step', { ...passage, stepId }); };
  /**
   * A part's sheet: that part only, with a chip for each verse it holds. From the player's Note it is the part playing,
   * kept with how far into it, so the fix records over that part; from a hold, the whole part.
   */
  const notePart = (index: number, at?: string) => {
    const hash = version.cardHashes[index];
    if (!hash) return;
    held();
    const l = partVerses.rows[index]?.label;
    const on = { takeId: version.takeId, part: hash, ...(at ? { at } : {}) };
    const part: PartChoices = { ...on, partN: index + 1, verses: partVerseChoices(partVerses.verses, l) };
    setNoting({ anchor: { kind: 'version', ...on }, title: summaryLine([partLabel(index), l && spanName(partVerses.verses, l.s, l.e)]), where: v.title, sub, part });
  };
  const counts = rowCounts(notes, version.takeId);

  return {
    noting, closeNoting: () => setNoting(null), fromSheet, look, noteLabel, counts, openStep, feedbackOpen,
    toggleFeedback: () => setFeedbackOpen((o) => !o),
    openStudy: () => { if (guideItem) usage.open(guideItem); ctx.go('study_guide', passage); },
    /** How many notes a row has, beside it. */
    countOf: (key: string) => { const count = counts.get(key) ?? 0; return { count, label: t('review.feedback.countLabel', { count }) }; },
    reply: (n: PassageNote) => setNoting({ ...replyNoting(n, ctx.name(n.by), [v.title, noteLabel(n)]), sub }),
    notePart,
    /** The player's Note, at a time in the whole version: the part it falls in, at that moment. */
    noteMoment: (ms: number) => {
      const lengths = cardDurations(v.state, v.unitId);
      const { index, atMs } = partAt(version.cardHashes.map((h) => lengths.get(h) ?? 0), ms);
      notePart(index, clockMs(atMs));
    },
    noteTerm: (termId: string) => {
      const link = context?.links.find((l) => l.term.termId === termId);
      if (!link) return;
      noteOn({ kind: 'term', termId }, t('review.capture.anchor.term', { term: link.term.term }), link.term.term, { link });
    },
    noteStep: (st: StudyStepStatus) => {
      if (!guide) return;
      noteOn({ kind: 'study', guideId: guide.id, stepId: st.step.id }, t('review.capture.anchor.studyStep', { step: st.step.title }), st.step.title, { step: st });
    },
    noteChange: () => {
      const what = t('reference.earlier.whatChanged', { version: versionTitle(version.n) });
      noteOn({ kind: 'version', takeId: version.takeId, role: 'change' }, what, what, { change: true });
    },
    noteHelp: (h: CheckHelpRow) => noteOn({ kind: 'passage', help: h.help }, t('review.notesOn.noteOn', { what: h.name }), h.name),
    add: (anchor: NoteAnchor, c: { text: string; hash: string | null }) => {
      change((s) => ({ notes: [...s.notes, { id: Crypto.randomUUID(), anchor, ...(c.text ? { text: c.text } : {}), ...(c.hash ? { hash: c.hash } : {}) }] }));
      ctx.toast(t('review.notesOn.added'));
    },
    edited: editing ? notes.find((n) => n.id === editing) : undefined,
    edit: setEditing,
    /** Done changing it: a note left with nothing said or typed goes. */
    stopEditing: () => {
      change((s) => ({ notes: s.notes.filter((n) => n.id !== editing || !!n.text?.trim() || !!n.hash) }));
      setEditing(null);
    },
    remove: (id: string) => { change((s) => ({ notes: s.notes.filter((n) => n.id !== id) })); setEditing(null); }
  };
}
