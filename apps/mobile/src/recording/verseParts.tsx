// The recorded parts as one list, each with a space on its left for its
// verse (decisions.md 82; Caleb's tap-to-number lab). Tap the space: the
// part takes the next verse after the label above, or the verse above when
// no next verse fits. Tap a number: the part takes the same verse as the
// part above (a verse said in pieces), and again to make it the next verse.
// Hold it to choose a verse or a range. Slide a finger down the spaces to
// number several parts at once. A part is deleted by sliding its row either
// way to its bin (swipeRow.tsx), and a deleted part's place can hold the lit
// next part, with the verses it will take where the part's were. Each row
// reads as a voice message (Caleb, 2026-10-16): verse, play, its bars and
// length, and the grip at the right end. Parts are not
// grouped by verse (Caleb, 2026-10-10): one list, as before. The numbering
// is core's (verses.ts); this file only draws it and passes on what was tapped.
import { useContext, useEffect, useInsertionEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../ui/text';
import {
  derivePartVerses, markForSpan, settlePartMarks, tapPart, withPartMark,
  type PartLabel, type PartMark
} from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { useHelpOn, useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpQuiet, HelpRow } from '../helpMode/helpBadge';
import { isRtl, t } from '../i18n';
import { HelpInfo, Ico, IconBtn, PlayGlyph, PrimaryBtn, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, TINT, type as T, withAlpha } from '../ui/theme';
import { mmss, partLabel } from './model';
import { styles as ps } from './blockStyles';
import type { Part } from './recorder';
import { ChosenMic, EDGE, GapSlot, InsertMark, PartGrip } from './slots';
import { SwipeRow, type SwipeSide } from './swipeRow';
import { PartBars } from './partBars';
import { useOnceHint } from './useOnceHint';
import { useHoldHint } from './useHoldHint';
import { useReduceMotion } from '../ui/useReduceMotion';
import { useBars } from '../audio/useBars';
import { PartNotesMark } from '../passage/PartNotes';
import { CleanUpMark } from './NoiseMark';
import { useClip } from '../audio/useClip';
import { usePlayingPart } from '../audio/usePlayingPart';
import { PlayingFill } from './playingFill';
import { inVerseGutter, partIs, spanName, spanShort, VERSE_GUTTER } from './verseModel';
import { binUnderMarks, helpBinRow, opensAbove, rowKeys, type RecordTarget, type SlotRow } from './workspaceModel';
import { partIndexAfter } from '../ui/dragModel';
import { DragScrollContext, useDragRows } from '../ui/useDragRows';
import { lift } from '../ui/shadow';
import { a11yState } from '../ui/a11yModel';
import { touches } from '../ui/touches';
import { usePanResponder } from '../ui/usePanResponder';

/** A range's size, so "49–50" or "100–105" sits whole inside the space beside its part. */
const rangeFit = (text: string) => ({ fontSize: text.length <= 5 ? T.sm : T.xs, letterSpacing: -0.3 });
const HOLD_MS = 420;

export function VerseParts(props: {
  ctx: Ctx;
  parts: Part[];
  /** The passage's verses in order ("chapter:verse"). */
  verses: string[];
  marks: PartMark[];
  /** Busy or recording: nothing changes the parts, and they do not play. */
  disabled: boolean;
  /** Part of the draft is not on this device (LAN-317): nothing changes the parts, though they still play. */
  locked: boolean;
  /** New marks for every part, what to say, and the parts that changed. */
  onMarks: (marks: PartMark[], message: string) => void;
  onDelete: (hash: string, label: string) => void;
  /** The rows (parts, and gaps a part can be recorded into) and where the next part goes (LAN-83). */
  rows: SlotRow[];
  target: RecordTarget;
  onChoose: (to: RecordTarget) => void;
  /** Move the part at `from` so it sits at `to` in the list. */
  onMove: (from: number, to: number) => void;
  /** The parts just recorded, shaded until the next recording. */
  fresh: ReadonlySet<string>;
  /** A part to bring into view (what an Undo or Redo changed), and when it was asked. */
  show?: { hash: string; at: number } | null;
}) {
  const { parts, verses } = props;
  // Here `disabled` is what changes the parts; each part's player is given the screen's own.
  const disabled = props.disabled || props.locked;
  const count = verses.length;
  // A slide paints here first and is saved once, when the finger lifts.
  const [painted, setPainted] = useState<PartMark[] | null>(null);
  const marks = painted ?? props.marks;
  const { labels } = useMemo(() => derivePartVerses(marks, count), [marks, count]);
  const { rows, target } = props;
  // A part's name is its row's number: a gap before it keeps the parts after it numbered as they will be.
  const nameOf = (i: number) => partLabel((rows.find((r) => r.kind === 'part' && r.index === i)?.n ?? i + 1) - 1);
  const [sheet, setSheet] = useState<{ i: number; anchor: number | null } | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [shake, setShake] = useState(-1);

  const changedHashes = (before: readonly (PartLabel | null)[], after: readonly (PartLabel | null)[]) =>
    parts.filter((_, j) => { const a = before[j], b = after[j]; return (a?.s ?? -1) !== (b?.s ?? -1) || (a?.e ?? -1) !== (b?.e ?? -1); }).map((p) => p.hash);
  const save = (next: PartMark[], message: string) => {
    const after = derivePartVerses(next, count).labels;
    setFlash(new Set(changedHashes(labels, after)));
    props.onMarks(next, message);
  };
  useEffect(() => {
    if (flash.size === 0) return;
    const t = setTimeout(() => setFlash(new Set()), 900);
    return () => clearTimeout(t);
  }, [flash]);

  // ---- the slide down the spaces ----
  // A press that starts on the spaces' column arms a slide; moving 10 points
  // up or down starts it, numbering each empty part the finger passes. On a
  // phone the responder system carries it; on the web, pointer events do,
  // since a Pressable keeps mouse presses from the responder system there.
  // A phone's pane would scroll under the finger and carry the rows off where
  // they were measured, so it stays still while a finger on the spaces is down.
  const box = useRef<ViewInstance>(null);
  const boxSpan = useRef({ left: 0, width: 0 });
  const rects = useRef<Map<number, { y: number; h: number }>>(new Map());
  const refs = useRef<Map<number, ViewInstance>>(new Map());
  const slide = useRef<{ armed: boolean; startY: number; last: number; marks: PartMark[] | null; base: PartMark[]; endedAt: number }>(
    { armed: false, startY: 0, last: -1, marks: null, base: [], endedAt: 0 });
  // While help is on, a slide numbers nothing: the spaces explain themselves instead.
  const helpOn = useHelpOn();
  const pane = useContext(DragScrollContext);
  const latest = useRef({ marks, count, disabled, helpOn, pane, save: (_m: PartMark[], _t: string) => {} });
  useInsertionEffect(() => { latest.current = { marks, count, disabled, helpOn, pane, save }; });
  useEffect(() => () => pane?.hold(false), [pane]);
  const measure = () => {
    box.current?.measureInWindow((x, _y, w) => { boxSpan.current = { left: x, width: w }; });
    for (const [i, view] of refs.current) view.measureInWindow((_x, y, _w, h) => rects.current.set(i, { y, h }));
  };
  const rowAt = (y: number) => { for (const [i, r] of rects.current) if (y >= r.y && y < r.y + r.h) return i; return -1; };
  const paintTo = (j: number) => {
    const sl = slide.current;
    if (!sl.marks || j <= sl.last) return;
    let m = sl.marks;
    for (let k = sl.last + 1; k <= j; k++) {
      if (m[k]) continue;
      const r = tapPart(m, k, latest.current.count);
      if (r.ok) m = r.marks;
    }
    sl.marks = m;
    sl.last = j;
    setPainted(m);
  };
  const arm = (x: number, y: number) => {
    measure();
    slide.current = { ...slide.current, armed: !latest.current.disabled && !latest.current.helpOn && inVerseGutter(x, boxSpan.current.left, boxSpan.current.width, isRtl()), startY: y, last: -1, marks: null };
  };
  const begin = () => {
    const sl = slide.current;
    if (!sl.armed || sl.marks) return;
    const from = rowAt(sl.startY);
    if (from < 0) { slide.current = { ...sl, armed: false }; return; }
    slide.current = { ...sl, last: from - 1, marks: latest.current.marks, base: latest.current.marks };
    paintTo(from);
  };
  const hit = (y: number) => { const i = rowAt(y); if (i >= 0) paintTo(i); };
  const end = () => {
    const { marks: m, base } = slide.current;
    slide.current = { armed: false, startY: 0, last: -1, marks: null, base: [], endedAt: m ? Date.now() : slide.current.endedAt };
    if (!m) return;
    setPainted(null);
    // Compared with the marks before the slide: the painted ones are on screen by now.
    const before = derivePartVerses(base, latest.current.count).labels;
    const after = derivePartVerses(m, latest.current.count).labels;
    const n = after.filter((l, j) => l && !before[j]).length;
    if (n > 0) latest.current.save(m, t('recording.verses.numbered', { count: n }));
  };
  const responder = usePanResponder(() => ({
    // The touch's own place: the gesture's x0 and y0 are still 0 here.
    onStartShouldSetPanResponderCapture: (e) => {
      arm(e.nativeEvent.pageX, e.nativeEvent.pageY);
      if (slide.current.armed) latest.current.pane?.hold(true);
      return false;
    },
    onMoveShouldSetPanResponderCapture: (_e, g) => slide.current.armed && Math.abs(g.dy) > 10 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => begin(),
    onPanResponderMove: (_e, g) => hit(g.moveY),
    onPanResponderRelease: () => end(),
    onPanResponderTerminate: () => { slide.current = { ...slide.current, armed: false, marks: null }; setPainted(null); }
  }));
  // The web: DOM listeners in the capture phase, so a Pressable cannot keep the press from them.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const down = (e: PointerEvent) => arm(e.clientX, e.clientY);
    const move = (e: PointerEvent) => {
      const sl = slide.current;
      if (!sl.armed || !e.buttons) return;
      if (!sl.marks && Math.abs(e.clientY - sl.startY) < 10) return;
      e.preventDefault();
      begin();
      hit(e.clientY);
    };
    const up = () => end();
    el.addEventListener('pointerdown', down, { capture: true });
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, { capture: true });
    window.addEventListener('pointercancel', up, { capture: true });
    return () => {
      el.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointermove', move, { capture: true });
      window.removeEventListener('pointerup', up, { capture: true });
      window.removeEventListener('pointercancel', up, { capture: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- arm, begin and hit read only refs (latest, slide), so the first draw's copies stay right

  // The first tap is followed by a picture of the hold, which opens a part's verses (LAN-133).
  const holdHint = useHoldHint();
  const tap = (i: number) => {
    // The press that ended a slide is not a tap too.
    if (disabled || Date.now() - slide.current.endedAt < 400) return;
    const r = tapPart(marks, i, count);
    if (!r.ok) { setShake(i); setTimeout(() => setShake(-1), 400); return; }
    const l = r.labels[i]!;
    save(r.marks, partIs(partLabel(i), verses, l.s, l.e, r.how === 'join' || r.how === 'joinFallback'));
    holdHint.tapped(i);
  };

  const ghost = (i: number): { text: string; join: boolean } | null => {
    const r = tapPart(marks, i, count);
    if (!r.ok) return null;
    const l = r.labels[i]!;
    return { text: `${r.how === 'joinFallback' ? '+' : ''}${spanShort(verses, l.s, l.e)}`, join: r.how === 'joinFallback' };
  };

  // Dragging a part by its grip: every row moves out of its way, gaps too.
  const keys = rowKeys(rows, parts.map((p) => p.hash));
  const drag = useDragRows(keys, !disabled, (from, to) => {
    const r = rows[from];
    if (r?.kind !== 'part') return;
    const at = partIndexAfter(rows.map((x) => x.kind === 'part'), from, to);
    if (at !== r.index) props.onMove(r.index, at);
  }, props.show ? { key: `part:${props.show.hash}`, at: props.show.at } : null);
  // One row open on its bin at a time; recording or a drag closes it.
  const [open, setOpen] = useState<{ key: string; side: SwipeSide } | null>(null);
  const openSide = (key: string): SwipeSide => (!disabled && !drag.dragging && open?.key === key ? open.side : 0);
  const hint = useOnceHint('swipe', parts.length > 0 && !disabled);
  const firstPart = rows.findIndex((r) => r.kind === 'part');
  const binRow = helpBinRow(rows);
  const noMarks = (k: number) => k >= 0 && binUnderMarks(openSide(keys[k]!), helpOn && k === binRow, isRtl());

  return (
    <View ref={box} style={styles.list} onLayout={() => box.current?.measureInWindow((x, _y, w) => { boxSpan.current = { left: x, width: w }; })} {...(Platform.OS === 'web' ? {} : responder.panHandlers)}
      onTouchEnd={(e) => { if (e.nativeEvent.touches.length === 0) pane?.hold(false); }} onTouchCancel={() => pane?.hold(false)}>
      {rows.map((r, k) => {
        const key = keys[k]!;
        const moved = drag.offset(key);
        const lifted = drag.dragging === key;
        const mark = !disabled && !drag.dragging && opensAbove(rows, k) && !noMarks(k) && !noMarks(k - 1) && r.kind === 'part'
          ? <HelpRow key={`mark-${key}`} of="recording.insert"><InsertMark n={r.n} before={nameOf(r.index)} onPress={() => props.onChoose({ kind: 'gap', before: r.index })} /></HelpRow> : null;
        const row = r.kind === 'gap' ? (
          <GapSlot n={r.n} first={k === 0} disabled={disabled}
            {...(r.label ? { tile: <VerseTile verses={verses} label={r.label} same={r.label.kind === 'join'} /> } : {})}
            chosen={target.kind === 'gap' && target.before === r.before} onPress={() => props.onChoose({ kind: 'gap', before: r.before })} />
        ) : (() => {
          const i = r.index;
          const part = parts[i]!;
          return (
            <PartRow ctx={props.ctx} part={part} first={k === 0} last={k === rows.length - 1} name={nameOf(i)} label={labels[i] ?? null} verses={verses} ghost={labels[i] ? null : ghost(i)}
              onDelete={() => { setOpen(null); props.onDelete(part.hash, nameOf(i)); }}
              open={openSide(key)} onOpen={(side) => setOpen(side ? { key, side } : null)}
              hint={hint.show && k === firstPart} onHinted={hint.done} helpBin={k === binRow}
              chosen={target.kind === 'over' && target.index === i} onChoose={() => props.onChoose({ kind: 'over', index: i })}
              flash={flash.has(part.hash)} shake={shake === i} editing={sheet?.i === i} disabled={props.disabled} locked={props.locked} fresh={props.fresh.has(part.hash)} lifted={lifted}
              grip={<PartGrip part={nameOf(i)} handlers={drag.grip(key)} disabled={disabled} canUp={i > 0} canDown={i < parts.length - 1} at={i + 1} of={parts.length} nudge={drag.tapped?.key === key ? drag.tapped.at : undefined}
                onStep={(by) => props.onMove(i, i + by)} />}
              onGutter={(v) => { if (v) refs.current.set(i, v); else refs.current.delete(i); }}
              holdHint={holdHint.at === i} onHoldHinted={holdHint.done}
              onTap={() => tap(i)} onHold={() => { if (!disabled) setSheet({ i, anchor: null }); }} />
          );
        })();
        return [
          mark,
          <HelpRow key={key} of={r.kind === 'gap' ? 'recording.gap' : 'recording.part'}>
            <View ref={drag.ref(key)} onLayout={drag.onLayout(key)} style={[styles.inCard, moved !== 0 && { transform: [{ translateY: moved }] }, lifted && styles.lifted]}>{row}</View>
          </HelpRow>
        ];
      })}
      {sheet ? (
        <VerseSheet i={sheet.i} anchor={sheet.anchor} marks={marks} labels={labels} verses={verses} disabled={disabled}
          onClose={() => setSheet(null)}
          onPick={(s, e, anchor) => {
            const i = sheet.i;
            setSheet({ i, anchor });
            const st = settlePartMarks(withPartMark(marks, i, markForSpan(marks, i, s, e, count)), i, count);
            if (st) save(st.marks, partIs(partLabel(i), verses, s, e));
          }}
          onAuto={() => { const i = sheet.i; setSheet({ i, anchor: null }); const next = withPartMark(marks, i, { t: 'next' }); if (derivePartVerses(next, count).ok) save(next, t('recording.verses.follows', { part: partLabel(i) })); }}
          onNone={() => { const i = sheet.i; setSheet({ i, anchor: null }); save(withPartMark(marks, i, null), t('recording.verses.none', { part: partLabel(i) })); }}
          onDelete={() => { const i = sheet.i; setSheet(null); props.onDelete(parts[i]!.hash, nameOf(i)); }} />
      ) : null}
    </View>
  );
}

function PartRow(props: {
  ctx: Ctx; part: Part; first: boolean; last: boolean; name: string; label: PartLabel | null; verses: string[];
  ghost: { text: string; join: boolean } | null; flash: boolean; shake: boolean; editing: boolean; disabled: boolean; locked: boolean;
  onGutter: (v: ViewInstance | null) => void; onTap: () => void; onHold: () => void; onDelete: () => void;
  /** Chosen: what is said next replaces this part (LAN-83). */
  chosen: boolean; onChoose: () => void;
  /** Just recorded: shaded until the next recording. Lifted: being dragged. */
  fresh: boolean; lifted: boolean;
  grip: ReactNode;
  /** Slid open on its bin, and the first time's slide. */
  open: SwipeSide; onOpen: (side: SwipeSide) => void; hint: boolean; onHinted: () => void;
  /** While help is on, it stands open on its bin (workspaceModel helpBinRow). */
  helpBin: boolean;
  /** The first tap's follow-up: a fingertip holds its verse space (LAN-133). */
  holdHint: boolean; onHoldHinted: () => void;
}) {
  const { name, onGutter } = props;
  // Locked, it still plays; only what changes the part is off.
  const off = props.disabled || props.locked;
  const clip = useClip(props.ctx.language, [props.part.hash], { disabled: props.disabled });
  const heard = usePlayingPart(props.part.hash, clip);
  const bars = useBars(props.ctx.language, props.part.hash);
  const playLabel = heard.playing ? t('recording.recorder.pausePart', { part: name }) : t('recording.player.playTitle', { title: name });
  const play = useHelpSpot(playLabel, undefined, heard.toggle);
  const choose = useHelpSpot(t('recording.recorder.recordOver', { part: name }), t('recording.recorder.recordOverHelp'), props.onChoose);
  const l = props.label;
  const verses = l ? spanName(props.verses, l.s, l.e) : null;
  // Its line says what the tile shows (hollow: more of the verse above; the ring: chosen by hand), and the hold and the slide.
  const [held] = useState(() => new Animated.Value(0));
  const tap = useHelpSpot(l ? (l.kind === 'join' ? t('recording.verses.giveNext', { part: name }) : t('recording.verses.giveAbove', { part: name })) : t('recording.verses.giveVerse', { part: name }),
    t(!l ? 'recording.verses.spaceEmptyHelp' : l.kind === 'join' ? 'recording.verses.spaceSameHelp' : l.kind === 'set' ? 'recording.verses.spaceSetHelp' : 'recording.verses.spaceHelp'), props.onTap);
  return (
    <SwipeRow name={name} disabled={off} open={props.open} onOpen={props.onOpen} onDelete={props.onDelete} last={props.last}
      {...(props.hint ? { hint: true, onHinted: props.onHinted } : {})} helpBin={props.helpBin}>
    <View style={[styles.row, !props.first && styles.rowBorder, props.fresh && styles.fresh, (props.flash || props.chosen) && { backgroundColor: C.light }, props.editing && styles.editing,
      props.lifted && styles.liftedRow]}>
      {heard.now ? <PlayingFill at={heard.now.at} length={heard.now.length} playing={heard.now.playing} /> : null}
      <Pressable ref={onGutter} onPress={tap.onPress} onLongPress={tap.id ? undefined : props.onHold} delayLongPress={HOLD_MS}
        // A press held fills a ring round the space, so holding shows that it does something (LAN-133).
        onPressIn={() => { if (!tap.id && !off) Animated.timing(held, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: true }).start(); }}
        onPressOut={() => { held.stopAnimation(); held.setValue(0); }}
        disabled={off} accessibilityRole="button"
        accessibilityLabel={l ? t(l.kind === 'join' ? 'recording.verses.labelSame' : 'recording.verses.label', { part: name, verses }) : t('recording.verses.labelEmpty', { part: name })}
        accessibilityHint={l ? (l.kind === 'join' ? t('recording.verses.hintSame') : t('recording.verses.hintLabelled')) : t('recording.verses.hintEmpty')}
        accessibilityActions={[{ name: 'longpress', label: t('recording.verses.choose') }]}
        onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'longpress') props.onHold(); }}
        style={({ pressed }) => [styles.gutter, pressed && { transform: [{ scale: 0.94 }] }, props.shake && { transform: [{ translateX: 4 }] }]}>
        {l ? (
          // The same verse as the part above is drawn hollow and grey: one verse said in pieces.
          <View style={[styles.badge, l.kind === 'join' && styles.badgeSame]}>
            <Text style={[l.s === l.e ? styles.badgeText : [styles.badgeRange, rangeFit(spanShort(props.verses, l.s, l.e))], l.kind === 'join' && { color: C.dark }]} numberOfLines={1} maxFontSizeMultiplier={1.5}>{spanShort(props.verses, l.s, l.e)}</Text>
            {l.kind === 'set' ? <View style={styles.pin} /> : null}
          </View>
        ) : (
          <View style={styles.ghost}>
            <Text style={[styles.ghostText, props.ghost?.join && { fontSize: T.sm }]}>{props.ghost?.text ?? '·'}</Text>
          </View>
        )}
        <HoldRing progress={held} />
        {props.holdHint ? <HoldHint onDone={props.onHoldHinted} /> : null}
        <HelpBadge spot={tap} />
      </Pressable>
      <Pressable onPress={play.onPress} disabled={!clip.available || props.disabled} accessibilityRole="button" accessibilityLabel={playLabel}
        style={({ pressed }) => [styles.playTap, (!clip.available || props.disabled) && ps.off, pressed && ps.pressed]}>
        <View style={[styles.playDot, heard.playing && styles.playDotOn]}>
          <PlayGlyph playing={heard.playing} loading={heard.loading} size={16} color={heard.playing ? C.white : C.primary} strokeWidth={2.6} fill={heard.playing ? C.white : C.primary} />
        </View>
        <HelpBadge spot={play} />
      </Pressable>
      {/* Its bars and length choose it: what is said next replaces it. A screen reader opens its bin from here. */}
      {/* It and the marks and grip after it are secondary while help is on: dim and unnumbered, and a tap still explains (LAN-135). */}
      <HelpQuiet>
      <Pressable onPress={choose.onPress} disabled={off} accessibilityRole="button" {...a11yState({ selected: props.chosen }, 'button')}
        accessibilityLabel={t('recording.recorder.recordOver', { part: name })}
        accessibilityActions={off ? [] : [{ name: 'delete', label: t('recording.deleteItem', { item: name }) }]}
        onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'delete') props.onOpen(1); }}
        style={({ pressed }) => [styles.play, pressed && ps.pressed]}>
        <PartBars bars={bars} progress={heard.share} />
        <Text style={styles.length}>{mmss(props.part.durationMs)}</Text>
        {props.chosen ? <ChosenMic /> : null}
        <HelpBadge spot={choose} />
      </Pressable>
      {/* Tried in Clean up and kept as recorded (decision 179), or noisy (decision 181). */}
      <CleanUpMark ctx={props.ctx} hash={props.part.hash} disabled={off} part={name} kept={props.part.kept} cleanUp={props.part.cleanUp} />
      {/* What the checks said about this part (decisions.md 149). */}
      <PartNotesMark hash={props.part.hash} label={name} />
      {props.grip}
      </HelpQuiet>
      <View style={styles.edge} />
    </View>
    </SwipeRow>
  );
}

/** The ring a hold fills round a verse space: empty at the press, full as the part's verses open. */
function HoldRing(props: { progress: Animated.Value }) {
  return (
    <Animated.View style={[touches.none, styles.holdRing, {
      opacity: props.progress.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.5, 1] }),
      transform: [{ scale: props.progress.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }]
    }]} />
  );
}

/**
 * A fingertip holding the verse space while the hold's ring fills, twice,
 * then gone: holding opens the part's verses (LAN-133). With reduced motion
 * the fingertip and the full ring stand a moment instead. Pictures only, and
 * a screen reader does not find them: it hears "Hold to choose" and has the
 * Choose verses action.
 */
function HoldHint(props: { onDone: () => void }) {
  const still = useReduceMotion();
  const [fill] = useState(() => new Animated.Value(0));
  const done = useRef(props.onDone);
  useInsertionEffect(() => { done.current = props.onDone; });
  useEffect(() => {
    fill.setValue(still ? 1 : 0);
    const once = Animated.sequence([
      Animated.delay(300),
      Animated.timing(fill, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(400),
      Animated.timing(fill, { toValue: 0, duration: 0, useNativeDriver: true })
    ]);
    const run = still ? Animated.delay(2500) : Animated.loop(once, { iterations: 2 });
    run.start(({ finished }) => { if (finished) done.current(); });
    return () => run.stop();
  }, [still, fill]);
  return (
    <View testID="verse-hold-hint" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[touches.none, styles.holdHint]}>
      <HoldRing progress={fill} />
      <Animated.View style={[styles.tip, { transform: [{ scale: fill.interpolate({ inputRange: [0, 0.1, 1], outputRange: [1.15, 0.9, 0.9] }) }] }]} />
    </View>
  );
}

/**
 * A part's verses as the recorder draws them, without its taps: a soft grey
 * tile, hollow when it is more of the verse above. Pages that only show parts
 * use it, and show nothing for a part with no verse: verses are never asked for there.
 */
export function VerseTile(props: { verses: string[]; label: PartLabel; same: boolean }) {
  const l = props.label;
  // A number without its word: while help is on it says it is the verse (help mode's rule 3).
  return (
    <HelpInfo label={spanName(props.verses, l.s, l.e)} detail={props.same ? t('recording.verses.tileSameHelp') : t('recording.verses.tileHelp')}>
      <View style={[styles.badge, props.same && styles.badgeSame]}>
        <Text style={l.s === l.e ? styles.badgeText : [styles.badgeRange, rangeFit(spanShort(props.verses, l.s, l.e))]} numberOfLines={1} maxFontSizeMultiplier={1.5}>{spanShort(props.verses, l.s, l.e)}</Text>
      </View>
    </HelpInfo>
  );
}

/** Hold: the verse numbers, Auto, None and delete. Every tap applies at once. */
function VerseSheet(props: {
  i: number; anchor: number | null; marks: PartMark[]; labels: (PartLabel | null)[]; verses: string[]; disabled: boolean;
  onClose: () => void; onPick: (s: number, e: number, anchor: number) => void; onAuto: () => void; onNone: () => void; onDelete: () => void;
}) {
  const { i, anchor, marks, labels, verses } = props;
  const count = verses.length;
  const cur = labels[i];
  const above = i > 0 ? labels[i - 1] : null;
  const legal = (s: number, e: number) => !!settlePartMarks(withPartMark(marks, i, markForSpan(marks, i, s, e, count)), i, count);
  const mark = marks[i];
  const autoOk = derivePartVerses(withPartMark(marks, i, { t: 'next' }), count).ok;
  return (
    // Every tap is kept as it is made (Undo takes it back), so the way out is Done, not a ✕ that reads as Cancel (LAN-134).
    <Sheet visible title={partLabel(i)} onClose={props.onClose} noClose
      footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('recording.verses.doneHelp', { part: partLabel(i) })} onPress={props.onClose} />}>
      <View style={styles.grid}>
        {verses.map((_, v) => {
          const range = anchor !== null && v > anchor;
          const isSel = !!cur && v >= cur.s && v <= cur.e;
          const ok = isSel || (range ? legal(anchor, v) : legal(v, v));
          const link = !!above && above.s === v && above.e === v;
          const ends = isSel && (v === cur!.s || v === cur!.e);
          return (
            <HelpRow key={v} of="recording.verseCell">
              <VerseCell part={partLabel(i)} name={link ? t('recording.verses.verseSame', { verse: spanName(verses, v, v) }) : spanName(verses, v, v)}
                text={spanShort(verses, v, v)} selected={isSel} ends={ends} ok={ok} link={link} disabled={!ok || props.disabled}
                onPress={() => {
                  if (anchor !== null && v > anchor && legal(anchor, v)) props.onPick(anchor, v, anchor);
                  else if (!(cur && cur.s === v && cur.e === v)) props.onPick(v, v, v);
                }} />
            </HelpRow>
          );
        })}
      </View>
      <View style={styles.tools}>
        <Tool label={t('recording.verses.auto')} help={t('recording.verses.autoHelp')} on={mark?.t === 'next'} disabled={!autoOk || props.disabled} onPress={props.onAuto} />
        <Tool label={t('recording.verses.noVerse')} help={t('recording.verses.noneHelp')} on={!mark} disabled={props.disabled} onPress={props.onNone} />
        <View style={{ flex: 1 }} />
        <IconBtn name="trash" label={t('recording.verses.deletePart', { part: partLabel(i) })} help={t('recording.recorder.deletePartHelp')} bg={TINT.red} color={TINT.redText} disabled={props.disabled} onPress={props.onDelete} />
      </View>
    </Sheet>
  );
}

/** One verse in the hold sheet's grid: filled when the part has it, an arrow when it is the verse of the part above. */
function VerseCell(props: { part: string; name: string; text: string; selected: boolean; ends: boolean; ok: boolean; link: boolean; disabled: boolean; onPress: () => void }) {
  const spot = useHelpSpot(props.name, props.selected ? t('recording.verses.pickedHelp', { part: props.part }) : t('recording.verses.pickHelp', { part: props.part }), props.onPress);
  return (
    <Pressable disabled={props.disabled} accessibilityRole="button" {...a11yState({ selected: props.selected, disabled: !props.ok }, 'button')}
      accessibilityLabel={props.name} onPress={spot.onPress}
      style={({ pressed }) => [styles.verse, props.selected && (props.ends ? styles.verseOn : styles.verseIn), !props.ok && ps.off, pressed && ps.pressed]}>
      <Text style={[styles.verseText, props.selected && props.ends && { color: C.white }]}>{props.text}</Text>
      {props.link ? <Ico name="up" size={14} color={props.selected && props.ends ? C.white : C.muted} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function Tool(props: { label: string; help: string; on: boolean; disabled: boolean; onPress: () => void }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" {...a11yState({ selected: props.on, disabled: props.disabled }, 'button')}
      style={({ pressed }) => [styles.tool, props.on && styles.toolOn, props.disabled && ps.off, pressed && ps.pressed]}>
      <Text style={[txt.body, { fontWeight: '700', color: props.on ? C.primary : C.dark }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'stretch', minHeight: target.row },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  editing: { backgroundColor: C.light },
  // Just recorded (Caleb, 2026-10-16): the red view's colour, faintly, until the next recording.
  fresh: { backgroundColor: withAlpha(C.red, 0.06) },
  // Being dragged: above the rest, with a shadow, on white.
  lifted: { zIndex: 10 },
  liftedRow: { backgroundColor: C.card, borderRadius: radius.md, ...lift({ opacity: 0.18, radius: 12, y: 4, elevation: 6 }) },

  gutter: { width: VERSE_GUTTER, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderColor: C.border },
  holdRing: { position: 'absolute', width: 54, height: 54, borderRadius: radius.md + 7, borderWidth: 3, borderColor: C.primary },
  holdHint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  tip: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: C.primary, backgroundColor: withAlpha(C.primary, 0.3) },
  // A part's own verse: a soft grey tile with a dark number, so the labels stay quiet beside the parts.
  // Narrow enough for a range ("49–50") to sit inside the 64-point space beside its part.
  badge: { minWidth: 44, maxWidth: VERSE_GUTTER - 6, minHeight: 44, paddingHorizontal: 4, borderRadius: radius.md + 2, backgroundColor: TINT.gray, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 20, fontWeight: '700', color: C.dark },
  badgeRange: { fontSize: T.base, fontWeight: '700', color: C.dark },
  // More of the verse above: grey like an empty space, but solid and darker, so it reads as labelled.
  badgeSame: { backgroundColor: 'transparent', borderWidth: 2, borderColor: C.dark, opacity: 0.35 },
  pin: { position: 'absolute', top: -4, right: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: C.card, borderWidth: 2, borderColor: C.muted },
  // An empty space is barely there (Caleb, 2026-10-09): grey at a tenth, so it never competes with a verse.
  ghost: { width: 44, height: 44, borderRadius: radius.md + 2, borderWidth: 2, borderStyle: 'dashed', borderColor: C.dark, opacity: 0.1, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 18, fontWeight: '700', color: C.dark },
  play: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.xs, minHeight: target.row },
  playTap: { paddingLeft: space.sm, paddingRight: space.xs, alignItems: 'center', justifyContent: 'center' },
  length: { fontSize: T.sm, color: C.muted, fontVariant: ['tabular-nums'] },
  // Inside the card's right edge, where the + marks' targets reach: nothing to tap.
  edge: { width: EDGE },
  // The rows sit inside the card's border; the list itself reaches past its right edge for the + marks.
  list: { marginLeft: 1, marginBottom: 1 },
  inCard: { marginRight: EDGE + 1 },
  playDot: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  // The part playing, whichever player plays it.
  playDotOn: { backgroundColor: C.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  verse: { width: 56, height: 56, borderRadius: radius.md + 2, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  verseOn: { backgroundColor: C.primary, borderColor: C.primary },
  verseIn: { backgroundColor: C.light, borderColor: C.primary },
  verseText: { fontSize: 18, fontWeight: '800', color: C.dark },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.xs },
  tool: { minHeight: target.min, minWidth: 72, paddingHorizontal: space.lg, borderRadius: radius.full, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  toolOn: { borderColor: C.primary, backgroundColor: C.light }
});
