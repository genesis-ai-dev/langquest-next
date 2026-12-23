// A voice note anywhere text is optional (a reason, feedback, directions,
// what changed): tap to record, tap to stop. The audio lands in the
// content-addressed store and is named only by the note, review or reason
// that uses it (docs/decisions.md 30); that event is what uploads it. A
// voice note someone records and then abandons never reaches the log.
import { useEffect, useInsertionEffect, useRef, useState, type ReactNode } from 'react';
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
import { useRecorder } from './useRecorder';
import type { RecordedCard } from './useTakeDelivery';
import { MicRefused } from './micRefused';

export function VoiceNote(props: {
  ctx: Ctx;
  label: string;
  hash: string | null;
  /** The hash, and the card's length and format for events that keep them (review artifacts). */
  onChange: (hash: string | null, card?: { durationMs: number; format: 'wav' | 'm4a' }) => void;
  /** What plays a note already made, when its file is not the open language's (a shared key word's is the organization's). */
  player?: ReactNode;
}) {
  const latest = useRef(props);
  useInsertionEffect(() => { latest.current = props; });
  // The recorder has already put the file in the blob store; the hash is
  // all the note needs. No journal target: nothing is appended until the
  // note itself is saved.
  const persist = (card: RecordedCard) => { latest.current.onChange(card.ref.hash, { durationMs: card.durationMs, format: card.ref.format }); };
  const rec = useRecorder(persist, undefined, props.ctx.language);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!rec.manualOn) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(timer);
  }, [rec.manualOn]);
  const toggle = useHelpSpot(rec.manualOn ? t('common.stopRecording') : props.label,
    rec.manualOn ? t('recording.voiceNote.stopHelp') : t('recording.voiceNote.recordHelp'),
    props.hash && !rec.manualOn ? undefined : () => void (rec.manualOn ? rec.manualUp() : rec.manualDown()));

  if (props.hash && !rec.manualOn) {
    return (
      <View style={[styles.box, { backgroundColor: TINT.green, borderColor: `${C.green}55` }]}>
        <View style={{ flex: 1 }}>
          {props.player ?? <AudioClip language={props.ctx.language} hashes={[props.hash]} label={t('recording.voiceNote.play')} />}
        </View>
        <IconBtn name="trash" label={t('recording.voiceNote.delete')} help={t('recording.voiceNote.deleteHelp')} onPress={() => props.onChange(null)} bg="transparent" color={TINT.greenText} />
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
      {rec.micRefused ? <MicRefused message={rec.error} /> : rec.error ? <Text style={[txt.xs, { color: TINT.redText }]}>{rec.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }
});
