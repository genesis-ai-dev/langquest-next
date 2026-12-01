// What waits on this device to upload (decisions.md 166): the bar over every
// screen while anything waits. The words count passages and things done, as
// people count their work, never the events and files a sync moves
// (docs/decisions/2026-12-01-sync-counts-work-by-passage.md). Sync's Uploads
// fold lists them (uploadLists.tsx).
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { Ico, type IconName } from '../ui/kit';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { C, radius, space, TINT } from '../ui/theme';
import { WaveArrow } from './transit';
import { barState, waitingWords, workCount } from './uploadsModel';
import { useHeldHeight } from './useHeldHeight';
import { useJustEmptied } from './useJustEmptied';
import { useUploadState } from './useUploadState';

/**
 * Over every screen while anything made on this device waits to upload: how
 * many, growing as people record, and whether it is going up or the device
 * is offline. "All uploaded" once the last of it went, until the person
 * moves to another screen (`screenKey`, the stack's top route): the screens
 * sit below the bar, so it goes only as one gives way to the next. Tapping
 * opens the Sync screen, as the tabs open theirs (chrome, decisions.md 166);
 * `onOpen` is null where leaving is not wanted (the recorder).
 */
export function UploadBar(props: { ctx: Ctx; screenKey: string; onOpen: (() => void) | null }) {
  const { work, offline, moving } = useUploadState(props.ctx);
  const justEmptied = useJustEmptied(workCount(work), props.screenKey);
  // Never a line less under the screen in use: its tallest height holds until the next screen (useHeldHeight.ts).
  const held = useHeldHeight(props.screenKey);
  const bar = barState(work, offline, justEmptied);
  const label = !bar ? '' : bar.kind === 'done' ? t('uploads.allUploaded') : waitingWords(bar.work);
  const state = bar?.kind === 'waiting' ? (bar.offline ? t('account.sync.standing.offline') : moving ? t('uploads.uploading') : '') : '';
  const spot = useHelpSpot(label, t('uploads.barHelp'), props.onOpen ?? undefined);
  if (!bar) return null;
  const tone = bar.kind === 'done' ? { bg: TINT.green, fg: TINT.greenText, icon: 'check' as IconName }
    : bar.offline ? { bg: TINT.amber, fg: TINT.amberText, icon: 'upload' as IconName } : { bg: C.light, fg: C.primary, icon: 'upload' as IconName };
  const body = (
    <>
      {/* Going up: the arrow wave; offline or done, a still mark. */}
      {bar.kind === 'waiting' && moving ? <View style={styles.wave}><WaveArrow direction="up" color={tone.fg} size={11} /></View> : <Ico name={tone.icon} size={20} color={tone.fg} />}
      <Text style={[txt.sm, { flex: 1, fontWeight: '700', color: tone.fg }]}>{label}</Text>
      {state ? <Text style={[txt.xsStrong, { color: tone.fg }]}>{state}</Text> : null}
      {props.onOpen ? <Ico name="right" size={18} color={tone.fg} /> : null}
    </>
  );
  const spoken = state ? `${label}, ${state}` : label;
  const height = held.minHeight > 0 ? { minHeight: held.minHeight } : null;
  if (!props.onOpen) {
    return <View testID="upload-bar" style={[styles.bar, height, { backgroundColor: tone.bg }]} onLayout={held.onLayout} accessible accessibilityLabel={spoken}>{body}</View>;
  }
  return (
    <Pressable testID="upload-bar" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={spoken} onLayout={held.onLayout}
      style={({ pressed }) => [styles.bar, height, { backgroundColor: tone.bg }, pressed && { opacity: 0.7 }]}>
      {body}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, marginHorizontal: space.sm, marginTop: space.xs,
    paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.md },
  wave: { width: 20, alignItems: 'center' }
});
