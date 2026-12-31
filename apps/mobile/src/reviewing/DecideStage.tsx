// The last stage of a review: Decide (Looks good sends it; Needs changes opens
// "What should change?"), or, for a kind that makes content, its recording
// (REV-3, ADR-015).
import { StyleSheet, View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { Ctx } from '../shell/ctx';
import { LinkBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, type as T } from '../ui/theme';
import { verdictQuestion } from './capture';
import { Centre, DecideCard } from './review';
import { ReviewFeedback } from './ReviewFeedback';
import { BigMic, DashedRow, PlayChip, SpeakBtn } from './reviewVoice';
import type { ReviewNotes } from './useReviewNotes';
import type { Reviewing } from './useReviewing';

/** Your verdict on the version, with something said about it if you like. */
export function DecideStage(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes }) {
  const { ctx, r, n } = props;
  const { kind, logged, mine, translator, openAt, ready, busy, spoken, goStage, looksGood, setWhy, setSheet } = r;
  const { comment, feedback, played } = r.said;
  return (
    <Centre>
      <View style={styles.verdictRow}>
        <Text style={[styles.h1, { flexShrink: 1 }]} accessibilityRole="header">{verdictQuestion(kind.id)}</Text>
        <SpeakBtn text={verdictQuestion(kind.id)} size={52} />
      </View>
      {openAt >= 0 ? (
        <LinkBtn label={t('review.capture.requiredLeft', { count: ready.open })} help={t('review.screen.requiredLeftHelp')} style={{ alignSelf: 'center' }} onPress={() => goStage('questions')} />
      ) : null}
      {!logged && !played ? <Text style={[txt.smMuted, styles.center]}>{t('review.screen.notPlayedYet')}</Text> : null}
      <DecideCard tone="green" label={t('review.screen.looksGood')} icon="check" busy={busy} disabled={openAt >= 0} onPress={looksGood} />
      <DecideCard tone="amber" label={t('review.screen.needsChanges')} icon="chat" disabled={openAt >= 0 || busy} onPress={() => setWhy(true)} />
      <DashedRow icon="chatDots" label={logged ? t('review.screen.whatHappened') : t('review.screen.saySomething')}
        sub={comment.trim() || (feedback ? t('review.screen.saidInVoiceNoteCap') : logged ? t('review.screen.whatPeopleUnderstood')
          : mine ? t('review.screen.onRecordWithAnswer') : t('review.screen.nameHearsWithAnswer', { name: translator }))}
        right={spoken ? t('review.shared.change') : t('review.shared.optional')} done={spoken}
        help={logged ? t('review.screen.whatHappenedHelp') : t('review.screen.saySomethingHelp')} onPress={() => setSheet('say')} />
      <ReviewFeedback ctx={ctx} r={r} n={n} />
    </Centre>
  );
}

/** Already happened for a kind that makes content: what was made, recorded part by part. */
export function MakeStage(props: { ctx: Ctx; r: Reviewing; what: string }) {
  const { ctx, r, what } = props;
  const { change, spoken, setSheet } = r;
  const { made, comment, feedback } = r.said;
  return (
    <>
      <View style={{ gap: space.xs }}>
        <Text style={[styles.h1, styles.center]}>{t('review.screen.recordTheHeading', { what })}</Text>
        <Text style={[txt.smMuted, styles.center]}>{t('review.screen.recordTheWhy')}</Text>
      </View>
      <View style={styles.answer}>
        <BigMic language={ctx.language} label={made.length ? t('review.screen.recordAnotherPart') : t('review.screen.tapAndSpeak')} at={r.noteAt('made')} several onClip={(clip) => change((s) => (s.made.some((x) => x.hash === clip.hash) ? {} : { made: [...s.made, clip] }))} />
      </View>
      {made.map((c, i) => (
        <HelpRow key={c.hash} of="review.madePart">
          <View style={styles.partRow}>
            <PlayChip ctx={ctx} clip={{ hash: c.hash, durationMs: c.durationMs, format: c.format ?? 'm4a' }} label={t('review.screen.part', { n: formatNumber(i + 1) })} tone="brand" />
            <LinkBtn label={t('common.remove')} color={C.muted} help={t('review.screen.removePartHelp')} accessibilityLabel={t('review.screen.removePart', { n: formatNumber(i + 1) })} onPress={() => change((s) => ({ made: s.made.filter((x) => x.hash !== c.hash) }))} />
          </View>
        </HelpRow>
      ))}
      <DashedRow icon="chatDots" label={t('review.screen.whatHappened')} sub={comment.trim() || (feedback ? t('review.screen.saidInVoiceNoteCap') : t('review.screen.whatWasHard'))}
        right={spoken ? t('review.shared.change') : t('review.shared.optional')} help={t('review.screen.whatHappenedHelp')}
        done={spoken} onPress={() => setSheet('say')} />
    </>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  h1: { fontSize: T.xxl, fontWeight: '800', color: C.dark },
  verdictRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md },
  answer: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space.lg, paddingVertical: space.xl },
  partRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.md }
});
