// What a row that takes a hold draws (useHold.ts; docs/decisions/2026-12-03-a-note-says-what-it-is-on.md):
// the fill that grows while the finger is down, the first-time hint (a finger that holds the row, again
// and again, and a short line), the small line that says a hold adds a note, and the count of notes on a row.
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { HelpInfo, Ico } from './kit';
import { Text } from './text';
import { txt } from './textStyles';
import { touches } from './touches';
import { formatNumber } from '../i18n/format';
import { C, radius, space, target, TINT } from './theme';

/** Grows from the left as `at` goes from 0 to 1; behind the row's content, so it goes first in the row. */
export function HoldFill(props: { at: Animated.Value }) {
  const width = props.at.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return <Animated.View style={[touches.none, styles.fill, { width }]} />;
}

/** The first-time finger on a row: it comes down as the hint's fill starts, and lifts when it ends. */
export function HoldFinger(props: { at: Animated.Value }) {
  const scale = props.at.interpolate({ inputRange: [0, 0.08, 0.92, 1], outputRange: [1, 0.86, 0.86, 1] });
  const ring = props.at.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 0.8, 0, 0] });
  const grow = props.at.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.8] });
  return (
    <View style={[touches.none, styles.fingerAt]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.ring, { opacity: ring, transform: [{ scale: grow }] }]} />
      <Animated.View style={[styles.finger, { transform: [{ scale }] }]}>
        <Ico name="hold" size={28} color={C.dark} />
      </Animated.View>
    </View>
  );
}

/** The first-time line just above the list whose first row the finger holds, pointing down at it; a tap puts it away. */
export function HoldTip(props: { label: string; help: string; onClose: () => void }) {
  const spot = useHelpSpot(props.label, props.help, props.onClose);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} style={({ pressed }) => [styles.tip, pressed && styles.pressed]} testID="hold-tip">
      <View style={styles.tipArrow} />
      <Ico name="hold" size={20} color={C.white} />
      <Text style={[txt.body, { color: C.white, fontWeight: '800', flexShrink: 1 }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** The small line that stays: a hold on anything adds a note. */
export function HoldLine(props: { label: string; help: string }) {
  return (
    <HelpInfo label={props.label} detail={props.help} style={styles.line}>
      <Ico name="hold" size={18} color={C.muted} />
      <Text style={[txt.smMuted, { flexShrink: 1 }]}>{props.label}</Text>
    </HelpInfo>
  );
}

/** How many notes in the review are on this row, as an amber note with the number; nothing for none. */
export function NoteCount(props: { count: number; label: string }) {
  if (props.count <= 0) return null;
  return (
    <View style={styles.count} accessibilityRole="text" accessibilityLabel={props.label}>
      <Ico name="note" size={14} color={TINT.amberText} />
      <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{formatNumber(props.count)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#DDD0FA' },
  fingerAt: { position: 'absolute', top: 0, bottom: 0, left: '45%', width: target.row, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 56, height: 56, borderRadius: 28, borderWidth: 3, borderColor: C.primary },
  finger: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center',
    shadowColor: C.dark, shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  tip: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, paddingHorizontal: space.lg, borderRadius: radius.full,
    backgroundColor: C.dark, marginBottom: space.xs },
  tipArrow: { position: 'absolute', bottom: -7, left: '50%', marginLeft: -8, width: 0, height: 0, borderLeftWidth: 8, borderRightWidth: 8, borderTopWidth: 8,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: C.dark },
  pressed: { opacity: 0.8 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, paddingHorizontal: space.md },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 24, paddingHorizontal: space.sm, borderRadius: 12, backgroundColor: TINT.amber,
    borderWidth: 1, borderColor: '#F5D08A' }
});
