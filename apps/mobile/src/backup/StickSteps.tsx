// Ports no demo screen: backups came after the partner demo (docs/backups.md).
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Check, Folder } from '../ui/icons';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';

/**
 * How to find the stick in an iPhone's own folder picker, which opens on an empty page the first
 * time and cannot be changed by an app: three steps, and a drawing of that screen with the same
 * three numbers where to tap. The words name a place and a colour, never the picker's own words,
 * since it speaks the phone's language and not the one LangQuest is in; the stick by its own, where
 * the phone says it. `restore`: a backup is looked for, not saved.
 */
export function StickSteps({ restore, name }: { restore?: boolean; name?: string | undefined }) {
  const steps = [
    t('backup.stick.places'),
    restore ? t('backup.stick.where') : name ? t('backup.stick.named', { stick: name }) : t('backup.stick.name'),
    restore ? t('backup.stick.take') : t('backup.stick.use')
  ];
  return (
    <View style={styles.all}>
      <Drawing />
      <View style={styles.steps}>
        {steps.map((step, i) => (
          <View key={step} style={styles.step}>
            <Num n={i + 1} />
            <Text style={[txt.sm, styles.words]}>{step}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Whether a stick is in, seen as it is plugged in; where the phone cannot say, only that it is needed. */
export function StickIn({ names }: { names: string[] | null }) {
  const isIn = !!names?.length;
  return (
    <View style={[styles.status, isIn ? styles.isIn : null]} accessibilityLiveRegion="polite">
      <Stick size={24} color={isIn ? TINT.greenText : C.muted} />
      <Text style={[txt.sm, styles.words, isIn ? styles.inText : null]}>{isIn ? t('backup.stick.in') : t('backup.stick.plug')}</Text>
      {isIn ? <Check size={20} color={TINT.greenText} strokeWidth={3} /> : null}
    </View>
  );
}

/** Drawn here and not one of ui/icons, which a first web visit downloads: only an iPhone shows it. */
const Stick = ({ size, color }: { size: number; color: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Rect x="6.5" y="9.5" width="11" height="12.5" rx="2.5" fill={color} />
    <Path d="M8.5 9.5V2.5h7v7" />
    <Path d="M11 5.5v.6M13.4 5.5v.6" />
  </Svg>
);

const Num = ({ n }: { n: number }) => (
  <View style={styles.num}><Text style={styles.numText} maxFontSizeMultiplier={1.3}>{formatNumber(n)}</Text></View>
);

/** The picker as it looks: its button at the top, the list of places, and the folder at the bottom. Said in the steps, so a screen reader skips it. */
function Drawing() {
  return (
    <View style={styles.phone} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.top}>
        <View style={styles.round} />
        <View style={styles.spot}><Num n={3} /><View style={styles.button} /></View>
      </View>
      <View style={styles.places}>
        <View style={styles.place}><View style={styles.dot} /><View style={styles.line} /></View>
        <View style={styles.place}><View style={styles.dot} /><View style={[styles.line, styles.short]} /></View>
        <View style={styles.place}><Stick size={20} color={C.verified} /><View style={[styles.line, styles.lit]} /><Num n={2} /></View>
      </View>
      <View style={styles.bar}>
        <View style={styles.dot} />
        <View style={styles.dot} />
        <View style={styles.spot}><Num n={1} /><Folder size={22} color={C.verified} fill={C.verified} strokeWidth={2} /></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: space.lg },
  phone: { alignSelf: 'center', width: 200, borderWidth: 2, borderColor: C.border, borderRadius: radius.xl, backgroundColor: C.bg, padding: space.md, gap: space.md },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  spot: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  round: { width: 22, height: 22, borderRadius: radius.full, backgroundColor: C.border },
  button: { width: 46, height: 24, borderRadius: radius.full, backgroundColor: C.verified },
  places: { backgroundColor: C.card, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 24 },
  dot: { width: 18, height: 18, borderRadius: radius.full, backgroundColor: C.border },
  line: { flex: 1, height: 8, borderRadius: radius.full, backgroundColor: C.border },
  short: { flex: 0, width: 60 },
  lit: { backgroundColor: C.verified },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: radius.full, paddingHorizontal: space.md, paddingVertical: space.sm },
  steps: { gap: space.md },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: C.card, borderRadius: radius.md, padding: space.md },
  isIn: { backgroundColor: TINT.green },
  inText: { color: TINT.greenText, fontWeight: '700' },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  words: { flex: 1 },
  num: { width: 22, height: 22, borderRadius: radius.full, backgroundColor: C.dark, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 13, lineHeight: 18, fontWeight: '800', color: C.white }
});
