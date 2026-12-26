import { useContext, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpInfo, useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { LinkBtn, SmallBtn } from '../ui/kit';
import { ScrollHoldContext } from '../ui/scrollHoldContext';
import { useSwipeBackOff } from '../ui/useHardwareBack';
import { Text } from '../ui/text';
import { C, radius, space } from '../ui/theme';
import { useFreshStart } from '../ui/useFreshStart';
import { addDot, dotAt, dotsAtDrag, MIN_DOTS, PICTURES } from '../session/lockModel';
import { a11yState } from '../ui/a11yModel';
import { touches } from '../ui/touches';
import { usePanResponder } from '../ui/usePanResponder';

/**
 * Nine dots to draw a pattern on, as on the Android lock screen (decisions.md
 * 168): no reading, no numbers, the same in every language. Dragging through
 * the dots and lifting the finger finishes it. Tapping the dots one at a time
 * works too, then Done finishes it; that is also how a screen reader enters
 * one. `resetKey` clears it when it changes. In help mode a tap explains it.
 */
export function PatternPad(props: { onDone: (dots: number[]) => void; disabled?: boolean; error?: boolean; resetKey?: number;
  /** A new pattern begins: a finger lands, or the first dot is tapped. A message about the last one can go. */ onStart?: () => void }) {
  const [size, setSize] = useState(0);
  const [dots, setDots] = useState<number[]>([]);
  const [finger, setFinger] = useState<{ x: number; y: number } | null>(null);
  const [tapping, setTapping] = useState(false);
  const label = t('shell.pattern.label', { n: formatNumber(MIN_DOTS) });
  const spot = useHelpInfo(label, t('shell.pattern.help', { n: formatNumber(MIN_DOTS) }));
  const helping = !!spot.id;
  // On iOS the screen's scroll view would take an up-and-down stroke for itself, so it waits while a finger is down.
  const hold = useContext(ScrollHoldContext);
  const latest = useRef({ dots, size, tapping, moved: false, from: null as number | null, onDone: props.onDone, onStart: props.onStart, off: !!props.disabled || helping,
    hold });
  useInsertionEffect(() => { latest.current = { ...latest.current, dots, size, tapping, onDone: props.onDone, onStart: props.onStart, off: !!props.disabled || helping, hold }; });
  useFreshStart(props.resetKey ?? 0, () => { setDots([]); setTapping(false); });
  // iOS takes a sideways drag anywhere on the screen as "go back" (fullScreenGestureEnabled in App.tsx).
  useSwipeBackOff(true);
  useEffect(() => () => hold?.(false), [hold]);

  const reach = (x: number, y: number) => {
    const dot = dotAt(x, y, latest.current.size);
    if (dot === null) return;
    setDots((now) => {
      const next = addDot(now, dot);
      latest.current.dots = next;
      return next;
    });
  };
  const pan = usePanResponder(() => ({
    onStartShouldSetPanResponder: () => !latest.current.off,
    onStartShouldSetPanResponderCapture: () => !latest.current.off,
    onMoveShouldSetPanResponder: () => !latest.current.off,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      latest.current.hold?.(true);
      if (latest.current.dots.length === 0) latest.current.onStart?.();
      latest.current.moved = false;
      latest.current.from = dotAt(e.nativeEvent.locationX, e.nativeEvent.locationY, latest.current.size);
      reach(e.nativeEvent.locationX, e.nativeEvent.locationY);
    },
    onPanResponderMove: (e, g) => {
      if (!latest.current.moved && Math.abs(g.dx) + Math.abs(g.dy) > 12) {
        latest.current.moved = true;
        // A drag starts the pattern afresh: dots tapped before it are let go.
        if (latest.current.tapping) {
          const fresh = dotsAtDrag(latest.current.dots, true, latest.current.from);
          latest.current.dots = fresh;
          latest.current.tapping = false;
          setDots(fresh);
          setTapping(false);
        }
      }
      setFinger({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
      reach(e.nativeEvent.locationX, e.nativeEvent.locationY);
    },
    onPanResponderRelease: () => {
      latest.current.hold?.(false);
      setFinger(null);
      // A drag finishes the pattern; a tap adds one dot and waits for Done.
      if (latest.current.moved) {
        setTapping(false);
        if (latest.current.dots.length > 0) latest.current.onDone(latest.current.dots);
      } else {
        setTapping(true);
      }
    },
    onPanResponderTerminate: () => {
      latest.current.hold?.(false);
      setFinger(null);
    }
  }));

  // A dot tapped one at a time: by finger (the pad), or by a screen reader. iOS
  // sends VoiceOver's double tap to onAccessibilityTap; Android sends TalkBack's
  // as a click, to onPress, which the dots need even though no finger reaches them.
  const tapDot = (d: number) => {
    if (latest.current.off) return;
    if (latest.current.dots.length === 0) latest.current.onStart?.();
    const next = addDot(latest.current.dots, d);
    latest.current.dots = next;
    setTapping(true);
    setDots(next);
    AccessibilityInfo.announceForAccessibility(t('shell.pattern.dotsSoFar', { count: next.length }));
  };

  const cell = size / 3;
  const at = (d: number) => ({ x: ((d % 3) + 0.5) * cell, y: (Math.floor(d / 3) + 0.5) * cell });
  const lineColor = props.error ? C.red : C.primary;
  const last = dots[dots.length - 1];
  return (
    <View style={styles.wrap}>
      <View style={styles.pad} onLayout={(e: LayoutChangeEvent) => setSize(e.nativeEvent.layout.width)} {...pan.panHandlers}
        accessibilityLabel={label} testID="pattern-pad">
        {size > 0 ? (
          <View style={touches.none}>
            <Svg width={size} height={size}>
              {dots.slice(1).map((d, i) => {
                const [a, b] = [at(dots[i]!), at(d)];
                return <Line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={lineColor} strokeWidth={6} strokeLinecap="round" />;
              })}
              {finger && last !== undefined ? (
                <Line x1={at(last).x} y1={at(last).y} x2={finger.x} y2={finger.y} stroke={lineColor} strokeWidth={6} strokeLinecap="round" opacity={0.5} />
              ) : null}
              {Array.from({ length: 9 }, (_, d) => {
                const p = at(d);
                const on = dots.includes(d);
                return <Circle key={d} cx={p.x} cy={p.y} r={on ? 16 : 10} fill={on ? lineColor : C.faint} />;
              })}
            </Svg>
          </View>
        ) : null}
        {/* Each dot can also be reached by a screen reader, in reading order. */}
        {size > 0 ? Array.from({ length: 9 }, (_, d) => {
          const p = at(d);
          return (
            // help-ignore: reached by a screen reader only (no finger gets past pointerEvents); help mode explains the pad as a whole
            <Pressable key={`a${d}`} accessible accessibilityRole="button" accessibilityLabel={t('shell.pattern.dot', { n: formatNumber(d + 1) })}
              {...a11yState({ selected: dots.includes(d) }, 'button')}
              onAccessibilityTap={() => tapDot(d)} onPress={() => tapDot(d)}
              style={[touches.none, styles.hit, { left: p.x - cell / 2, top: p.y - cell / 2, width: cell, height: cell }]} />
          );
        }) : null}
        {helping ? (
          <Pressable onPress={spot.onPress} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={label}>
            <HelpBadge spot={spot} />
          </Pressable>
        ) : null}
      </View>
      {tapping && dots.length > 0 ? (
        <View style={styles.row}>
          <LinkBtn label={t('shell.pattern.again')} help={t('shell.pattern.againHelp')} onPress={() => { setDots([]); setTapping(false); }} />
          <SmallBtn label={t('common.done')} tone="primary" help={t('shell.pattern.doneHelp')} disabled={props.disabled || dots.length < MIN_DOTS}
            onPress={() => { setTapping(false); props.onDone(dots); }} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The pictures people choose to find themselves on Sign In (PICTURES in
 * lockModel.ts): tiles four to a row. Pictures someone else on the phone has
 * are left out when choosing; on Sign In only the pictures of people
 * signed out here are shown. `help` is what tapping one does.
 */
export function PictureGrid(props: { pictures: readonly number[]; selected?: number | null; onPick: (picture: number) => void; disabled?: boolean; help: string }) {
  return (
    <View style={styles.grid}>
      {props.pictures.map((p) => (
        <HelpRow key={p} of="lock.picture">
          <PictureTile picture={p} on={props.selected === p} onPick={props.onPick} disabled={props.disabled} help={props.help} />
        </HelpRow>
      ))}
    </View>
  );
}

function PictureTile(props: { picture: number; on: boolean; onPick: (picture: number) => void; disabled?: boolean; help: string }) {
  const label = t('shell.pattern.picture', { n: formatNumber(props.picture + 1) });
  const spot = useHelpSpot(label, props.help, () => props.onPick(props.picture));
  return (
    <Pressable onPress={spot.onPress} disabled={props.disabled && !spot.id} testID={`lock-picture-${props.picture}`}
      accessibilityRole="button" accessibilityLabel={label} {...a11yState({ selected: props.on }, 'button')}
      style={({ pressed }) => [styles.tile, props.on && styles.tileOn, pressed && { opacity: 0.7 }]}>
      <Text style={styles.picture}>{PICTURES[props.picture]}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A chosen picture, large, over the pad: whose pattern is being drawn. */
export function ChosenPicture(props: { picture: number }) {
  return <Text style={styles.chosen} accessibilityElementsHidden importantForAccessibility="no">{PICTURES[props.picture]}</Text>;
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', alignItems: 'center', gap: space.sm },
  pad: { width: '100%', maxWidth: 300, aspectRatio: 1 },
  hit: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', maxWidth: 300, width: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, maxWidth: 304, alignSelf: 'center' },
  tile: { width: 70, height: 70, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: C.light, borderWidth: 3, borderColor: 'transparent' },
  tileOn: { borderColor: C.primary, backgroundColor: C.white },
  picture: { fontSize: 36, lineHeight: 44 },
  chosen: { fontSize: 44, lineHeight: 54, textAlign: 'center' }
});
