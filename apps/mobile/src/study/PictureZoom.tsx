// A study picture on the whole screen (Caleb, 2026-12-16): tap a picture in a
// study guide or a verse note and it opens here. Two fingers pinch it nearer or
// farther, one finger drags it once it is bigger than the screen, and two taps
// zoom in on that spot or back out. Built on as the recording's
// pinch is (useLiveParts.ts), so it needs no new native module.
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, Platform, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { HelpHost } from '../helpMode/helpBadge';
import { useHelpHost } from '../helpMode/useHelpMode';
import { HelpToggle, IconBtn } from '../ui/kit';
import { ModalCover } from '../ui/ModalCover';
import { touches } from '../ui/touches';
import { sheetBack } from '../ui/keyboardBack';
import { C, space } from '../ui/theme';
import { usePanResponder } from '../ui/usePanResponder';
import {
  DOUBLE_TAP_MS, DOUBLE_TAP_SLOP, ZOOM_NONE, doubleTapped, dragged, fitted, pinched,
  type Point, type Size, type Zoom
} from './pictureZoomModel';

/** On the web two fingers would zoom the whole page, the browser's own pinch: here they zoom only the picture. */
const NO_PAGE_PINCH = Platform.OS === 'web' ? ({ touchAction: 'none' } as object) : null;

/** A finger that moves less than this is a tap. */
const TAP_SLOP = 8;

export function PictureZoom(props: { uri: string; title: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const host = useHelpHost(true);
  const [frame, setFrame] = useState<Size>({ w: 0, h: 0 });
  const [picture, setPicture] = useState<Size | null>(null);
  // The picture's own size, for how far it may be dragged; the phone's copy may say it only when it loads.
  useEffect(() => {
    let on = true;
    Image.getSize(props.uri, (w, h) => { if (on) setPicture({ w, h }); }, () => undefined);
    return () => { on = false; };
  }, [props.uri]);
  const now = useRef({ frame, fit: frame });
  useInsertionEffect(() => { now.current = { frame, fit: fitted(frame, picture) }; });

  const [scale] = useState(() => new Animated.Value(1));
  const [x] = useState(() => new Animated.Value(0));
  const [y] = useState(() => new Animated.Value(0));
  const zoom = useRef<Zoom>(ZOOM_NONE);
  const show = useCallback((z: Zoom) => { zoom.current = z; scale.setValue(z.scale); x.setValue(z.x); y.setValue(z.y); }, [scale, x, y]);

  const gestures = usePanResponder(() => {
    const pinch = { at: null as null | { zoom: Zoom; mid: Point; spread: number } };
    const drag = { at: null as null | { zoom: Zoom; x0: number; y0: number; moved: number; fingers: number } };
    const lastTap = { ms: 0, x: 0, y: 0 };
    // A point from the frame's centre; the frame fills the screen, so the page is the frame.
    const fromCentre = (px: number, py: number): Point => ({ x: px - now.current.frame.w / 2, y: py - now.current.frame.h / 2 });
    const two = (e: GestureResponderEvent) => {
      const [a, b] = e.nativeEvent.touches;
      if (!a || !b) return null;
      return { mid: fromCentre((a.pageX + b.pageX) / 2, (a.pageY + b.pageY) / 2), spread: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) };
    };
    const startDrag = (e: GestureResponderEvent, fingers: number) => {
      drag.at = { zoom: zoom.current, x0: e.nativeEvent.pageX, y0: e.nativeEvent.pageY, moved: 0, fingers };
    };
    return {
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const p = two(e);
        if (p) { pinch.at = { zoom: zoom.current, ...p }; drag.at = null; return; }
        pinch.at = null;
        startDrag(e, 1);
      },
      onPanResponderMove: (e) => {
        const { frame: f, fit } = now.current;
        const p = two(e);
        if (p) {
          if (!pinch.at) { pinch.at = { zoom: zoom.current, ...p }; if (drag.at) drag.at.fingers = 2; return; }
          show(pinched(pinch.at, p.mid, p.spread, f, fit));
          return;
        }
        // One finger left after a pinch: it drags on from where the pinch left the picture.
        if (pinch.at) { pinch.at = null; startDrag(e, 2); return; }
        const d = drag.at;
        if (!d) return;
        const dx = e.nativeEvent.pageX - d.x0;
        const dy = e.nativeEvent.pageY - d.y0;
        d.moved = Math.max(d.moved, Math.hypot(dx, dy));
        show(dragged(d.zoom, dx, dy, f, fit));
      },
      onPanResponderRelease: (e) => {
        const d = drag.at;
        pinch.at = null;
        drag.at = null;
        if (!d || d.fingers > 1 || d.moved >= TAP_SLOP) return;
        const ms = Date.now();
        const { pageX, pageY } = e.nativeEvent;
        if (ms - lastTap.ms < DOUBLE_TAP_MS && Math.hypot(pageX - lastTap.x, pageY - lastTap.y) < DOUBLE_TAP_SLOP) {
          lastTap.ms = 0;
          const { frame: f, fit } = now.current;
          const to = doubleTapped(zoom.current, fromCentre(pageX, pageY), f, fit);
          zoom.current = to;
          Animated.parallel([
            Animated.timing(scale, { toValue: to.scale, duration: 180, useNativeDriver: false }),
            Animated.timing(x, { toValue: to.x, duration: 180, useNativeDriver: false }),
            Animated.timing(y, { toValue: to.y, duration: 180, useNativeDriver: false })
          ]).start();
          return;
        }
        lastTap.ms = ms; lastTap.x = pageX; lastTap.y = pageY;
      },
      onPanResponderTerminate: () => { pinch.at = null; drag.at = null; },
      onPanResponderTerminationRequest: () => false
    };
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setFrame({ w, h });
    show(ZOOM_NONE);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={sheetBack(props.onClose)}>
      <HelpHost id={host}>
        <View testID="picture-zoom" style={[styles.frame, NO_PAGE_PINCH]} onLayout={onLayout} {...gestures.panHandlers}>
          <Animated.Image testID="picture-zoom-picture" source={{ uri: props.uri }} accessibilityLabel={props.title} resizeMode="contain"
            onLoad={(e) => { const s = e.nativeEvent.source; if (s?.width && s.height) setPicture({ w: s.width, h: s.height }); }}
            style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }, { scale }] }]} />
        </View>
        <View style={[styles.head, touches.boxNone, { paddingTop: insets.top + space.sm }]}>
          <Text style={styles.title} numberOfLines={2}>{props.title}</Text>
          <HelpToggle testID="picture-zoom-help" />
          <IconBtn testID="picture-zoom-close" name="close" label={t('common.close')} help={t('study.media.zoomCloseHelp')}
            onPress={props.onClose} bg={C.card} color={C.dark} />
        </View>
      </HelpHost>
      <ModalCover />
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  head: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, paddingBottom: space.sm, backgroundColor: 'rgba(0,0,0,0.45)' },
  title: { flex: 1, color: '#fff', fontWeight: '700' }
});
