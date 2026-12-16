// Lines the content template screens share (screens/content.tsx and the parts in templates/).
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { Banner, HelpInfo, Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';

/**
 * Book › Chapter › Passage: folders, then what's recorded (TPL-2). `explain`:
 * it says what its marks mean in help mode (not inside a card that explains itself).
 */
export function LevelsLine(props: { levels: string[]; explain?: boolean }) {
  const label = t('content.levelsLabel', { levels: props.levels.join(t('content.list.separator')) });
  const line = (
    <View style={styles.levels} accessibilityLabel={label}>
      {props.levels.map((l, i) => (
        <View key={`${l}-${i}`} style={styles.level}>
          {i > 0 ? <Ico name="right" size={14} color={C.muted} /> : null}
          <Ico name={i === props.levels.length - 1 ? 'media' : 'folder'} size={16} color={C.primary} />
          <Text style={[txt.sm, { color: C.primary, fontWeight: '700' }]}>{l}</Text>
        </View>
      ))}
    </View>
  );
  return props.explain ? <HelpInfo label={label} detail={t('content.levelsHelp')}>{line}</HelpInfo> : line;
}

/** A document still on its way: a light line, never a spinner over the screen. */
export function LoadingLine() {
  return <Text style={txt.smMuted}>{t('common.loading')}</Text>;
}

/** Offline, the list of shared templates is the one this phone saved. */
export function SharedOffline(props: { error: string; empty: boolean }) {
  if (!props.error) return null;
  return (
    <Banner icon="cloud" tone="amber" title={t('content.sharedOffline.title')}
      body={props.empty ? t('content.sharedOffline.connect') : t('content.sharedOffline.saved')} />
  );
}

const styles = StyleSheet.create({
  levels: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  level: { flexDirection: 'row', alignItems: 'center', gap: space.xs }
});
