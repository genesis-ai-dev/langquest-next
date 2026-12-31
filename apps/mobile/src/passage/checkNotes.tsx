// What a review noted, beside its feedback (decisions.md 149): the notes sent
// with it, each saying what it is on ("Part 2 · 0:04 · Verse 20", a help, a key
// word, a study step), with Reply. A note on a moment names the part it falls in,
// so the translator knows which part to record over; Open goes to what a note is
// on (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
import { reviewNotesFor, type PassageNote } from '@langquest-next/core';
import { useState } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { SectionLabel } from '../ui/kit';
import { checkName } from '../flows/kindsModel';
import { useCheckHelpRows } from '../checks/useCheckHelpRows';
import { noteAnchorText } from '../reviewing/capture';
import { anchorLookFor, replyNoting } from '../reviewing/notesModel';
import { noteOpen } from '../reviewing/noteOnModel';
import { NotesUnder, NotingSheet, type Noting } from '../reviewing/notesOn';
import { partLabel } from '../recording/model';
import { useStudyGuide } from '../study/useStudyGuides';
import { useVerseKeys } from './useVerses';
import type { PassageView } from './passageView';
import { space } from '../ui/theme';

export function CheckNotes(props: { ctx: Ctx; v: PassageView; reviewId: string; kindId: string;
  /** Record a fix over a noted part: only when the review waits on a fix you may record. */ onRecordPart?: (hash: string) => void;
  /** Only read and heard, with no Reply and no Open: on a screen that leads to none of what a note is on (the back translation). */ readOnly?: boolean }) {
  const { ctx, v } = props;
  const helps = useCheckHelpRows(ctx, v.state, props.kindId);
  const verses = useVerseKeys(ctx, v.unitId);
  const guide = useStudyGuide(ctx, v.unitId);
  const [noting, setNoting] = useState<Noting | null>(null);
  const notes = reviewNotesFor(v.p, props.reviewId);
  if (notes.length === 0) return null;
  const look = anchorLookFor({ p: v.p, keyTerms: v.state.keyTerms, helps, nameOf: (id) => ctx.name(id), verses, guide });
  const label = (n: PassageNote) => noteAnchorText(n.anchor, look);
  const reply = (n: PassageNote) => setNoting(replyNoting(n, ctx.name(n.by), [v.title, label(n)]));
  const where = { unitId: v.unitId, languageId: v.languageId };
  const open = (n: PassageNote) => {
    const to = noteOpen(n.anchor);
    if (!to) return null;
    if (to.kind === 'part') {
      const at = look.partN?.(to.takeId, to.part);
      const record = props.onRecordPart;
      return record && at ? { label: partLabel(at - 1), onPress: () => record(to.part) } : null;
    }
    if (to.kind === 'term') {
      const term = look.term(to.termId);
      return term ? { label: term, onPress: () => ctx.go('key_term_detail', { ...where, termId: to.termId }) } : null;
    }
    // The note's line names the step; its Open says Study, so it stays one short button beside Reply.
    return look.step?.(to.guideId, to.stepId) ? { label: t('review.capture.anchor.study'), onPress: () => ctx.go('study_step', { ...where, stepId: to.stepId }) } : null;
  };
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('passage.checkNotes.title', { check: checkName(props.kindId, v.kinds) })} />
      <NotesUnder ctx={ctx} p={v.p} notes={notes} label={label} {...(props.readOnly ? {} : { onReply: reply, open })} />
      <NotingSheet ctx={ctx} v={v} noting={noting} onClose={() => setNoting(null)} />
    </View>
  );
}
