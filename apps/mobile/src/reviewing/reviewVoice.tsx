// Voice-first pieces of the simple review screens (demo SIMPLE-9, SIMPLE-10;
// Ryder's ReviewQuestion and ReviewSayWhy): the big "Tap and speak" button,
// a recorded clip as a playable pill ("Their answer · 0:14"), the dashed
// optional row ("Who is listening? · optional"), and a speaker that reads a
// question aloud where the device can speak. Recording goes through
// useNoteRecorder (the clip lands in the blob store and is named only by the
// review that keeps it, decision 30); playback is useClip's (audio/useClip.ts),
// so starting one stops every other player.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { AudioLanguage } from '../audio/audioTally';
import { Text } from '../ui/text';
import { stopAudioPlayback } from '../audio/audioSession';
import { useClip } from '../audio/useClip';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';
import { Ico, PlayGlyph, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { VoiceAnswer } from './capture';
import { lift } from '../ui/shadow';
import { C, onColor, radius, space, target, TINT, type as T, withAlpha } from '../ui/theme';
import { useClearOfArrow } from '../ui/useClearOfArrow';
import type { NotePlace } from '../recording/notePlace';
import { useNoteRecorder } from '../recording/useNoteRecorder';
import { useRecordingSeconds } from '../recording/useRecordingSeconds';
import { MicRefused } from '../recording/micRefused';
import { NoteNotSaved } from '../recording/noteNotSaved';
import { canSpeak, synth, Utterance } from './speech';

// ---- speaking a line aloud ----------------------------------------------------------------

function speak(text: string) {
  const s = synth();
  const U = Utterance();
  if (!s || !U) return;
  try { stopAudioPlayback(); s.cancel(); s.speak(new U(text)); } catch { /* speaking is a nicety */ }
}

/** A round speaker beside a question: reads it aloud. Not drawn where nothing can speak. */
export function SpeakBtn(props: { text: string; size?: number }) {
  const size = props.size ?? 64;
  const spot = useHelpSpot(t('review.voice.hearIt'), t('review.voice.hearItHelp'), () => speak(props.text));
  if (!canSpeak()) return null;
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('review.voice.hearItA11y', { text: props.text })}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]}>
      <Ico name="sound" size={Math.round(size * 0.42)} color={C.primary} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- the big microphone ---------------------------------------------------------------------

/**
 * Tap and speak: one big round button. Tap to start, tap to stop; the clip
 * comes back with its length and format.
 */
type BigMicProps = {
  label: string;
  onClip: (clip: VoiceAnswer) => void;
  /** The review draft's note that it records: one that did not save, or that the app closed on, comes back there. */
  at?: NotePlace;
  /** Each clip is one more part, and none takes the place of another. */
  several?: boolean;
  tone?: 'red' | 'brand';
  size?: number;
  disabled?: boolean;
  /** The language the answer is about, for the recording tally in field diagnostics. */
  language?: AudioLanguage | null;
};

/** One for each place: an answer still saving when the next question shows goes to its own question. */
export function BigMic(props: BigMicProps) {
  return <OneMic key={props.at?.key ?? ''} {...props} />;
}

function OneMic(props: BigMicProps) {
  // Drawn only while nothing is recorded there, unless it records several.
  const rec = useNoteRecorder((card) => props.onClip({ hash: card.ref.hash, durationMs: card.durationMs, format: card.ref.format }),
    props.language, props.at, true, props.several);
  const elapsed = useRecordingSeconds(rec.manualOn);
  const recording = rec.manualOn;
  const size = props.size ?? 112;
  const fill = props.tone === 'brand' ? C.primary : C.red;
  const spot = useHelpSpot(recording ? t('review.voice.stop') : props.label, t('review.voice.recordHelp'), () => void (recording ? rec.manualUp() : rec.manualDown()));
  return (
    <View style={{ alignItems: 'center', gap: space.md }}>
      <View style={[styles.halo, { width: size + 28, height: size + 28, borderRadius: (size + 28) / 2, backgroundColor: withAlpha(fill, recording ? 0.22 : 0.1) }]}>
        <Pressable onPress={spot.onPress} disabled={(rec.busy && !recording) || props.disabled} accessibilityRole="button"
          accessibilityLabel={recording ? t('common.stopRecording') : props.label}
          style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' },
            lift({ color: fill, opacity: 0.35, radius: 18, y: 8, elevation: 4 }), props.disabled && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.96 }] }]}>
          <Ico name={recording ? 'stop' : 'mic'} size={Math.round(size * 0.4)} color={C.white} />
          <HelpBadge spot={spot} />
        </Pressable>
      </View>
      <Text style={styles.bigLabel} accessibilityLiveRegion="polite">
        {recording ? t('review.voice.recordingTime', { time: formatClock(elapsed * 1000) }) : rec.busy ? t('common.saving') : props.label}
      </Text>
      {rec.micRefused ? <MicRefused message={rec.error} /> : rec.failureCount > 0 && !recording ? <NoteNotSaved rec={rec} /> : rec.error ? <Text style={[txt.error, { textAlign: 'center' }]} accessibilityRole="alert">{rec.error}</Text> : null}
    </View>
  );
}

// ---- a recorded clip ------------------------------------------------------------------------

/** "Their answer · 0:14" as a pill that plays: green for something said, amber for feedback. */
export function PlayChip(props: { ctx: Ctx; clip: VoiceAnswer; label: string; tone?: 'green' | 'amber' | 'brand' }) {
  // Only the file on this device, at even loudness (levelStore.ts, decision 182); a pause lets it go, so Play starts it over.
  const clip = useClip(props.ctx.language, [props.clip.hash], {
    format: props.clip.format, hereOnly: true, letGo: true, rows: false, notHere: t('review.voice.notOnDevice'),
    where: 'review clip', whereCreate: 'review clip play' // i18n-ignore: log labels
  });
  const [bg, fill, fg] = props.tone === 'amber' ? [TINT.amber, onColor.amber, TINT.amberText]
    : props.tone === 'brand' ? [C.light, C.primary, C.primary] : [TINT.green, C.green, TINT.greenText];
  const spot = useHelpSpot(props.label, t('review.voice.playsRecorded'), clip.toggle);
  const length = formatClock(props.clip.durationMs);
  const clear = useClearOfArrow();
  return (
    <View style={{ alignItems: 'center', gap: space.xs, flexShrink: 1, maxWidth: '100%' }}>
      <Pressable {...clear} onPress={spot.onPress} accessibilityRole="button"
        accessibilityLabel={clip.playing ? t('review.voice.pauseClip', { label: props.label, length }) : t('review.voice.playClip', { label: props.label, length })}
        style={({ pressed }) => [styles.chip, { backgroundColor: bg }, pressed && styles.pressed]}>
        <View style={[styles.chipPlay, { backgroundColor: fill }]}>
          <PlayGlyph playing={clip.playing} loading={clip.loading} size={22} color={C.white} />
        </View>
        <Text style={[styles.chipLabel, { color: fg }]}>{props.label} · {length}</Text>
        <HelpBadge spot={spot} />
      </Pressable>
      {clip.error ? <Text style={txt.error} accessibilityRole="alert">{clip.error}</Text> : null}
    </View>
  );
}

/** A small outlined button under a clip: "Record again". */
export function AgainBtn(props: { label: string; icon?: IconName; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('review.voice.againHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" style={({ pressed }) => [styles.again, pressed && styles.pressed]}>
      <Ico name={props.icon ?? 'restart'} size={20} color={C.dark} />
      <Text style={[txt.body, { fontWeight: '600' }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- the optional row ---------------------------------------------------------------------------

/**
 * A dashed row for something optional ("Who is listening? · optional"): it
 * reads as a choice, not a step. With `tile` the icon sits in a round tile
 * and the label is dark (Ryder's "Record a listener retelling"). `right` is
 * the word at its end, usually "optional" (review.shared.optional) or "Change".
 * The label is the app's own words and takes the lines it needs: at two,
 * Tagalog lost the last word of the retelling's (LAN-601). `sub` can be what
 * the reviewer typed, so it stays at two.
 */
export function DashedRow(props: { icon: IconName; label: string; sub?: string; right?: string; onPress: () => void; tile?: boolean; done?: boolean; trailing?: ReactNode;
  /** What help mode says tapping it does, where `sub` (its line otherwise) is what was given rather than that. */ help?: string }) {
  const spot = useHelpSpot(props.label, props.help ?? props.sub ?? (props.right === t('review.shared.optional') ? t('review.voice.optionalHelp') : undefined), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={[props.label, props.sub, props.right].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.dashed, props.done && styles.dashedDone, pressed && styles.pressed]}>
      {props.tile ? (
        <View style={[styles.tile, props.done && { backgroundColor: TINT.green }]}><Ico name={props.icon} size={22} color={props.done ? TINT.greenText : C.primary} /></View>
      ) : <Ico name={props.icon} size={24} color={props.done ? TINT.greenText : C.muted} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.dashedLabel, props.tile || props.done ? { color: C.dark } : null]}>{props.label}</Text>
        {props.sub ? <Text style={txt.xs} numberOfLines={2}>{props.sub}</Text> : null}
      </View>
      {props.trailing}
      {props.right ? <Text style={[txt.sm, { color: C.muted, fontWeight: '600' }]}>{props.right}</Text> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  halo: { alignItems: 'center', justifyContent: 'center' },
  bigLabel: { fontSize: T.base, fontWeight: '800', color: C.dark, textAlign: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingLeft: space.sm, paddingRight: space.xl, borderRadius: radius.full, maxWidth: '100%' },
  chipPlay: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  chipLabel: { fontSize: T.base, fontWeight: '800', flexShrink: 1 },
  again: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, paddingHorizontal: space.lg, borderRadius: radius.lg,
    borderWidth: 1, borderColor: C.border, backgroundColor: C.card, alignSelf: 'center' },
  dashed: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.primary, paddingHorizontal: space.lg, paddingVertical: space.md,
    borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.faint },
  dashedDone: { borderStyle: 'solid', borderColor: C.border, backgroundColor: C.card },
  dashedLabel: { fontSize: T.base, fontWeight: '700', color: C.muted },
  tile: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' }
});
