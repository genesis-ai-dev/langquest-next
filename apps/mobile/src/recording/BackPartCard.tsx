// One part of a back translation on the workspace's bottom half (btWorkspace.tsx).
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatClock, formatNumber } from '../i18n/format';
import { Ico, IconBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { BackPart } from './backTranslationParts';
import { C, radius, space, target, TINT, type as T, withAlpha } from '../ui/theme';
import { a11yState } from '../ui/a11yModel';

/** A part's card: said (green check, how long in English), the one being said (lit), or still to come. */
export function PartCard(props: { ctx: Ctx; part: BackPart; verse: string | null; into: string; focused: boolean; disabled: boolean; onPick: () => void; onDelete: () => void;
  /** Just said, or changed by Undo or Redo: shaded until the next recording. */ fresh: boolean;
  /** The part being said back cannot be heard here (LAN-317): what was said for it stays, since it could not be said again. */ kept: boolean }) {
  const { part, focused } = props;
  const said = part.cards.length > 0;
  const n = part.index + 1;
  const label = t('backTranslation.part', { n: formatNumber(n) });
  const length = formatClock(part.saidMs);
  const sub = focused ? (said ? t('backTranslation.saidInMore', { length, into: props.into }) : t('backTranslation.sayingNext'))
    : said ? t('backTranslation.saidIn', { length, into: props.into }) : '';
  const spot = useHelpSpot(label, said ? t('backTranslation.partSaidHelp') : t('backTranslation.partTapHelp'), props.onPick);
  return (
    <View style={[styles.part, props.fresh && styles.partFresh, focused && styles.partNow]}>
      <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" {...a11yState({ selected: focused }, 'button')}
        accessibilityLabel={sub ? t('backTranslation.partA11y', { part: props.verse ? `${label}, ${props.verse}` : label, sub }) : props.verse ? `${label}, ${props.verse}` : label}
        style={({ pressed }) => [styles.partHead, pressed && { opacity: 0.7 }]}>
        <View style={[styles.partMark, said ? { backgroundColor: C.green } : focused ? { backgroundColor: C.primary } : { backgroundColor: C.light }]}>
          <Ico name={said ? 'check' : 'mic'} size={said ? 20 : 18} color={said || focused ? C.white : withAlpha(C.primary, 0.35)} strokeWidth={said ? 3 : 2.2} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.partTitleRow}>
            <Text style={styles.partTitle}>{label}</Text>
            {/* Its verses as the recorder shows them: quiet grey, and only when it has some. */}
            {props.verse ? <View style={styles.verseChip}><Text style={styles.verseChipText}>{props.verse}</Text></View> : null}
          </View>
          {sub ? <Text style={[txt.sm, { color: C.muted }]}>{sub}</Text> : null}
        </View>
        <HelpBadge spot={spot} />
      </Pressable>
      {focused && said ? (
        <View style={styles.partActions}>
          <AudioClip language={props.ctx.language} hashes={part.cards.map((c) => c.hash)} label={t('backTranslation.playYourPart', { n: formatNumber(n) })} disabled={props.disabled} />
          <Text style={[txt.sm, { flex: 1 }]}>{t('backTranslation.hearWhatYouSaid')}</Text>
          <IconBtn name="trash" label={t('backTranslation.deletePart', { n: formatNumber(n) })} help={t('backTranslation.deletePartHelp')} bg="transparent" color={C.muted} disabled={props.disabled || props.kept} onPress={props.onDelete} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  part: { borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  partNow: { borderWidth: 2, borderColor: C.primary },
  // Just said (Caleb, 2026-10-16): the red view's colour, faintly, until the next recording.
  partFresh: { backgroundColor: withAlpha(C.red, 0.06) },
  partHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.primary, paddingHorizontal: space.md, paddingVertical: space.sm },
  partMark: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  partTitle: { fontSize: T.base + 1, fontWeight: '800', color: C.dark },
  partTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  verseChip: { backgroundColor: TINT.gray, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2 },
  verseChipText: { fontSize: T.sm, fontWeight: '700', color: C.dark },
  partActions: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingBottom: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border, paddingTop: space.sm }
});
