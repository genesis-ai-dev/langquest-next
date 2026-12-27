// The button at the bottom of a review, by stage: Next (with why it is off),
// a question's Skip and Next, Done for what was recorded, Send feedback.
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { IconBtn, PrimaryBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { canLeave, footHint, nextLabel } from './capture';
import { SkipBtn } from './review';
import type { Reviewing } from './useReviewing';

export function ReviewFooter(props: { r: Reviewing }) {
  const { r } = props;
  const { ready, busy, save, stage, next, unheard, question: q, makes, goNext } = r;
  if (r.why) {
    // Why Send feedback is off, said above it.
    const off = !ready.saysWhat || !ready.ready;
    const hint = off ? footHint(ready) : null;
    return (
      <>
        {hint ? <Text style={[txt.smMuted, styles.center]}>{hint}</Text> : null}
        <PrimaryBtn help={t('help.stock.sendReview')} label={t('review.screen.sendFeedback')} icon="send" disabled={off} busy={busy} onPress={() => void save('needs_changes')} />
      </>
    );
  }
  if (stage === 'listen' && next) {
    // Why Next is off, said above it: the device is offline, or the recording has not left the device it was made on.
    return (
      <>
        {unheard ? <Text style={[txt.smMuted, styles.center]}>{t(unheard === 'offline' ? 'review.screen.notOnPhoneYet' : 'review.screen.notUploadedYet')}</Text> : null}
        <PrimaryBtn help={t('help.stock.nextStep')} label={nextLabel(next)} icon="right" disabled={!!unheard} onPress={goNext} />
      </>
    );
  }
  if (stage === 'questions' && q) {
    const { qi, skipped } = r.said;
    const last = qi >= r.questions.length - 1;
    const answeredHere = !!r.captured.answers[q.q.id]?.trim() || skipped[q.q.id] !== undefined;
    return (
      <View style={styles.question}>
        {qi > 0 ? <IconBtn name="arrowL" label={t('review.screen.previousQuestion')} help={t('review.screen.previousQuestionHelp')} onPress={r.previous} /> : null}
        <SkipBtn onPress={() => (q.required && !answeredHere ? r.setSkipFor(q.q.id) : goNext())} />
        <View style={{ flex: 1 }}>
          <PrimaryBtn label={last ? nextLabel(next ?? r.stages[r.at]!) : t('review.screen.nextQuestion')} icon="right" help={last ? t('help.stock.nextStep') : t('help.stock.nextQuestion')}
            disabled={!canLeave(q, r.captured.answers, skipped, r.voice)} onPress={goNext} />
        </View>
      </View>
    );
  }
  if (stage === 'decide' && makes) {
    return (
      <PrimaryBtn label={t('common.done')} icon="check" help={t('review.screen.doneRecordedHelp', { what: makes.what })}
        disabled={!ready.ready || r.said.made.length === 0} busy={busy} onPress={() => void save('recorded')} />
    );
  }
  return null;
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  question: { flexDirection: 'row', alignItems: 'center', gap: space.md }
});
