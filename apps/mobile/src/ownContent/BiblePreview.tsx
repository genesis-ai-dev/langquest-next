// A Bible in the preview (docs/own-content.md): a chapter as the file has
// it, with its headings, notes and markers, beside the verses the app shows,
// and what a check of the file found, each a tap from its chapter.
import { fileName, NUMBERINGS, type BibleBook, type BiblePiece, type BibleProblem } from '@langquest-next/own-content';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Badge, Card, Chip, ChipWrap, Group, IconBtn, Row, SectionLabel, ShowMore, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT, type as T } from '../ui/theme';
import { chapterLines, chaptersIn, problemsOf, setBible, type PreviewPlace } from './ownContentModel';
import type { OwnContent } from './useOwnContent';
import { numberingName, problemText } from './words';

const SHOWN = 8;

export function BibleCompare(props: { own: OwnContent; at: PreviewPlace; onAt: (at: PreviewPlace) => void }) {
  const { own, at, onAt } = props;
  const books = own.made!.built.bible;
  const i = Math.max(0, books.findIndex((b) => b.book === at.book));
  const built = books[i]!;
  const file = own.files.find((f) => f.path === built.file)!;
  const read = file.bible!;
  const chapters = chaptersIn(read);
  const n = Math.max(0, chapters.indexOf(at.chapter ?? chapters[0]!));
  const chapter = chapters[n]!;
  const go = (book: string, to?: number, verse?: number) => onAt({ ...at, tab: 'bible', book, chapter: to, verse });
  /** One chapter on or back, into the next book at a book's end. */
  const step = (by: 1 | -1) => {
    const to = chapters[n + by];
    if (to !== undefined) { go(built.book, to); return; }
    const next = books[i + by]!;
    const its = chaptersIn(own.files.find((f) => f.path === next.file)!.bible!);
    go(next.book, by > 0 ? its[0] : its.at(-1));
  };
  const verses = built.chapters.find((c) => c.chapter === chapter)?.verses ?? [];
  // The verse a problem is at comes into view on both sides, the one before it when it is missing.
  const shown = `${built.book}/${chapter}/${at.verse ?? ''}`;
  const filePaper = useRef<ScrollViewInstance>(null), appPaper = useRef<ScrollViewInstance>(null);
  const reveal = (paper: typeof filePaper, e: LayoutChangeEvent) => { paper.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - space.xl), animated: false }); };
  const lines = chapterLines(read, chapter);
  const lineAt = at.verse ? lines.findLastIndex((l) => l.pieces.some((p) => p.starts && p.verse <= at.verse!)) : -1;
  const verseAt = at.verse ? verses.findLast(([start]) => start <= at.verse!)?.[0] : undefined;
  return (
    <View style={styles.columns}>
      <ScrollView style={styles.books} contentContainerStyle={{ gap: space.xs, paddingBottom: space.xl }}>
        <SectionLabel label={t('ownContent.bible.books')} />
        {books.map((b) => {
          const found = own.files.find((f) => f.path === b.file)!.bible!.problems.length;
          return <HelpRow key={b.book} of="ownContent.book"><Chip label={b.name} on={b === built} {...(found ? { count: found } : {})} help={t('ownContent.bible.bookHelp')} onPress={() => go(b.book)} /></HelpRow>;
        })}
      </ScrollView>
      <View style={styles.column}>
        <View style={styles.bar}>
          <Text style={[txt.xsStrong, { flex: 1 }]} numberOfLines={1}>{t('ownContent.preview.yours', { file: fileName(built.file) })}</Text>
        </View>
        <ScrollView key={shown} ref={filePaper} style={styles.paper} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
          {lines.map((line, x) => <FileLineView key={x} marker={line.marker} pieces={line.pieces} onLayout={x === lineAt ? (e) => reveal(filePaper, e) : undefined} />)}
        </ScrollView>
      </View>
      <View style={styles.column}>
        <View style={styles.bar}>
          <Text style={[txt.xsStrong, { flex: 1 }]} numberOfLines={1}>{t('ownContent.preview.app')}</Text>
          <IconBtn name="left" label={t('ownContent.bible.before')} disabled={n === 0 && i === 0} help={t('ownContent.bible.beforeHelp')} onPress={() => step(-1)} />
          <IconBtn name="right" label={t('ownContent.bible.next')} disabled={n === chapters.length - 1 && i === books.length - 1} help={t('ownContent.bible.nextHelp')} onPress={() => step(1)} />
        </View>
        <ScrollView key={shown} ref={appPaper} style={styles.paper} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
          <Text style={txt.h3}>{t('ownContent.bible.chapter', { book: built.name, n: chapter })}</Text>
          {verses.map(([start, end, words]) => (
            <View key={start} style={styles.verse} onLayout={start === verseAt ? (e) => reveal(appPaper, e) : undefined}>
              <Text style={styles.number}>{end > start ? `${start}-${end}` : start}</Text>
              <Text style={styles.words}>{words}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
      <ScrollView style={styles.panel} contentContainerStyle={{ gap: space.md, paddingBottom: space.xl }}>
        <Problems key={built.book} book={read} onOpen={(p) => go(built.book, p.chapter || chapters[0], p.verse || undefined)} />
        <NumberingCard own={own} />
      </ScrollView>
    </View>
  );
}

/** One line of the file: its marker, small, and its words; what the app does not show is gray, what it cannot place red. */
function FileLineView(props: { marker: string; pieces: readonly BiblePiece[]; onLayout?: ((e: LayoutChangeEvent) => void) | undefined }) {
  const first = props.pieces[0]!;
  const heading = first.kind === 'heading' || first.kind === 'introduction';
  return (
    <View onLayout={props.onLayout} style={[styles.line, first.kind === 'loose' && styles.loose]}>
      <Text style={styles.marker}>{`\\${props.marker}`}</Text>
      <Text style={[styles.fileWords, heading && styles.heading]}>
        {first.starts ? <Text style={styles.inNumber}>{`${first.end ? `${first.verse}-${first.end}` : first.verse} `}</Text> : null}
        {props.pieces.map((p, i) => (p.kind === 'verse' || i === 0 ? `${p.text} ` : <Text key={i} style={styles.note}>{`[${p.text}] `}</Text>))}
      </Text>
    </View>
  );
}

function Problems(props: { book: BibleBook; onOpen: (p: BibleProblem) => void }) {
  const [more, setMore] = useState(SHOWN);
  const list = problemsOf(props.book);
  if (!list.length) return <Card><Text style={txt.body}>{t('ownContent.bible.fine')}</Text></Card>;
  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('ownContent.bible.look')} />
      <Group>
        {list.slice(0, more).map((p, i, all) => (
          <HelpRow key={`${p.code}/${p.chapter}:${p.verse}/${i}`} of="ownContent.problem">
            <Row label={problemText(p)} sub={p.verse ? `${p.chapter}:${p.verse}` : String(p.chapter || '')} last={i === all.length - 1} help={t('ownContent.bible.lookHelp')} onPress={() => props.onOpen(p)}
              {...(p.severity === 'error' ? { badge: t('ownContent.bible.wrong'), badgeTone: 'red' as const } : {})} />
          </HelpRow>
        ))}
      </Group>
      <ShowMore remaining={list.length - more} step={SHOWN * 2} onMore={() => setMore(more + SHOWN * 2)} />
      <Text style={txt.smMuted}>{t('ownContent.bible.fix')}</Text>
    </View>
  );
}

/** How the verses are numbered, found from the text; an admin chooses when the text does not say. */
export function NumberingCard(props: { own: OwnContent }) {
  const { own } = props;
  const { code, known, judged } = own.numbering;
  const [open, setOpen] = useState(false);
  if (!judged) return null;
  return (
    <Card>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={[txt.xsStrong, { flex: 1 }]}>{t('ownContent.numbering.title')}</Text>
          <Badge label={numberingName(code)} tone={known ? 'green' : 'amber'} />
        </View>
        <Text style={txt.smMuted}>{known ? t('ownContent.numbering.why') : t('ownContent.numbering.unknown')}</Text>
        {open || !known ? (
          <ChipWrap>
            {NUMBERINGS.map((x) => (
              <HelpRow key={x} of="ownContent.numbering"><Chip label={numberingName(x)} on={known && x === code} help={t('ownContent.numbering.help')} onPress={() => { own.setRules(setBible(own.rules, { numbering: x })); setOpen(false); }} /></HelpRow>
            ))}
          </ChipWrap>
        ) : <SmallBtn label={t('ownContent.numbering.change')} help={t('ownContent.numbering.help')} onPress={() => setOpen(true)} />}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: 'row', gap: space.lg, minHeight: 0 },
  books: { flexGrow: 0, flexShrink: 0, width: 180 },
  column: { flex: 1, minWidth: 0, gap: space.sm },
  panel: { flexGrow: 0, flexShrink: 0, width: 300 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  paper: { flex: 1, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, borderRadius: radius.md },
  line: { flexDirection: 'row', gap: space.sm, borderRadius: radius.sm },
  loose: { backgroundColor: TINT.red },
  marker: { ...txt.xs, width: 34, paddingTop: 4, color: C.muted },
  fileWords: { ...txt.body, flex: 1 },
  heading: { fontWeight: '700', color: C.muted },
  inNumber: { fontSize: T.xs, fontWeight: '700', color: C.muted },
  note: { fontSize: T.sm, color: C.muted },
  verse: { flexDirection: 'row', gap: space.sm },
  number: { minWidth: 28, textAlign: 'right', paddingTop: 4, fontSize: T.xs, fontWeight: '700', color: C.muted, fontVariant: ['tabular-nums'] },
  words: { flex: 1, fontSize: T.base, lineHeight: 28, color: C.dark }
});
