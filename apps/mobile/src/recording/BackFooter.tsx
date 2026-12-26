// The footer of the back translation workspace (btWorkspace.tsx).
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { RecordButton } from './parts';
import { loopRecording } from './splitModel';
import { UndoRedo } from '../ui/undoRedo';
import { C, radius, space, target, TINT, type as T, withAlpha } from '../ui/theme';
import { SilenceSwitch } from './silenceSwitch';
import type { BackTranslating } from './useBackTranslation';
import { a11yState } from '../ui/a11yModel';
import { lift } from '../ui/shadow';

/** Undo and Redo, the big record button, and Done; while a session is open, the silence switch is where Done is (decision 194). */
export function BackFooter(props: { b: BackTranslating; partLabel: string; pieces: number; onDone: () => void }) {
  const { b, partLabel } = props;
  const { rec, loop, session, blocked, part, partUnheard } = b;
  const partN = part ? part.index + 1 : null;
  const silence = <SilenceSwitch on={rec.silence} onToggle={() => rec.setSilence(!rec.silence)} />;
  if (loopRecording(loop.phase)) {
    return (
      <View style={styles.footer}>
        <Text style={[txt.sm, styles.footLabel, { color: TINT.redText }]} numberOfLines={2}>{partLabel}…</Text>
        <RecordButton recording onPress={() => void loop.toggle()} />
        <View style={styles.footSide}>{silence}</View>
      </View>
    );
  }
  return (
    <>
      {partUnheard && partN ? (
        <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t(partUnheard === 'offline' ? 'backTranslation.partNotHere' : 'backTranslation.partNotUploaded', { n: formatNumber(partN) })}</Text>
      ) : null}
      <View style={styles.footer}>
        <View style={[styles.footSide, { alignItems: 'flex-end' }]}>
          <UndoRedo hidden={session} canUndo={b.canUndo} canRedo={b.canRedo}
            {...(b.undoWhat ? { undoWhat: b.undoWhat } : {})} {...(b.redoWhat ? { redoWhat: b.redoWhat } : {})}
            onUndo={() => void b.travel('undo')} onRedo={() => void b.travel('redo')}
            help={{ undo: t('recording.recorder.undoHelp'), redo: t('common.redoHelp') }} />
        </View>
        <BigRecord disabled={blocked || rec.failureCount > 0 || !part || !!partUnheard} part={partN} onPress={() => void loop.toggle()} />
        <View style={styles.footSide}>
          {/* A session open but stopped (decision 129) has the recording view's Done. */}
          {session ? silence : <PublishBtn disabled={props.pieces === 0 || blocked || rec.failureCount > 0} onPress={props.onDone} />}
        </View>
      </View>
    </>
  );
}

/** The big red record button with its halo, sized for the footer; `part` is the part's number (from 1), or null when there is no part to say. */
function BigRecord(props: { disabled: boolean; part: number | null; onPress: () => void }) {
  const n = props.part;
  const spot = useHelpSpot(t('common.record'), n ? t('backTranslation.recordHelp', { n: formatNumber(n) }) : undefined, props.onPress);
  return (
    <View style={[styles.halo, props.disabled && { opacity: 0.45 }]}>
      <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" accessibilityLabel={n ? t('backTranslation.recordPart', { n: formatNumber(n) }) : t('common.record')}
        accessibilityHint={t('backTranslation.recordHint')} {...a11yState({ disabled: props.disabled }, 'button')}
        style={({ pressed }) => [styles.record, pressed && { transform: [{ scale: 0.95 }] }]}>
        <Ico name="mic" size={34} color={C.white} />
        <HelpBadge spot={spot} />
      </Pressable>
    </View>
  );
}

function PublishBtn(props: { disabled: boolean; onPress: () => void }) {
  const spot = useHelpSpot(t('common.done'), t('backTranslation.doneHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" accessibilityLabel={t('common.done')} {...a11yState({ disabled: props.disabled }, 'button')}
      style={({ pressed }) => [styles.publish, props.disabled && { opacity: 0.45 }, pressed && { opacity: 0.7 }]}>
      <Text style={styles.publishLabel}>{t('common.done')}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg },
  footLabel: { flex: 1, textAlign: 'right', color: C.muted },
  footSide: { flex: 1, alignItems: 'flex-start' },
  halo: { width: 96, height: 96, borderRadius: 48, backgroundColor: withAlpha(C.red, 0.12), alignItems: 'center', justifyContent: 'center' },
  record: { width: 76, height: 76, borderRadius: 38, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center', ...lift({ color: C.red, opacity: 0.35, radius: 12, y: 6, elevation: 4 }) },
  publish: { minWidth: 96, maxWidth: '100%', minHeight: target.primary, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  publishLabel: { fontSize: T.base, fontWeight: '800', color: C.primary, textAlign: 'center' }
});
