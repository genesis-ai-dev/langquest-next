// A shared word said aloud (docs/decisions/2026-12-03-shared-key-words-are-recorded.md):
// a word that is only said plays from its pill in the list in two columns,
// and every said word has a row to play it on its page and in the sheet that
// changes it. The file is the organization's
// (`<org>/_org/<hash>.<ext>`): it plays from this phone when it is here (it was
// recorded here, played here before, or taken along with the language's kept
// passages because one of the language's words shares a row with it,
// study/StudyPrefetch.tsx), else it is fetched on the first tap and kept
// (useKeyWordAudio.ts, as a key-word list's recording is).
import type { SharedKeyTermRecording } from '@langquest-next/core';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';
import { Ico, PlayGlyph } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import { useKeyWordAudio } from './useKeyWordAudio';

function useSharedAudio(ctx: Ctx, recording: SharedKeyTermRecording) {
  return useKeyWordAudio(ctx, { hash: recording.blobHash, format: recording.format, seconds: Math.max(1, Math.round(recording.durationMs / 1000)) });
}

/**
 * A word that is only said, as its pill in the list in two columns: a
 * waveform and the recording's length. A tap plays it and shows ■ and the
 * time; a tap on ■ stops it. Stopped, it goes back to the start, also when
 * another recording starts anywhere (one plays at a time, ui/playback.ts).
 * Press and hold opens the word's page. (Caleb, 2026-12-03.)
 */
export function SaidPill(props: { ctx: Ctx; termId: string; word: string; recording: SharedKeyTermRecording; on: boolean; onOpen: () => void;
  style: StyleProp<ViewStyle>; onStyle: StyleProp<ViewStyle>; color: string }) {
  const audio = useSharedAudio(props.ctx, props.recording);
  const { playing, rewind } = audio;
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !playing) rewind();
    was.current = playing;
  }, [playing, rewind]);
  const label = playing ? t('sharedWords.say.stop', { word: props.word }) : t('sharedWords.say.play', { word: props.word });
  const spot = useHelpSpot(label, t('sharedWords.say.pillHelp'), audio.toggle);
  const color = props.on ? C.white : props.color;
  return (
    <Pressable testID={`kw-word-${props.termId}`} onPress={spot.onPress} onLongPress={props.onOpen} accessibilityRole="button" accessibilityLabel={label}
      accessibilityActions={[{ name: 'longpress', label: t('sharedWords.say.open', { word: props.word }) }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'longpress') props.onOpen(); }}
      style={({ pressed }) => [props.style, props.on && props.onStyle, playing && styles.saidPlaying, audio.failed && styles.off, pressed && styles.pressed]}>
      {audio.waiting ? <ActivityIndicator size="small" color={color} />
        : <Ico name={playing ? 'stop' : 'wave'} size={16} color={color} {...(playing ? { fill: color } : {})} />}
      <Text style={[txt.sm, styles.saidText, { color }]}>{formatClock(playing ? audio.time * 1000 : props.recording.durationMs)}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A shared word's recording as a row: ▶, and its length. On the word's page and in the sheet that changes it. */
export function SharedWordClip(props: { ctx: Ctx; word: string; recording: SharedKeyTermRecording }) {
  const audio = useSharedAudio(props.ctx, props.recording);
  const label = audio.playing ? t('sharedWords.say.pause', { word: props.word }) : t('sharedWords.say.play', { word: props.word });
  const spot = useHelpSpot(label, t('sharedWords.say.playHelp'), audio.toggle);
  const length = formatClock(props.recording.durationMs);
  return (
    <Pressable testID="shared-word-clip" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${length}`}
      style={({ pressed }) => [styles.row, audio.failed && styles.off, pressed && styles.pressed]}>
      <View style={styles.dot}><PlayGlyph playing={audio.playing} loading={audio.waiting} size={18} color={C.white} fill={C.white} /></View>
      <Text style={[txt.sm, styles.text]} numberOfLines={1}>{props.word}</Text>
      <Text style={txt.smMuted}>{audio.playing ? `${formatClock(audio.time * 1000)} / ${length}` : length}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: `${C.green}55`, backgroundColor: TINT.green
  },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.green },
  text: { flex: 1, fontWeight: '600', color: TINT.greenText },
  saidPlaying: { borderColor: C.primary },
  saidText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.7 }
});
