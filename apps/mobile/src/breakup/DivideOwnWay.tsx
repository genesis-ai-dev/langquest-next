// Dividing a book your own way (decision 93). Ports the demo's own-way editor
// (ng-langquest-ux src/simple/divide.tsx: `?simple=divide`, divideCut,
// divideHelps, divideSection; ADR-041; design principles 12–14): the book as
// text in a Bible the team has, a dashed line wherever many of 20 English
// Bibles start a section, the book's outline, notes and guides in a pane under
// the text, and sections started or joined from the verse tapped. The book
// opens as the language divides it, else by chapter; a ready-made way can be
// the starting point instead. What is drawn is kept on this phone as a
// private draft (decision 127) with the saved mark, and comes back when the
// person opens the same book again; leaving keeps it. Undo and Redo in the
// header take back and put back each change made this visit (decision 134).
// Done divides the book like any other way (useBookChange: the warning, the
// languages it changes) and drops the draft.
import { bibleBreaksIn, BIBLES_COUNTED, recommendedFor, wayCovers, type LibraryItemView, type MaterialDoc, type TemplateDoc, type VersificationDoc } from '@langquest-next/core';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { choiceName } from '../templates/contentTemplatesModel';
import { formatDayTime, formatNumber } from '../i18n/format';
import { Field, Group, Header, Ico, LinkBtn, PrimaryBtn, QuietLinks, Row, Screen, Sheet, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { SavedMark } from '../ui/SavedMark';
import { UndoRedo } from '../ui/undoRedo';
import { didStep, emptyHistory, redoStep, undoStep, type History } from '../ui/undoModel';
import { draftKey } from '../drafts/draftModel';
import { useDraft } from '../drafts/useDraft';
import { useLibraryDocs } from '../library/useLibrary';
import { itemRangesIn } from '../reference/coverage';
import type { RefKind } from '../reference/model';
import { useRefItems } from '../reference/useReference';
import { languageLabel } from '../reference/languages';
import { chipLabel } from '../sources/sourceText';
import { C, radius, space, target, TINT, type as T } from '../ui/theme';
import { useBookChange } from './useBookChange';
import { BookChangeSheets } from './parts';
import {
  atOf, draftOf, drawnFrom, EMPTY_OWN_WAY, isOwnWayDraft, namesOfWay, ownWayDoc, parseAt, sectionLabel, sectionsOf, startsOfWay, verseOrder,
  type At, type Drawn, type Section
} from './ownWay';
import { isItself } from './model';
import { useWays } from './useBreakup';
import { useBookText } from './useBookText';
import { useHardwareBack } from '../ui/useHardwareBack';
import { a11yState } from '../ui/a11yModel';
import { MoreBelow } from '../ui/MoreBelow';
import { useMoreBelow } from '../ui/useMoreBelow';

/** A dashed line where at least this many of the 20 Bibles start a section. */
const SUGGEST = 10;

interface Part { start: At; end: At; title: string }
interface Help { itemId: string; name: string; kind: RefKind; language?: string; parts: Part[]; wholeBook: boolean; body?: string }

/** The guides and notes offered to this language, with where in this book each one is. */
function useBookHelps(ctx: Ctx, book: string, v11n: VersificationDoc | null): Help[] {
  const state = ctx.language.state;
  const { rows, docs } = useRefItems(ctx);
  return useMemo(() => {
    const offered = recommendedFor(ctx.org.state?.recommendations, state);
    const out: Help[] = [];
    for (const r of rows) {
      if (!offered.has(r.it.itemId) || r.kind === 'source' || r.kind === 'questions') continue;
      const p = itemRangesIn(r.doc, docs.get, book, v11n);
      if (!p) continue;
      const doc = r.doc as { language?: string } | null;
      out.push({
        itemId: r.it.itemId, name: r.it.name, kind: p.kind, ...(doc?.language ? { language: doc.language } : {}), wholeBook: p.wholeBook,
        parts: p.parts.map((x) => ({ start: atOf(x.range.start.chapter, x.range.start.verse), end: atOf(x.range.end.chapter, x.range.end.verse), title: x.title ?? r.it.name })),
        ...(r.doc?.format === 'material@1' && (r.doc as MaterialDoc).body ? { body: (r.doc as MaterialDoc).body } : {})
      });
    }
    return out;
  }, [rows, docs.get, book, v11n, state, ctx.org.state]);
}

type Panel = null | 'bible' | 'jump' | 'from' | 'helps' | { section: At };

export function DivideOwnWay(props: {
  ctx: Ctx; book: string; bookName: string; doc: TemplateDoc; v11n: VersificationDoc | null; fallbackVerses: readonly number[];
  item: LibraryItemView | null; redo: boolean; onClose: () => void; onDone: () => void;
  /** The language's sections of the book recorded on this phone, for the warning (RedoSheet). */
  recorded?: number;
  /** In the template editor (decision 107): take the book's new sections instead of changing the language's template. */
  apply?: (way: TemplateDoc, note: string, said: string) => void;
}) {
  const { ctx, book, bookName } = props;
  const maxVerses = useMemo(() => props.v11n?.maxVerses[book] ?? props.fallbackVerses, [props.v11n, book, props.fallbackVerses]);
  const order = useMemo(() => verseOrder(maxVerses), [maxVerses]);
  const chapters = useMemo(() => maxVerses.map((_, i) => i + 1), [maxVerses]);
  const ways = useWays(ctx, ctx.language.languageId, props.v11n?.code ?? null);
  // Where English Bibles start sections, moved into this language's numbering when it is another.
  const englishHash = ways.numberings.find((n) => n.code === 'eng')?.hash;
  const engDocs = useLibraryDocs(ctx.language.orgId, [englishHash], { deps: false });
  const english = engDocs.get<VersificationDoc>(englishHash);
  const breaks = useMemo(() => bibleBreaksIn(book, english, props.v11n), [book, english, props.v11n]);

  // The book as the language divides it now, else by chapter: decided once, when the editor opens.
  const [was] = useState<Drawn>(() => {
    const own = startsOfWay(props.doc, book, props.v11n);
    return { starts: own.size ? own : new Set(chapters.map((c) => atOf(c, 1))), names: namesOfWay(props.doc, book) };
  });
  // What is drawn is this person's draft until Done: for this language's template (or the template being edited) and this book.
  const draft = useDraft(draftKey('editor', ctx.session.actorId, ctx.language.orgId, props.apply ? 'template' : ctx.language.languageId,
    props.item?.itemId ?? 'new', 'divide', book), EMPTY_OWN_WAY, isOwnWayDraft);
  const { starts, names } = useMemo(() => drawnFrom(draft.value, was), [draft.value, was]);
  const firstVerse = order[0];
  const setStarts = (next: ReadonlySet<At>) => draft.set((prev) => draftOf({ starts: next, names: drawnFrom(prev, was).names }, was, firstVerse));
  const setName = (at: At, name: string) => draft.set((prev) => {
    const now = drawnFrom(prev, was);
    return draftOf({ starts: now.starts, names: { ...now.names, [at]: name } }, was, firstVerse);
  });
  const [sel, setSel] = useState<At | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  // A phone's Back closes what is open here first, the helps or the verse picked, then goes back
  // as the header's arrow does (decision 137). The sections are kept as a draft either way.
  useHardwareBack(true, () => {
    if (panel === 'helps') setPanel(null);
    else if (sel) setSel(null);
    else props.onClose();
  });
  // Undo and Redo in the header (decision 134): every change to the sections this visit, as the recording screen keeps its parts'.
  const [history, setHistory] = useState<History<At[]>>(emptyHistory);
  const [inView, setInView] = useState(1);
  const list = useRef<FlatList<number>>(null);
  const sections = useMemo(() => sectionsOf(order, starts), [order, starts]);
  const numberOf = (at: At, secs: Section[] = sections) => secs.findIndex((s) => s.start === at) + 1;
  const text = useBookText(ctx, book, maxVerses);
  const helps = useBookHelps(ctx, book, props.v11n);
  const change = useBookChange(ctx, {
    book, bookName, doc: props.doc, item: props.item, redo: props.redo, onDone: () => { void draft.clear(); props.onDone(); },
    ...(props.recorded !== undefined ? { recorded: props.recorded } : {})
  });
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: number }[] }) => { if (viewableItems[0]) setInView(viewableItems[0].item); }, []);

  /** Change the starts; the sections show it, a screen reader is told, and Undo takes it back. */
  const replace = (next: ReadonlySet<At>, said: string) => {
    setHistory((h) => didStep(h, { before: [...starts].sort(), after: [...next].sort(), what: said }));
    setStarts(next);
    setSel(null);
    AccessibilityInfo.announceForAccessibility(said);
  };
  const travel = (which: 'undo' | 'redo') => {
    const step = which === 'undo' ? undoStep(history) : redoStep(history);
    if (!step) return;
    setStarts(new Set(step.to));
    setHistory(step.history);
    setSel(null);
    if (step.what) AccessibilityInfo.announceForAccessibility(t(which === 'undo' ? 'common.undoneWhat' : 'common.redoneWhat', { what: step.what }));
  };
  // A draft kept from an earlier visit is drawn over the book as it is now (finding 52 of the
  // UI audit): a line says so until the first change, and Start over puts the book back. Undo
  // brings the draft's sections back.
  const restored = draft.restoredAt !== null && draft.value.starts.length > 0 && history.done.length === 0;
  const startOver = () => {
    const said = t('breakup.own.startFromNow');
    setHistory((h) => didStep(h, { before: [...starts].sort(), after: [...was.starts].sort(), what: said }));
    draft.set(EMPTY_OWN_WAY);
    setSel(null);
    AccessibilityInfo.announceForAccessibility(said);
  };
  const lastDone = history.done[history.done.length - 1];
  const lastUndone = history.undone[history.undone.length - 1];
  const startAt = (at: At) => {
    const next = new Set(starts).add(at);
    replace(next, t('breakup.own.started', { n: formatNumber(numberOf(at, sectionsOf(order, next))), at }));
  };
  const joinAt = (at: At) => {
    const next = new Set(starts);
    next.delete(at);
    replace(next, t('breakup.own.joined', { n: formatNumber(numberOf(at) - 1) }));
  };
  const jump = (c: number) => list.current?.scrollToIndex({ index: Math.max(0, c - 1), animated: true });
  /** Divide the book as drawn; the draft is dropped once it is (the template editor takes it at once). */
  const finish = () => {
    // i18n-ignore: the part's name is stored in the template, as the ready-made ways store theirs ("Passage", "Chapter")
    const way = ownWayDoc({ base: props.doc, book, bookName, part: 'Section', sections, names, v11n: props.v11n, english });
    const note = `${bookName} is divided its own way`; // i18n-ignore: the new version's note, stored in the event log
    if (props.apply) {
      void draft.clear();
      props.apply(way, note, t('breakup.own.saved', { book: bookName }));
    } else change.start(way, note, t('breakup.own.saved', { book: bookName }));
  };

  const offered = ways.rows.filter((r) => !r.later && !isItself(r, props.item?.itemId) && (() => { const d = ways.docOf(r.choice); return !!d && wayCovers(d, book); })());
  const section = panel && typeof panel === 'object' ? sections.find((s) => s.start === panel.section) ?? null : null;
  const outline = helps.filter((h) => h.kind === 'guide').flatMap((h) => h.parts).filter((p) => order.includes(p.start));

  const footer = panel === 'helps' ? (
    <HelpsPane book={bookName} helps={helps} outline={outline} onClose={() => setPanel(null)}
      onGo={(at) => { setPanel(null); jump(parseAt(at).chapter); }}
      onUse={() => { setPanel(null); replace(new Set([...starts, ...outline.map((p) => p.start)]), t('breakup.own.usedOutline')); }} />
  ) : sel ? (
    <View style={{ gap: space.sm }}>
      <View style={styles.selRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.body, { fontWeight: '800' }]}>{`${bookName} ${sel}`}</Text>
          {text.byAt.get(sel) ? <Text style={txt.smMuted} numberOfLines={2}>{text.byAt.get(sel)}</Text> : null}
        </View>
        <Round icon="close" label={t('common.close')} help={t('breakup.own.unselectHelp')} onPress={() => setSel(null)} />
      </View>
      {sel === order[0]
        ? <Text style={[txt.smMuted, { textAlign: 'center', paddingVertical: space.sm }]}>{t('breakup.own.bookStarts')}</Text>
        : starts.has(sel)
          ? <PrimaryBtn help={t('help.stock.joinPart')} label={t('breakup.own.joinWith', { n: formatNumber(numberOf(sel) - 1) })} icon="join" onPress={() => joinAt(sel)} />
          : <PrimaryBtn help={t('help.stock.startPart')} label={t('breakup.own.startHere')} icon="cut" onPress={() => startAt(sel)} />}
    </View>
  ) : (
    <>
      <PrimaryBtn label={t('breakup.own.done', { count: sections.length })} icon="check" busy={change.busy} disabled={!props.item && !props.apply} help={t('breakup.own.saveHelp')} onPress={finish} />
      <QuietLinks items={[
        { label: t('breakup.own.startFrom'), icon: 'book', help: t('breakup.own.startFromHelp'), onPress: () => setPanel('from') }
      ]} />
    </>
  );

  const more = useMoreBelow(list);
  return (
    <Screen fixed footer={footer} header={<Header title={bookName} sub={t('breakup.own.headerSub', { count: sections.length })} onBack={props.onClose}
      action={(
        <View style={styles.headerActs}>
          <UndoRedo canUndo={!!lastDone} canRedo={!!lastUndone} {...(lastDone?.what ? { undoWhat: lastDone.what } : {})} {...(lastUndone?.what ? { redoWhat: lastUndone.what } : {})}
            onUndo={() => travel('undo')} onRedo={() => travel('redo')} help={{ undo: t('breakup.own.undoHelp'), redo: t('common.redoHelp') }} />
          <SavedMark status={draft.status} help={t('saved.draftHelp')} />
        </View>
      )} />}>
      <View style={styles.tools}>
        <Pill icon="book" help down label={text.option ? chipLabel(text.option, text.options) : t('breakup.own.noBibleChip')} detail={t('breakup.own.biblePillHelp')} onPress={() => setPanel('bible')} />
        <Pill icon="layers" help label={t('breakup.own.helps')} on={panel === 'helps'} detail={panel === 'helps' ? t('breakup.own.closeHelpsHelp') : t('breakup.own.helpsPillHelp')}
          onPress={() => setPanel(panel === 'helps' ? null : 'helps')} />
        <Pill down label={t('breakup.own.chapterChip', { n: formatNumber(inView) })} detail={t('breakup.own.chapterPillHelp')} onPress={() => setPanel('jump')} />
      </View>
      <FlatList {...more.scrollProps}
        ref={list}
        data={chapters}
        keyExtractor={(c) => String(c)}
        initialNumToRender={2}
        windowSize={5}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }}
        onViewableItemsChanged={onViewable}
        onScrollToIndexFailed={(info) => {
          list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
          setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 120);
        }}
        ListHeaderComponent={
          <View style={{ gap: space.sm, paddingTop: space.md }}>
            <View style={styles.key}>
              <Ico name="cut" size={14} color={C.muted} />
              <Text style={[txt.xs, { flex: 1 }]}>{t('breakup.own.key', { total: formatNumber(BIBLES_COUNTED) })}</Text>
            </View>
            {restored && draft.restoredAt !== null ? (
              <View style={styles.key}>
                <Ico name="history" size={14} color={TINT.amberText} />
                <Text style={[txt.xs, { flex: 1 }]}>{t('breakup.own.restored', { when: formatDayTime(draft.restoredAt) })}</Text>
                <LinkBtn label={t('breakup.own.startFromNow')} help={t('breakup.own.startFromNowHelp')} onPress={startOver} />
              </View>
            ) : null}
            {text.loading ? <Text style={txt.smMuted}>{t('breakup.own.loadingText', { book: bookName })}</Text>
              : text.byAt.size === 0 ? <Text style={txt.smMuted}>{text.problem ?? t('breakup.own.noText', { book: bookName })}</Text> : null}
          </View>
        }
        renderItem={({ item: c }) => (
          <HelpRow of="breakup.chapter">
            <ChapterBlock c={c} count={maxVerses[c - 1] ?? 0} first={order[0]!} starts={starts} sections={sections} names={names} breaks={breaks} text={text.byAt}
              sel={sel} bookName={bookName} onVerse={(at) => setSel(sel === at ? null : at)} onStart={startAt} onSection={(at) => setPanel({ section: at })} />
          </HelpRow>
        )}
      />
      <MoreBelow show={more.show} onPress={more.scrollDown} />

      <Sheet visible={panel === 'bible'} title={t('breakup.own.bibleTitle', { book: bookName })} sub={t('breakup.own.bibleSub')} onClose={() => setPanel(null)}>
        {text.options.length ? (
          <Group>
            {text.options.map((o, i) => (
              <HelpRow key={o.itemId} of="breakup.bible">
                <Row icon="book" label={o.name} last={i === text.options.length - 1} role="radio" selected={o.itemId === text.option?.itemId}
                  sub={o.from === 'language' || o.from === 'organization' ? t('breakup.own.teamBible', { language: languageLabel(o.language) }) : languageLabel(o.language)}
                  right={o.itemId === text.option?.itemId ? <Ico name="check" size={22} color={C.green} strokeWidth={3} /> : undefined}
                  help={o.itemId === text.option?.itemId ? t('breakup.own.bibleRowOnHelp') : t('breakup.own.bibleRowHelp')}
                  onPress={() => { text.choose(o.itemId); setPanel(null); }} />
              </HelpRow>
            ))}
          </Group>
        ) : <Text style={txt.smMuted}>{t('breakup.own.noText', { book: bookName })}</Text>}
      </Sheet>

      <Sheet visible={panel === 'jump'} title={t('breakup.own.jumpTitle')} sub={t('breakup.own.jumpSub')} onClose={() => setPanel(null)}>
        <View style={styles.grid}>
          {chapters.map((c) => (
            <HelpRow key={c} of="breakup.jumpChapter">
              <JumpTile c={c} n={sections.filter((s) => parseAt(s.start).chapter === c).length} here={c === inView} onPress={() => { setPanel(null); jump(c); }} />
            </HelpRow>
          ))}
        </View>
      </Sheet>

      <Sheet visible={panel === 'from'} title={t('breakup.own.fromTitle')} sub={t('breakup.own.fromSub', { book: bookName })} onClose={() => setPanel(null)}>
        <Group>
          {offered.map((r, i) => {
            const fromStarts = startsOfWay(ways.docOf(r.choice), book, props.v11n);
            return (
              <HelpRow key={r.choice.key} of="breakup.fromWay">
                <Row icon="book" label={choiceName(r.choice)} sub={t('breakup.own.sections', { count: fromStarts.size })} last={i === offered.length - 1}
                  help={t('breakup.own.fromRowHelp')} onPress={() => { setPanel(null); replace(fromStarts, t('breakup.own.startedFrom', { book: bookName, way: choiceName(r.choice) })); }} />
              </HelpRow>
            );
          })}
        </Group>
        {offered.length === 0 ? <Text style={txt.smMuted}>{ways.loaded ? t('breakup.book.connectForWays') : t('common.loading')}</Text> : null}
      </Sheet>

      {section ? (
        <SectionSheet n={numberOf(section.start)} section={section} bookName={bookName} name={names[section.start] ?? ''}
          onName={(name) => setName(section.start, name)}
          onJoin={section.start === order[0] ? undefined : () => { setPanel(null); joinAt(section.start); }}
          onClose={() => setPanel(null)} />
      ) : null}

      <BookChangeSheets s={change.sheets} />
    </Screen>
  );
}

/** One chapter: a card where each section starts, a dashed line where many Bibles start one, the verses between. */
function ChapterBlock(props: {
  c: number; count: number; first: At; starts: ReadonlySet<At>; sections: Section[]; names: Readonly<Record<At, string>>; breaks: ReadonlyMap<string, number>;
  text: ReadonlyMap<At, string>; sel: At | null; bookName: string;
  onVerse: (at: At) => void; onStart: (at: At) => void; onSection: (at: At) => void;
}) {
  const { c } = props;
  // A verse selects itself when tapped; while help is on any verse explains them all, lit on the chapter's first paragraph.
  const verse = useHelpSpot(t('breakup.own.versesName'), t('breakup.own.verseHelp'), VERSE);
  const blocks: ReactNode[] = [];
  let run: ReactNode[] = [];
  let lit = false;
  const flush = (key: string) => {
    if (run.length) {
      const para = <Text key={`p${key}`} style={styles.para}>{run}</Text>;
      blocks.push(verse.id && !lit ? <View key={`p${key}`}>{para}<HelpBadge spot={verse} /></View> : para);
      lit = true;
    }
    run = [];
  };
  for (let v = 1; v <= props.count; v++) {
    const at = atOf(c, v);
    const bibles = props.breaks.get(at) ?? 0;
    if (props.starts.has(at) || at === props.first) {
      flush(at);
      const i = props.sections.findIndex((s) => s.start === at);
      blocks.push(<SectionCard key={`s${at}`} n={i + 1} section={props.sections[i]!} name={props.names[at]} bookName={props.bookName}
        bibles={at === props.first ? null : bibles} onPress={() => props.onSection(at)} />);
    } else if (bibles >= SUGGEST) {
      flush(at);
      blocks.push(<Suggestion key={`g${at}`} at={at} bibles={bibles} onStart={() => props.onStart(at)} />);
    }
    const words = props.text.get(at);
    run.push(
      // No button role: on the web that makes each verse a block of its own instead of running text.
      <Text key={at} onPress={verse.id ? verse.onPress : () => props.onVerse(at)} style={props.sel === at ? styles.selected : undefined} accessibilityLabel={t('breakup.own.verseLabel', { at })}>
        <Text style={styles.verseNo}>{`${formatNumber(v)} `}</Text>
        {words === undefined ? <Text style={{ color: C.faint }}>{'· · ·'}</Text> : words}{' '}
      </Text>
    );
  }
  flush('end');
  const goesOn = props.starts.has(atOf(c, 1)) || c === 1 ? 0 : props.sections.findIndex((s) => parseAt(s.start).chapter < c && parseAt(s.end).chapter >= c) + 1;
  return (
    <View>
      <View style={styles.chapterHead}>
        <Text style={txt.label}>{t('breakup.own.chapterHead', { n: formatNumber(c) })}</Text>
        {goesOn ? <Text style={txt.xs}>{t('breakup.own.goesOn', { n: formatNumber(goesOn) })}</Text> : null}
      </View>
      {blocks}
    </View>
  );
}

function SectionCard(props: { n: number; section: Section; name?: string; bookName: string; bibles: number | null; onPress: () => void }) {
  const where = `${props.bookName} ${sectionLabel(props.section)}`;
  const sub = [props.name ? where : '', t('breakup.own.verses', { count: props.section.verses }),
    props.bibles ? t('breakup.own.alsoBibles', { n: formatNumber(props.bibles), total: formatNumber(BIBLES_COUNTED) }) : ''].filter(Boolean).join(' · ');
  // Named by its number, which the circle shows (rule 3).
  const spot = useHelpSpot(t('breakup.own.sectionTitle', { n: formatNumber(props.n) }), props.n === 1 ? t('breakup.own.firstSectionHelp') : t('breakup.own.sectionHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}>
      <View style={styles.num}><Text style={styles.numText}>{formatNumber(props.n)}</Text></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.body, { fontWeight: '800' }]} numberOfLines={1}>{props.name || where}</Text>
        <Text style={txt.xs}>{sub}</Text>
      </View>
      <Ico name="edit" size={18} color={C.muted} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function Suggestion(props: { at: At; bibles: number; onStart: () => void }) {
  const bibles = t('breakup.own.bibles', { n: formatNumber(props.bibles), total: formatNumber(BIBLES_COUNTED) });
  const spot = useHelpSpot(t('breakup.own.startHere'), t('breakup.own.suggestionHelp', { at: props.at, bibles }), props.onStart);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('breakup.own.suggestionLabel', { at: props.at, bibles })}
      style={({ pressed }) => [styles.suggest, pressed && { opacity: 0.7 }]}>
      <Ico name="cut" size={16} color={C.muted} />
      <View style={{ flex: 1, minWidth: 0, paddingVertical: space.xs }}>
        <Text style={[txt.sm, { fontWeight: '800', color: C.dark }]}>{bibles}</Text>
        <Text style={txt.xs}>{t('breakup.own.startAt')}</Text>
      </View>
      <View style={styles.startPill}><Text style={[txt.sm, { color: C.primary, fontWeight: '800' }]}>{t('breakup.own.startPill')}</Text></View>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function SectionSheet(props: { n: number; section: Section; bookName: string; name: string; onName: (name: string) => void; onJoin?: () => void; onClose: () => void }) {
  return (
    <Sheet visible title={t('breakup.own.sectionTitle', { n: formatNumber(props.n) })}
      sub={`${props.bookName} ${sectionLabel(props.section)} · ${t('breakup.own.verses', { count: props.section.verses })}`}
      onClose={props.onClose} footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('breakup.own.sectionDoneHelp')} onPress={props.onClose} />}>
      <Field label={t('breakup.own.nameLabel')} value={props.name} onChangeText={props.onName} placeholder={t('breakup.own.namePlaceholder')} autoCapitalize="sentences"
        help={t('breakup.own.nameHelp')} />
      <Group>
        {props.onJoin
          ? <Row icon="join" label={t('breakup.own.joinWith', { n: formatNumber(props.n - 1) })} sub={t('breakup.own.joinSub')} last onPress={props.onJoin} />
          : <Row icon="book" label={t('breakup.own.bookStarts')} sub={t('breakup.own.firstCantJoin')} last />}
      </Group>
    </Sheet>
  );
}

type HelpsTab = 'outline' | 'notes' | 'guides';

/** What helps decide where sections start, under the text so both can be read: an outline, notes on verses, the guides. */
function HelpsPane(props: { book: string; helps: Help[]; outline: Part[]; onClose: () => void; onGo: (at: At) => void; onUse: () => void }) {
  const notes = props.helps.filter((h) => h.kind !== 'guide').flatMap((h) => h.parts.map((p) => ({ help: h, part: p })));
  const [tab, setTab] = useState<HelpsTab>(props.outline.length ? 'outline' : notes.length ? 'notes' : 'guides');
  const from = [...new Set(props.helps.filter((h) => h.kind === 'guide' && h.parts.length).map((h) => h.name))].join(', ');
  const tabs: [HelpsTab, string, string][] = [
    ['outline', t('breakup.own.tabOutline'), t('breakup.own.tabOutlineHelp')],
    ['notes', t('breakup.own.tabNotes', { n: formatNumber(notes.length) }), t('breakup.own.tabNotesHelp')],
    ['guides', t('breakup.own.tabGuides'), t('breakup.own.tabGuidesHelp')]
  ];
  const use = useHelpSpot(t('breakup.own.useOutline'), t('breakup.own.useOutlineHelp'), tab === 'outline' && props.outline.length ? props.onUse : undefined);
  return (
    <View style={styles.pane}>
      <View style={styles.selRow}>
        <Text style={[txt.h3, { flex: 1 }]}>{t('breakup.own.helpsTitle', { book: props.book })}</Text>
        <Round icon="close" label={t('breakup.own.closeHelps')} help={t('breakup.own.closeHelpsHelp')} onPress={props.onClose} />
      </View>
      <View style={styles.tabs}>
        {/* help-each: each tab shows different helps */}
        {tabs.map(([id, label, detail]) => <PaneTab key={id} label={label} detail={detail} on={tab === id} onPress={() => setTab(id)} />)}
      </View>
      <ScrollView contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }}>
        {tab === 'outline' ? (props.outline.length ? (
          <>
            <Text style={txt.xs}>{t('breakup.own.outlineFrom', { from })}</Text>
            <Group>
              {props.outline.map((p, i) => (
                <HelpRow key={`${p.start}-${i}`} of="breakup.outlinePart">
                  <Row label={p.title} sub={`${props.book} ${sectionLabel(p)}`} last={i === props.outline.length - 1}
                    help={t('breakup.own.outlineRowHelp')} onPress={() => props.onGo(p.start)} />
                </HelpRow>
              ))}
            </Group>
            <Pressable onPress={use.onPress} accessibilityRole="button" style={({ pressed }) => [styles.useStarts, pressed && { opacity: 0.7 }]}>
              <Ico name="cut" size={16} color={C.primary} />
              <Text style={[txt.sm, { color: C.primary, fontWeight: '800' }]}>{t('breakup.own.useOutline')}</Text>
              <HelpBadge spot={use} />
            </Pressable>
          </>
        ) : <Text style={txt.smMuted}>{t('breakup.own.noOutline', { book: props.book })}</Text>) : null}
        {tab === 'notes' ? (notes.length ? notes.map(({ help, part }, i) => (
          <HelpRow key={`${help.itemId}-${i}`} of="breakup.note">
            <View style={styles.note}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Ico name="note" size={16} color={TINT.amberText} />
                <Text style={[txt.sm, { fontWeight: '800', color: TINT.amberText, flex: 1 }]} numberOfLines={1}>
                  {t('breakup.own.noteOn', { name: help.name, where: sectionLabel(part) })}
                </Text>
              </View>
              {help.body ? <Text style={txt.sm} numberOfLines={4}>{help.body}</Text> : null}
              <ShowInText onPress={() => props.onGo(part.start)} />
            </View>
          </HelpRow>
        )) : <Text style={txt.smMuted}>{t('breakup.own.noNotes', { book: props.book })}</Text>) : null}
        {tab === 'guides' ? (props.helps.length ? (
          <Group>
            {props.helps.map((h, i) => (
              <HelpRow key={h.itemId} of="breakup.guide">
                <Row icon={h.kind === 'guide' ? 'sparkle' : 'file'} label={h.name} last={i === props.helps.length - 1} help={t('breakup.own.guideRowHelp')}
                  sub={[h.language ? languageLabel(h.language) : '', h.parts.length ? t('breakup.own.partsIn', { count: h.parts.length, book: props.book })
                    : h.wholeBook ? t('breakup.own.allOf', { book: props.book }) : t('breakup.own.nothingFor', { book: props.book })].filter(Boolean).join(' · ')}
                  onPress={h.parts[0] ? () => props.onGo(h.parts[0]!.start) : undefined} />
              </HelpRow>
            ))}
          </Group>
        ) : <Text style={txt.smMuted}>{t('breakup.own.noHelps', { book: props.book })}</Text>) : null}
      </ScrollView>
    </View>
  );
}

/** While help is on, a verse explains instead of selecting itself. */
const VERSE = () => undefined;

/** A chapter in "Go to a chapter": its number, and how many sections start in it. */
function JumpTile(props: { c: number; n: number; here: boolean; onPress: () => void }) {
  const label = t('breakup.own.jumpLabel', { chapter: formatNumber(props.c), count: props.n });
  const spot = useHelpSpot(label, t('breakup.own.jumpHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, props.here && { borderColor: C.primary }, pressed && { opacity: 0.7 }]}>
      <Text style={[txt.h3, { fontSize: 18, fontWeight: '800' }]}>{formatNumber(props.c)}</Text>
      <Text style={txt.xsStrong}>{formatNumber(props.n)}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** One of the helps pane's tabs: Outline, Notes, Guides. */
function PaneTab(props: { label: string; detail: string; on: boolean; onPress: () => void }) {
  const spot = useHelpSpot(props.label, props.detail, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="tab" {...a11yState({ selected: props.on }, 'tab')}
      style={[styles.tab, props.on && styles.tabOn]}>
      <Text style={[txt.sm, { fontWeight: '800', color: props.on ? C.card : C.dark }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** Under a note: go to the verses it is on. */
function ShowInText(props: { onPress: () => void }) {
  const spot = useHelpSpot(t('breakup.own.showInText'), t('breakup.own.showInTextHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <Text style={[txt.sm, { fontWeight: '800', color: TINT.amberText }]}>{t('breakup.own.showInText')}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

function Round(props: { icon: IconName; label: string; help: string; onPress: () => void }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} hitSlop={4} style={styles.round}>
      <Ico name={props.icon} size={18} color={C.dark} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A pill above the text: the Bible and the helps in the helps' amber, the chapter plain. `detail`: what help mode says it does. */
function Pill(props: { icon?: IconName; label: string; help?: boolean; down?: boolean; on?: boolean; detail: string; onPress: () => void }) {
  const color = props.help ? TINT.amberText : C.dark;
  const spot = useHelpSpot(props.label, props.detail, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label} {...a11yState(props.on === undefined ? undefined : { expanded: props.on }, 'button')}
      style={({ pressed }) => [styles.pill, props.help && styles.pillHelp, pressed && { opacity: 0.7 }]}>
      {props.icon ? <Ico name={props.icon} size={16} color={color} /> : null}
      <Text style={[txt.sm, { fontWeight: '700', color, flexShrink: 1 }]}>{props.label}</Text>
      {props.down ? <Ico name="down" size={16} color={color} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerActs: { flexDirection: 'row', alignItems: 'center' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm, borderBottomWidth: 1, borderColor: C.border },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: target.min, paddingHorizontal: space.md, borderRadius: radius.full, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, flexShrink: 1 },
  pillHelp: { borderColor: TINT.noteBorder, backgroundColor: TINT.note },
  key: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', paddingTop: space.xs },
  chapterHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, paddingTop: 22, paddingBottom: space.xs },
  para: { fontSize: T.base, lineHeight: 27, color: C.dark, marginVertical: space.xs },
  verseNo: { fontSize: T.xs, fontWeight: '800', color: C.muted },
  selected: { backgroundColor: C.border },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, marginTop: space.md, marginBottom: 6,
    paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card
  },
  num: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: T.sm, fontWeight: '800', color: C.primary },
  suggest: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, marginTop: space.sm, marginBottom: space.xs,
    paddingLeft: space.md, paddingRight: 6, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.faint
  },
  startPill: { height: 36, paddingHorizontal: space.md, borderRadius: 10, backgroundColor: C.light, justifyContent: 'center' },
  selRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { width: 60, height: 60, borderRadius: 14, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 1 },
  pane: { gap: space.sm, maxHeight: 380 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tab: { height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, justifyContent: 'center' },
  tabOn: { borderColor: TINT.amberText, backgroundColor: TINT.amberText },
  note: { padding: space.md, borderRadius: radius.lg, backgroundColor: TINT.amber, gap: 6 },
  useStarts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: target.min, borderRadius: 14, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card }
});
