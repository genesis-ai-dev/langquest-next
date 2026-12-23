// The recording screen's split (LAN-23): the source above, your recording
// below, a divider between them that is dragged to give either more room.
// It settles on a snap (one line, 35/50/65%, or the recorder as one line;
// demo ADR-036) and is remembered for the session. Its touch target is 48pt
// tall, overlapping both panes, with a visible grip; a screen reader adjusts
// it one snap at a time. A pane at an end snap shows a one-line version of
// itself, so neither is ever hidden (splitModel.ts).
import { useInsertionEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type KeyDownEvent, type StyleProp, type ViewStyle } from 'react-native';
import { HelpBadge, HelpQuiet } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { C, radius, target } from '../ui/theme';
import { usePanResponder } from '../ui/usePanResponder';
import {
  DEFAULT_SPLIT, DIVIDER, fractionAfterDrag, MIN_BOTTOM, nearestSnap, paneHeights, rememberedSplit, rememberSplit, splitValueText, stepSnap
} from './splitModel';

/**
 * A pane is one line at an end snap; `open` brings the split back to half,
 * and `room` gives this pane all but the other's one line. `height` is the
 * pane's own, so it can show more as it gets room.
 */
type PaneContent = ReactNode | ((p: { compact: boolean; open: () => void; room: () => void; height: number }) => ReactNode);

/** The divider's press while help is on: it explains itself; it is moved by dragging. */
const DRAG_ONLY = () => undefined;

export function SplitPane(props: {
  top: PaneContent;
  bottom: PaneContent;
  /** Which screen's split to remember ("workspace", "back_translation"). */
  memoryKey: string;
  minBottom?: number;
  topStyle?: StyleProp<ViewStyle>;
  bottomStyle?: StyleProp<ViewStyle>;
  /** Told where the split settles (and where it starts), for a screen whose footer depends on it. */
  onFraction?: (fraction: number) => void;
}) {
  const [available, setAvailable] = useState(0);
  const [fraction, setFraction] = useState(() => rememberedSplit(props.memoryKey));
  const [dragging, setDragging] = useState(false);
  const minBottom = props.minBottom ?? MIN_BOTTOM;
  const heights = paneHeights(available, fraction, minBottom);
  const latest = useRef({ available, heights, key: props.memoryKey, onFraction: props.onFraction });
  useInsertionEffect(() => { latest.current = { available, heights, key: props.memoryKey, onFraction: props.onFraction }; });
  const start = useRef(0);

  const settle = (to: number) => {
    const snap = nearestSnap(to);
    setFraction(snap);
    rememberSplit(latest.current.key, snap);
    latest.current.onFraction?.(snap);
  };
  // Where the panes actually are (minimums applied), so a drag starts from what is on screen.
  const shown = () => {
    const { available: room, heights: h } = latest.current;
    return room > 0 ? h.top / room : fraction;
  };
  const pan = usePanResponder(() => ({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      // A mouse press on the web would start selecting the page's text, and a press on text already selected starts
      // the browser's own drag of it, which ends this drag back where it began (REC-040, LAN-117). Keep the press
      // from the browser, and give the divider the focus the press would have given it, for its arrow keys.
      if (Platform.OS === 'web' && (e.nativeEvent as { type?: string }).type === 'mousedown') {
        e.preventDefault();
        (e.currentTarget as unknown as { focus?: (o: { preventScroll: boolean }) => void } | null)?.focus?.({ preventScroll: true });
      }
      start.current = shown();
      setDragging(true);
    },
    onPanResponderMove: (_, g) => setFraction(fractionAfterDrag(start.current, g.dy, latest.current.available)),
    onPanResponderRelease: (_, g) => { setDragging(false); settle(fractionAfterDrag(start.current, g.dy, latest.current.available)); },
    onPanResponderTerminate: () => { setDragging(false); settle(start.current); }
  }));

  // The web has no screen-reader swipe for everyone: the arrow keys move the divider a stop, Home and End to its ends.
  const keys = Platform.OS === 'web' ? {
    onKeyDown: (e: KeyDownEvent) => {
      const to = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, 1 | -1>)[e.nativeEvent.key];
      if (to !== undefined) { e.preventDefault(); settle(stepSnap(shown(), to)); }
      else if (e.nativeEvent.key === 'Home') { e.preventDefault(); settle(0); }
      else if (e.nativeEvent.key === 'End') { e.preventDefault(); settle(1); }
    }
  } : {};
  // While help is on, a tap on the divider explains it and a drag moves nothing.
  const help = useHelpSpot(t('recording.split.divider'), t('recording.split.dividerHelp'), DRAG_ONLY);
  const measured = available > 0;
  const open = () => settle(DEFAULT_SPLIT);
  const render = (c: PaneContent, compact: boolean, height: number, room: () => void) => (typeof c === 'function' ? c({ compact, open, room, height }) : c);
  return (
    <View style={styles.split} onLayout={(e) => setAvailable(Math.max(0, e.nativeEvent.layout.height - DIVIDER))}>
      {/* eslint-disable-next-line react-hooks/refs -- the pane is only given `room`, and calls it on a tap */}
      <View style={[styles.pane, measured ? { height: heights.top } : { flex: fraction }, props.topStyle]}>{render(props.top, fraction <= 0, heights.top, () => settle(1))}</View>
      <View style={styles.divider} {...(help.id ? {} : pan.panHandlers)}
        accessible accessibilityRole="adjustable"
        accessibilityLabel={t('recording.split.divider')}
        accessibilityHint={t('recording.split.dividerHint')}
        // The text as an aria prop too: react-native-web reads only that one.
        accessibilityValue={{ text: splitValueText(heights) }} aria-valuetext={splitValueText(heights)}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => settle(stepSnap(shown(), e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} focusable {...keys}>
        <View style={styles.band}>
          <View style={[styles.grip, dragging && { backgroundColor: C.primary, width: 56 }]} />
        </View>
        {help.id ? (
          <Pressable onPress={help.onPress} accessibilityRole="button" accessibilityLabel={t('recording.split.divider')} style={StyleSheet.absoluteFill}>
            {/* Secondary while help is on: dim and unnumbered, and a tap still explains (LAN-135). */}
            <HelpQuiet><HelpBadge spot={help} /></HelpQuiet>
          </Pressable>
        ) : null}
      </View>
      {/* eslint-disable-next-line react-hooks/refs -- the pane is only given `room`, and calls it on a tap */}
      <View style={[styles.pane, measured ? { height: heights.bottom } : { flex: 1 - fraction }, props.bottomStyle]}>{render(props.bottom, fraction >= 1, heights.bottom, () => settle(0))}</View>
    </View>
  );
}

const SLOP = (target.min - DIVIDER) / 2;

const styles = StyleSheet.create({
  split: { flex: 1 },
  pane: { overflow: 'hidden' },
  // 48pt tall, overlapping each pane by 12pt, drawn above both so the whole target answers.
  divider: { height: target.min, marginVertical: -SLOP, zIndex: 2, elevation: 2, justifyContent: 'center' },
  // On the screen's ground, a grip and nothing else (demo Grip).
  band: { height: DIVIDER, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 48, height: 5, borderRadius: radius.full, backgroundColor: C.faint }
});
