// A shared word said aloud (docs/decisions/2026-12-03-shared-key-words-are-recorded.md):
// ▶ beside its pill in the list in two columns, and a row to play it on its
// page and in the sheet that changes it. The file is the organization's
// (`<org>/_org/<hash>.<ext>`): it plays from this phone when it is here (it was
// recorded here, or played here before), else it is fetched on the first tap
// and kept (useKeyWordAudio.ts, as a key-word list's recording is).
import type { SharedKeyTermRecording } from '@langquest-next/core';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';
import { Ico, PlayGlyph } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, target, TINT } from '../ui/theme';
import { useKeyWordAudio } from './useKeyWordAudio';

function useSharedAudio(ctx: Ctx, recording: SharedKeyTermRecording) {
  return useKeyWordAudio(ctx, { hash: recording.blobHash, format: recording.format, seconds: Math.max(1, Math.round(recording.durationMs / 1000)) });
}

/** A word that is only said, where its text would be: a waveform and the recording's length. */
export function SaidWord(props: { recording: SharedKeyTermRecording; color: string }) {
  return (
    <View style={styles.said}>
      <Ico name="wave" size={16} color={props.color} />
      <Text style={[txt.sm, styles.saidText, { color: props.color }]}>{formatClock(props.recording.durationMs)}</Text>
    </View>
  );
}

/** ▶ for a shared word's recording, the size of a pill, beside it in the list. */
export function SharedWordPlay(props: { ctx: Ctx; word: string; recording: SharedKeyTermRecording; testID?: string }) {
  const audio = useSharedAudio(props.ctx, props.recording);
  const label = audio.playing ? t('sharedWords.say.pause', { word: props.word }) : t('sharedWords.say.play', { word: props.word });
  const spot = useHelpSpot(label, t('sharedWords.say.playHelp'), audio.toggle);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.round, audio.failed && styles.off, pressed && styles.pressed]}>
      <PlayGlyph playing={audio.playing} loading={audio.waiting} size={18} color={C.primary} fill={C.primary} />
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
  round: {
    width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.full, borderWidth: 1, borderColor: C.border, backgroundColor: C.card
  },
  row: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: `${C.green}55`, backgroundColor: TINT.green
  },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.green },
  text: { flex: 1, fontWeight: '600', color: TINT.greenText },
  said: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  saidText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.7 }
});
