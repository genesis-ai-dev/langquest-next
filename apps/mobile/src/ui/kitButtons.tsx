// Buttons: the one main button, the quieter ones, chips, switches, and what lights a part while help is on. Part of the kit (kit.tsx).
import { useEffect, useRef, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, type StyleProp, StyleSheet, Switch, type SwitchInstance, View, type ViewInstance, type ViewStyle } from 'react-native';
import { Text } from './text';
import type { HelpSpot } from '../helpMode/helpContext';
import { useHelpInfo, useHelpSpot } from '../helpMode/useHelpMode';
import { isRtl, t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { HelpBadge } from '../helpMode/helpBadge';
import { alwaysLtr } from './alwaysLtr';
import { lift } from './shadow';
import { C, onColor, radius, space, target, TINT, type as T } from './theme';
import { txt } from './textStyles';
import { useClearOfArrow } from './useClearOfArrow';
import { a11yState } from './a11yModel';
import { Ico, type IconName } from './kitIcons';

export type Tone = 'primary' | 'dark' | 'amber' | 'red' | 'green';
const TONES: Record<Tone, string> = { primary: C.primary, dark: C.dark, amber: onColor.amber, red: onColor.red, green: onColor.green };

/** The one main button: 56pt, filled, full width by default. */
export function PrimaryBtn(props: { label: string; onPress: () => void; disabled?: boolean; icon?: IconName; tone?: Tone; full?: boolean; busy?: boolean;
  /** What it says while `busy`, where Saving… is not what it does ("Checking…"). */ busyLabel?: string;
  /** What help mode says happens, where the label does not say it ("Continue", "Done"); else it is the screen's main thing to do. */ help?: string }) {
  const bg = TONES[props.tone ?? 'primary'];
  const off = props.disabled || props.busy;
  const spot = useHelpSpot(props.label, props.help ?? t('help.details.primary'), props.onPress);
  const onPress = spot.onPress;
  return (
    <Pressable testID="primary-action" onPress={onPress} disabled={off && !spot.id} accessibilityRole="button" accessibilityLabel={props.label} {...a11yState({ disabled: !!off, busy: !!props.busy }, 'button')}
      style={({ pressed }) => [styles.primary, { backgroundColor: off ? C.faint : bg }, props.full === false && { alignSelf: 'flex-start', paddingHorizontal: space.xl },
        !off && lift({ color: bg, opacity: 0.25, y: 5, elevation: 3 }), pressed && styles.pressed]}>
      {props.icon ? <Ico name={props.icon} size={22} color={C.white} /> : null}
      <Text style={styles.primaryLabel}>{props.busy ? props.busyLabel ?? t('common.saving') : props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A secondary action: tinted, same size as the main button. */
export function GhostBtn(props: { label: string; onPress: () => void; disabled?: boolean; icon?: IconName; full?: boolean; tone?: 'primary' | 'red' | 'amber';
  /** A spinner in place of the icon, and no second tap: what it starts is being got ready (a system picker opening). */ busy?: boolean;
  /** What help mode says it does. */ help?: string }) {
  const fg = props.tone === 'red' ? TINT.redText : props.tone === 'amber' ? TINT.amberText : C.primary;
  const bg = props.tone === 'red' ? TINT.red : props.tone === 'amber' ? TINT.amber : C.light;
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  const onPress = spot.onPress;
  const off = props.disabled || props.busy;
  return (
    <Pressable onPress={onPress} disabled={off && !spot.id} accessibilityRole="button" accessibilityLabel={props.label}
      {...a11yState({ disabled: !!off, busy: !!props.busy }, 'button')}
      style={({ pressed }) => [styles.ghost, { backgroundColor: bg }, props.full === false && { alignSelf: 'flex-start', paddingHorizontal: space.xl },
        props.disabled && { opacity: 0.5 }, pressed && styles.pressed]}>
      {props.busy ? <ActivityIndicator size="small" color={fg} /> : props.icon ? <Ico name={props.icon} size={22} color={fg} /> : null}
      <Text style={[styles.ghostLabel, { color: fg }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A 48pt outlined button for actions inside a card. */
export function SmallBtn(props: { label: string; onPress: () => void; icon?: IconName; tone?: 'primary' | 'plain' | 'dark'; disabled?: boolean;
  /** Drawn as `disabled`, but a tap still runs `onPress`: a button that cannot do its job now and says why when tapped. */
  dimmed?: boolean;
  /** What help mode says it does. */ help?: string; testID?: string }) {
  const filled = props.tone === 'primary' || props.tone === 'dark';
  const bg = props.tone === 'dark' ? C.dark : C.primary;
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  const onPress = spot.onPress;
  return (
    <Pressable testID={props.testID} onPress={onPress} disabled={props.disabled && !spot.id} accessibilityRole="button" accessibilityLabel={props.label}
      {...a11yState({ disabled: !!props.disabled }, 'button')}
      style={({ pressed }) => [styles.small, filled ? { backgroundColor: bg, borderColor: bg } : null, (props.disabled || props.dimmed) && { opacity: 0.45 }, pressed && styles.pressed]}>
      {props.icon ? <Ico name={props.icon} size={18} color={filled ? C.white : C.primary} /> : null}
      <Text style={[styles.smallLabel, { color: filled ? C.white : C.primary }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A plain text action (Show all, Undo). Still 48pt tall. */
export function LinkBtn(props: { label: string; onPress: () => void; color?: string; style?: StyleProp<ViewStyle>; accessibilityLabel?: string; expanded?: boolean;
  /** What help mode says it does. */ help?: string }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel}
      {...a11yState(props.expanded !== undefined ? { expanded: props.expanded } : undefined, 'button')}
      style={({ pressed }) => [styles.linkBtn, props.style, pressed && styles.pressed]}>
      <Text style={[txt.link, props.color ? { color: props.color } : null]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// While help is on, a greyed-out control still explains itself: why it is
// there is most worth asking when it cannot be used yet. So `disabled` only
// holds while help is off.

/**
 * The quiet links under a screen's one main button (demo ADR-032, ADR-033):
 * the less likely ways forward, one labelled tap away, never competing with
 * the main action.
 */
export function QuietLinks(props: { items: { label: string; icon: IconName; onPress: () => void;
  /** What help mode says it does; else "Another way forward, less often needed." */ help?: string }[] }) {
  return (
    <View style={styles.quietRow}>
      {/* help-each: each link does something different */}
      {props.items.map((it) => <QuietLink key={it.label} {...it} />)}
    </View>
  );
}

function QuietLink(props: { label: string; icon: IconName; onPress: () => void; help?: string }) {
  const spot = useHelpSpot(props.label, props.help ?? t('help.details.quiet'), props.onPress);
  const onPress = spot.onPress;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={4} style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}>
      <Ico name={props.icon} size={18} color={C.muted} />
      <Text style={[txt.sm, styles.quietLabel]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

export function IconBtn(props: { name: IconName; onPress: () => void; label: string; color?: string; bg?: string; size?: number; disabled?: boolean; testID?: string;
  /** What help mode says it does. */ help?: string;
  /** A spinner in place of the icon: what it starts is being got ready. */ busy?: boolean }) {
  const size = props.size ?? 48;
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  // On the web an icon names itself on hover, as a button with words would (UI audit, findings 75 and 76).
  const ref = useRef<ViewInstance>(null);
  useEffect(() => {
    if (Platform.OS === 'web') (ref.current as unknown as { setAttribute?: (k: string, v: string) => void } | null)?.setAttribute?.('title', props.label);
  }, [props.label]);
  return (
    <Pressable ref={ref} {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} disabled={props.disabled && !spot.id} accessibilityRole="button" accessibilityLabel={props.label}
      {...a11yState({ disabled: !!props.disabled, busy: !!props.busy }, 'button')} hitSlop={Math.max(0, (target.min - size) / 2)}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: props.bg ?? C.bg },
        props.disabled && { opacity: 0.4 }, pressed && styles.pressed]}>
      {props.busy ? <ActivityIndicator size="small" color={props.color ?? C.dark} /> : <Ico name={props.name} size={Math.round(size * 0.46)} color={props.color ?? C.dark} />}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A selectable pill. */
export function Chip(props: { label: string; on: boolean; onPress: () => void; icon?: IconName; count?: number; accessibilityLabel?: string;
  /** What help mode says picking it does. */ help?: string }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  const onPress = spot.onPress;
  const clear = useClearOfArrow();
  return (
    <Pressable {...clear} onPress={onPress} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')} accessibilityLabel={props.accessibilityLabel}
      // A chip is a toggle: on the web, a pressed button ("Mark, pressed"). react-native-web drops accessibilityState.selected.
      aria-pressed={props.on}
      style={({ pressed }) => [styles.chip, props.on ? { backgroundColor: C.primary, borderColor: C.primary } : null, pressed && styles.pressed]}>
      {props.icon ? <Ico name={props.icon} size={18} color={props.on ? C.white : C.primary} /> : null}
      <Text style={[styles.chipLabel, { color: props.on ? C.white : C.dark }]}>{props.count !== undefined ? t('shell.kit.chipCount', { label: props.label, number: formatNumber(props.count) }) : props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A pill of something chosen, with × to take it off; none when it must stay (`onRemove` left out). */
export function RemovableChip(props: { label: string; removeLabel: string; removeHelp?: string; onRemove?: (() => void) | undefined; disabled?: boolean }) {
  return (
    <View style={[styles.chip, styles.removable, !props.onRemove && { paddingRight: space.lg }]}>
      <Text style={[styles.chipLabel, { color: C.dark }]}>{props.label}</Text>
      {props.onRemove ? (
        <IconBtn name="close" label={props.removeLabel} {...(props.removeHelp ? { help: props.removeHelp } : {})} onPress={props.onRemove} disabled={!!props.disabled} bg="transparent" color={C.primary} size={target.min - 3} />
      ) : null}
    </View>
  );
}

/** Pills in a row that scrolls sideways (filters, a long list of places); a few tabs within a screen wrap instead (ChipWrap). */
export function ChipRow(props: { children: ReactNode }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>{props.children}</ScrollView>;
}

/**
 * A choice among a few: pills that wrap onto more lines, so every choice is
 * in sight in every language rather than one sitting past the edge (decisions.md 139).
 */
export function ChipWrap(props: { children: ReactNode }) {
  return <View style={styles.chipWrap}>{props.children}</View>;
}

/**
 * On the web a Switch is an input, a focus stop. Drawn inside a Row that is the
 * switch it would be a focusable element within a switch (axe nested-interactive,
 * the language page's "Show on the public list"): the row alone is the stop.
 * The web's Switch hands its ref to that input. Only a disabled input stops being
 * focusable (axe counts tabindex -1 as focusable), and the `disabled` prop would
 * grey the drawing, so the input itself is disabled, again after each render,
 * since React sets it back whenever the prop changes.
 */
function unfocusable(el: unknown): void {
  const input = el as { disabled?: boolean; setAttribute?: (name: string, value: string) => void } | null;
  if (!input?.setAttribute) return;
  input.disabled = true;
  input.setAttribute('tabindex', '-1');
}

export function Toggle(props: { on: boolean; onToggle: () => void; label: string; disabled?: boolean; testID?: string;
  /** What help mode says it turns on. */ help?: string;
  /** Drawn inside a row that is the switch (Row's `role="switch"`): the row explains it. */ drawnOnly?: boolean }) {
  const spot = useHelpSpot(props.label, props.help ?? (props.on ? t('help.details.switchOn') : t('help.details.switchOff')), props.drawnOnly ? undefined : props.onToggle);
  const input = useRef<SwitchInstance>(null);
  const drawnOnWeb = !!props.drawnOnly && Platform.OS === 'web';
  useEffect(() => { if (drawnOnWeb) unfocusable(input.current); });
  return (
    <View>
      <Switch {...(props.testID ? { testID: props.testID } : {})} {...(drawnOnWeb ? { ref: input } : {})} value={props.on} onValueChange={props.onToggle} disabled={props.disabled || !!spot.id} accessibilityLabel={props.label}
        trackColor={{ true: C.primary, false: C.border }} thumbColor={C.white} ios_backgroundColor={C.border}
        // Right to left on the web, react-native-web placed an on switch's knob past its track, over the row's words
        // (the Arabic film of choose-the-app-language, 2026-12-09): the app sets only the page's dir there (start.ts).
        // Drawn left to right and mirrored, the knob sits on the track's left when on, as a right-to-left phone has it.
        style={Platform.OS === 'web' && isRtl() ? styles.mirroredSwitch : undefined}
        // On the web an on switch's thumb is react-native-web's teal unless it is given its own colour.
        {...(Platform.OS === 'web' ? ({ activeThumbColor: C.white } as object) : {})} />
      <HelpCover spot={spot} label={props.label} />
    </View>
  );
}

/**
 * While help is on, over a control that is not a button (a field, a
 * switch): takes its tap so it explains itself instead of opening the
 * keyboard or switching, and lights and numbers it.
 */
export function HelpCover(props: { spot: HelpSpot<(() => void) | undefined>; label: string; inset?: boolean }) {
  if (!props.spot.id) return null;
  return (
    <Pressable onPress={props.spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} style={StyleSheet.absoluteFill}>
      <HelpBadge spot={props.spot} {...(props.inset ? { inset: true } : {})} />
    </Pressable>
  );
}

/**
 * Something that needs explaining but does nothing when tapped: a mark in
 * colour or shape, a bar, a number without its unit. While help is on it
 * lights, numbers and explains like a button; otherwise taps pass through
 * to whatever holds it. Where it sits inside a part that explains itself,
 * say what it means in that part's help instead.
 */
export function HelpInfo(props: { label: string; detail: string; children: ReactNode; style?: StyleProp<ViewStyle>; inset?: boolean }) {
  const spot = useHelpInfo(props.label, props.detail);
  return (
    <Pressable onPress={spot.id ? spot.onPress : undefined} disabled={!spot.id} accessible={!!spot.id} accessibilityLabel={spot.id ? props.label : undefined}
      style={props.style}>
      {props.children}
      <HelpBadge spot={spot} {...(props.inset ? { inset: true } : {})} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  primary: { minHeight: target.primary, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs, flexShrink: 1, maxWidth: '100%' },
  // A label longer than its button wraps inside it, never past its edge (decisions.md 139).
  primaryLabel: { color: C.white, fontSize: T.base, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  ghost: { minHeight: target.primary, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs, flexShrink: 1, maxWidth: '100%' },
  ghostLabel: { fontSize: T.base, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  small: { minHeight: target.min, borderRadius: radius.md, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: space.xs, flexShrink: 1, maxWidth: '100%' },
  smallLabel: { fontSize: T.sm, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  linkBtn: { minHeight: target.min, justifyContent: 'center' },
  quietRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  quiet: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: target.min, paddingHorizontal: space.sm, flexShrink: 1, maxWidth: '100%' },
  quietLabel: { color: C.muted, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  chip: { minHeight: target.min, borderRadius: radius.full, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.lg, flexShrink: 1 },
  // What is chosen is filled, with no edge of its own; the × is a full tap and ends the pill.
  removable: { backgroundColor: C.light, borderColor: C.light, paddingRight: 0, gap: 0 },
  chipLabel: { fontSize: T.sm, fontWeight: '700', flexShrink: 1 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  mirroredSwitch: { ...alwaysLtr, transform: [{ scaleX: -1 }] }
});
