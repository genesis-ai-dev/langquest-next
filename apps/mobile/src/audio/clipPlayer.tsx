// The big player on Ryder's screens (demo simple/kit.tsx Player): a card with
// what is playing, a timeline to tap or drag, Back 10 seconds, a big play
// button, and Note when the screen can take a note at a moment. It draws
// useClip (useClip.ts): a passage's cards one after another as one
// recording, where in the whole recording it is, and a spinner in place of
// Pause until sound comes. It says which part plays and how far into it
// (nowPlaying.ts), for the parts' rows under it. Every card's player keeps
// the audio session active, as a listening player's must.
import { useInsertionEffect, useRef, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent, type KeyDownEvent, type LayoutChangeEvent } from 'react-native';
import { Text } from '../ui/text';
import type { ListenHooks } from '../recording/useListenLoop';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Ico, PlayGlyph } from '../ui/kit';
import { alwaysLtr } from '../ui/alwaysLtr';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT, type as T } from '../ui/theme';
import type { LanguageHandle } from '../sync/useLanguage';
import { a11yState } from '../ui/a11yModel';
import { useClearOfArrow } from '../ui/useClearOfArrow';
import { usePanResponder } from '../ui/usePanResponder';
import { clock, lengthClock, UNKNOWN_LENGTH } from './clipTime';
import { useClip } from './useClip';

/** The timeline's press while help is on: it explains itself; it is moved by tapping and dragging when help is off. */
const SEEK_ONLY = () => undefined;

export function ClipPlayer(props: {
  language: LanguageHandle;
  hashes: string[];
  title: string;
  sub?: string;
  /** Beside the title: a Bible picker, a menu. */
  right?: ReactNode;
  tone?: 'brand' | 'amber';
  big?: boolean;
  /** Offer Note: called with the moment (seconds into the whole recording). */
  onNote?: (atSeconds: number) => void;
  /** Called once each time it starts playing (the record of what was used). */
  onPlay?: () => void;
  /** The recorder's listen loop: the microphone pauses before this plays, and resumes when it stops. */
  listen?: ListenHooks;
  disabled?: boolean;
  /** No card around it (it sits inside another card). */
  bare?: boolean;
}) {
  const clip = useClip(props.language, props.hashes, {
    listen: props.listen, disabled: props.disabled, onPlay: props.onPlay, holdSession: true,
    where: 'clip player' // i18n-ignore: log label
  });
  const { playing, available, elapsed, total } = clip;
  const totalText = lengthClock(clip.lengths);
  // Where it is, said for a screen reader: with the whole length once it is known.
  const position = totalText ? t('recording.player.position', { at: clock(elapsed), total: totalText }) : clock(elapsed);

  const back10 = useHelpSpot(t('common.backTenSeconds'), t('recording.player.back10Help'), clip.back10);
  const note = useHelpSpot(t('recording.player.note'), t('recording.player.noteHelp'), props.onNote ? () => { clip.stop(); props.onNote?.(elapsed); } : undefined);
  // Enter and Space both activate (A11Y-015). The web press system also calls
  // onPress on keyup for a role=button view; ignore that second call.
  const keyedAt = useRef(0);
  const onPlay = () => {
    if (Date.now() - keyedAt.current < 400) return;
    clip.toggle();
  };
  const onPlayKey = (e: { key?: string; nativeEvent?: { key?: string }; preventDefault(): void }) => {
    const key = e.key || e.nativeEvent?.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    if (!available || props.disabled) return;
    e.preventDefault();
    keyedAt.current = Date.now();
    clip.toggle();
  };
  const play = useHelpSpot(playing ? t('common.pause') : t('recording.player.playTitle', { title: props.title }), t('recording.player.playHelp'), onPlay);
  // The page's down arrow keeps off the three buttons: it lay on Play and took its taps (LAN-730).
  const backClear = useClearOfArrow();
  const playClear = useClearOfArrow();
  const noteClear = useClearOfArrow();
  // While help is on, a tap on the timeline explains it (and the times beside it) instead of moving.
  const timeline = useHelpSpot(t('recording.player.whereYouAre', { title: props.title }), t('recording.player.timelineHelp'), SEEK_ONLY);

  // The timeline: tap anywhere, or drag the thumb.
  const width = useRef(1);
  const totalRef = useRef(total);
  useInsertionEffect(() => { totalRef.current = total; });
  const seekRef = useRef(clip.seekTo);
  useInsertionEffect(() => { seekRef.current = clip.seekTo; });
  const pan = usePanResponder(() => ({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { seekRef.current((e.nativeEvent.locationX / width.current) * totalRef.current); },
    onPanResponderRelease: (e) => { seekRef.current((e.nativeEvent.locationX / width.current) * totalRef.current); },
    onPanResponderTerminationRequest: () => false
  }));
  // A screen reader's swipe up or down, or the arrow keys on the web, move by ten seconds; Home and End go to the ends.
  const stepBy = (seconds: number) => seekRef.current(Math.max(0, Math.min(totalRef.current, elapsed + seconds)));
  const onAction = (e: AccessibilityActionEvent) => stepBy(e.nativeEvent.actionName === 'increment' ? 10 : -10);
  const keys = Platform.OS === 'web' ? {
    onKeyDown: (e: KeyDownEvent) => {
      const to = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10 }[e.nativeEvent.key];
      if (to !== undefined) { e.preventDefault(); stepBy(to); }
      else if (e.nativeEvent.key === 'Home') { e.preventDefault(); seekRef.current(0); }
      else if (e.nativeEvent.key === 'End') { e.preventDefault(); seekRef.current(totalRef.current); }
    }
  } : {};
  const share = total > 0 ? Math.min(1, elapsed / total) : 0;
  const tone = props.tone === 'amber' ? TINT.amberText : C.primary;
  const size = props.big ? 72 : 56;

  return (
    <View style={[!props.bare && styles.card]}>
      <View style={styles.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.body, { fontWeight: '800' }]}>{props.title}</Text>
          {props.sub ? <Text style={txt.xs}>{props.sub}</Text> : null}
        </View>
        {props.right}
      </View>
      <View style={styles.track} onLayout={(e: LayoutChangeEvent) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}
        accessibilityRole="adjustable" accessibilityLabel={t('recording.player.whereYouAre', { title: props.title })} accessibilityValue={{ text: position }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={onAction}
        aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(elapsed)}
        aria-valuetext={position}
        focusable {...keys}
        {...(timeline.id ? {} : pan.panHandlers)}>
        <View style={styles.rail} />
        <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: tone }]} />
        <View style={[styles.thumb, { left: `${share * 100}%`, borderColor: tone }]} />
        {timeline.id ? (
          <Pressable onPress={timeline.onPress} accessibilityRole="button" accessibilityLabel={t('recording.player.whereYouAre', { title: props.title })} style={StyleSheet.absoluteFill}>
            <HelpBadge spot={timeline} />
          </Pressable>
        ) : null}
      </View>
      {/* The times under the bar's two ends, so the buttons between have room for their words in every language. */}
      <View style={styles.times}>
        <Text style={txt.xs}>{clock(elapsed)}</Text>
        <Text style={txt.xs}>{totalText ?? UNKNOWN_LENGTH}</Text>
      </View>
      <View style={styles.controls}>
        <Pressable {...backClear} onPress={back10.onPress} disabled={!available || props.disabled} accessibilityRole="button" accessibilityLabel={t('common.backTenSeconds')}
          style={({ pressed }) => [styles.side, pressed && styles.pressed, (!available || props.disabled) && styles.off]}>
          <Ico name="restart" size={20} color={C.dark} />
          <Text style={styles.sideLabel}>{formatNumber(10)}</Text>
          <HelpBadge spot={back10} />
        </Pressable>
        <Pressable {...playClear} onPress={play.onPress} {...(Platform.OS === 'web' ? { onKeyDown: onPlayKey } : {})} disabled={!available || props.disabled} accessibilityRole="button"
          accessibilityLabel={available ? playing ? t('common.pause') : t('recording.player.playTitle', { title: props.title }) : t('recording.player.notOnDevice')}
          style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: available ? tone : C.faint, alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]}>
          {available ? <PlayGlyph playing={playing} loading={clip.loading}size={Math.round(size * 0.4)} color={C.white} />
            : <Ico name="download" size={Math.round(size * 0.4)} color={C.white} />}
          <HelpBadge spot={play} />
        </Pressable>
        {props.onNote ? (
          // A note is at a moment heard: there is none in a recording that cannot play here (LAN-317).
          <Pressable {...noteClear} onPress={note.onPress} disabled={!available} accessibilityRole="button" accessibilityLabel={t('recording.player.addNoteAtMoment')}
            {...a11yState({ disabled: !available }, 'button')}
            style={({ pressed }) => [styles.side, pressed && styles.pressed, !available && styles.off]}>
            <Ico name="note" size={18} color={TINT.amberText} />
            <Text style={[styles.sideLabel, { color: TINT.amberText }]}>{t('recording.player.note')}</Text>
            <HelpBadge spot={note} />
          </Pressable>
        ) : <View style={{ width: 52 }} />}
      </View>
      {clip.error ? <Text accessibilityRole="alert" style={txt.error}>{clip.error}</Text> : null}
    </View>
  );
}

/** The round handle on the bar, centred on where the recording is. */
const THUMB = 22;

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // 48 high to touch (the field's minimum target); the rail drawn within stays thin. In by half the handle, so at
  // either end it stays within the player: it hung out, 1 pt from the passage path's tick (Carl Sauder, 2026-12-23).
  // A recording's time runs left to right in every language, as platform players draw it: the bar, the touch on it, the
  // times under its ends and Back 10. In Arabic the times changed ends and the handle did not (LAN-624).
  track: { height: 48, justifyContent: 'center', marginHorizontal: THUMB / 2, ...alwaysLtr },
  rail: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3, backgroundColor: C.light },
  fill: { position: 'absolute', left: 0, height: 6, borderRadius: 3 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, marginLeft: -THUMB / 2, borderRadius: THUMB / 2, backgroundColor: C.white, borderWidth: 3 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg, ...alwaysLtr },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -space.xs, ...alwaysLtr },
  side: { minWidth: 52, height: 52, paddingHorizontal: 6, borderRadius: 26, borderWidth: 1, borderColor: C.border, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  sideLabel: { fontSize: T.xs, fontWeight: '800', color: C.dark },
  pressed: { opacity: 0.7 },
  off: { opacity: 0.4 }
});
