// The heading of a group of rows that opens and closes them: an arrow, the
// group's name and a count in a white pill, on the group's colour. A
// language's rows inside a kind of reference material (reference/KindFold.tsx)
// and a cluster's languages on the organization's home (clusters/parts.tsx)
// are headed by it, so the two read the same.
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { a11yState } from './a11yModel';
import { Ico } from './kitIcons';
import { Text } from './text';
import { txt } from './textStyles';
import { C, radius, space, target, TINT, type as T } from './theme';

export function FoldHeading(props: {
  title: string;
  /** What the pill shows ("0 of 18"). */
  count: string;
  /** The count as a screen reader says it, where the pill alone says too little ("18 languages"). */
  countSaid?: string;
  open: boolean;
  onToggle: () => void;
  /** What help mode says it does. */
  help: string;
  /** The colour of its arrow and count; grey unless given. */
  color?: string;
  /** The count at the row's end, under the counts of the headings above it, not beside the name. */
  countAtEnd?: boolean;
  testID: string;
}) {
  const color = props.color ?? TINT.grayText;
  const spot = useHelpSpot(props.title, props.help, props.onToggle);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" {...a11yState({ expanded: props.open }, 'button')}
      // The web reads only aria-*: whether its rows show.
      aria-expanded={props.open}
      accessibilityLabel={t('shell.a11y.labelDetail', { label: props.title, detail: props.countSaid ?? props.count })}
      accessibilityHint={props.open ? t('shell.kit.hidesDetails') : t('shell.kit.showsDetails')}
      style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
      <Ico name={props.open ? 'down' : 'right'} size={22} color={color} />
      <Text style={[styles.title, props.countAtEnd && styles.titleWide]}>{props.title}</Text>
      <View style={styles.count}><Text style={[txt.xsStrong, { color }]}>{props.count}</Text></View>
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toggle: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.primary, paddingVertical: space.sm, paddingStart: space.lg, paddingEnd: space.sm },
  title: { flexShrink: 1, fontSize: T.base, fontWeight: '700', color: C.dark },
  titleWide: { flexGrow: 1 },
  count: { minWidth: 28, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full, backgroundColor: C.card, alignItems: 'center' },
  pressed: { opacity: 0.7 }
});
