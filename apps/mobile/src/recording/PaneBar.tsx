// A pane of the split workspace at one line.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui/text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Ico, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';

/** A pane at one line (an end of the divider): what it holds, and Open, which brings the split back to half. */
export function PaneBar(props: { icon: IconName; text: ReactNode; label: string; help: string; onPress: () => void; oneLine?: boolean }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} style={({ pressed }) => [styles.bar, pressed && { opacity: 0.7 }]}>
      <Ico name={props.icon} size={18} color={C.primary} />
      <Text style={[txt.sm, { flex: 1, fontWeight: '700' }]} {...(props.oneLine ? { numberOfLines: 2 } : {})}>{props.text}</Text>
      <Text style={[txt.xsStrong, { color: C.primary }]}>{t('backTranslation.open')}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, minHeight: 48 }
});
