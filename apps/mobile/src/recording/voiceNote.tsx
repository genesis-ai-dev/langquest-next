// A voice note anywhere text is optional (a reason, feedback, directions,
// what changed): tap to record, tap to stop. The audio lands in the
// content-addressed store and is named only by the note, review or reason
// that uses it (docs/decisions.md 30); that event is what uploads it. A
// voice note someone records and then abandons never reaches the log.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';
import { Ico, IconBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import type { NotePlace } from './notePlace';
import { useNoteRecorder } from './useNoteRecorder';
import { useRecordingSeconds } from './useRecordingSeconds';
import { MicRefused } from './micRefused';
import { NoteNotSaved } from './noteNotSaved';

type VoiceNoteProps = {
  ctx: Ctx;
  label: string;
  hash: string | null;
  /** The draft on this phone that it goes into (`noteIn`): a note that did not save, or that the app closed on, comes back there. */
  at?: NotePlace;
  /** The hash, and the card's length and format for events that keep them (review artifacts). */
  onChange: (hash: string | null, card?: { durationMs: number; format: 'wav' | 'm4a' }) => void;
  /** What plays a note already made, when its file is not the open language's (a shared key word's is the organization's). */
  player?: ReactNode;
};

/** One for each place: what is still saving when another place shows goes where it was said. */
export function VoiceNote(props: VoiceNoteProps) {
  return <OneNote key={props.at?.key ?? ''} {...props} />;
}

function OneNote(props: VoiceNoteProps) {
  const rec = useNoteRecorder((card) => props.onChange(card.ref.hash, { durationMs: card.durationMs, format: card.ref.format }),
    props.ctx.language, props.at, !props.hash);
  const elapsed = useRecordingSeconds(rec.manualOn);
  const toggle = useHelpSpot(rec.manualOn ? t('common.stopRecording') : props.label,
    rec.manualOn ? t('recording.voiceNote.stopHelp') : t('recording.voiceNote.recordHelp'),
    props.hash && !rec.manualOn ? undefined : () => void (rec.manualOn ? rec.manualUp() : rec.manualDown()));

  if (props.hash && !rec.manualOn) {
    return (
      <View style={{ gap: space.xs }}>
        <View style={[styles.box, { backgroundColor: TINT.green, borderColor: `${C.green}55` }]}>
          <View style={{ flex: 1 }}>
            {props.player ?? <AudioClip language={props.ctx.language} hashes={[props.hash]} label={t('recording.voiceNote.play')} />}
          </View>
          <IconBtn name="trash" label={t('recording.voiceNote.delete')} help={t('recording.voiceNote.deleteHelp')} onPress={() => props.onChange(null)} bg="transparent" color={TINT.greenText} />
        </View>
        {/* A phone that filled while it was said keeps the start of it, and says that the rest is not there (LAN-686). */}
        {rec.error ? <Text style={[txt.xs, { color: TINT.redText }]} accessibilityRole="alert">{rec.error}</Text> : null}
      </View>
    );
  }
  const recording = rec.manualOn;
  return (
    <View style={{ gap: space.xs }}>
      <Pressable onPress={toggle.onPress} disabled={rec.busy && !recording}
        accessibilityRole="button" accessibilityLabel={recording ? t('common.stopRecording') : props.label}
        style={({ pressed }) => [styles.box, recording ? { backgroundColor: TINT.red, borderColor: `${C.red}55` } : null, pressed && { opacity: 0.8 }]}>
        <View style={[styles.dot, { backgroundColor: recording ? C.red : C.primary }]}>
          <Ico name={recording ? 'stop' : 'mic'} size={18} color={C.white} />
        </View>
        <Text style={[txt.sm, { flex: 1, fontWeight: '600', color: recording ? TINT.redText : C.dark }]}>
          {recording ? t('recording.voiceNote.recording', { time: formatClock(elapsed * 1000) }) : rec.busy ? t('common.saving') : props.label}
        </Text>
        <HelpBadge spot={toggle} />
      </Pressable>
      {rec.micRefused ? <MicRefused message={rec.error} /> : rec.failureCount > 0 && !recording ? <NoteNotSaved rec={rec} />
        : rec.error ? <Text style={[txt.xs, { color: TINT.redText }]}>{rec.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }
});
