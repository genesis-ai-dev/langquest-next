// Building blocks of the simple recording and study screens (decision 71;
// demo simple/translator.tsx Chips, StepBar, MiniAudio, Callout, Dock,
// SegCard, RecordButton). Every pressable goes through the kit or
// `useHelpSpot` (with its HelpBadge), so help mode explains it instead of pressing it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, View } from 'react-native';
import { Text } from '../ui/text';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpLoud, HelpQuiet, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Ico, PlayGlyph, Sheet, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { lift } from '../ui/shadow';
import { C, space, target, TINT, withAlpha } from '../ui/theme';
import { styles } from './blockStyles';
import { CHIP_ENDS, CHIP_GAP, CHIP_ICON, chipScale } from './chipRowModel';
import { a11yState } from '../ui/a11yModel';
import { useClearOfArrow } from '../ui/useClearOfArrow';

// ---- the chips of what is attached ---------------------------------------------------

export interface ChipItem<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  count?: number;
  hint?: string;
}

/**
 * One row of chips, the open one filled. Chips a little too wide for the screen sit closer so all show
 * (chipRowModel.ts); more than that scroll sideways, and the row keeps the open one in view.
 */
export function RefChips<T extends string>(props: { items: ChipItem<T>[]; value: T; onChange: (id: T) => void }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const xs = useRef<Partial<Record<T, number>>>({});
  const [row, setRow] = useState(0);
  const [words, setWords] = useState<Partial<Record<T, number>>>({});
  const room = chipScale(row, props.items.map((it) => words[it.id]));
  const fits = room > 0;
  const scale = room || 1;
  useEffect(() => {
    const x = fits ? 0 : xs.current[props.value];
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - space.lg), animated: !fits });
  }, [props.value, fits]);
  if (props.items.length < 2) return null;
  const chip = (it: ChipItem<T>, on: boolean) => (
    <RefChip item={it} on={on} scale={scale} onPress={() => props.onChange(it.id)} onWords={(w) => setWords((was) => (was[it.id] === w ? was : { ...was, [it.id]: w }))} />
  );
  return (
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} accessibilityRole="tablist"
      contentContainerStyle={[styles.chips, { gap: CHIP_GAP * scale, paddingHorizontal: CHIP_ENDS * scale }]} onLayout={(e) => setRow(e.nativeEvent.layout.width)}>
      {/* help-each: each tab shows something different. The open one takes a number; the others stay dim and explain when tapped (LAN-135). */}
      {props.items.map((it) => (
        <View key={it.id} onLayout={(e) => {
          const x = e.nativeEvent.layout.x;
          xs.current[it.id] = x;
          if (!fits && it.id === props.value && x > space.lg) scroll.current?.scrollTo({ x: x - space.lg, animated: false });
        }}>
          {it.id === props.value ? chip(it, true) : <HelpQuiet>{chip(it, false)}</HelpQuiet>}
        </View>
      ))}
    </ScrollView>
  );
}

function RefChip<T extends string>(props: { item: ChipItem<T>; on: boolean; scale: number; onPress: () => void; /** How wide its words are. */ onWords: (width: number) => void }) {
  const it = props.item;
  const label = it.count ? t('recording.parts.chipCount', { label: it.label, n: formatNumber(it.count) }) : it.label;
  const spot = useHelpSpot(label, it.hint, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="tab" {...a11yState({ selected: props.on }, 'tab')} aria-selected={props.on} accessibilityLabel={label}
      style={({ pressed }) => [styles.chip, { gap: CHIP_GAP * props.scale, paddingHorizontal: CHIP_ENDS * props.scale }, props.on && styles.chipOn, pressed && styles.pressed]}>
      <Ico name={it.icon} size={CHIP_ICON} color={props.on ? C.white : C.dark} />
      <Text style={[styles.chipLabel, props.on && { color: C.white }]} onLayout={(e) => props.onWords(e.nativeEvent.layout.width)}>{label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- round buttons ----------------------------------------------------------------------

/** A round button with an icon (and a word under it when given), 48pt. */
function RoundBtn(props: {
  icon: IconName; label: string; hint?: string; onPress: () => void; disabled?: boolean; word?: string;
  tone?: 'plain' | 'amber' | 'white';
}) {
  const spot = useHelpSpot(props.label, props.hint, props.onPress);
  const fg = props.tone === 'amber' ? TINT.amberText : C.dark;
  return (
    <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" accessibilityLabel={props.label}
      {...a11yState({ disabled: !!props.disabled }, 'button')}
      style={({ pressed }) => [styles.round, props.tone === 'white' && { borderColor: C.card },
        props.disabled && styles.off, pressed && styles.pressed]}>
      <Ico name={props.icon} size={props.word ? 16 : 20} color={fg} strokeWidth={2.4} />
      {props.word ? <Text style={[styles.roundWord, { color: fg }]}>{props.word}</Text> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** Back 10 seconds: the circular arrow with "10" under it. */
export function Back10(props: { onPress: () => void; disabled?: boolean; tone?: 'plain' | 'white' }) {
  return <RoundBtn icon="restart" word={formatNumber(10)} label={t('common.backTenSeconds')} hint={t('recording.player.back10Help')} onPress={props.onPress} disabled={props.disabled} tone={props.tone ?? 'plain'} />;
}

/** The big round play button of a small player. */
export function PlayBtn(props: { playing: boolean; available: boolean; label: string; onPress: () => void; size?: number; disabled?: boolean; none?: boolean;
  /** Played, and no sound yet: a spinner in place of Pause. */ loading?: boolean }) {
  const size = props.size ?? target.min;
  const spot = useHelpSpot(props.playing ? t('common.pause') : props.label, t('recording.player.playHelp'), props.onPress);
  const off = !props.available || props.disabled;
  const clear = useClearOfArrow();
  return (
    <Pressable {...clear} onPress={spot.onPress} disabled={off} accessibilityRole="button"
      accessibilityLabel={props.none ? t('recording.player.noAudio') : !props.available ? t('recording.player.notOnDevice') : props.playing ? t('common.pause') : props.label}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: off ? C.faint : C.primary, alignItems: 'center', justifyContent: 'center' },
        pressed && styles.pressed]}>
      {props.available && !props.none ? <PlayGlyph playing={props.playing} loading={!!props.loading} size={Math.round(size * 0.38)} color={C.white} strokeWidth={2.4} fill={C.white} />
        : <Ico name={props.none ? 'play' : 'download'} size={Math.round(size * 0.38)} color={C.white} strokeWidth={2.4} fill={props.none ? C.white : undefined} />}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * The small player (demo MiniAudio): play, a title and a line under it,
 * Back 10 seconds, and Note when a note can be left at this moment.
 */
export function MiniPlayer(props: {
  title: string; sub?: string; playing: boolean; available: boolean; onToggle: () => void; onBack10: () => void; backDisabled?: boolean;
  onNote?: () => void; right?: ReactNode; style?: object; bare?: boolean; error?: string; none?: boolean; loading?: boolean;
  /** In place of the line under the title: a picker beside the time, when there is a choice to make. */
  under?: ReactNode;
}) {
  return (
    <View style={[!props.bare && styles.mini, props.style]}>
      <View style={styles.miniRow}>
        {/* Play takes a number while help is on, wherever the player sits; the rest stay dim and explain when tapped (LAN-135). */}
        <HelpLoud><PlayBtn playing={props.playing} loading={!!props.loading} available={props.available} label={t('recording.player.playTitle', { title: props.title })} onPress={props.onToggle} {...(props.none ? { none: true } : {})} /></HelpLoud>
        <HelpQuiet>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.miniTitle} numberOfLines={2}>{props.title}</Text>
          {props.under ?? (props.sub ? <Text style={txt.smMuted}>{props.sub}</Text> : null)}
        </View>
        {props.right}
        <Back10 onPress={props.onBack10} disabled={props.backDisabled ?? !props.available} />
        {props.onNote ? <RoundBtn icon="note" word={t('recording.player.note')} label={t('recording.player.addNoteHere')} hint={t('recording.player.noteHelp')} tone="amber" onPress={props.onNote} /> : null}
        </HelpQuiet>
      </View>
      {props.error ? <Text accessibilityRole="alert" style={txt.error}>{props.error}</Text> : null}
    </View>
  );
}

/** The passage docked at the bottom of the study (demo Dock). */
export function Dock(props: { title: string; sub: string; playing: boolean; available: boolean; onToggle: () => void; onBack10: () => void; backDisabled?: boolean; none?: boolean }) {
  return (
    <View style={styles.dock}>
      <PlayBtn playing={props.playing} available={props.available} label={t('recording.player.playTitle', { title: props.title })} onPress={props.onToggle} {...(props.none ? { none: true } : {})} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.miniTitle} numberOfLines={2}>{props.title}</Text>
        <Text style={txt.smMuted} numberOfLines={2}>{props.sub}</Text>
      </View>
      <Back10 onPress={props.onBack10} disabled={props.backDisabled} tone="white" />
    </View>
  );
}

// ---- rows and buttons --------------------------------------------------------------------

/** A row in a card with a pale play tile at the left (Earlier): the tile plays, the row says what it is. */
export function PlayRow(props: { title: string; sub: string; playing: boolean; available: boolean; onToggle: () => void; last?: boolean; error?: string; loading?: boolean }) {
  const spot = useHelpSpot(props.playing ? t('common.pause') : t('recording.player.playTitle', { title: props.title }), props.sub, props.onToggle);
  return (
    <Pressable onPress={spot.onPress} disabled={!props.available} accessibilityRole="button"
      accessibilityLabel={props.available
        ? t(props.playing ? 'recording.player.pauseRow' : 'recording.player.playRow', { title: props.title, sub: props.sub })
        : t('recording.player.rowNotOnDevice', { title: props.title })}
      style={({ pressed }) => [styles.playRow, !props.last && styles.rowBorder, pressed && styles.pressed]}>
      <View style={styles.playTile}>
        {props.available ? <PlayGlyph playing={props.playing} loading={!!props.loading} size={22} color={C.primary} strokeWidth={2.4} fill={C.primary} />
          : <Ico name="download" size={22} color={C.faint} strokeWidth={2.4} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle}>{props.title}</Text>
        <Text style={txt.smMuted}>{props.sub}</Text>
        {props.error ? <Text style={txt.error}>{props.error}</Text> : null}
      </View>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A dashed button for adding something ("+ Add a note"). */
export function DashedBtn(props: { label: string; icon?: IconName; onPress: () => void; hint?: string; disabled?: boolean; style?: object }) {
  const spot = useHelpSpot(props.label, props.hint, props.onPress);
  return (
    <Pressable onPress={spot.onPress} disabled={props.disabled} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.dashed, props.disabled && styles.off, props.style, pressed && styles.pressed]}>
      <Ico name={props.icon ?? 'plus'} size={20} color={C.primary} />
      <Text style={[styles.dashedLabel]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- callouts ----------------------------------------------------------------------------

type CalloutTone = 'amber' | 'brand' | 'green' | 'gray';
const CALLOUT_TONE: Record<CalloutTone, { bg: string; ink: string }> = {
  amber: { bg: TINT.amber, ink: TINT.amberText },
  brand: { bg: C.light, ink: C.primary },
  green: { bg: TINT.green, ink: TINT.greenText },
  gray: { bg: TINT.gray, ink: TINT.grayText }
};

/** A box in the step's text ("Stop here." on amber): an icon, the word in bold, then the text. */
export function Callout(props: { icon: IconName; label: string; tone: CalloutTone; children: ReactNode }) {
  const tone = CALLOUT_TONE[props.tone];
  return (
    <View style={[styles.callout, { backgroundColor: tone.bg }]}>
      <Ico name={props.icon} size={22} color={tone.ink} />
      <Text style={[styles.reading, { flex: 1 }]}>
        <Text style={{ fontWeight: '800' }}>{t('recording.parts.calloutLabel', { label: props.label })} </Text>{props.children}
      </Text>
    </View>
  );
}

// ---- steps ---------------------------------------------------------------------------------

/** ‹ "2/6 Setting the stage ▾" ›: the step bar of a guide with steps (demo StepBar). */
export function StepNav(props: { index: number; count: number; title: string; onPrev: () => void; onNext: () => void; onList: () => void }) {
  const list = useHelpSpot(t('recording.steps.all'), t('recording.steps.allHelp'), props.onList);
  const first = props.index <= 0;
  const last = props.index >= props.count - 1;
  return (
    <View style={styles.stepNav}>
      <RoundBtn icon="arrowL" label={t('recording.steps.previous')} hint={t('recording.steps.previousHelp')} onPress={props.onPrev} disabled={first} />
      <Pressable onPress={list.onPress} accessibilityRole="button" accessibilityLabel={t('recording.steps.navLabel', { n: formatNumber(props.index + 1), total: formatNumber(props.count), title: props.title })}
        style={({ pressed }) => [styles.stepBox, pressed && styles.pressed]}>
        <Text style={styles.stepCount}>{t('recording.steps.count', { n: formatNumber(props.index + 1), total: formatNumber(props.count) })}</Text>
        <Text style={styles.stepTitle} numberOfLines={1}>{props.title}</Text>
        <Ico name="down" size={20} color={C.muted} />
        <HelpBadge spot={list} />
      </Pressable>
      {/* Plain like ‹: a filled › looked like Done with this step, and moving on with it left steps unmarked (UI audit, finding 40). */}
      <RoundBtn icon="right" label={t('recording.steps.next')} hint={t('recording.steps.nextHelp')} onPress={props.onNext} disabled={last} />
    </View>
  );
}

interface StepListItem { title: string; phase?: string; done: boolean }

/** Every step, grouped by its part of the method, with done marks; a tap opens one (demo StudySteps). */
export function StepsSheet(props: { title: string; sub?: string; steps: StepListItem[]; current: number; onPick: (i: number) => void; onClose: () => void; children?: ReactNode }) {
  const groups: { phase: string; items: { s: StepListItem; i: number }[] }[] = [];
  props.steps.forEach((s, i) => {
    const phase = s.phase ?? '';
    const last = groups[groups.length - 1];
    if (last && last.phase === phase) last.items.push({ s, i });
    else groups.push({ phase, items: [{ s, i }] });
  });
  return (
    <Sheet visible title={props.title} {...(props.sub ? { sub: props.sub } : {})} onClose={props.onClose}>
      {groups.map((g, gi) => (
        <View key={`${g.phase}-${gi}`} style={{ gap: 2 }}>
          {g.phase ? <Text style={[txt.label, { paddingHorizontal: space.xs, paddingBottom: space.xs }]}>{g.phase}</Text> : null}
          {g.items.map(({ s, i }) => (
            <HelpRow key={i} of="recording.step">
              <StepRow n={i + 1} title={s.title} state={s.done ? 'done' : i === props.current ? 'now' : 'later'} onPress={() => props.onPick(i)} />
            </HelpRow>
          ))}
        </View>
      ))}
      {props.children}
    </Sheet>
  );
}

function StepRow(props: { n: number; title: string; state: 'done' | 'now' | 'later'; onPress: () => void }) {
  // The mark beside the title (a green tick when done, the number filled when open now) is said in its line.
  const spot = useHelpSpot(props.title, t(props.state === 'done' ? 'recording.steps.openDoneHelp' : props.state === 'now' ? 'recording.steps.openNowHelp' : 'recording.steps.openHelp'), props.onPress);
  const now = props.state === 'now';
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: now }, 'button', 'current')}
      accessibilityLabel={t(props.state === 'done' ? 'recording.steps.rowDone' : now ? 'recording.steps.rowNow' : 'recording.steps.row', { n: formatNumber(props.n), title: props.title })}
      style={({ pressed }) => [styles.stepRow, now && { backgroundColor: C.light }, pressed && styles.pressed]}>
      <View style={[styles.stepMark, props.state === 'done' ? { backgroundColor: C.green, borderColor: C.green } : now ? { backgroundColor: C.primary, borderColor: C.primary } : null]}>
        {props.state === 'done' ? <Ico name="check" size={16} color={C.white} strokeWidth={3} />
          : <Text style={[txt.xsStrong, { color: now ? C.white : C.muted, fontWeight: '800' }]}>{formatNumber(props.n)}</Text>}
      </View>
      <Text style={[txt.body, { flex: 1, fontWeight: now ? '800' : '600' }]}>{props.title}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- the recorder ---------------------------------------------------------------------------

/** The big red record button with its pale halo (ADR-028): a stop square while recording. */
export function RecordBtn(props: { size?: number; recording: boolean; onPress: () => void; disabled?: boolean;
  /** What help mode says it does, where it is not a recording's parts (microphone setup). */ help?: string }) {
  const size = props.size ?? 72;
  const halo = Math.round(size * 0.14);
  const spot = useHelpSpot(props.recording ? t('common.stopRecording') : t('common.record'),
    props.help ?? (props.recording ? t('recording.recordButton.stopHelp') : t('recording.recordButton.recordHelp')), props.onPress);
  const off = props.disabled && !props.recording;
  return (
    <View style={{ padding: halo, borderRadius: (size + halo * 2) / 2, backgroundColor: withAlpha(C.red, off ? 0.06 : 0.14) }}>
      <Pressable testID="record-button" onPress={spot.onPress} disabled={off} accessibilityRole="button" accessibilityLabel={props.recording ? t('common.stopRecording') : t('common.record')}
        {...a11yState({ disabled: !!off }, 'button')}
        style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' },
          off && { opacity: 0.45 }, !off && lift({ color: C.red, opacity: 0.3, radius: 10, y: 4, elevation: 3 }), pressed && { transform: [{ scale: 0.95 }] }]}>
        {props.recording
          ? <View style={{ width: size * 0.3, height: size * 0.3, borderRadius: size * 0.06, backgroundColor: C.white }} />
          : <Ico name="mic" size={Math.round(size * 0.42)} color={C.white} />}
        <HelpBadge spot={spot} />
      </Pressable>
    </View>
  );
}

/** A part card's round mark: a green check when recorded, the brand mic when next, red while recording. */
export function PartMark(props: { state: 'done' | 'next' | 'recording' }) {
  const bg = props.state === 'done' ? C.green : props.state === 'recording' ? C.red : C.primary;
  return (
    <View style={[styles.partMark, { backgroundColor: bg }]}>
      {props.state === 'done' ? <Ico name="check" size={18} color={C.white} strokeWidth={3} /> : <Ico name="mic" size={16} color={C.white} />}
    </View>
  );
}

