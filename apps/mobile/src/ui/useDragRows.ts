// The finger on a row's grip (Caleb, 2026-10-16), in the parts card and a
// language's checks: the row follows it, the rows it passes move out of the
// way, and the list scrolls while it is held near the top or bottom of the
// pane. Dropping says where the row landed among the rows; dragModel.ts
// holds the rules.
import { createContext, useContext, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, PanResponder, type PanResponderInstance, Platform, type ViewInstance } from 'react-native';
import { dropPlan, edgeSpeed, type DropPlan, type RowBox } from './dragModel';

/** The scrolling pane a list sits in, so a drag can scroll it: by how much it moved, and its top and bottom on screen. */
export interface DragScroll {
  by: (dy: number) => number;
  edges: () => { top: number; bottom: number } | null;
  /** The pane stops scrolling under the finger while a row is dragged. */
  hold: (on: boolean) => void;
  /** Scroll so a row (its top and bottom on screen) is in view: what an Undo or Redo changed. */
  reveal: (top: number, bottom: number) => void;
}

export const DragScrollContext = createContext<DragScroll | null>(null);

interface DragRows {
  /** The row being dragged and how far it has moved, or null. */
  dragging: string | null;
  /** How far a row is drawn from where it was laid out. */
  offset: (key: string) => number;
  /** Each row's layout, for where a drag lands. */
  onLayout: (key: string) => (e: LayoutChangeEvent) => void;
  /** The grip's touch handlers for a row. */
  grip: (key: string) => PanResponderInstance['panHandlers'];
  /** Each row's view, so the list can scroll to it. */
  ref: (key: string) => (v: ViewInstance | null) => void;
  /** The grip last tapped without a drag, and when: it shows how to move its row (LAN-132). */
  tapped: { key: string; at: number } | null;
}

/** A touch on a grip that moved less than this, for less than TAP_MS, was a tap, not a drag. */
const TAP_MOVE = 6;
const TAP_MS = 500;

/**
 * Rows that can be dragged by a grip. `keys` are every row's, in order (rows
 * without a grip move out of the way too); `onDrop(from, to)` gets the
 * dragged row's place among them and where it landed; `enabled` false stops
 * new drags (while recording or saving).
 */
export function useDragRows(keys: readonly string[], enabled: boolean, onDrop: (from: number, to: number) => void,
  /** A row to bring into view, and when it was asked (each ask scrolls once). */
  show?: { key: string; at: number } | null): DragRows {
  const scroll = useContext(DragScrollContext);
  const boxes = useRef(new Map<string, RowBox>());
  // The row being dragged, how far, and where it would land, worked out as it moves from where the rows are then.
  const [drag, setDrag] = useState<{ key: string; dy: number; plan: DropPlan | null } | null>(null);
  const moveTo = (key: string, dy: number) => setDrag({ key, dy, plan: dropPlan(laidOut(), key, dy) });
  // The gesture's own movement and what the pane scrolled under it since it began.
  const live = useRef({ key: '', moved: 0, scrolled: 0, fingerY: 0, at: 0 });
  const [tapped, setTapped] = useState<{ key: string; at: number } | null>(null);
  const latest = useRef({ enabled, onDrop, scroll, keys });
  useInsertionEffect(() => { latest.current = { enabled, onDrop, scroll, keys }; });
  /** The laid-out rows still on the card (a deleted part's row is gone). */
  const laidOut = () => latest.current.keys.flatMap((k) => { const b = boxes.current.get(k); return b ? [b] : []; });
  const frame = useRef<number | null>(null);
  const views = useRef(new Map<string, ViewInstance>());
  /**
   * On the web a row's onLayout says only that its size changed (react-native-web watches with a ResizeObserver): a
   * row that changed place without changing size, because the rows came in a new order or one above it grew, kept the
   * place it had before, and a drop worked out from it moved another row (SETUP-073, LAN-341). So a drag there starts
   * by reading where each row is now, as onLayout measures it. A phone's onLayout follows every move.
   */
  const remeasure = () => {
    for (const [key, view] of views.current) view.measure((_x, y, _w, h) => { boxes.current.set(key, { key, y, h }); });
  };
  const showKey = show?.key;
  const showAt = show?.at;
  useEffect(() => {
    if (!showKey) return;
    // A frame later, so a card just opened (back from the red view) is laid out first.
    const id = requestAnimationFrame(() => views.current.get(showKey)?.measureInWindow((_x, y, _w, h) => latest.current.scroll?.reveal(y, y + h)));
    return () => cancelAnimationFrame(id);
  }, [showKey, showAt]);

  const plan = drag?.plan ?? null;

  const stopScrolling = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  // While the finger is near an edge, scroll a little every frame and carry the row with it.
  const edgeLoop = () => {
    const s = latest.current.scroll;
    const edges = s?.edges();
    const speed = s && edges ? edgeSpeed(live.current.fingerY, edges.top, edges.bottom) : 0;
    if (!s || speed === 0) { frame.current = null; return; }
    const moved = s.by(speed);
    if (moved !== 0) {
      live.current.scrolled += moved;
      moveTo(live.current.key, live.current.moved + live.current.scrolled);
    }
    frame.current = requestAnimationFrame(edgeLoop);
  };
  useEffect(() => stopScrolling, []);

  const finish = (drop: boolean) => {
    stopScrolling();
    const key = live.current.key;
    const dy = live.current.moved + live.current.scrolled;
    const tap = drop && !!key && Math.abs(live.current.moved) < TAP_MOVE && live.current.scrolled === 0 && Date.now() - live.current.at < TAP_MS;
    live.current = { key: '', moved: 0, scrolled: 0, fingerY: 0, at: 0 };
    if (tap) setTapped({ key, at: Date.now() });
    latest.current.scroll?.hold(false);
    setDrag(null);
    if (!drop || !key) return;
    const p = dropPlan(laidOut(), key, dy);
    if (p && p.to !== p.from) latest.current.onDrop(p.from, p.to);
  };

  const responders = useRef(new Map<string, PanResponderInstance>());
  const grip = (key: string) => {
    let r = responders.current.get(key);
    if (!r) {
      r = PanResponder.create({
        onStartShouldSetPanResponder: () => latest.current.enabled,
        onMoveShouldSetPanResponder: () => latest.current.enabled,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (_e, g) => {
          if (Platform.OS === 'web') remeasure();
          live.current = { key, moved: 0, scrolled: 0, fingerY: g.y0, at: Date.now() };
          latest.current.scroll?.hold(true);
          moveTo(key, 0);
        },
        onPanResponderMove: (_e, g) => {
          live.current.moved = g.dy;
          live.current.fingerY = g.moveY;
          moveTo(key, g.dy + live.current.scrolled);
          if (frame.current === null) frame.current = requestAnimationFrame(edgeLoop);
        },
        onPanResponderRelease: () => finish(true),
        onPanResponderTerminate: () => finish(false)
      });
      responders.current.set(key, r);
    }
    return r.panHandlers;
  };

  return {
    dragging: drag?.key ?? null,
    offset: (key) => (drag && key === drag.key ? drag.dy : plan?.shift.get(key) ?? 0),
    onLayout: (key) => (e) => {
      const { y, height } = e.nativeEvent.layout;
      boxes.current.set(key, { key, y, h: height });
    },
    grip,
    tapped,
    ref: (key) => (v) => { if (v) views.current.set(key, v); else views.current.delete(key); }
  };
}
