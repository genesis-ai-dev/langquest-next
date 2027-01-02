// The simple Map's parts (decision 71; demo Map and MapBook in
// ng-langquest-ux src/simple/translator.tsx): the "Next" card, the testament
// pills, a book as one row with a bar and a count, a chapter tile in three
// states marked as well as coloured, and the quiet "Filter" link that keeps
// the filters and the full key one tap deeper. Every press goes through help
// mode. Also passages as rows, each with its disc and marks, and the filter
// sheet and the filter showing above a list, which a language's map and a
// book's both use (screens/map.tsx).
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Text } from '../ui/text';
import type { ChapterStage } from '../reference/canon';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber, wholeSentences } from '../i18n/format';
import { Ico, type IconName } from '../ui/kit';
import { C, onColor, pressedShade, radius, space, target, TINT, type as T, withAlpha } from '../ui/theme';
import { a11yState } from '../ui/a11yModel';
import { unitTitle, unitTitleRecording, type KindDef, type LanguageState, type PassageGlance } from '@langquest-next/core';
import type { Ctx } from '../shell/ctx';
import { passageSummary } from '../i18n/coreText';
import { MAP_FILTERS, type MapFilter } from '../reference/canon';
import { Badge, Chip, Group, IconBtn, Row, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { ChangedMark } from '../breakup/earlier';
import { KeyMark } from '../keyTerms/KeyMarks';
import { badgeCounts, pathCount, type HasStudy } from '../passage/pathCountModel';
import { PassageMarks } from '../passage/PassageMarks';
import { hasStepMarks, stepMarksHelp } from '../passage/stepMarksModel';
import { useHasStudy } from '../study/useHasStudy';
import { filterLabel, sentences, type Entry } from './mapModel';
import { PassageSaveButton } from './NearbySave';
import { OFFERS_OFFLINE } from '../sync/offersOffline';
import { TitlePlay } from './TitlePlay';

/** What the "Next" disc's icon says is to be done there, for help mode (rule 3). */
function nextIconLine(icon: IconName): string | null {
  switch (icon) {
    case 'mic': return t('map.parts.nextMicHelp');
    case 'check': return t('map.parts.nextCheckHelp');
    case 'chat': return t('map.parts.nextChatHelp');
    case 'globe': return t('map.parts.nextGlobeHelp');
    default: return null;
  }
}

/** "Next: Luke 15:1–7": this person's next passage, one tap from the map (demo Map). */
export function NextLink(props: { title: string; icon: IconName; onPress: () => void }) {
  const label = t('map.parts.next', { title: props.title });
  const spot = useHelpSpot(label, wholeSentences(t('map.parts.nextHelp'), nextIconLine(props.icon)), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.next, pressed && styles.pressed]}>
      <View style={styles.nextDisc}><Ico name={props.icon} size={22} color={C.white} /></View>
      <Text style={styles.nextText}>{label}</Text>
      <Ico name="right" size={22} color={C.muted} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** Two (or more) pills sharing the width, one lit: Old Testament, New Testament. */
export function Pills<K extends string>(props: { items: { id: K; label: string }[]; on: K; onPick: (id: K) => void }) {
  return (
    <View style={styles.pills}>
      {props.items.map((it) => (
        <HelpRow key={it.id} of="map.testament">
          <Pill label={it.label} on={it.id === props.on} onPress={() => props.onPick(it.id)} />
        </HelpRow>
      ))}
    </View>
  );
}

function Pill(props: { label: string; on: boolean; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('map.parts.pillHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')}
      style={({ pressed }) => [styles.pill, props.on && styles.pillOn, pressed && styles.pressed]}>
      <Text style={[styles.pillText, props.on && { color: C.white }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** What a book's row says in help mode: it opens its chapters, and what its bar and count mean (rule 3). */
function bookLine(p: { total: number; recorded: number; count?: string }, shown: string): string {
  if (p.count !== undefined) return wholeSentences(t('map.parts.bookHelp'), t('map.parts.barHelp'), t('map.parts.matchHelp'));
  if (p.recorded === 0) return wholeSentences(t('map.parts.bookHelp'), t('map.parts.notStartedHelp'));
  return wholeSentences(t('map.parts.bookHelp'), t('map.parts.barHelp'),
    t('map.parts.countHelp', { shown, recorded: formatNumber(p.recorded), total: formatNumber(p.total) }));
}

/** The book names' column of one list: as wide as its widest name, so every bar starts in one place. */
const NameColumn = createContext<{ width: number; fit: (e: LayoutChangeEvent) => void } | null>(null);

/**
 * A list of books whose bars line up: each name is as wide as the widest one
 * ("1 Thessalonians" no longer pushes its bar right of the others'). The
 * widest still takes at most half the row and wraps there (LAN-56).
 */
export function BookColumn(props: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  const column = useMemo(() => ({
    width, fit: (e: LayoutChangeEvent) => { const w = Math.ceil(e.nativeEvent.layout.width); setWidth((x) => (w > x ? w : x)); }
  }), [width]);
  return <NameColumn.Provider value={column}>{props.children}</NameColumn.Provider>;
}

/** A book's name, as wide as the widest in its list (BookColumn). */
function BookName(props: { name: string }) {
  const column = useContext(NameColumn);
  return <Text onLayout={column?.fit} style={[styles.bookName, column?.width ? { minWidth: column.width } : null]}>{props.name}</Text>;
}

/**
 * One book: its name, a bar, and "25/97" (demo Map). A book nobody started
 * shows an empty bar and no count. Done passages lead the bar in green.
 */
export function BookBar(props: {
  name: string; total: number; recorded: number; done: number; count?: string;
  last: boolean; current?: boolean; accessibilityLabel: string; onPress: () => void; testID?: string;
  /** Not broken up yet (decision 74): said in place of the bar. */
  waiting?: boolean;
}) {
  const pct = (n: number) => `${props.total ? Math.min(100, (n / props.total) * 100) : 0}%` as const;
  const count = props.count ?? (props.recorded > 0 ? t('map.parts.bookCount', { recorded: formatNumber(props.recorded), total: formatNumber(props.total) }) : '');
  const spot = useHelpSpot(props.name, props.waiting ? t('map.parts.waitingHelp') : bookLine(props, count), props.onPress);
  if (props.waiting) {
    return (
      <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel}
        style={({ pressed }) => [styles.book, !props.last && styles.bookBorder, pressed && styles.pressed]}>
        <BookName name={props.name} />
        <Text style={[styles.waiting]}>{t('map.waiting')}</Text>
        <HelpBadge spot={spot} />
      </Pressable>
    );
  }
  return (
    <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel}
      {...a11yState(props.current ? { selected: true } : undefined, 'button', 'current')}
      style={({ pressed }) => [styles.book, !props.last && styles.bookBorder, props.current && { backgroundColor: C.light }, pressed && styles.pressed]}>
      <BookName name={props.name} />
      <View style={styles.track}>
        <View style={{ width: pct(props.done), backgroundColor: C.green }} />
        <View style={{ width: pct(props.recorded - props.done), backgroundColor: C.primary }} />
      </View>
      <Text style={styles.bookCount} numberOfLines={1}>{count}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** How a chapter tile looks in each of its three states (and "no passage", rare). */
const STAGE: Record<ChapterStage, { bg: string; fg: string; border: string }> = {
  done: { bg: TINT.green, fg: TINT.greenText, border: TINT.green },
  started: { bg: C.light, fg: C.primary, border: C.light },
  new: { bg: C.card, fg: C.muted, border: C.border },
  none: { bg: TINT.gray, fg: C.faint, border: TINT.gray }
};

/**
 * A chapter: done (green, ✓), started (brand, •), not started (white). Marked as well as coloured.
 * `help`: what help mode says it does and what its marks mean; a chapter with no passage explains itself too.
 *
 * With its download button (`below`), the tile is one card holding two buttons side by side: the number opens the
 * chapter, and the strip under it, with a ground and a line of its own, is the download button from edge to edge.
 * The button used to sit inside the tile's own button, so the two looked like one, a tap just beside the disc opened
 * the chapter, and VoiceOver could not reach the disc (Carl, 2026-12-02). Each part shows its own press.
 */
export function ChapterTileView(props: {
  n: number; stage: ChapterStage; dim: boolean; current: boolean; disabled: boolean; label: string; corner?: ReactNode; onPress: () => void; testID?: string; help?: string;
  /** The chapter's download button (decisions.md 166), drawn to fill the strip under the number (`DownloadButton`'s `fill`). */
  below?: ReactNode;
}) {
  // Outside the filter: a flat grey ground and a readable number, never faded to a ghost (UI audit, finding 125).
  const look = props.dim ? { bg: TINT.gray, fg: C.muted, border: TINT.gray } : STAGE[props.stage];
  const spot = useHelpSpot(t('map.parts.chapter', { n: formatNumber(props.n) }), props.help ?? t('map.parts.chapterHelp'), props.onPress);
  const card = [styles.tile, { backgroundColor: look.bg, borderColor: look.border, opacity: props.dim ? 0.6 : 1 }, props.current && styles.tileCurrent];
  const face = (
    <>
      <Text style={[styles.tileNumber, { color: look.fg }]} maxFontSizeMultiplier={1.5}>{formatNumber(props.n)}</Text>
      {props.stage === 'done' ? <Ico name="check" size={16} color={props.dim ? C.muted : onColor.green} strokeWidth={3} />
        : props.stage === 'started' ? <View style={styles.tileDot} />
        : <View style={{ height: 16 }} />}
    </>
  );
  const open = {
    onPress: spot.onPress, disabled: props.disabled && !spot.id, accessibilityRole: 'button' as const, accessibilityLabel: props.label,
    ...a11yState({ disabled: props.disabled, selected: props.current }, 'button', 'current')
  };
  if (!props.below) {
    return (
      <Pressable {...(props.testID ? { testID: props.testID } : {})} {...open} style={({ pressed }) => [...card, pressed && { transform: [{ scale: 0.95 }] }]}>
        {face}
        {props.corner}
        <HelpBadge spot={spot} />
      </Pressable>
    );
  }
  // A white tile's strip is the screen's ground; a coloured one's is its colour lightened, both under a line of the tile's own.
  const white = look.bg === C.card;
  const strip = { backgroundColor: white ? C.bg : withAlpha(C.white, 0.55), borderTopColor: white ? C.border : withAlpha(look.fg, 0.16) };
  // The strip's lower corners follow the card's, inside its border.
  const inner = radius.lg - (props.current ? TILE_CURRENT_BORDER : TILE_BORDER);
  return (
    <View {...(props.testID ? { testID: props.testID } : {})} style={[...card, styles.tileSplit]}>
      <Pressable {...open} style={({ pressed }) => [styles.tileOpen, pressed && styles.partPressed]}>
        {face}
        <HelpBadge spot={spot} />
      </Pressable>
      <View style={[styles.tileStrip, strip, { borderBottomLeftRadius: inner, borderBottomRightRadius: inner }]}>{props.below}</View>
      {props.corner}
    </View>
  );
}

/** The tile's outline, and the brand outline round the chapter open beside the map. */
const TILE_BORDER = 1.5;
const TILE_CURRENT_BORDER = 3;

/** The short key under a book's chapters: "✓ Done • Started". Each tile's download button says its own state (decisions.md 166). */
export function ShortKey() {
  return (
    <View style={styles.key} accessible accessibilityLabel={t('map.parts.keyLabel')}>
      <View style={styles.keyItem}><Ico name="check" size={16} color={onColor.green} strokeWidth={3} /><Text style={styles.keyText}>{t('map.key.done')}</Text></View>
      <View style={styles.keyItem}><View style={styles.tileDot} /><Text style={styles.keyText}>{t('map.key.started')}</Text></View>
    </View>
  );
}

/** One line of the full key: a small tile in that state, and what it means. */
function KeyLine(props: { stage: ChapterStage; label: string; sub?: string }) {
  const look = STAGE[props.stage];
  return (
    <View style={styles.keyLine}>
      <View style={[styles.keyTile, { backgroundColor: look.bg, borderColor: look.border }]}>
        {props.stage === 'done' ? <Ico name="check" size={12} color={onColor.green} strokeWidth={3} />
          : props.stage === 'started' ? <View style={[styles.tileDot, { width: 6, height: 6, marginVertical: 0 }]} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.keyLabel}>{props.label}</Text>
        {props.sub ? <Text style={styles.keyText}>{props.sub}</Text> : null}
      </View>
    </View>
  );
}

/** The full key, one tap deeper under Filter: the three states and what "started" covers. The download buttons' marks have a key of their own (sync/offline.tsx `DownloadKey`). */
export function FullKey(props: { none: boolean }) {
  return (
    <View style={{ gap: space.sm }}>
      <KeyLine stage="done" label={t('map.key.done')} sub={t('map.key.doneSub')} />
      <KeyLine stage="started" label={t('map.key.started')} sub={t('map.key.startedSub')} />
      <KeyLine stage="new" label={t('map.key.notStarted')} sub={t('map.key.notStartedSub')} />
      {props.none ? <KeyLine stage="none" label={t('map.key.noPassage')} sub={t('map.key.noPassageSub')} /> : null}
    </View>
  );
}

/** A quiet link with an icon (Filter, Edit passages): the less likely way on, 48pt. */
export function QuietIconLink(props: { icon: IconName; label: string; onPress: () => void; detail?: string; color?: string }) {
  const spot = useHelpSpot(props.label, props.detail, props.onPress);
  const color = props.color ?? C.muted;
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}>
      <Ico name={props.icon} size={18} color={color} />
      <Text style={[styles.quietText, { color, flexShrink: 1 }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/**
 * Where a passage stands as one glyph: not started, recording, recorded (how
 * many of its page's numbered steps are behind it, "2/6"), done. Never colour
 * alone. No number while its study guide is being looked up (`study` null):
 * one that then changed would say the passage had moved.
 */
function PassageDisc(props: { s: PassageGlance; study: HasStudy }) {
  const s = props.s;
  if (s.done) return <View style={[styles.disc, { backgroundColor: onColor.green }]}><Ico name="check" size={22} color={C.white} /></View>;
  if (!s.recorded) {
    return (
      <View style={[styles.disc, { borderWidth: 2, borderStyle: 'dashed', borderColor: s.drafting ? C.primary : C.border }]}>
        <Ico name="mic" size={18} color={s.drafting ? C.primary : C.faint} />
      </View>
    );
  }
  const feedback = s.awaitingResponse.length > 0;
  const count = props.study === null ? null : pathCount(s, props.study);
  return (
    <View style={[styles.disc, { borderWidth: 3, borderColor: feedback ? C.amber : C.primary, backgroundColor: feedback ? TINT.amber : C.light }]}>
      {feedback ? <Ico name="chat" size={18} color={TINT.amberText} />
        : count ? <Text style={[txt.xsStrong, { color: C.dark }]}>{formatNumber(count.behind)}/{formatNumber(count.total)}</Text> : null}
    </View>
  );
}

/** What a passage's row says in help mode: it opens, and what each mark on it means (rule 3). */
function rowHelp(s: PassageGlance, o: { study: HasStudy; mine: boolean; changed: boolean; keyMark: boolean }): string {
  const count = o.study === null ? null : pathCount(s, o.study);
  const disc = s.done ? t('map.row.doneHelp')
    : !s.recorded ? (s.drafting ? t('map.row.draftingHelp') : t('map.row.notRecordedHelp'))
    : s.awaitingResponse.length > 0 ? t('map.row.feedbackHelp')
    : count ? t('map.row.stepsHelp', { cleared: formatNumber(count.behind), steps: formatNumber(count.total) }) : null;
  return wholeSentences(
    t('map.row.openHelp'), disc,
    o.mine ? t('map.row.forYouHelp') : null,
    o.changed ? t('map.marks.changedHelp') : null,
    o.keyMark ? t('keyTerms.marks.rowHelp') : null,
    hasStepMarks(s) ? stepMarksHelp(s) : null
  );
}

type Has = { has(unitId: string): boolean };
const NONE: Has = new Set<string>();

/** Passages as a card of rows, on every list of the Map: its search, an outline's sections, a book, a chapter's parts. */
export function PassageRows(props: {
  ctx: Ctx; state: LanguageState; kinds: KindDef[]; entries: readonly Entry[]; onOpen: (e: Entry) => void;
  /** Passages with something for this person; whose divisions changed since they were recorded; with a key word that has a new word. */
  mine: Has; changed?: Has; keyMarks?: Has;
}) {
  const { ctx, entries, changed = NONE, keyMarks = NONE } = props;
  // Looked up only for the rows whose badge has a number.
  const study = useHasStudy(ctx, entries.filter((e) => badgeCounts(e.s)).map((e) => e.unitId));
  return (
    <Group>
      {entries.map((e, i) => (
        <HelpRow key={e.unitId} of="map.passage">
          <PassageRow ctx={ctx} state={props.state} kinds={props.kinds} e={e} study={study(e.unitId)} last={i === entries.length - 1} onPress={() => props.onOpen(e)}
            mine={props.mine.has(e.unitId)} changed={changed.has(e.unitId)} keyMark={keyMarks.has(e.unitId)} />
        </HelpRow>
      ))}
    </Group>
  );
}

function PassageRow(props: { ctx: Ctx; state: LanguageState; kinds: KindDef[]; e: Entry; study: HasStudy; mine: boolean; last: boolean; onPress: () => void; changed?: boolean;
  /** A key word here has a new word, said after its newest version (docs/decisions/2026-12-02-key-word-change-flags.md). */
  keyMark?: boolean }) {
  const { e, ctx } = props;
  const me = ctx.session.actorId;
  const title = unitTitle(props.state, e.unitId);
  const summary = passageSummary(e.s, props.kinds, me, (id) => ctx.name(id, true));
  const beside = useOpenDetail();
  const marks = hasStepMarks(e.s);
  // With the step marks at the end too, "for you" goes under the title so the title keeps its room.
  const badgeBelow = !!props.mine && marks;
  // Its title as the team said it (LAN-48), before its download button.
  const play = unitTitleRecording(props.state, e.unitId) ? <TitlePlay ctx={ctx} state={props.state} unitId={e.unitId} /> : null;
  return (
    <Row testID={`row-${e.unitId}`} label={title} sub={summary} last={props.last} onPress={props.onPress}
      help={rowHelp(e.s, { study: props.study, mine: props.mine, changed: !!props.changed, keyMark: !!props.keyMark })}
      {...(props.keyMark ? { afterLabel: <KeyMark size={24} inline /> } : {})}
      current={beside?.screen === 'passage_record' && beside.params['unitId'] === e.unitId}
      accessibilityLabel={sentences([title, summary, ...(props.mine ? [t('map.forYou')] : []), ...(props.changed ? [t('map.changedSinceRecorded')] : []), ...(props.keyMark ? [t('keyTerms.marks.label')] : [])])}
      {...(props.mine && !badgeBelow ? { badge: t('map.forYou'), badgeTone: 'amber' as const } : {})}
      {...(badgeBelow ? { below: <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}><Badge label={t('map.forYou')} tone="amber" /></View> } : {})}
      leading={(
        <View>
          <PassageDisc s={e.s} study={props.study} />
          {props.mine ? <View style={styles.discDot} /> : null}
          {props.changed ? <ChangedMark /> : null}
        </View>
      )}
      {...(OFFERS_OFFLINE ? {
        // Its download button at the end, beside the step marks (decisions.md 166).
        right: marks && <PassageMarks s={e.s} />,
        // Or, offline with a teammate in range who holds it, the button that saves it from their phone (2026-11-30).
        action: (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {play}
            <PassageSaveButton ctx={ctx} languageId={ctx.params['languageId'] ?? ctx.languageId} unitId={e.unitId} what={title} testID={`download-${e.unitId}`} />
          </View>
        )
      } : { ...(marks ? { right: <PassageMarks s={e.s} /> } : {}), ...(play ? { action: play } : {}) })} />
  );
}

/** What picking a filter shows, as help mode says it. */
function filterHelp(f: MapFilter): string {
  switch (f) {
    case 'all': return t('map.filter.allHelp');
    case 'feedback': return t('map.filter.feedbackHelp');
    case 'waiting': return t('map.filter.waitingHelp');
    case 'review': return t('map.filter.reviewHelp');
    case 'done': return t('map.filter.doneHelp');
    case 'todo': return t('map.filter.todoHelp');
  }
}

/**
 * The filters, one tap deeper (MAP-3; the simple Map, decision 71): a quiet
 * "Filter" link opens this sheet with the status choices, each with its
 * count, what the stat tiles used to say, and, on a book, the full key.
 * Picking one folds the sheet away again.
 */
export function FilterSheet(props: {
  visible: boolean; onClose: () => void; filter: MapFilter; counts: Record<MapFilter, number>; onFilter: (f: MapFilter) => void;
  summary?: string[]; children?: ReactNode;
}) {
  return (
    <Sheet visible={props.visible} title={t('map.filter.title')} sub={t('map.filter.sub')} onClose={props.onClose}>
      {props.summary?.length ? <View style={{ gap: 2 }}>{props.summary.map((line) => <Text key={line} style={txt.smMuted}>{line}</Text>)}</View> : null}
      <View style={styles.filterChoices}>
        {/* help-each: each filter shows different passages */}
        {MAP_FILTERS.filter((f) => f.id === 'all' || f.id === props.filter || props.counts[f.id] > 0).map((f) => (
          <Chip key={f.id} label={filterLabel(f.id)} on={props.filter === f.id} onPress={() => { props.onFilter(f.id); props.onClose(); }}
            help={f.id === 'all' ? filterHelp(f.id) : wholeSentences(filterHelp(f.id), t('map.filter.countHelp'))}
            {...(f.id === 'all' ? {} : { count: props.counts[f.id] })} {...(f.id === 'feedback' ? { icon: 'chat' as const } : {})} />
        ))}
      </View>
      {props.children}
    </Sheet>
  );
}

/** With a filter set, it shows above the list by name and count, with ✕ to clear it. */
export function ActiveFilter(props: { filter: MapFilter; counts: Record<MapFilter, number>; onOpen: () => void; onClear: () => void }) {
  const active = props.filter !== 'all' ? MAP_FILTERS.find((f) => f.id === props.filter) : undefined;
  if (!active) return null;
  return (
    <View style={styles.filterBar}>
      <Chip icon="filter" label={filterLabel(active.id)} on count={props.counts[active.id]} onPress={props.onOpen}
        accessibilityLabel={t('map.filter.active', { filter: filterLabel(active.id) })} help={t('map.filter.activeHelp')} />
      <IconBtn name="close" label={t('map.filter.clear')} help={t('map.filter.clearHelp')} bg={C.card} onPress={props.onClear} />
    </View>
  );
}

const styles = StyleSheet.create({
  filterBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  filterChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  disc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  discDot: { position: 'absolute', top: -2, right: -2, width: 14, height: 14, borderRadius: 7, backgroundColor: C.amber, borderWidth: 2, borderColor: C.white },
  waiting: { flex: 1, color: TINT.amberText, fontWeight: '700', fontSize: 14, textAlign: 'right' },
  pressed: { opacity: 0.7 },
  next: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, paddingHorizontal: space.md, paddingVertical: space.md,
    borderRadius: radius.xl, borderWidth: 2, borderColor: C.primary, backgroundColor: C.card },
  nextDisc: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  nextText: { flex: 1, minWidth: 0, fontSize: T.base, fontWeight: '800', color: C.dark },
  pills: { flexDirection: 'row', gap: space.sm },
  pill: { flex: 1, minHeight: target.min, borderRadius: radius.full, borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  pillOn: { backgroundColor: C.primary, borderColor: C.primary },
  pillText: { fontSize: T.sm, fontWeight: '700', color: C.dark, textAlign: 'center' },
  book: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: C.card },
  bookBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  // At least the old 120 pt column; a longer book name takes up to half the row and wraps there.
  bookName: { minWidth: 120, maxWidth: '50%', flexShrink: 1, fontSize: T.base, fontWeight: '700', color: C.dark },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', backgroundColor: C.light },
  bookCount: { width: 64, textAlign: 'right', fontSize: T.sm, color: C.muted, fontVariant: ['tabular-nums'] },
  tile: { flex: 1, minHeight: 76, paddingVertical: space.xs, borderRadius: radius.lg, borderWidth: TILE_BORDER, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tileCurrent: { borderColor: C.primary, borderWidth: TILE_CURRENT_BORDER },
  // Opening above, downloading below: the strip is a 48 pt target and more, the width of the tile.
  tileSplit: { paddingVertical: 0, alignItems: 'stretch', justifyContent: 'flex-start', gap: 0 },
  tileOpen: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: space.xs },
  tileStrip: { height: 54, borderTopWidth: 1, overflow: 'hidden' },
  partPressed: { backgroundColor: pressedShade },
  tileNumber: { fontSize: T.xl, fontWeight: '800' },
  tileDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.primary, marginVertical: 4 },
  key: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.xs },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyText: { fontSize: T.sm, color: C.muted },
  keyLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  keyTile: { width: 28, height: 28, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  keyLabel: { fontSize: T.sm, fontWeight: '700', color: C.dark },
  quiet: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: target.min, paddingHorizontal: space.sm, flexShrink: 1, maxWidth: '100%' },
  quietText: { fontSize: T.sm, fontWeight: '700' }
});
