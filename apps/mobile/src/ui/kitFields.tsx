// Fields: a text field, the search bar and Show more. Part of the kit (kit.tsx).
import { useState } from 'react';
import { Platform, Pressable, type StyleProp, StyleSheet, TextInput, type TextStyle, View } from 'react-native';
import { Text } from './text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { hasRtl, isRtl, t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { HelpBadge } from '../helpMode/helpBadge';
import { C, radius, space, target, type as T } from './theme';
import { txt } from './textStyles';
import { Ico } from './kitIcons';
import { HelpCover, IconBtn } from './kitButtons';

/**
 * A text field starts where the line of reading starts. iOS aligns an empty
 * field (its placeholder) by the text's own direction, not the app's, so in
 * right to left it is told (`emptyDirection` tells the web).
 */
function inputDirection(): TextStyle | null {
  return Platform.OS === 'ios' && isRtl() ? { textAlign: 'right' } : null;
}

/**
 * On the web a field takes its direction from what is typed, and an empty one
 * ran from the left: a long Arabic hint lost its first words (LAN-599). So an
 * empty one takes it from its hint.
 */
function emptyDirection(value: string, hint = ''): { dir: 'rtl' } | false {
  return Platform.OS === 'web' && !value && hasRtl(hint) && { dir: 'rtl' };
}

export function Field(props: {
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  secure?: boolean;
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'number-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words';
  style?: StyleProp<TextStyle>;
  /** What Enter (or the keyboard's Go) does in a one-line field: the screen's main action, where there is one. */
  onSubmit?: () => void;
  /** For the UI tests: iOS does not expose a multi-line field's placeholder. */
  testID?: string;
  /** What a screen reader calls a field with no label, when its placeholder does not say it. */
  accessibilityLabel?: string;
  /** What help mode says to type here and what it is for, where the label does not say it. */
  help?: string;
  /** The field takes the cursor when the screen opens, so typing can start at once. */
  autoFocus?: boolean;
}) {
  const name = props.label ?? props.accessibilityLabel ?? props.placeholder ?? '';
  const spot = useHelpSpot(name, props.help ?? t('help.details.field'), TYPE_HERE);
  // A password field has an eye that shows what was typed and hides it again (decision 200).
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      {props.label ? <Text style={txt.xsStrong}>{props.label}</Text> : null}
      <View style={props.secure ? [styles.secureField, mirrored() && styles.boxMirrored] : undefined}>
        <View style={props.secure ? { flex: 1 } : undefined}>
          <TextInput value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor={C.faint} editable={!spot.id}
            {...emptyDirection(props.value, props.placeholder)}
            accessibilityLabel={props.label ?? props.accessibilityLabel ?? props.placeholder}
            {...(props.onSubmit && !props.multiline ? { onSubmitEditing: props.onSubmit, returnKeyType: 'go' as const } : {})}
            {...(props.testID ? { testID: props.testID } : {})}
            {...(props.autoFocus ? { autoFocus: true } : {})}
            // A password field starts in small letters: a capital the keyboard adds unasked makes a password typed as meant come out wrong.
            multiline={props.multiline} secureTextEntry={props.secure && !shown} keyboardType={props.keyboardType} autoCapitalize={props.autoCapitalize ?? (props.secure ? 'none' : undefined)}
            {...(props.secure ? { autoCorrect: false } : {})}
            style={[props.secure ? styles.secureInput : styles.field, inputDirection(), props.multiline && { minHeight: 88, textAlignVertical: 'top', paddingTop: 14 }, props.style]} />
          <HelpCover spot={spot} label={name} />
        </View>
        {props.secure ? (
          <IconBtn name={shown ? 'eyeOff' : 'eye'} label={shown ? t('shell.kit.hidePassword') : t('shell.kit.showPassword')}
            help={t('help.details.showPassword')} onPress={() => setShown((v) => !v)} bg="transparent" color={C.muted}
            {...(props.testID ? { testID: `${props.testID}-eye` } : {})} />
        ) : null}
      </View>
    </View>
  );
}

/** A field's press while help is on: it explains itself; typing waits until help is off. */
const TYPE_HERE = () => undefined;

/** On a right-to-left page of the web, whose boxes keep `paddingLeft` at the left: a phone swaps the two sides itself. */
const mirrored = () => Platform.OS === 'web' && isRtl();

export function SearchField(props: { value: string; onChangeText: (v: string) => void; placeholder: string; testID?: string;
  /** What help mode says it finds, where the placeholder does not say it. */ help?: string;
  /**
   * A filter set from elsewhere on the screen, held in the bar as a chip
   * with its own ✕ ("Goes with FIA study guides"); words typed narrow it.
   */
  filter?: { label: string; clearLabel: string; clearHelp: string; onClear: () => void } }) {
  const spot = useHelpSpot(props.placeholder, props.help ?? t('help.details.search'), TYPE_HERE);
  return (
    <View style={[styles.search, mirrored() && styles.boxMirrored, props.filter && styles.searchFiltered, (!!props.value || !!props.filter) && { borderColor: C.primary }]}>
      <Ico name="search" size={24} color={C.muted} />
      {props.filter ? (
        <View style={[styles.searchChip, mirrored() && styles.chipMirrored]}>
          {/* The chip's words show in full, wrapping before they are cut off (decisions.md 139). */}
          <Text style={styles.searchChipLabel}>{props.filter.label}</Text>
          <IconBtn name="close" size={28} bg={C.card} color={C.primary} label={props.filter.clearLabel} help={props.filter.clearHelp} onPress={props.filter.onClear} />
        </View>
      ) : null}
      <TextInput {...(props.testID ? { testID: props.testID } : {})} value={props.value} onChangeText={props.onChangeText} placeholder={props.filter ? undefined : props.placeholder} placeholderTextColor={C.faint}
        {...emptyDirection(props.value, props.placeholder)} editable={!spot.id} autoCapitalize="none" autoCorrect={false} returnKeyType="search" accessibilityLabel={props.placeholder}
        style={[styles.searchInput, props.filter && styles.searchInputBeside, inputDirection()]} />
      {props.value ? <IconBtn name="close" label={t('shell.kit.clearSearch')} help={t('help.details.clearSearch')} onPress={() => props.onChangeText('')} bg="transparent" color={C.muted} /> : null}
      <HelpCover spot={spot} label={props.placeholder} />
    </View>
  );
}

/** "Show 25 more · 1,164 left": long lists grow on request (ADR-009). */
export function ShowMore(props: { remaining: number; step: number; onMore: () => void }) {
  const label = t('shell.kit.showMore', { count: Math.min(props.step, Math.max(props.remaining, 0)), left: formatNumber(props.remaining) });
  const spot = useHelpSpot(label, t('help.details.showMore'), props.remaining > 0 ? props.onMore : undefined);
  if (props.remaining <= 0) return null;
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" style={({ pressed }) => [styles.showMore, pressed && styles.pressed]}>
      <Text style={[txt.body, { color: C.primary, fontWeight: '600' }]}>{label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  field: { minHeight: target.primary, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, paddingHorizontal: space.lg, fontSize: T.base, color: C.dark },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.primary, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, paddingLeft: space.lg, paddingRight: space.xs },
  // A password field: the box is the row, so the eye sits inside it, after the text.
  secureField: { flexDirection: 'row', alignItems: 'center', minHeight: target.primary, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, paddingLeft: space.lg, paddingRight: space.xs },
  // The search and the password box, and the chip, from the right: in Arabic the magnifier and the password touched the box's edge (LAN-639).
  boxMirrored: { paddingLeft: space.xs, paddingRight: space.lg },
  chipMirrored: { paddingLeft: space.xs, paddingRight: space.md },
  secureInput: { minHeight: target.primary - 3, fontSize: T.base, color: C.dark },
  searchInput: { flex: 1, fontSize: T.base, color: C.dark, paddingVertical: space.md },
  searchFiltered: { paddingVertical: space.xs },
  searchInputBeside: { minWidth: target.min },
  searchChip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1, minHeight: 36, borderRadius: radius.md, backgroundColor: C.light, paddingLeft: space.md, paddingRight: space.xs, paddingVertical: 2 },
  searchChipLabel: { fontSize: T.sm, fontWeight: '700', color: C.primary, flexShrink: 1 },
  showMore: { minHeight: target.primary, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }
});
