// Marks: badges, bars, empty states, a kind's state, notes and banners. Part of the kit (kit.tsx).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { Text } from './text';
import type { KindState } from '@langquest-next/core';
import { isRtl, t } from '../i18n';
import { C, radius, space, TINT } from './theme';
import { kindIcon } from './kindIcon';
import { txt } from './textStyles';
import { a11yState } from './a11yModel';
import { Ico, type IconName } from './kitIcons';

export function Badge(props: { label: string; tone?: 'default' | 'green' | 'amber' | 'red' | 'brand' }) {
  const [bg, fg] = {
    default: [TINT.gray, TINT.grayText], green: [TINT.green, TINT.greenText], amber: [TINT.amber, TINT.amberText],
    red: [TINT.red, TINT.redText], brand: [C.light, C.primary]
  }[props.tone ?? 'default'];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[txt.xsStrong, { color: fg, textAlign: 'center' }]}>{props.label}</Text>
    </View>
  );
}

/** A bar filled to `value` percent. With `label`, a screen reader hears it as a progress bar with its value. */
export function ProgressBar(props: { value: number; color?: string; height?: number; label?: string }) {
  const h = props.height ?? 6;
  const v = Math.max(0, Math.min(100, props.value));
  const a11y = props.label ? { accessible: true, accessibilityRole: 'progressbar' as const, accessibilityLabel: props.label, accessibilityValue: { min: 0, max: 100, now: Math.round(v) } } : {};
  return (
    <View {...a11y} style={{ height: h, borderRadius: h, backgroundColor: C.border, overflow: 'hidden' }}>
      <View style={{ height: h, borderRadius: h, width: `${v}%`, backgroundColor: props.color ?? C.primary }} />
    </View>
  );
}

/**
 * A bar that keeps moving while something runs whose length is not known, so
 * a long wait never looks frozen. On a phone it moves on the native side, so
 * it keeps going while JavaScript is busy.
 */
export function MovingBar(props: { color?: string; height?: number }) {
  const h = props.height ?? 6;
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [x]);
  const run = width * 0.4;
  const ends = isRtl() ? [width, -run] : [-run, width];
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="progressbar" {...a11yState({ busy: true }, 'progressbar')}
      style={{ height: h, borderRadius: h, backgroundColor: C.border, overflow: 'hidden' }}>
      {width ? (
        <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: run, height: h, borderRadius: h, backgroundColor: props.color ?? C.muted,
          transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: ends }) }] }} />
      ) : null}
    </View>
  );
}

/** "Step 3 of 6": a segmented bar. */
export function Segments(props: { total: number; done: (i: number) => boolean; current?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {Array.from({ length: props.total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: props.done(i) ? C.green : i === props.current ? C.primary : C.border }} />
      ))}
    </View>
  );
}

/** A screen's empty or waiting state; `busy` turns the icon into a spinner, so work under way does not read as an answer. */
export function EmptyState(props: { icon?: IconName; title: string; sub?: string; busy?: boolean; children?: ReactNode }) {
  return (
    <View style={styles.empty} {...(props.busy ? { accessibilityLiveRegion: 'polite' as const } : {})}>
      <View style={[styles.iconTile, { width: 64, height: 64, borderRadius: 20 }]}>
        {props.busy ? <ActivityIndicator color={C.primary} accessibilityLabel={props.title} /> : <Ico name={props.icon ?? 'sparkle'} size={30} color={C.primary} />}
      </View>
      <Text style={[txt.h3, { textAlign: 'center' }]}>{props.title}</Text>
      {props.sub ? <Text style={[txt.smMuted, { textAlign: 'center' }]}>{props.sub}</Text> : null}
      {props.children}
    </View>
  );
}

function stateStyle(state: KindState): { icon?: IconName; fg: string; bg: string; ring?: string } {
  switch (state) {
    case 'approved': return { icon: 'check', fg: C.white, bg: C.green };
    case 'addressed': return { icon: 'check', fg: TINT.greenText, bg: TINT.green, ring: C.green };
    case 'suggestions': return { icon: 'chat', fg: C.white, bg: C.amber };
    case 'asked': return { icon: 'clock', fg: C.primary, bg: C.light, ring: C.primary };
    case 'skipped': return { icon: 'skip', fg: TINT.grayText, bg: TINT.gray };
    case 'locked': return { icon: 'lock', fg: C.faint, bg: TINT.gray };
    case 'todo': return { fg: C.muted, bg: C.card, ring: C.border };
  }
}

/** One kind's state as a small round mark: colour and icon, never colour alone. */
export function StateMark(props: { state: KindState; size?: number }) {
  const s = stateStyle(props.state);
  const size = props.size ?? 18;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: s.bg, alignItems: 'center', justifyContent: 'center',
      borderWidth: s.ring ? 1.5 : 0, borderColor: s.ring }}>
      {s.icon ? <Ico name={s.icon} size={Math.round(size * 0.6)} color={s.fg} strokeWidth={3} /> : null}
    </View>
  );
}

/** A row of marks, one per kind, grouped by step; a checkpoint step is outlined. */
export function StepMarks(props: { steps: { kinds: { kindId: string; state: KindState }[]; checkpoint?: boolean }[]; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
      {props.steps.map((st, i) => (
        <View key={i} style={[{ flexDirection: 'row', gap: 3 }, st.checkpoint ? { padding: 2, borderRadius: 99, borderWidth: 1, borderColor: C.border } : null]}>
          {st.kinds.map((k) => <StateMark key={k.kindId} state={k.state} size={props.size ?? 16} />)}
        </View>
      ))}
    </View>
  );
}

export function KindIcon(props: { kindId: string; size?: number }) {
  const size = props.size ?? 44;
  return (
    <View style={[styles.iconTile, { width: size, height: size }]}>
      <Ico name={kindIcon(props.kindId)} size={Math.round(size * 0.5)} color={C.primary} />
    </View>
  );
}

/** A note shown where it is relevant; notes on older versions stay, marked (design principles 9). */
/** A note; `action` sits at the end of its by-line (report or block someone else's: reportSheet.tsx). */
export function NoteCard(props: { anchor: string; text?: string; by: string; when: string; olderVersion?: string; audio?: ReactNode; icon?: IconName; action?: ReactNode }) {
  return (
    <View style={styles.note}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Ico name={props.icon ?? 'note'} size={14} color={TINT.amberText} />
        <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{props.anchor}</Text>
        {props.olderVersion ? <View style={styles.noteTag}><Text style={[txt.xsStrong, { color: TINT.amberText }]}>{t('shell.kit.onOlderVersion', { version: props.olderVersion })}</Text></View> : null}
      </View>
      {props.text ? <Text style={[txt.sm, { marginTop: 6 }]}>{props.text}</Text> : null}
      {props.audio ? <View style={{ marginTop: 6 }}>{props.audio}</View> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: space.sm }}>
        <Text style={[txt.xs, { flex: 1 }]}>{props.by} · {props.when}</Text>
        {props.action}
      </View>
    </View>
  );
}

/** A banner of context above a task ("Revising after Peer Review feedback"). */
export function Banner(props: { icon: IconName; title: string; body?: string; tone?: 'brand' | 'amber' | 'green';
  /** What to do about it, under the words: a button. */ action?: ReactNode }) {
  const [bg, fg] = props.tone === 'amber' ? [TINT.amber, TINT.amberText] : props.tone === 'green' ? [TINT.green, TINT.greenText] : [C.light, C.primary];
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Ico name={props.icon} size={20} color={fg} />
      <View style={{ flex: 1 }}>
        <Text style={[txt.sm, { fontWeight: '700', color: fg }]}>{props.title}</Text>
        {props.body ? <Text style={[txt.sm, { marginTop: 2 }]}>{props.body}</Text> : null}
        {props.action ? <View style={{ marginTop: space.sm, alignSelf: 'flex-start' }}>{props.action}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  iconTile: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  badge: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'center', flexShrink: 1, maxWidth: '100%' },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxl, paddingHorizontal: space.xl },
  note: { backgroundColor: TINT.note, borderWidth: 1, borderColor: TINT.noteBorder, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md },
  noteTag: { backgroundColor: TINT.noteBorder, borderRadius: radius.full, paddingHorizontal: 6, paddingVertical: 1 },
  banner: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.lg, borderRadius: radius.lg }
});
