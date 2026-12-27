// The toast: what changed, and nothing to do about it. Part of the kit (kit.tsx).
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './text';
import { t } from '../i18n';
import { lift } from './shadow';
import { C, measure, radius, space, target } from './theme';
import { useLayout } from './useLayout';
import { useReduceMotion } from './useReduceMotion';
import { txt } from './textStyles';
import { toastLook, type ToastSpec } from './toastModel';
import { touches } from './touches';
import { Ico } from './kitIcons';
import { IconBtn } from './kitButtons';

/** The toast last announced, by id. */
let announcedToast = 0;

/**
 * What changed (CORE-5), and nothing to do about it: a toast never offers
 * Undo, which would run out with it (Caleb, 2026-10-16; decision 134). The
 * way back stays where the thing is: its own Undo and Redo, its history row,
 * or the same control. The message is announced as it appears. A bar along
 * its foot shrinks until it goes, and a big X (or tapping the message)
 * closes it sooner. The host places it above the screen's buttons, never
 * over them.
 */
export function ToastView(props: { toast: ToastSpec | null; onDismiss: () => void } & ({ bottom: number } | { top: number })) {
  const toast = props.toast;
  const wide = useLayout().kind !== 'phone';
  const [left] = useState(() => new Animated.Value(1));
  // With reduce motion on, no bar runs down (A11Y-8): the toast still goes by itself, and the screen stays still.
  const still = useReduceMotion();
  // A problem stays until closed, with no bar, and never wears the check (toastModel.ts).
  const look = toastLook(toast ?? {});
  const bar = !!toast?.ms && look.goesBy && !still;
  useEffect(() => {
    // Once per toast, though it moves between the screen and a sheet (toastLayer.ts).
    if (!toast || toast.id === announcedToast) return;
    announcedToast = toast.id;
    AccessibilityInfo.announceForAccessibility(toast.message);
  }, [toast?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- announced once per toast: its words do not change for its id
  useEffect(() => {
    if (!bar) return;
    left.setValue(1);
    const run = Animated.timing(left, { toValue: 0, duration: toast.ms, easing: Easing.linear, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [toast?.id, toast?.ms, bar, left]);
  if (!toast) return null;
  return (
    <View style={[touches.boxNone, styles.toastWrap, 'top' in props ? { top: props.top } : { bottom: props.bottom }]}>
      <View style={[styles.toast, wide && { maxWidth: measure.toast }]}>
        {/* help-ignore: a toast goes by itself in a few seconds; help explains what stays on the screen */}
        <Pressable testID="toast" onPress={props.onDismiss} accessibilityRole="button" accessibilityLabel={t('shell.toast.dismissLabel', { message: toast.message })}
          accessibilityLiveRegion={look.live} style={styles.toastMessage}>
          <Ico name={look.icon} size={20} color={C[look.color]} />
          <Text style={[txt.sm, { color: C.white, flex: 1, fontWeight: '600' }]}>{toast.message}</Text>
        </Pressable>
        {/* help-ignore: the toast's close, gone in a few seconds with the toast. Named apart from a sheet's ✕, as it now shows on the sheet too. */}
        <IconBtn name="close" label={t('shell.toast.close')} onPress={props.onDismiss} bg="transparent" color={C.white} size={target.min} />
        {bar ? (
          <View style={[styles.toastTrack, touches.none]}>
            <Animated.View style={[styles.toastLeft, { width: left.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toastWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: C.dark, borderRadius: radius.lg, paddingLeft: space.lg, paddingRight: space.xs, paddingTop: space.xs, paddingBottom: space.xs + 4, minHeight: 56, width: '100%', overflow: 'hidden', ...lift({ opacity: 0.25 }) },
  toastTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(255,255,255,0.15)' },
  toastLeft: { height: 4, backgroundColor: C.light },
  toastMessage: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingVertical: space.xs }
});
