// One review (REC-10): the screen's body (screens/passage.tsx ReviewDetail).
import { checkName } from '../flows/kindsModel';
import { newCommandId, reviewNotesFor, type PassageNote, type ReviewView } from '@langquest-next/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHardwareBack } from '../ui/useHardwareBack';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t, Trans } from '../i18n';
import { Badge, Card, Disclosure, Field, GhostBtn, Group, Header, Ico, LinkBtn, PrimaryBtn, Row, Screen } from '../ui/kit';
import { kindIcon } from '../ui/kindIcon';
import { txt } from '../ui/textStyles';
import {
  answersSummary, feedbackIsEmpty, feedbackSounds, hasFeedback, keepWaits, responseLine, revisedVersion, reviewDetailModel, reviewFor,
  skippedQuestionText, versionName, type OutcomeTone
} from './reviewModel';
import { hasWords, keepPageInput } from './recordInputsModel';
import { CheckNotes } from './checkNotes';
import { isJustNow, passageCrumbs, versionTitle, viaText, when, type PassageView } from './passageView';
import { usePassage } from './usePassage';
import { Authored, ReportFlag } from '../moderation/reportSheet';
import { recordTarget } from '../moderation/reportTargets';
import { namedRecording, typedWords } from '../reviewing/capture';
import { UsedLine } from '../sources/used';
import { C, radius, space, TINT } from '../ui/theme';
import { PersonAvatar } from '../ui/UserChip';
import { usePerson } from '../ui/usePerson';
import { BigVoice } from '../recording/bigVoice';
import { ClipPlayer } from '../audio/clipPlayer';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';
import { newId, perform } from './passageCommands';
import { canGo } from '../shell/session';
import { KeepSheet, Label, Missing, PlayRow } from './recordParts';

/** "Keep it as it is?" (demo a-keepWhy): the reason by voice first, typing under it. Undo puts the feedback back. */
function KeepPage(props: { ctx: Ctx; v: PassageView; review: ReviewView; source: string; onBack: () => void }) {
  const { ctx, v, review } = props;
  const [hash, setHash] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const keep = async () => {
    setBusy(true);
    const ok = await perform(ctx, (c) => c.depart(keepPageInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: v.unitId, reviewId: review.id, text, hash })),
      t('passage.keep.done'));
    setBusy(false);
    if (ok) ctx.back();
  };
  return (
    <Screen header={<Header title={v.title} sub={t('passage.keep.sayWhyTitle')} onBack={props.onBack} />}
      footer={<PrimaryBtn label={t('passage.keep.keepIt')} icon="check" help={t('passage.keep.keepItHelp')} busy={busy} disabled={!hasWords(text, hash)} onPress={() => void keep()} />}>
      <View style={{ alignItems: 'center', gap: space.xs, paddingTop: space.lg }}>
        <Text style={[txt.h2, { fontWeight: '800', fontSize: 26 }]} accessibilityRole="header">{t('passage.keep.title')}</Text>
        <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t('passage.keep.sayWhy', { who: props.source })}</Text>
      </View>
      <View style={{ paddingVertical: space.xxl }}>
        <BigVoice ctx={ctx} label={t('passage.keep.tapAndSay')} hash={hash} onChange={(h) => setHash(h)} />
      </View>
      <Field help={t('help.stock.typeNote')} value={text} onChangeText={setText} placeholder={t('common.orTypeIt')} multiline />
    </Screen>
  );
}

/**
 * Feedback to answer: Record a fix, or keep the version as it is. Keeping
 * waits while feedback said only aloud cannot be heard on this device, and
 * says why (LAN-317): it is heard before it is set aside.
 */
function AnswerFooter(props: { ctx: Ctx; review: ReviewView; notes: readonly PassageNote[]; onFix: () => void; onKeep: () => void }) {
  const waits = keepWaits(props.review, unheardOf(useClipsReach(props.ctx.language, feedbackSounds(props.review, props.notes))));
  return (
    <View style={{ gap: space.sm }}>
      <PrimaryBtn label={t('passage.review.recordFix')} icon="mic" help={t('passage.review.recordFixHelp')} onPress={props.onFix} />
      {waits ? <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t(waits === 'offline' ? 'passage.keep.waitsOffline' : 'passage.keep.waitsNotUploaded')}</Text> : null}
      <GhostBtn label={t('passage.keep.sayWhyTitle')} help={t('passage.keep.sayWhyHelp')} disabled={!!waits} onPress={props.onKeep} />
    </View>
  );
}

/** One review: outcome and source, feedback, answers, what it captured, and the response. The author can answer it here. */
export function ReviewDetailPage({ ctx }: { ctx: Ctx }) {
  const v = usePassage(ctx);
  const [keeping, setKeeping] = useState(false);
  // Feedback to answer opens as Ryder's "Feedback came back" (demo r-Feedback), with "Keep it, say why" as its own page.
  const [keepPage, setKeepPage] = useState(false);
  const look = usePerson();
  useHardwareBack(keepPage, () => setKeepPage(false));
  if (!v) return <Missing ctx={ctx} id="review_detail" />;
  const { p, unitId, languageId } = v;
  const review = reviewFor(p, ctx.params['reviewId']);
  if (!review) return <Missing ctx={ctx} id="review_detail" crumbsOf={v} text={t('passage.review.noReviews')} />;
  const me = ctx.session.actorId;
  const params = { unitId, languageId };
  const { kind, makes, checkedBy, good, request, questions, answers, skipped, source, version, tone, answerable, outcome } = reviewDetailModel({
    v, review, me, name: ctx.name, mayAnswer: ctx.session.can('translate') && canGo(ctx.session, 'review_detail', 'workspace')
  });
  const tint = OUTCOME_TINT[tone];
  const artifacts = review.artifacts && review.artifacts.length > 0 ? (
    <Card>
      <Text style={[txt.sm, { fontWeight: '700' }]}>{makes ? t('passage.review.madeInto', { what: makes.what, into: makes.into }) : t('passage.journey.captured')}</Text>
      <PlayRow ctx={ctx} hashes={review.artifacts.map((c) => c.hash)} label={makes ? t('passage.journey.playMade', { what: makes.what }) : t('passage.review.playRecording')}
        sub={t('passage.review.parts', { count: review.artifacts.length })} />
    </Card>
  ) : null;

  // "Who is listening?" said aloud: one of the review's recordings, which where names (LAN-374).
  const placeText = typedWords(review.place);
  const whoClip = review.artifacts?.[(namedRecording(review.place) ?? 0) - 1];

  if (answerable && keepPage) {
    return <KeepPage ctx={ctx} v={v} review={review} source={source} onBack={() => setKeepPage(false)} />;
  }
  if (answerable) {
    // Feedback can be only the notes sent with it (decisions.md 149): they show below, so nothing says it has no words.
    const notes = reviewNotesFor(p, review.id);
    return (
      <Screen header={<Header title={v.title} onBack={ctx.back} close
        action={<ReportFlag ctx={ctx} target={recordTarget(ctx, 'review', review.id, review.by, unitId)} />} />}
        footer={<AnswerFooter ctx={ctx} review={review} notes={notes} onFix={() => ctx.go('workspace', { ...params, reviewId: review.id })} onKeep={() => setKeepPage(true)} />}>
        <View style={{ alignItems: 'center', gap: space.sm, paddingTop: space.xl }}>
          <View style={styles.amberPill}>
            <Ico name="chat" size={16} color={TINT.amberText} />
            <Text style={[txt.sm, { fontWeight: '800', color: TINT.amberText, flexShrink: 1, textAlign: 'center' }]}>{t('passage.path.feedbackSub', { kind: checkName(review.kindId, v.kinds) })}</Text>
          </View>
          <View style={{ marginTop: space.md }}><PersonAvatar look={look(review.by)} size={72} /></View>
          <Text style={[txt.h2, { fontWeight: '800' }]}>{source}</Text>
          <Text style={txt.smMuted}>{[when(review.hlc), version ? versionName(p, version) : ''].filter(Boolean).join(' · ')}</Text>
        </View>
        {feedbackIsEmpty(review) && notes.length > 0 ? null : <Authored ctx={ctx} by={review.by}>
          <View style={styles.feedbackCard}>
            {review.commentBlobHash ? (
              <ClipPlayer language={ctx.language} hashes={[review.commentBlobHash]} title={t('passage.review.whoseFeedback', { name: source })} tone="amber" bare />
            ) : null}
            {!makes && review.artifacts?.length ? (
              <ClipPlayer language={ctx.language} hashes={review.artifacts.map((c) => c.hash)} title={t('passage.review.whoseFeedback', { name: source })} tone="amber" bare />
            ) : null}
            {review.comment ? <Text style={[txt.body, { fontSize: 18, lineHeight: 26 }]}>{t('passage.quote', { text: review.comment })}</Text> : null}
            {feedbackIsEmpty(review) ? <Text style={txt.smMuted}>{t('passage.review.noWords')}</Text> : null}
          </View>
        </Authored>}
        {/* Which part, help or verse it was about (decisions.md 149). */}
        <CheckNotes ctx={ctx} v={v} reviewId={review.id} kindId={review.kindId} onRecordPart={(part) => ctx.go('workspace', { ...params, reviewId: review.id, part })} />
        {answers.length > 0 ? (
          <Disclosure icon="help" title={t('passage.review.theirAnswers')} summary={t('passage.review.answers', { count: answers.length })}
            {...ctx.details(`review:${unitId}:${languageId}:${review.id}:questions`)}>
            {answers.map((a, i) => (
              <View key={a.id} style={[styles.answer, i > 0 && styles.topBorder]}>
                <Text style={txt.xs}>{a.label}</Text>
                <Text style={[txt.body, { fontWeight: '700' }]}>{a.answer}</Text>
              </View>
            ))}
          </Disclosure>
        ) : null}
        {version ? (
          <LinkBtn label={t('passage.review.hearVersion', { version: versionTitle(version.n) })} help={t('passage.page.openVersionHelp')} onPress={() => ctx.go('version_detail', { ...params, takeId: version.takeId })}
            style={{ alignSelf: 'center' }} />
        ) : null}
      </Screen>
    );
  }

  // Your own review, taken back from here too (decisions.md 111); one taken back reads crossed out, grey.
  const mine = review.by === me && !review.withdrawn;
  const undone = review.withdrawn ? (isJustNow(review.withdrawn.hlc) ? t('passage.record.entry.undoneJustNow') : t('passage.record.entry.undone', { when: when(review.withdrawn.hlc) })) : '';
  const fg = review.withdrawn ? C.muted : tint.fg;
  return (
    <Screen header={<Header title={kind.name} crumbs={passageCrumbs(ctx, v, kind.name)} sub={when(review.hlc)} onBack={ctx.back}
      action={<ReportFlag ctx={ctx} target={recordTarget(ctx, 'review', review.id, review.by, unitId)} />} />}
      footer={answerable ? (
        <View style={styles.btnRow}>
          <View style={{ width: '44%' }}><GhostBtn label={t('passage.keep.keepIt')} help={t('passage.keep.sayWhyHelp')} onPress={() => setKeeping(true)} /></View>
          <View style={{ flex: 1 }}><PrimaryBtn label={t('passage.review.recordFix')} icon="mic" help={t('passage.review.recordFixHelp')} onPress={() => ctx.go('workspace', { ...params, reviewId: review.id })} /></View>
        </View>
      ) : mine ? (
        <GhostBtn label={t('passage.page.undo')} icon="undo" help={t('passage.page.actionHelp.undo')}
          onPress={() => void perform(ctx, (c) => c.withdrawReviews({ commandId: newCommandId(ctx.session.actorId, newId()), reviewIds: [review.id] }), t('common.undone'))} />
      ) : undefined}>
      <View style={[styles.outcome, { backgroundColor: review.withdrawn ? C.bg : tint.bg }]}>
        <View style={[styles.roundTile, { backgroundColor: C.card, width: 44, height: 44, borderRadius: 22 }]}>
          <Ico name={review.withdrawn ? 'undo' : makes ? kindIcon(review.kindId) : good ? 'check' : 'chat'} size={22} color={fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.body, { fontWeight: '700', color: fg }, review.withdrawn && { textDecorationLine: 'line-through' }]}>{outcome}</Text>
          <Text style={[txt.xs, { color: fg, marginTop: 2 }]}>{[source, viaText(review, ctx.name), undone].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      {makes ? (
        <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>
          {[t('passage.review.newContent'), checkedBy ? t('passage.review.comparedBy', { kind: checkedBy }) : ''].filter(Boolean).join(' ')}
        </Text>
      ) : null}
      {makes && artifacts ? <Authored ctx={ctx} by={review.by}>{artifacts}</Authored> : null}
      {review.people || placeText || request ? (
        <View style={styles.badges}>
          {review.people ? <Badge label={t('passage.review.people', { count: review.people })} /> : null}
          {placeText ? <Badge label={placeText} /> : null}
          {request ? <Badge tone="brand" label={t('passage.review.askedBy', { name: request.by ? ctx.name(request.by, true) : t('passage.path.someoneInSentence') })} /> : null}
        </View>
      ) : null}
      {whoClip ? <Authored ctx={ctx} by={review.by}><PlayRow ctx={ctx} hashes={[whoClip.hash]} label={t('passage.review.playWho')} /></Authored> : null}
      {version ? (
        <Group>
          <Row icon="mic" label={makes ? t('passage.review.madeFrom', { version: versionTitle(version.n) }) : t('passage.review.reviewed', { version: versionTitle(version.n) })}
            sub={`${ctx.name(version.by)} · ${when(version.hlc)}`} help={t('passage.page.openVersionHelp')}
            onPress={() => ctx.go('version_detail', { ...params, takeId: version.takeId })} last />
        </Group>
      ) : null}
      <UsedLine ctx={ctx} state={v.state} subject={{ reviewId: review.id }} detailsKey={`review:${unitId}:${languageId}:${review.id}:used`} />
      {hasFeedback(review) ? (
        <Card>
          <Label text={makes ? t('passage.review.noteFromBt') : t('passage.review.feedback')} />
          <Authored ctx={ctx} by={review.by}>
            {review.commentBlobHash ? <PlayRow ctx={ctx} hashes={[review.commentBlobHash]} label={t('passage.journey.voiceFeedback')} /> : null}
            {review.comment ? <Text style={txt.body}>{review.comment}</Text> : null}
          </Authored>
        </Card>
      ) : null}
      {!makes && artifacts ? <Authored ctx={ctx} by={review.by}>{artifacts}</Authored> : null}
      <CheckNotes ctx={ctx} v={v} reviewId={review.id} kindId={review.kindId} />
      {answers.length > 0 || skipped.length > 0 ? (
        <Disclosure icon="help" title={t('passage.review.answersTitle')}
          summary={answersSummary(answers.length, skipped.length)}
          {...ctx.details(`review:${unitId}:${languageId}:${review.id}:questions`)}>
          <Authored ctx={ctx} by={review.by}>
            {answers.map((a, i) => (
              <View key={a.id} style={[styles.answer, i > 0 && styles.topBorder]}>
                {a.source ? <Label text={a.source} /> : null}
                <Text style={txt.xs}>{a.label}</Text>
                <Text style={[txt.body, { fontWeight: '700' }]}>{a.answer}</Text>
              </View>
            ))}
            {skipped.map(([qid, reason], i) => (
              <View key={qid} style={[styles.answer, (answers.length > 0 || i > 0) && styles.topBorder]}>
                <Text style={txt.xs}>{skippedQuestionText(questions, qid)}</Text>
                <Text style={txt.sm}>
                  <Trans i18nKey="passage.review.unansweredBecause" values={{ reason }} components={{ b: <Text style={{ fontWeight: '700', color: C.muted }} /> }} />
                </Text>
              </View>
            ))}
          </Authored>
        </Disclosure>
      ) : null}
      {review.response ? (
        <Card style={{ backgroundColor: C.light, borderColor: C.light }}>
          <Label color={C.primary} text={responseLine(review.response, ctx.name, when(review.response.hlc))} />
          <Authored ctx={ctx} by={review.response.by}>
            {review.response.note ? <Text style={txt.body}>{review.response.note}</Text> : null}
            {review.response.blobHash ? <PlayRow ctx={ctx} hashes={[review.response.blobHash]} label={t('passage.review.answerAloud')} /> : null}
          </Authored>
          {review.response.revisedTakeId ? (() => {
            const revised = revisedVersion(p, review.response);
            return revised ? (
              <LinkBtn label={t('passage.page.openVersion', { version: versionTitle(revised.n) })} help={t('passage.page.openVersionHelp')} onPress={() => ctx.go('version_detail', { ...params, takeId: revised.takeId })} />
            ) : null;
          })() : null}
        </Card>
      ) : null}
      {keeping ? <KeepSheet ctx={ctx} v={v} reviewId={review.id} onClose={() => setKeeping(false)} /> : null}
    </Screen>
  );
}

const OUTCOME_TINT: Record<OutcomeTone, { bg: string; fg: string }> = {
  made: { bg: C.light, fg: C.primary },
  good: { bg: TINT.green, fg: TINT.greenText },
  amber: { bg: TINT.amber, fg: TINT.amberText }
};

const styles = StyleSheet.create({
  amberPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.full, backgroundColor: TINT.amber, maxWidth: '100%' },
  feedbackCard: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: 1, borderColor: TINT.noteBorder, padding: space.lg, gap: space.md },
  btnRow: { flexDirection: 'row', gap: space.sm },
  topBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  roundTile: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  outcome: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.xl },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  answer: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 }
});
