// One question of a review, on its own screen (REV-2): answered aloud, by
// choice or typed, or set aside with a reason.
import type { SourcedQuestion } from '@langquest-next/core';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { Field, LinkBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { BigChoices, QuestionCard, QuestionDots } from './review';
import { AgainBtn, BigMic, PlayChip } from './reviewVoice';
import type { Reviewing } from './useReviewing';

export function QuestionStage(props: { ctx: Ctx; r: Reviewing; q: SourcedQuestion }) {
  const { ctx, r, q } = props;
  const { questions, asker, makes, change } = r;
  const { qi, answers, voice, typing, skipped } = r.said;
  const answer = (val: string) => change((s) => ({ answers: { ...s.answers, [q.q.id]: val } }));
  return (
    <>
      <QuestionDots count={questions.length} at={qi} />
      <QuestionCard question={q} {...(asker ? { asker } : {})} />
      <View style={styles.answer}>
        {skipped[q.q.id] !== undefined ? (
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <Text style={[txt.body, styles.center]}><Text style={{ fontWeight: '700' }}>{t('review.parts.leftUnanswered')}</Text> {skipped[q.q.id]}</Text>
            <LinkBtn label={t('review.screen.answerIt')} help={t('review.screen.answerItHelp')} onPress={() => change((s) => { const { [q.q.id]: _gone, ...skipped } = s.skipped; return { skipped }; })} />
          </View>
        ) : q.q.type !== 'text' ? (
          <BigChoices type={q.q.type} value={answers[q.q.id]} onChange={answer} />
        ) : (
          <>
            {makes ? null : voice[q.q.id] ? (
              <>
                <PlayChip ctx={ctx} clip={voice[q.q.id]!} label={t('review.screen.theirAnswer')} />
                <AgainBtn label={t('review.screen.recordAgain')} onPress={() => change((s) => { const { [q.q.id]: _gone, ...voice } = s.voice; return { voice }; })} />
              </>
            ) : (
              <BigMic language={ctx.language} label={t('review.screen.tapRecordAnswer')} size={96} at={r.noteAt(`answer:${q.q.id}`)} onClip={(clip) => change((s) => ({ voice: { ...s.voice, [q.q.id]: clip } }))} />
            )}
            {makes || typing[q.q.id] || answers[q.q.id] ? (
              <View style={{ alignSelf: 'stretch' }}>
                <Field help={t('help.stock.typeAnswer')} value={answers[q.q.id] ?? ''} onChangeText={answer} placeholder={t('review.screen.typeAnswer')} multiline />
              </View>
            ) : (
              <LinkBtn label={t('common.orTypeIt')} help={t('review.screen.orTypeHelp')} style={{ alignSelf: 'center' }} onPress={() => change((s) => ({ typing: { ...s.typing, [q.q.id]: true } }))} />
            )}
          </>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  answer: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg, paddingVertical: space.xl }
});
