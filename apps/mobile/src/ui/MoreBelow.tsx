import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { ChevronDown } from './icons';
import { lift } from './shadow';
import { C, space, target, withAlpha } from './theme';
import { touches } from './touches';
import { useReduceMotion } from './useReduceMotion';

const SIZE = 32;

/**
 * A small down arrow at the foot of a scrolling page that is longer than the
 * screen (Caleb, 2026-12-02; `moreBelowModel.ts` says when). A tap on it
 * scrolls the page most of a screen down (`useMoreBelow`'s `scrollDown`); the
 * tap never reaches what the arrow sits over (Caleb, 2026-12-02, on an
 * Android tablet). Its touch area is a 48-point square around the smaller circle drawn.
 * It fades out once the person scrolls down, and while hidden it takes no
 * touches and screen readers skip it; with reduce motion on, it comes and goes
 * at once. Put it after the scroll view, in the view that holds the scroll view.
 */
export function MoreBelow(props: { show: boolean; onPress: () => void }) {
  const still = useReduceMotion();
  const [fade] = useState(() => new Animated.Value(0));
  const label = t('common.moreBelow');
  const spot = useHelpSpot(label, t('common.moreBelowHelp'), props.show ? props.onPress : undefined);
  useEffect(() => {
    const to = props.show ? 1 : 0;
    if (still) { fade.setValue(to); return; }
    const run = Animated.timing(fade, { toValue: to, duration: 200, useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [props.show, still, fade]);
  return (
    <Animated.View style={[props.show ? touches.boxNone : touches.none, styles.place, { opacity: fade }]}
      accessibilityElementsHidden={!props.show} importantForAccessibility={props.show ? 'auto' : 'no-hide-descendants'} aria-hidden={!props.show}>
      <Pressable testID="more-below" onPress={spot.onPress} disabled={!props.show} accessibilityRole="button" accessibilityLabel={label} style={styles.touch}>
        {({ pressed }) => (
          <View style={[styles.arrow, pressed && styles.pressed]}>
            <ChevronDown size={18} color={C.muted} strokeWidth={2.4} />
            <HelpBadge spot={spot} />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The touch area is the 48-point square (A11Y-009); the circle drawn in its middle is smaller.
  place: { position: 'absolute', bottom: space.md - (target.min - SIZE) / 2, alignSelf: 'center' },
  touch: { width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' },
  arrow: {
    width: SIZE, height: SIZE, borderRadius: SIZE / 2,
    alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(C.card, 0.92),
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, ...lift({ opacity: 0.08, radius: 6, y: 2 })
  },
  pressed: { backgroundColor: C.light }
});
