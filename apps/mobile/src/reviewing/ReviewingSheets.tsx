// The sheets over a review that show something of the passage or write a note
// on it: Background, the note being written, one being changed, and the key
// words of a list the check has. What goes with the verdict is in SaidSheets.
import { ReviewKeyWordsSheet } from '../keyTerms/lazySheets';
import type { Ctx } from '../shell/ctx';
import { itemLabel } from './feedbackModel';
import { ChangeTop, EditNoteSheet, StudyTop, TermTop } from './lazyListen';
import { NotingSheet } from './notesOn';
import { BackgroundSheet } from './review';
import type { HeldOn, ReviewNotes } from './useReviewNotes';
import type { Reviewing } from './useReviewing';

export function ReviewingSheets(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes }) {
  const { ctx, r, n } = props;
  const { v, version, context, shows, translator, earlierFrom, bible, wordsOf } = r;
  const { edited } = n;
  return (
    <>
      {r.sheet === 'background' && context && shows ? (
        <BackgroundSheet ctx={ctx} v={v} takeId={version.takeId} translator={translator} translatorIsYou={r.mine} data={{ ...context, anchor: n.noteLabel }}
          usage={r.usage} kind={v.kind} shows={shows} {...(earlierFrom ? { earlierFrom } : {})} {...(bible ? { bible } : {})}
          onClose={() => { r.setSheet(null); r.setBible(null); }}
          onMoreBibles={() => r.afterSheet(() => ctx.go('bible_explore', { unitId: v.unitId, languageId: v.languageId }))}
          onReply={n.reply} onAddNote={n.add} />
      ) : null}
      <NotingSheet ctx={ctx} v={v} noting={n.noting?.on ? { ...n.noting, top: <HeldTop {...props} on={n.noting.on} /> } : n.noting} onClose={n.closeNoting} onAdd={n.add} />
      {edited ? (
        <EditNoteSheet ctx={ctx} note={edited} label={itemLabel(edited.anchor, n.look)} at={r.noteAt(`note:${edited.id}`)} onClose={n.stopEditing}
          onChange={(note) => r.change((s) => ({ notes: s.notes.map((x) => (x.id === note.id ? note : x)) }))} onRemove={() => n.remove(edited.id)} />
      ) : null}
      {wordsOf ? (
        <ReviewKeyWordsSheet ctx={ctx} unitId={v.unitId} title={v.title} itemId={wordsOf} takeId={version.takeId} version={version.n} translator={translator}
          onClose={() => r.setWordsOf(null)} />
      ) : null}
    </>
  );
}

/** What a note goes on, at the top of its sheet: the key word, the study step or what changed. */
function HeldTop(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes; on: HeldOn }) {
  const { ctx, n, on } = props;
  const { v, version } = props.r;
  if ('link' in on) {
    const { term, note } = on.link;
    return <TermTop ctx={ctx} term={term} {...(note ? { note } : {})}
      onOpen={() => n.fromSheet(() => ctx.go('key_term_detail', { termId: term.termId, unitId: v.unitId, languageId: v.languageId }))} />;
  }
  if ('step' in on) return <StudyTop ctx={ctx} p={v.p} step={on.step} onOpen={() => n.fromSheet(() => n.openStep(on.step.step.id))} />;
  return <ChangeTop ctx={ctx} {...(version.changeNote ? { note: version.changeNote } : {})} {...(version.changeBlobHash ? { hash: version.changeBlobHash } : {})} />;
}
