// "Someone without the app" on the ask screen (screens/askSomeone.tsx): what a review link does, words to send with it, the message
// once the link is made, and its options, closed at first
// (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { Chip, ChipWrap, Disclosure, Field } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT, withAlpha } from '../ui/theme';
import { LINK_DAYS, linkSummary, type AskModel, type LinkPicks } from './askModel';

export function AskByLink(props: {
  model: AskModel; picks: LinkPicks; onPick: (over: Partial<LinkPicks>) => void;
  /** The person's own words in the message, above the link. */
  words: string; onWords: (words: string) => void;
  /** The whole message, once the link is made; else empty. */
  message: string;
}) {
  const { model, picks, onPick } = props;
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.md }}>
      <Text style={txt.sm}>{t('passage.ask.linkIntro')}</Text>
      {model.linkMayCount ? null : <Text style={txt.sm}>{t('passage.ask.linkFeedbackOnly')}</Text>}
      <Field label={t('passage.ask.message')} value={props.words} onChangeText={props.onWords} placeholder={t('passage.ask.writeMessage')}
        help={t('passage.ask.messageHelp')} multiline />
      {props.message ? (
        <View style={styles.ready} testID="ask-link">
          <Text style={[txt.label, { color: TINT.greenText }]}>{t('passage.ask.linkReady')}</Text>
          <Text style={txt.sm} selectable>{props.message}</Text>
        </View>
      ) : null}
      <Disclosure testID="ask-link-options" icon="settings" title={t('passage.ask.linkOptions')} summary={linkSummary(model, picks)}
        open={open} onToggle={() => setOpen((o) => !o)}>
        <View style={{ padding: space.md, gap: space.md }}>
          <Field label={t('passage.ask.forWhom')} value={picks.forWhom} onChangeText={(forWhom) => onPick({ forWhom })} help={t('passage.ask.forWhomHelp')} autoCapitalize="words" />
          {model.linkMayCount ? (
            <ChipWrap>
              <Chip label={t('passage.ask.linkCounts')} on={picks.counts} help={t('passage.ask.linkCountsHelp')} onPress={() => onPick({ counts: true })} />
              <Chip label={t('passage.ask.linkFeedback')} on={!picks.counts} help={t('passage.ask.linkFeedbackHelp')} onPress={() => onPick({ counts: false })} />
            </ChipWrap>
          ) : null}
          <Text style={txt.label}>{t('passage.ask.stayOpen')}</Text>
          <ChipWrap>
            {/* help-each: each chip closes the link after a different number of days */}
            {LINK_DAYS.map((days) => (
              <Chip key={days} label={t('passage.ask.linkDays', { count: days })} on={picks.days === days} help={t('passage.ask.stayOpenHelp')} onPress={() => onPick({ days })} />
            ))}
          </ChipWrap>
        </View>
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  ready: { backgroundColor: TINT.green, borderRadius: radius.lg, padding: space.md, gap: 6, borderWidth: 1, borderColor: withAlpha(C.green, 0.2) }
});
