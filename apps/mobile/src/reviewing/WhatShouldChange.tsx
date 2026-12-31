// "What should change?", after Needs changes: said aloud first, typed if you
// like, with an optional listener retelling, and who it goes to.
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { Field, Ico, LinkBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT, type as T } from '../ui/theme';
import { Centre, OutcomePill } from './review';
import { AgainBtn, BigMic, DashedRow, PlayChip } from './reviewVoice';
import type { Reviewing } from './useReviewing';

export function WhatShouldChange(props: { ctx: Ctx; r: Reviewing }) {
  const { ctx, r } = props;
  const { logged, toMine, toName, btHeard, change, setSheet } = r;
  const { feedback, typeFeedback, comment, evidence, notes, moments } = r.said;
  // What goes with the verdict, said where it is sent.
  const going = notes.length + moments.length;
  return (
    <>
      <View style={{ gap: space.sm, paddingTop: space.md }}>
        <OutcomePill label={t('review.screen.needsChanges')} />
        <Text style={[styles.h1, styles.center]} accessibilityRole="header">{t('review.screen.whatShouldChange')}</Text>
        <Text style={[styles.lead, styles.center]}>
          {logged
            ? (toMine ? t('review.screen.sayWhatTheySaidMine') : t('review.screen.sayWhatTheySaid', { name: toName }))
            : (toMine ? t('review.screen.sayInYourWordsMine') : t('review.screen.sayInYourWords', { name: toName }))}
        </Text>
      </View>
      <Centre>
        {feedback ? (
          <View style={{ gap: space.md }}>
            <PlayChip ctx={ctx} clip={feedback} label={t('review.screen.yourFeedback')} tone="amber" />
            <AgainBtn label={t('review.screen.recordAgain')} onPress={() => change({ feedback: null })} />
          </View>
        ) : <BigMic language={ctx.language} label={t('review.screen.tapAndSpeak')} at={r.noteAt('change')} onClip={(clip) => change({ saidForChange: true, feedback: clip })} />}
        {typeFeedback || comment ? (
          <Field help={t('help.stock.typeFeedback')} value={comment} onChangeText={(text) => change({ saidForChange: true, comment: text })} placeholder={logged ? t('review.screen.typeWhatPeopleUnderstood') : t('review.screen.typeWhatWorked')} multiline testID="feedback-text" />
        ) : <LinkBtn label={t('common.orTypeIt')} help={t('review.screen.orTypeHelp')} style={{ alignSelf: 'center' }} onPress={() => change({ typeFeedback: true })} />}
      </Centre>
      {evidence ? (
        <View style={styles.partRow}>
          <PlayChip ctx={ctx} clip={evidence} label={t('review.screen.listenerRetelling')} />
          <LinkBtn label={t('common.remove')} color={C.muted} help={t('review.screen.removeRetellingHelp')} accessibilityLabel={t('review.screen.removeRetelling')} onPress={() => change({ evidence: null })} />
        </View>
      ) : (
        <DashedRow tile icon="user" label={t('review.screen.recordListenerRetelling')} right={t('review.shared.optional')} help={t('review.screen.retellingHelp')} onPress={() => setSheet('retell')} />
      )}
      {going > 0 ? (
        <View style={styles.goesWith}>
          <Ico name="send" size={16} color={TINT.amberText} />
          <Text style={[txt.sm, { fontWeight: '700', color: TINT.amberText, flexShrink: 1 }]}>{t('review.notesOn.goWith', { count: going })}</Text>
        </View>
      ) : null}
      {btHeard ? (
        <LinkBtn label={t('review.screen.goesTo', { name: toName })} color={C.muted} style={{ alignSelf: 'center' }} help={t('review.screen.goesToHelp')}
          onPress={() => setSheet('goesTo')} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  goesWith: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.full, backgroundColor: TINT.amber },
  center: { textAlign: 'center' },
  h1: { fontSize: T.xxl, fontWeight: '800', color: C.dark },
  lead: { fontSize: T.base, color: C.muted, lineHeight: 23 },
  partRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.md }
});
