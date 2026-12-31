// Back translation in the recording workspace (demo SIMPLE-11, ADR-036;
// the agreed "bt" screen): the same split as recording, with only the
// version being back-translated on top, cut into the parts it was recorded
// in. The top is the big player of the part being worked on (Back 10 s, a
// timeline to drag back and forth, Note at a moment); the bottom a card per
// part, said ones green, the next one lit. The footer is Undo and Redo,
// the big red record button and Done. Playing pauses the microphone and
// recording picks up again when it stops (listen, speak, listen, LAN-23).
// Undo and Redo work as on the recording screen: a session of recording, or
// clearing a part, is one step, and the parts that changed are shaded; no
// toast offers an Undo that runs out (Caleb, 2026-10-16).
// A part that cannot be heard on this device (offline and not kept here, or
// not uploaded yet) is not said back from here: Record, Note and the delete
// of what was said for it wait, and the footer says why (LAN-317).
//
// The parts are kept on this device until Done (decision 30): each
// recorded piece goes to a local draft with the moment in the version its
// part starts (`atMs`), and so do the notes at moments (decision 127). Done
// (it was Publish) puts them in one core produceContent, in part order, and
// in the same tap asks whoever usually does the check that comes next.
import type { KindDef, ReviewView, Version } from '@langquest-next/core';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { screenTitle } from '../shell/flow';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Header, Screen } from '../ui/kit';
import { firstName } from '../ui/people';
import { useLayout } from '../ui/useLayout';
import { passageCrumbs, type PassageView } from '../passage/passageView';
import { checkName } from '../flows/kindsModel';
import { saidLine, type MomentNote } from './backTranslationParts';
import { SavedMark } from '../ui/SavedMark';
import { useSaveStatus } from '../ui/useSaveStatus';
import { SplitPane } from './SplitPane';
import { MIN_BOTTOM, MIN_BOTTOM_RECORDING } from './splitModel';
import { RecordingView } from './RecordingView';
import { RequestBanner } from '../reviewing/parts';
import { C } from '../ui/theme';
import { capitalize, shippedBackTranslation } from './backTranslationText';
import { PaneBar } from './PaneBar';
import { MomentSheet } from './BackMomentSheet';
import { PublishSheet } from './BackDoneSheet';
import { BackTranslationTop, FeedbackBanner } from './BackTranslationTop';
import { BackFooter } from './BackFooter';
import { BackParts } from './BackParts';
import { useBackTranslation } from './useBackTranslation';
import { useBackTranslationTop } from './useBackTranslationTop';
import { useBackTranslationDone } from './useBackTranslationDone';

export function BackTranslationBody({ ctx, v, kind, of, source: made }: {
  ctx: Ctx; v: PassageView; kind: KindDef; of: Version;
  /**
   * The content it is made from, when its step is made from another step's (a Swahili back translation
   * for the English one, docs/decisions/2026-12-04-back-translation-in-stages.md): each part plays what
   * that content said for it, in its language. `of` is then the version that content was made from.
   */
  source?: ReviewView;
}) {
  const { p } = v;
  const produces = kind.produces!;
  // What is heard on top, and in which language: the version, or the content it is made from.
  const heardLanguage = made ? (v.kind(made.kindId).produces?.into ?? v.language) : v.language;
  const shipped = shippedBackTranslation(kind);
  const me = ctx.session.actorId;
  // One name for a check on every screen (decision 91): "The Consultant check listens to it next."
  const checkedBy = produces.checkedBy ? checkName(produces.checkedBy, v.kinds) : undefined;
  // A wide window names the passage in the crumbs above the title.
  const wide = useLayout().kind !== 'phone';
  const b = useBackTranslation(ctx, v, kind, of, made);
  const top = useBackTranslationTop(ctx, v, kind, of, made ? heardLanguage : undefined);
  const done = useBackTranslationDone(ctx, v, kind, of, made, b);
  const { drafts, parts, part, rec, loop, session } = b;
  const { said, request, noteAt, setNoteAt, setNoteHash } = done;
  const { notes, noteHash, voiceInMoment, extra } = said.value;
  // Feedback on what this step made, for whoever made it, who answers by making it again.
  const feedback = useMemo(() => p.madeFeedback.filter((r) => r.about?.kindId === kind.id && r.about.by === me), [p.madeFeedback, kind.id, me]);
  const savedStatus = useSaveStatus(rec.busy || said.status === 'saving', done.pieces.length > 0 || notes.length > 0,
    rec.failureCount > 0 || !!drafts.problem || said.status === 'failed');

  const partN = part ? part.index + 1 : null;
  const partVerse = part ? b.verseOf(part.index) : null;
  const partLabel = partN ? [t('backTranslation.part', { n: formatNumber(partN) }), partVerse].filter(Boolean).join(' · ') : '';
  const playerTitle = partN ? [t('backTranslation.barTitle', { language: heardLanguage, n: of.n, part: partN }), partVerse].filter(Boolean).join(' · ') : t('backTranslation.barTitleNoPart', { language: heardLanguage, n: of.n });
  const saved = <SavedMark status={savedStatus} help={t('saved.draftHelp')} />;
  return (
    <Screen fixed
      header={wide
        ? <Header title={shipped ? t('backTranslation.title') : capitalize(produces.what)} sub={t('backTranslation.fromInto', { from: heardLanguage, into: produces.into })}
          crumbs={passageCrumbs(ctx, v, screenTitle('back_translation'))} onBack={ctx.back} close action={saved} />
        : <Header title={v.title} sub={shipped ? t('backTranslation.subInto', { into: produces.into }) : t('backTranslation.whatInto', { what: capitalize(produces.what), into: produces.into })}
          onBack={ctx.back} close action={saved} />}
      footer={<BackFooter b={b} partLabel={partLabel} pieces={done.pieces.length} onDone={() => done.setConfirming(true)} />}>
      <SplitPane memoryKey="back_translation" minBottom={session ? MIN_BOTTOM_RECORDING : MIN_BOTTOM}
        topStyle={styles.topPane} bottomStyle={styles.bottomPane}
        top={({ compact, open }) => compact ? (
          <PaneBar icon="listen" oneLine onPress={open} text={playerTitle} help={t('backTranslation.openVersionHelp')}
            label={partN ? t('backTranslation.openPart', { language: heardLanguage, n: of.n, part: partN }) : t('backTranslation.openVersion', { language: heardLanguage, n: of.n })} />
        ) : (
          <BackTranslationTop ctx={ctx} v={v} of={of} b={b} top={top} what={produces.what} language={heardLanguage} title={playerTitle}
            sub={!made && of.by === me ? t('backTranslation.youDrag') : t('backTranslation.nameDrag', { name: firstName(ctx.name((made ?? of).by)) })} onNote={setNoteAt}
            above={(
              <>
                {feedback.map((r) => <HelpRow key={r.id} of="backTranslation.feedback"><FeedbackBanner ctx={ctx} v={v} review={r} /></HelpRow>)}
                {request && (request.note || request.noteBlobHash) ? <RequestBanner ctx={ctx} request={request} /> : null}
              </>
            )} />
        )}
        bottom={({ compact, open }) => session ? (
          <RecordingView rec={rec} phase={loop.phase} partNumber={partN ?? 1} count={(part?.cards.length ?? 0) + rec.sessionKept} noun="piece" onLeave={() => void loop.finish()} onResume={loop.resumeNow} onStop={loop.stop} onDiscard={() => void loop.discard()} />
        ) : compact ? (
          <PaneBar icon="mic" onPress={open} text={<>{partLabel} · {saidLine(parts)}</>} label={t('backTranslation.openYour', { what: produces.what })}
            help={t('backTranslation.openPartsHelp')} />
        ) : <BackParts ctx={ctx} b={b} into={produces.into} what={produces.what} notes={notes.length} checkedBy={checkedBy} />} />

      {noteAt !== null && part ? (
        <MomentSheet ctx={ctx} part={part.index} atMs={noteAt} hash={voiceInMoment ? null : noteHash} spokenTaken={voiceInMoment}
          at={done.noteAtDraft} onHash={setNoteHash} checkedBy={checkedBy}
          onClose={() => { if (!voiceInMoment) done.dropNote(); setNoteAt(null); }}
          onSave={(text, spoken) => {
            // i18n-ignore: stored in the event log with the back translation's note (noteText)
            const added: MomentNote = { part: part.index, atMs: noteAt, text: text || 'said in the voice note' };
            said.set((d) => ({ ...d, notes: [...d.notes, added], voiceInMoment: d.voiceInMoment || spoken }));
            setNoteAt(null);
          }} />
      ) : null}
      {done.confirming ? (
        <PublishSheet ctx={ctx} v={v} what={produces.what} of={of} parts={parts} notes={notes} busy={done.saving}
          hash={noteHash} spokenTaken={voiceInMoment} at={done.noteAtDraft} onHash={setNoteHash} extra={extra} onExtra={(x) => said.set((d) => ({ ...d, extra: x }))}
          next={done.next} saved={said.status}
          onClose={() => done.setConfirming(false)} onPublish={(x, ask) => void done.publish(x, ask)} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topPane: { backgroundColor: C.bg },
  bottomPane: { backgroundColor: C.card }
});
