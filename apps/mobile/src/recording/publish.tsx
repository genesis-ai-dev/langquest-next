// Done, as its own screen inside the recording workspace (decision 127,
// replacing Publish; demo ADR-034, simple/translator.tsx Publish; REC-W3,
// REC-W4): hear the version once more, say something about it (voice first;
// needed from Version 2 on, where it says what changed), and send it to the
// people who do its next check, all in one tap. "Someone else" and "Send
// later" finish it too. What is said here is kept as you go, like the parts,
// so leaving loses nothing. Feedback it answers that was said aloud and
// cannot be heard on this device says so on its line (LAN-317).
import { checkPeople, questionsForKind, reviewNotesFor, type KindStatus, type QuestionSpec, type ReviewView } from '@langquest-next/core';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { ClipPlayer } from '../audio/clipPlayer';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';
import { feedbackSounds } from '../passage/reviewModel';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Field, GhostBtn, Header, Ico, PrimaryBtn, QuietLinks, Screen, SectionLabel, Sheet } from '../ui/kit';
import { SavedMark } from '../ui/SavedMark';
import { txt } from '../ui/textStyles';
import { feedbackSource, versionTitle, type PassageView } from '../passage/passageView';
import { AskCheckCard, TheyAnswer } from '../passage/askParts';
import { askButtonLabel, doCheckButton, lastCheckLine } from '../passage/recordModel';
import type { UsualTarget } from '../passage/sendTarget';
import { C, radius, space, target, TINT, type as T } from '../ui/theme';
import { VoiceNote } from './voiceNote';
import { noteIn } from './notePlace';
import { checkName } from '../flows/kindsModel';
import { useDraft } from '../drafts/useDraft';
import { useHardwareBack } from '../ui/useHardwareBack';
import { isNoteDraft, type NoteDraft } from '../drafts/draftModel';
import { mmss } from './model';
import { styles as ps } from './blockStyles';

/**
 * How a finished version goes on: to the usual people for a check, to
 * someone else, to its maker doing the check now (nobody else could,
 * decisions.md 178), or nowhere yet.
 */
export type DoneAsk = { kindId: string; questions: QuestionSpec[] } | { someoneElse: string } | { checkNow: string } | null;

/**
 * The checks a finished version can go to next, the one picked first (none when every check it
 * could go to was passed before), with whoever usually does each, and whether its maker does them
 * (nobody else could).
 */
export interface DoneNext { kinds: KindStatus[]; pick?: string; targets: Record<string, UsualTarget | undefined>; selfCheck?: boolean }

export function PublishScreen(props: {
  ctx: Ctx; v: PassageView; n: number; first: boolean; cards: string[]; totalMs: number | undefined; bible: string | undefined;
  busy: boolean; answers: ReviewView[]; tied: number; revisingKind?: string;
  /** Where what is said here is kept until it is done (drafts/draftModel.ts). */
  draftKey: string | null;
  /** The checks it can go to next (recordModel `nextAfterDone`), with whoever usually does each. */
  next: DoneNext | null;
  onClose: () => void;
  /** Finish it; resolves true once it is on the record. */
  onDone: (note: string, hash: string | null, ask: DoneAsk) => Promise<boolean>;
}) {
  const { ctx, v } = props;
  const title = versionTitle(props.n);
  // A first draft of the note, in the person's words: they can change it, and it is kept as they leave it.
  const empty: NoteDraft = { text: props.revisingKind ? t('recording.publish.revisedAfter', { kind: props.revisingKind }) : '', hash: null };
  const draft = useDraft(props.draftKey, empty, isNoteDraft);
  const { text, hash } = draft.value;
  const setText = (f: (prev: string) => string) => draft.set((d) => ({ ...d, text: f(d.text) }));
  const [saying, setSaying] = useState(false);
  const needsNote = !props.first;
  // Which of the checks next it goes to: the step's first, unless another is picked (decision 91). A check an
  // earlier version passed is offered again and never picked for the person (edits never force re-review).
  const [kindId, setKindId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionSpec[]>([]);
  const kinds = props.next?.kinds ?? [];
  const next = kinds.find((k) => k.kindId === kindId) ?? kinds.find((k) => k.kindId === props.next?.pick);
  const nextTarget = next ? props.next?.targets[next.kindId] : undefined;
  // A screen inside the workspace: Back returns to it, never past it.
  useHardwareBack(true, props.onClose);
  const said = !!text.trim() || !!hash;
  const parts = t('recording.publish.parts', { count: props.cards.length });
  const sub = [parts, props.totalMs !== undefined ? mmss(props.totalMs) : null, props.bible ? t('recording.publish.withBible', { bible: props.bible }) : null].filter(Boolean).join(' · ');
  const blocked = needsNote && !said;
  const done = (ask: DoneAsk) => {
    void props.onDone(text, hash, ask).then((ok) => { if (ok) void draft.clear(); });
  };
  // Nobody else could be asked: Done does the next check now, and asking stays one tap away (decisions.md 178).
  const checkNow = next && !nextTarget && props.next?.selfCheck ? doCheckButton(v.kind(next.kindId), v.kinds) : null;
  // Finishing without asking is a choice as ordinary as asking: a button of its own, named for what it does (LAN-136).
  const askNobody = (
    <GhostBtn label={t('recording.publish.doneAskNobody')} icon="check" disabled={blocked || props.busy}
      help={t('recording.publish.doneAskNobodyHelp', { version: title })} onPress={() => done(null)} />
  );
  const footer = next && checkNow ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={checkNow.label} icon={checkNow.icon} busy={props.busy} disabled={blocked}
        help={t('recording.publish.checkNowHelp', { version: title })} onPress={() => done({ checkNow: next.kindId })} />
      <QuietLinks items={[
        { label: t('passage.record.actions.askSomeone'), icon: 'people' as const, help: t('passage.page.actionHelp.ask'), onPress: () => { if (!blocked && !props.busy) done({ someoneElse: next.kindId }); } }
      ]} />
      {askNobody}
    </View>
  ) : next ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={askButtonLabel({ target: nextTarget, kindId: next.kindId, kinds: v.kinds, name: ctx.name, p: v.p })} icon="send" busy={props.busy} disabled={blocked}
        help={nextTarget ? t('recording.publish.sendHelp', { version: title }) : t('recording.publish.askHelp', { version: title })}
        onPress={() => done(nextTarget ? { kindId: next.kindId, questions } : { someoneElse: next.kindId })} />
      {nextTarget ? <QuietLinks items={[
        { label: t('passage.published.someoneElse'), icon: 'people' as const, help: t('passage.published.someoneElseHelp'), onPress: () => { if (!blocked && !props.busy) done({ someoneElse: next.kindId }); } }
      ]} /> : null}
      {askNobody}
    </View>
  ) : (
    <PrimaryBtn label={t('recording.publish.finish', { version: title })} icon="check" busy={props.busy} disabled={blocked}
      help={t('recording.publish.finishHelp', { version: title })} onPress={() => done(null)} />
  );
  return (
    <Screen
      header={<Header title={v.title} sub={title} onBack={props.onClose} close action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />} />}
      footer={footer}>
      <ClipPlayer language={ctx.language} hashes={props.cards} title={title} sub={sub}
        onNote={(at) => { setText((prev) => `${prev.trim() ? `${prev.trim()} ` : ''}${t('recording.publish.atMoment', { time: mmss(at * 1000) })} `); setSaying(true); }} />
      <SayRow said={said} needsNote={needsNote} text={text} hasVoice={!!hash} prior={props.n - 1} onPress={() => setSaying(true)} />
      {props.answers.length > 0 || props.tied > 0 ? (
        <View style={{ gap: space.xs, paddingHorizontal: space.xs }}>
          {props.answers.map((r) => <AnswersRow key={r.id} ctx={ctx} v={v} review={r} />)}
          {props.tied > 0 ? (
            <View style={styles.check}>
              <Ico name="check" size={16} color={TINT.greenText} strokeWidth={3} />
              <Text style={[txt.sm, { flex: 1 }]}>{t('recording.publish.tied', { count: props.tied })}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {kinds.length ? (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <SectionLabel label={t('recording.publish.nextCheck')} />
          {kinds.map((k) => (
            <HelpRow key={k.kindId} of="ask.check">
              <AskCheckCard ctx={ctx} kindId={k.kindId} name={checkName(k.kindId, v.kinds)} on={k.kindId === next?.kindId} radio={kinds.length > 1 || !next}
                people={checkPeople(v.state, k.kindId).filter((id) => id !== ctx.session.actorId)} last={lastCheckLine(v.p, k.kindId, ctx.name)} onPress={() => setKindId(k.kindId)} />
            </HelpRow>
          ))}
          {next && nextTarget ? <TheyAnswer asked={questionsForKind(v.state, next.kindId)} questions={questions} setQuestions={setQuestions} /> : null}
        </View>
      ) : null}
      {saying ? (
        <Sheet visible title={needsNote ? t('recording.publish.whatChangedQuestion') : t('recording.publish.saySomething')}
          sub={needsNote ? t('recording.publish.sinceVersion', { version: versionTitle(props.n - 1) }) : t('recording.publish.anythingToKnow')}
          onClose={() => setSaying(false)} action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />}
          footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('recording.publish.doneHelp')} onPress={() => setSaying(false)} />}>
          <VoiceNote ctx={ctx} label={needsNote ? t('recording.publish.sayWhatChanged') : t('common.sayIt')} hash={hash} at={noteIn(draft)} onChange={(h) => draft.set((d) => ({ ...d, hash: h }))} />
          <Field help={t('help.stock.typeNote')} value={text} onChangeText={(x) => draft.set((d) => ({ ...d, text: x }))} placeholder={t('common.orTypeIt')} multiline />
        </Sheet>
      ) : null}
    </Screen>
  );
}

/** "Say something about it · Optional": the change note, voice first (a-publish). */
/**
 * "This answers Ana's feedback": Done closes it. Feedback said aloud that
 * cannot be heard on this device says so under it; Done still sends (LAN-317,
 * docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md).
 */
function AnswersRow(props: { ctx: Ctx; v: PassageView; review: ReviewView }) {
  const { ctx, v, review } = props;
  const unheard = !!unheardOf(useClipsReach(ctx.language, feedbackSounds(review, reviewNotesFor(v.p, review.id))));
  return (
    <View style={styles.check}>
      <Ico name="check" size={16} color={TINT.greenText} strokeWidth={3} />
      <View style={{ flex: 1 }}>
        <Text style={txt.sm}>{t('recording.publish.answers', { kind: checkName(review.kindId, v.kinds), from: feedbackSource(review, ctx.name) })}</Text>
        {unheard ? <Text style={txt.smMuted}>{t('recording.publish.answersUnheard')}</Text> : null}
      </View>
    </View>
  );
}

function SayRow(props: { said: boolean; needsNote: boolean; text: string; hasVoice: boolean; prior: number; onPress: () => void }) {
  const label = props.said ? (props.needsNote ? t('recording.publish.whatChanged') : t('recording.publish.whatYouSaid'))
    : props.needsNote ? t('recording.publish.sayWhatChanged') : t('recording.publish.saySomething');
  const sub = props.said
    ? [props.hasVoice ? t('common.voiceNote') : null, props.text.trim() ? t('recording.quoted', { text: props.text.trim() }) : null].filter(Boolean).join(' · ')
    : props.needsNote ? t('recording.publish.needed', { version: versionTitle(props.prior) }) : t('recording.publish.optional');
  const spot = useHelpSpot(label, t('recording.publish.sayHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('recording.publish.rowLabel', { label, sub })}
      style={({ pressed }) => [styles.row, props.needsNote && !props.said && { borderColor: TINT.amberText }, pressed && ps.pressed]}>
      <View style={[styles.tile, props.said && { backgroundColor: TINT.green }]}>
        <Ico name={props.said ? 'check' : 'mic'} size={22} color={props.said ? TINT.greenText : C.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={txt.smMuted} numberOfLines={3}>{sub}</Text>
      </View>
      <Ico name="right" size={22} color={C.muted} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md + 2, minHeight: target.row, padding: space.md + 2, borderRadius: radius.xl, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  tile: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: T.base, fontWeight: '800', color: C.dark },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.sm }
});
