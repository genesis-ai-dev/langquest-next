// Reviewing: the UX demo's ReviewCaptureScreen ("Review it", and in logged
// mode "Already happened") and GuestReviewScreen ("Review by link"), from
// ng-langquest-ux src/screens/review.tsx, laid out as the simple review (demo SIMPLE-10;
// Ryder's ReviewListen, ReviewQuestion, ReviewDecide, ReviewSayWhy and the
// agreed "Background, open"). Requirements REV-1..8; ADR-005 (reviews
// attach to the version they heard), ADR-015 (a kind that makes content
// records it rather than judging), ADR-028 (Already happened is per step and
// looks like reviewing it now), ADR-029.
//
// Three steps under the header: Listen (the version in the big player, its
// parts, what changed, the key words and the study steps the team answered,
// the check's helps, Background one tap away as a sheet, "Who is listening?"
// optional; a hold on any of them, or Note on the part playing, adds a note on
// that one thing, and every note made shows in Feedback at the bottom
// (decisions.md 149, docs/decisions/2026-12-03-a-note-says-what-it-is-on.md)), Questions (one per screen, answered aloud, by choice or typed;
// a required one is answered or set aside with a reason), Decide (Looks good
// sends it; Needs changes opens "What should change?", voice first, with an
// optional listener retelling). Already happened is the same screens, with
// who gave it, where, which version and a retelling behind "Add details".
// A version that cannot be heard on this device (offline and not kept here,
// or not uploaded yet) is not checked from here: Listen says why, Next and
// Note wait, and a draft left further on opens on Listen (LAN-317).
// A review goes on the one passage it is about (decision 128): the demo's
// "Also covered in this session" is left out.
//
// Everything is read from the record (core derivePassage, questionsForKind,
// keyTermLinksFor) and written with core recordReview / produceContent.
// Sending it offers Undo, which takes the review back (decisions.md 111):
// the check is open again, and its author can still take it back later from
// the check on the record or from the history.
//
// What is said, answered or chosen here is kept on this phone as it is made,
// a draft only its maker sees (decision 127, reviewing/reviewDraft.ts), with
// the saved mark in the header. Back and ✕ leave and keep it; opening the
// same review again brings it back where it was left; sending it drops it.
import { languageName, questionsForKind, type KindDef } from '@langquest-next/core';
import { useMemo, useState, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import { ReportFlag } from '../moderation/reportSheet';
import { recordTarget } from '../moderation/reportTargets';
import type { Ctx } from '../shell/ctx';
import { screenTitle } from '../shell/flow';
import { t } from '../i18n';
import { HelpRow } from '../helpMode/helpBadge';
import { Badge, Banner, Card, EmptyState, Field, GhostBtn, Header, Ico, PrimaryBtn, Screen } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { passageCrumbs, passageView as passageViewOf } from '../passage/passageView';
import type { Answers } from '../reviewing/capture';
import { AnswerInput, Block } from '../reviewing/parts';
import { contractsFor } from '../shell/screenContracts';
import { useCapture, type OpenCapture } from '../reviewing/useCapture';
import { useReviewing } from '../reviewing/useReviewing';
import { useReviewNotes } from '../reviewing/useReviewNotes';
import { DecideStage, MakeStage } from '../reviewing/DecideStage';
import { ListenStage } from '../reviewing/ListenStage';
import { QuestionStage } from '../reviewing/QuestionStage';
import { ReviewFooter } from '../reviewing/ReviewFooter';
import { ReviewingSheets } from '../reviewing/ReviewingSheets';
import { SaidSheets } from '../reviewing/SaidSheets';
import { WhatShouldChange } from '../reviewing/WhatShouldChange';
import { checkName } from '../flows/kindsModel';
import { StepStrip } from '../reviewing/review';
import { C, space, TINT } from '../ui/theme';
import { SavedMark } from '../ui/SavedMark';
import { NoteStepContext } from '../checks/noteStep';
import { a11yState } from '../ui/a11yModel';

// ---- Review it (review_capture) ----------------------------------------------------------

/** Listen (with the background, unless the kind withholds it), answer, give your verdict (REV-0..4). */
export function ReviewCapture(ctx: Ctx) {
  // Notes written while reviewing are this check's (decisions.md 130).
  return <NoteStepContext.Provider value={ctx.params['kindId']}><Capture ctx={ctx} logged={false} /></NoteStepContext.Provider>;
}

// ---- Already happened (add_record) ---------------------------------------------------------

/**
 * A review that happened outside the app goes on the record through the
 * same screen, plus who gave it, where and which version was played, on
 * this passage only (decision 128); a kind that makes content asks for its
 * recording instead of an outcome (REV-6, ADR-028).
 */
export function AddRecord(ctx: Ctx) {
  return <Capture ctx={ctx} logged />;
}

function Capture(props: { ctx: Ctx; logged: boolean }) {
  const { ctx, logged } = props;
  const c = useCapture(ctx, logged);
  const { v, kind, kindId, version, wide } = c;
  if (!v || !kind) {
    return (
      <Screen header={<Header title={logged ? screenTitle('add_record') : screenTitle('review_capture')} onBack={ctx.back} close />}>
        <EmptyState icon="book" title={ctx.language.state ? t('review.screen.notInLanguage') : t('common.loading')} />
      </Screen>
    );
  }
  // One name for the check on every screen (decision 91).
  const check = checkName(kindId, v.kinds);
  const head = {
    crumbs: passageCrumbs(ctx, v, logged ? t('review.screen.alreadyHappened') : t('review.screen.reviewIt')),
    title: wide ? check : v.title,
    sub: wide ? (logged ? t('review.screen.alreadyHappened') : v.language) : logged ? t('review.screen.kindAlreadyHappened', { kind: check }) : check
  };
  if (!version) {
    return (
      <Screen header={<Header {...head} onBack={ctx.back} close />}>
        <EmptyState icon="mic" title={t('review.screen.noRecording')} sub={t('review.screen.noRecordingSub')} />
      </Screen>
    );
  }
  if (!logged && kind.produces) {
    return (
      <Screen header={<Header {...head} onBack={ctx.back} close />}>
        <EmptyState icon="swap" title={t('review.screen.makesRecording', { kind: check })} sub={t('review.screen.makesRecordingSub', { action: kind.produces.action })} />
      </Screen>
    );
  }
  return <Review ctx={ctx} logged={logged} c={{ ...c, v, kind, version }} head={head} />;
}

/** The review itself, once the passage, the check and the version are here: its stage, the footer for it, and its sheets. */
function Review(props: { ctx: Ctx; logged: boolean; c: OpenCapture; head: Pick<ComponentProps<typeof Header>, 'title' | 'sub' | 'crumbs'> }) {
  const { ctx, logged, c, head } = props;
  const r = useReviewing(ctx, logged, c);
  const n = useReviewNotes(ctx, r);
  const { v, version, why, stage, makes, question } = r;
  // The version under review can be reported here as on its own page (decision 48); the flag hides on your own.
  const mark = (
    <View style={styles.headActions}>
      {/* A full 48 in the header: the web has no hitSlop to make up a smaller flag (A11Y-009). */}
      <ReportFlag ctx={ctx} target={recordTarget(ctx, 'version', version.takeId, version.by, v.unitId)} size={48} />
      <SavedMark status={r.draft.status} help={t('saved.draftHelp')} />
    </View>
  );
  const header = why ? <Header {...head} onBack={() => r.setWhy(false)} action={mark} /> : (
    <>
      <Header {...head} onBack={r.leave} close action={mark} />
      <StepStrip stages={r.stages} at={r.at} onGo={r.goStage} />
    </>
  );
  // A verdict has its own buttons on the page.
  const footer = why || stage !== 'decide' || makes ? <ReviewFooter r={r} /> : null;

  // Keyed by stage and question so each opens at its top.
  return (
    <Screen key={`${stage}:${r.said.qi}:${why}`} footer={footer} header={header} bodyStyle={{ flexGrow: 1 }}>
      {why ? <WhatShouldChange ctx={ctx} r={r} />
        : stage === 'listen' ? <ListenStage ctx={ctx} r={r} n={n} />
        : stage === 'questions' ? (question ? <QuestionStage ctx={ctx} r={r} q={question} /> : null)
        : makes ? <MakeStage ctx={ctx} r={r} what={makes.what} /> : <DecideStage ctx={ctx} r={r} n={n} />}
      <SaidSheets ctx={ctx} r={r} />
      <ReviewingSheets ctx={ctx} r={r} n={n} />
    </Screen>
  );
}

// ---- Review by link (guest_review), as a preview ------------------------------------------------------

/**
 * What someone without the app sees after tapping the WhatsApp or SMS link
 * (REV-7): who asked and their note, the recording, up to three questions,
 * a voice or text reply, then Understood it well / Some parts unclear.
 * Replies by link need a server endpoint that does not exist yet, so this is
 * a labelled preview: answers can be tried, nothing is sent or recorded.
 */
export function GuestReview(ctx: Ctx) {
  const state = ctx.language.state;
  const requestId = ctx.params['requestId'];
  const named = requestId && state ? state.requests[requestId] : undefined;
  const unitId = named?.unitId ?? ctx.params['unitId'];
  const languageId = ctx.params['languageId'] ?? ctx.languageId ?? undefined;
  const open = languageId === ctx.language.languageId;
  const v = useMemo(() => state && unitId && languageId && open && state.units[unitId]
    ? passageViewOf(state, unitId, languageId, languageName(ctx.org.state, languageId)) : null, [state, unitId, languageId, open, ctx.org.state]);
  const [answers, setAnswers] = useState<Answers>({});
  const [comment, setComment] = useState('');
  const request = v ? (requestId ? v.p.requests.find((r) => r.id === requestId) : undefined)
    ?? [...v.p.openRequests].reverse().find((r) => r.what === 'review' && !!r.guest) : undefined;
  const kindId = request?.kindId ?? 'community';
  const questions = useMemo(() => v ? questionsForKind(v.state, kindId, request).slice(0, 3) : [], [v, kindId, request]);

  const header = <Header title={screenTitle('guest_review')} sub={t('review.guest.previewSub')} onBack={ctx.back} close />;
  if (!v) {
    return (
      <Screen header={header}>
        <EmptyState icon="link" title={state ? t('review.guest.noLink') : t('common.loading')} sub={t('review.guest.noLinkSub')} />
      </Screen>
    );
  }

  const kind: KindDef = v.kind(kindId);
  const version = (request?.takeId ? v.p.versions.find((x) => x.takeId === request.takeId) : undefined) ?? v.p.latest;
  const mine = request?.by === ctx.session.actorId;
  const guest = request?.guest?.name ?? t('review.guest.friend');
  const headline = mine ? t('review.guest.youAsked', { guest, title: v.title })
    : request?.by ? t('review.guest.askedYou', { asker: ctx.name(request.by), title: v.title }) : t('review.guest.teamAskedYou', { title: v.title });

  const footer = (
    <>
      <Text style={[txt.xs, styles.center]}>{t('review.guest.previewOnly')}</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}><GhostBtn label={t('review.guest.someUnclear')} help={t('review.guest.someUnclearHelp')} disabled onPress={() => undefined} /></View>
        <View style={{ flex: 1 }}><PrimaryBtn label={t('review.guest.understoodWell')} tone="green" help={t('review.guest.understoodWellHelp')} disabled onPress={() => undefined} /></View>
      </View>
    </>
  );

  return (
    <Screen header={header} footer={footer}>
      <Banner icon="link" title={t('review.guest.preview')} body={mine ? t('review.guest.previewBodyGuest', { guest }) : t('review.guest.previewBody')} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={styles.brand}><Ico name="globe" size={18} color={C.white} /></View>
          {/* i18n-ignore: the product's name, the same in every language */}
          <Text style={[txt.sm, { fontWeight: '800', flex: 1 }]}>LangQuest</Text>
          <View style={{ flexShrink: 1, maxWidth: '55%' }}><Badge label={t('review.guest.noAccount')} /></View>
        </View>
        <Text style={txt.title}>{headline}</Text>
        <Text style={txt.xs}>{v.language} · {checkName(kind.id, v.kinds)}</Text>
      </Card>
      {request?.note ? <Card style={{ backgroundColor: C.light }}><Text style={txt.body}>{t('review.guest.quoted', { note: request.note })}</Text></Card> : null}
      {request?.noteBlobHash ? <AudioClip language={ctx.language} hashes={[request.noteBlobHash]} label={t('review.parts.playDirections')} /> : null}
      {version ? (
        <Card>
          <Text style={txt.h3}>{t('review.parts.listen')}</Text>
          <AudioClip language={ctx.language} hashes={version.cardHashes} label={t('review.guest.playTitle', { title: v.title })} />
        </Card>
      ) : <EmptyState icon="mic" title={t('review.guest.noRecording')} />}
      {questions.map((q) => (
        <HelpRow key={q.q.id} of={`guest.${q.q.type}Question`}>
          <Card>
            <Text style={[txt.body, { fontWeight: '600' }]}>{q.q.text}</Text>
            <AnswerInput type={q.q.type} value={answers[q.q.id]} onChange={(val) => setAnswers((a) => ({ ...a, [q.q.id]: val }))} />
          </Card>
        </HelpRow>
      ))}
      <Block label={t('review.guest.tellUs')}>
        {/* A voice reply would be saved to the language's record; a preview must not write, so it is shown, not live. */}
        <View style={styles.voiceOff} {...a11yState({ disabled: true })}>
          <View style={styles.micDot}><Ico name="mic" size={18} color={C.white} /></View>
          <Text style={[txt.sm, { flex: 1, fontWeight: '600', color: C.muted }]}>{t('review.guest.replyByVoice')}</Text>
        </View>
        <Field help={t('help.stock.typeNote')} value={comment} onChangeText={setComment} placeholder={t('common.orTypeIt')} multiline />
      </Block>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  headActions: { flexDirection: 'row', alignItems: 'center' },
  brand: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  voiceOff: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: TINT.gray, opacity: 0.7 },
  micDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.faint }
});

export const contracts = contractsFor('review_capture', 'add_record', 'guest_review');
