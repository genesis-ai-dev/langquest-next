// Content templates: the structure each language records against. Ports the
// UX demo's src/screens/content.tsx: ContentTemplatesScreen (templates_home,
// the organization's templates and a language's books), TemplateEditorScreen
// with OutlineScroll, LevelSheet and NodeSheet (template_editor) and
// BookStructureScreen (book_structure). The demo's TemplatePickerScreen is a
// language's Content template page (templates/ContentTemplatePage.tsx,
// decision 138).
// Requirements TPL-1, TPL-2, TPL-7, TPL-9; ADR-025 (a language uses its own
// version, suggestions are advice), ADR-026 (a whole book in one scroll) and
// ADR-027 (the book reads like a Bible, FIA's breaks are suggestions).
//
// Templates are library items (docs/library.md, docs/decisions.md 36): the
// organization's own, copies, and ones it follows from another organization,
// plus what other organizations share. A language uses one version of one;
// when the item moves to a new version the language follows it
// (library/follow.ts). A Bible template's books are divided one by one,
// here in the editor as from the map (decisions.md 74, 93, 107).
//
// Below the organization there are only languages (docs/decisions.md 63).
// templates_home params: `level` ('org' | 'language') and/or `languageId`.
// template_editor: `itemId` (a library
// template), `new` (start one), or `languageId` (that language's template).
// book_structure: `languageId`, `bookId`. A `languageId` param opens that
// language, so its state is the open language's.
// The organization's view is templates/TemplateLibraryView.tsx and the
// editor's form templates/TemplateEditorForm.tsx; only this file imports
// them, so they load with it.
import { readerLanguage } from '../reference/languages';
import { languageName, libraryItemView, usfmOf, type TemplateDoc, type VersificationDoc } from '@langquest-next/core';
import { BookHead, BreakUpBook } from '../breakup/BreakUpBook';
import { templateBookName } from '../breakup/templateNames';
import { DivideOwnWay } from '../breakup/DivideOwnWay';
import { useBookText } from '../breakup/useBookText';
import { atOf } from '../breakup/ownWay';
import { TranslateQuestion } from '../breakup/TranslateStep';
import { useTranslate } from '../breakup/useTranslate';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import {
  bibleBook, bookRows, withWaitingBooks, chapterBlocks, chipLabel, continuesInto, formFromDoc, newTemplateForm, partWords, templateOf,
  versesText, type BibleBook, type Block, type Segment, type TemplateForm
} from '../templates/contentTemplatesModel';
import { bookName } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { Banner, Card, Chip, ChipRow, EmptyState, Group, Header, Ico, PrimaryBtn, Row, Screen, SearchField, Sheet, ShowMore } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { useOrgInChrome } from '../ui/useLayout';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { mayWriteLibrary, sourceLine } from '../library/model';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import { contractsFor } from '../shell/screenContracts';
import { chipLabel as sourceChip } from '../sources/sourceText';
import { C, radius, space, target, tile, TINT, type as T } from '../ui/theme';
import { bookStructureData, chapterNumbers, chapterTileLabel, partsStartingIn } from '../templates/bookStructureModel';
import type { Lib } from '../templates/useRunner';
import { filterBooks, isOpenLanguage, orgNameOf, partsCount, templatesLevel } from '../templates/model';
import { lower } from '../templates/outlineModel';
import { draftKey } from '../drafts/draftModel';
import { isTemplateDraft, type TemplateDraft } from '../drafts/editorDrafts';
import { useDraft, type Draft } from '../drafts/useDraft';
import { MoreBelow } from '../ui/MoreBelow';
import { useMoreBelow } from '../ui/useMoreBelow';
import { LoadingLine } from '../templates/templateParts';
import { TemplateLibraryView } from '../templates/TemplateLibraryView';
import { TemplateEditorForm } from '../templates/TemplateEditorForm';

/** Which view of templates this is: the level from params, else the viewer's own scope (ADR-017). */
const levelOf = (ctx: Ctx) => templatesLevel(ctx.params, ctx.session.adminScope, ctx.languageId);

/** Is this the open language (whose state the screen reads)? */
const isOpen = (ctx: Ctx, languageId: string | null | undefined): languageId is string => isOpenLanguage(ctx.language.languageId, languageId);

const NO_VERSES: readonly number[] = [];
const NO_FIA = new Set<number>();
const chapterKey = (c: number) => String(c);

const orgName = (ctx: Ctx) => orgNameOf(ctx.org.state);

function Loading(props: { title: string; onBack: () => void }) {
  return (
    <Screen header={<Header title={props.title} onBack={props.onBack} />}>
      <EmptyState icon="template" title={t('content.loadingOrg')} />
    </Screen>
  );
}

// ---- Content Templates -------------------------------------------------------------------

export function TemplatesHome(ctx: Ctx) {
  const { level, languageId } = levelOf(ctx);
  if (level === 'language') return <LanguageTemplateView ctx={ctx} languageId={languageId} />;
  return <TemplateLibraryView ctx={ctx} />;
}

/**
 * A language's books, each opening to divide it into passages its own way
 * (decisions 74, 93): "Each book's passages" on its Content template page
 * (decision 138), which holds the template itself, its version and edit.
 */
function LanguageTemplateView({ ctx, languageId }: { ctx: Ctx; languageId: string | null }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(8);
  const open = isOpen(ctx, languageId);
  const sel = state && open ? templateOf(state) : null;
  const docs = useLibraryDocs(lib.orgId, [sel?.docHash]);
  const data = useMemo(() => {
    if (!state || !open) return null;
    const idx = indexesFor(state);
    return {
      language: languageName(ctx.org.state, languageId),
      // Books waiting to be divided are listed too, so they can be opened and divided here (decision 107).
      books: withWaitingBooks(bookRows(state, idx), state, idx)
    };
  }, [state, open, languageId, ctx.org.state]);
  if (!state) return <Loading title={t('getReady.template.eachBook')} onBack={ctx.back} />;
  if (!data || !languageId) {
    return (
      <Screen header={<Header title={t('getReady.template.eachBook')} onBack={ctx.back} />}>
        <EmptyState icon="globe" title={t('content.noLanguage')} sub={t('content.language.noLanguageSub')} />
      </Screen>
    );
  }
  const canShape = ctx.session.can('shape_templates') || ctx.session.can('manage_templates');
  const words = partWords(docs.get<TemplateDoc>(sel?.docHash));
  const books = filterBooks(data.books, query, bookName);

  return (
    <Screen header={<Header title={t('getReady.template.eachBook')} sub={data.language} onBack={ctx.back} />}>
      {!sel ? <EmptyState icon="template" title={t('content.noTemplate')} /> : null}
      {sel && canShape && data.books.length > 0 ? (
        <>
          <SearchField value={query} onChangeText={(v) => { setQuery(v); setLimit(8); }} placeholder={t('content.language.findBook')} />
          {books.length === 0 ? (
            <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.language.noBookMatches', { query: query.trim() })}</Text>
          ) : (
            <Group>
              {books.slice(0, limit).map((b, i, shown) => (
                <HelpRow key={b.book.itemId} of="content.book">
                  <Row icon="book" label={b.label} sub={b.waiting ? t('map.waiting') : partsCount(b.parts, words)}
                    help={b.waiting ? t('content.language.bookWaitingHelp') : t('content.language.bookHelp', { part: lower(words.one) })}
                    onPress={() => ctx.go('book_structure', { languageId, bookId: b.book.itemId })} last={i === shown.length - 1} />
                </HelpRow>
              ))}
            </Group>
          )}
          <ShowMore remaining={books.length - limit} step={8} onMore={() => setLimit((l) => l + 8)} />
        </>
      ) : null}
    </Screen>
  );
}

export function TemplateEditor(ctx: Ctx) {
  const languageId = ctx.params['languageId'] ?? ctx.languageId;
  const used = ctx.language.state && isOpen(ctx, languageId) ? templateOf(ctx.language.state)?.itemId : undefined;
  const itemId = ctx.params['itemId'] ?? (ctx.params['new'] ? undefined : used);
  if (itemId) return <LibraryTemplate ctx={ctx} itemId={itemId} />;
  if (ctx.params['new']) return <NewTemplate ctx={ctx} />;
  if (!ctx.language.state) return <Loading title={t('content.editor.outlineTitle')} onBack={ctx.back} />;
  return (
    <Screen header={<Header title={t('content.editor.outlineTitle')} onBack={ctx.back} />}>
      <EmptyState icon="template" title={t('content.editor.notFound')} sub={t('content.editor.notFoundOpen')} />
    </Screen>
  );
}

/** The changes this person has not finished to a template (`itemId`) or a new one, kept on this phone (decision 127). */
function useTemplateDraft(ctx: Ctx, lib: Lib, itemId: string | null): Draft<TemplateDraft | null> {
  return useDraft<TemplateDraft | null>(draftKey('editor', ctx.session.actorId, lib.orgId, 'template', itemId ?? 'new'), null, isTemplateDraft);
}

/** One of the organization's templates, opened once its document (and any draft of it) is on the phone. */
function LibraryTemplate({ ctx, itemId }: { ctx: Ctx; itemId: string }) {
  const lib = useLibrary(ctx);
  const item = lib.item(itemId);
  const docs = useLibraryDocs(lib.orgId, [item?.current]);
  const doc = docs.get<TemplateDoc>(item?.current);
  const draft = useTemplateDraft(ctx, lib, itemId);
  if (!item || item.kind !== 'template') {
    return (
      <Screen header={<Header title={t('content.editor.outlineTitle')} onBack={ctx.back} />}>
        <EmptyState icon="template" title={t('content.editor.notFound')} sub={t('content.editor.notInLibrary')} />
      </Screen>
    );
  }
  if (!doc || !draft.loaded) {
    return (
      <Screen header={<Header title={item.name} sub={sourceLine(item)} onBack={ctx.back} />}>
        {!doc && docs.error ? <Banner icon="cloud" tone="amber" title={t('content.editor.notOnDevice')} body={t('content.editor.connectToOpen')} /> : <LoadingLine />}
      </Screen>
    );
  }
  return <TemplateEditorForm key={item.current} ctx={ctx} lib={lib} item={item} initial={formFromDoc(doc, item.name, item.description)} draft={draft} />;
}

/**
 * "New template": Scripture, or an outline built by hand. Scripture asks
 * what New language asks (decision 107): the Bible the team translates
 * from (or the quiz, or the list), then how the Bible is divided, your own
 * way first. The template starts as that way divides it, and each book can
 * then be divided on its own in the editor.
 */
function NewTemplate({ ctx }: { ctx: Ctx }) {
  const lib = useLibrary(ctx);
  // Opened from "Something else: Make your own" (`kind: 'outline'`): the outline, without asking again.
  // A new template starts in the writer's app language (decision 84), as a new flow does.
  const [form, setForm] = useState<TemplateForm | null>(() => (ctx.params['kind'] === 'outline' ? { ...newTemplateForm('outline'), language: readerLanguage() } : null));
  const [bible, setBible] = useState(false);
  const tq = useTranslate(ctx, null);
  // A new template begun before opens as it was left, without asking again.
  const draft = useTemplateDraft(ctx, lib, null);
  const start = form ?? draft.value?.form;
  // Back from the first question leaves Scripture; otherwise it goes back a question.
  const backOut = () => { if ((tq.page === 'why' && !tq.numbering) || tq.page === 'what' || !tq.retreat()) setBible(false); };
  // A phone's Back does the same as the header's arrow (decision 137).
  useHardwareBack(bible && !start, backOut);
  // The sidebar names the organization on a desktop; the subtitle then need not.
  const sub = useOrgInChrome() ? undefined : orgName(ctx);
  if (start) return <TemplateEditorForm ctx={ctx} lib={lib} item={null} initial={start} draft={draft} />;
  if (!draft.loaded) return <Screen header={<Header title={t('content.newTemplate.title')} {...(sub ? { sub } : {})} onBack={ctx.back} />}>{null}</Screen>;

  const scripture = () => { tq.setWhat('bible'); tq.setPage(tq.numbering ? 'numbered' : 'why'); setBible(true); };
  const begin = () => {
    if (!tq.doc?.bible) return;
    // The way's books and how it divides them, its levels and numbering; the name and purpose are the admin's own.
    setForm({ ...formFromDoc(tq.doc, '', ''), name: '', description: '', language: readerLanguage() });
  };

  if (bible) {
    return (
      <Screen page={tq.pageId} header={<Header title={t('content.newTemplate.title')} {...(sub ? { sub } : {})} onBack={backOut} />}
        footer={tq.showContinue && tq.page !== 'what' ? (
          <PrimaryBtn label={t('org.continue')} icon="right" disabled={tq.page === 'ways' ? !tq.ready : !tq.canContinue} help={t('content.newTemplate.continueHelp')} onPress={() => { if (!tq.advance()) begin(); }} />
        ) : undefined}>
        <TranslateQuestion ctx={ctx} t={tq} lang={orgName(ctx)} canMake={false} onMake={() => undefined} />
      </Screen>
    );
  }

  return (
    <Screen page="start" header={<Header title={t('content.newTemplate.title')} {...(sub ? { sub } : {})} onBack={ctx.back} />}>
      <Text style={txt.body}>{t('content.newTemplate.what')}</Text>
      <Card onPress={scripture} accessibilityLabel={t('content.newTemplate.scripture')} help={t('content.newTemplate.scriptureHelp')}>
        <View style={styles.head}>
          <View style={styles.tile}><Ico name="book" size={22} color={C.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={txt.h3}>{t('content.newTemplate.scripture')}</Text>
            <Text style={txt.smMuted}>{t('content.newTemplate.scriptureSub')}</Text>
          </View>
        </View>
      </Card>
      <Card onPress={() => setForm({ ...newTemplateForm('outline'), language: readerLanguage() })} accessibilityLabel={t('content.newTemplate.else')} help={t('content.newTemplate.elseHelp')}>
        <View style={styles.head}>
          <View style={styles.tile}><Ico name="folder" size={22} color={C.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={txt.h3}>{t('content.newTemplate.else')}</Text>
            <Text style={txt.smMuted}>{t('content.newTemplate.elseSub')}</Text>
          </View>
        </View>
      </Card>
    </Screen>
  );
}

// ---- Divide a Book ------------------------------------------------------------------------------

export function BookStructure(ctx: Ctx) {
  const state = ctx.language.state;
  const languageId = ctx.params['languageId'] ?? ctx.languageId;
  const bookId = ctx.params['bookId'];
  const book = bookId ? bibleBook(bookId) : undefined;
  const list = useRef<FlatList<number>>(null);
  const [picking, setPicking] = useState(false);
  // The book map's "Break up differently" opens the ways to choose from, and closing them goes back there (UI audit, finding 127).
  const cameToChange = ctx.params['change'] === '1';
  const [choosing, setChoosing] = useState(cameToChange);
  const [own, setOwn] = useState(false);
  const canShape = ctx.session.can('shape_templates') || ctx.session.can('manage_templates');
  // Breaking up a book changes the language's template: coordinators and admins (decision 74). It publishes a
  // version of the template in the organization's library, so it needs organization scope (`mayWriteLibrary`).
  const canBreak = mayWriteLibrary(ctx.org.state, ctx.session.actorId, 'template');
  const open = isOpen(ctx, languageId);
  const sel = state && open ? templateOf(state) : null;
  const docs = useLibraryDocs(ctx.language.orgId, [sel?.docHash]);
  const doc = sel ? docs.get<TemplateDoc>(sel.docHash) : null;
  const v11n = doc?.bible ? docs.get<VersificationDoc>(doc.bible.versification) : null;
  const usfmCode = book ? usfmOf(book.itemId) : '';
  // The words in a Bible the team has, as the own-way editor reads them, where the app has none of its own (decision 107).
  const bookText = useBookText(ctx, usfmCode, v11n?.maxVerses[usfmCode] ?? book?.verses ?? NO_VERSES);

  const data = useMemo(() => {
    if (!state || !open || !book) return null;
    return bookStructureData(state, indexesFor(state), book, ctx.org.state, languageId!, ctx.language.lines);
  }, [state, ctx.language.lines, open, languageId, book, ctx.org.state]);
  const textOf = useCallback((c: number, v: number) => data?.textOf(c, v) ?? (bookText.byAt.get(atOf(c, v)) || undefined), [data, bookText.byAt]);
  const sourceName = bookText.option ? sourceChip(bookText.option, bookText.options) : undefined;
  // The chapters are a long list; each is drawn again only when something it shows changes, so what it is given stays the same between renders.
  const chapters = useMemo(() => (book ? chapterNumbers(book) : []), [book]);
  const partWord = partWords(doc).one;
  const fia = canShape && data ? data.fia : NO_FIA;
  const renderChapter = useCallback(({ item: c }: { item: number }) => (book && data ? (
    <ChapterView book={book} c={c} segments={data.segments} fia={fia} text={textOf} part={partWord}
      translation={data.translation.get(c) ?? sourceName} recorded={data.recorded} />
  ) : null), [book, data, fia, textOf, partWord, sourceName]);

  const more = useMoreBelow(list);
  if (!state) return <Loading title={t('content.book.title')} onBack={ctx.back} />;
  if (!book || !data || !languageId) {
    return (
      <Screen header={<Header title={t('content.book.title')} onBack={ctx.back} />}>
        <EmptyState icon="book" title={t('content.book.chooseBook')} sub={t('content.book.chooseBookSub')} />
      </Screen>
    );
  }
  const usfm = usfmOf(book.itemId);
  const item = sel ? libraryItemView(ctx.org.state?.library ?? {}, sel.itemId) : null;
  const templateName = templateBookName(doc, usfm, bookName(book.itemId));
  // Not broken up yet, or Break up differently: the ways to choose from (decision 74).
  if (doc?.bible && canBreak && (choosing || data.segments.length === 0)) {
    // Dividing it your own way: the book's text, where other Bibles start sections, and its helps (decision 93).
    if (own) {
      return (
        <DivideOwnWay ctx={ctx} book={usfm} bookName={data.label} doc={doc} v11n={v11n} fallbackVerses={book.verses} item={item} redo={data.segments.length > 0} recorded={data.recorded.size}
          onClose={() => setOwn(false)} onDone={() => { setOwn(false); if (cameToChange) ctx.back(); else setChoosing(false); }} />
      );
    }
    return (
      <BreakUpBook ctx={ctx} book={usfm} bookName={data.label} language={data.language} doc={doc} item={item} redo={data.segments.length > 0} recorded={data.recorded.size}
        onClose={() => (choosing && !cameToChange ? setChoosing(false) : ctx.back())} onOwn={() => setOwn(true)} />
    );
  }
  const words = partWords(doc);
  const part = words.one;
  const parts = lower(words.many);
  const jump = (c: number) => list.current?.scrollToIndex({ index: c - 1, animated: true });

  return (
    <Screen fixed header={<Header title={data.label} sub={`${data.language} · ${partsCount(data.segments.length, words)}`} onBack={ctx.back} />}>
      <View style={styles.jumpBar}>
        <ChipRow>
          <Chip label={t('content.book.chapterChip')} icon="down" on help={t('content.book.chapterChipHelp')} onPress={() => setPicking(true)} />
          {data.segments.map((s) => (
            <HelpRow key={s.unitId} of="content.segment">
              <Chip label={chipLabel(book, s)} on={false} help={t('content.book.segmentHelp', { part: lower(part) })} onPress={() => jump(s.from.c)} />
            </HelpRow>
          ))}
        </ChipRow>
      </View>
      <FlatList {...more.scrollProps}
        ref={list}
        data={chapters}
        keyExtractor={chapterKey}
        initialNumToRender={2}
        windowSize={5}
        contentContainerStyle={{ paddingBottom: space.xxl }}
        onScrollToIndexFailed={(info) => {
          list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
          setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 120);
        }}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.md }}>
            {doc?.bible ? (
              <BookHead ctx={ctx} book={usfm} templateName={templateName} language={data.language} doc={doc} v11n={v11n} canShape={canBreak}
                onChange={() => setChoosing(true)} />
            ) : null}
            {data.segments.length === 0 ? (
              <Text style={txt.smMuted}>{canBreak ? t('content.book.noParts', { language: data.language, parts, book: data.label }) : t('content.book.coordinatorBreaks', { book: data.label })}</Text>
            ) : null}
          </View>
        }
        renderItem={renderChapter}
      />
      <MoreBelow show={more.show} onPress={more.scrollDown} />
      <Sheet visible={picking} title={data.label} sub={t('content.book.jump')} onClose={() => setPicking(false)}>
        <View style={styles.grid}>
          {chapters.map((c) => (
            <HelpRow key={c} of="content.chapterTile">
              <ChapterTile c={c} n={partsStartingIn(data.segments, c)} part={part} parts={parts} onPress={() => { setPicking(false); jump(c); }} />
            </HelpRow>
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

/** A chapter in the jump sheet: its number, and how many parts start in it when more than one. */
function ChapterTile(props: { c: number; n: number; part: string; parts: string; onPress: () => void }) {
  const label = chapterTileLabel(props.c, props.n, props.part, props.parts);
  const spot = useHelpSpot(label, props.n > 1 ? t('content.book.tileCountHelp', { parts: props.parts }) : t('content.book.tileHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.chapterTile, pressed && { opacity: 0.7 }]}>
      <Text style={[txt.h3, { fontVariant: ['tabular-nums'] }]}>{formatNumber(props.c)}</Text>
      {props.n > 1 ? <Text style={txt.xsStrong}>{formatNumber(props.n)}</Text> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** One chapter read like a Bible: cards where parts start, FIA's suggestions, gaps, and the verses (ADR-027). */
const ChapterView = memo(function ChapterView(props: {
  book: BibleBook; c: number; segments: Segment[]; fia: Set<number>; text: (c: number, v: number) => string | undefined;
  part: string; translation?: string; recorded: Set<string>;
}) {
  const { book, c, part } = props;
  const blocks = useMemo(() => chapterBlocks(book, c, props.segments, props.fia, props.text), [book, c, props.segments, props.fia, props.text]);
  const continues = continuesInto(props.segments, c);
  return (
    <View style={{ paddingHorizontal: space.lg }}>
      <Text style={[txt.label, styles.chapterHead]}>
        {t('content.book.chapter', { chapter: formatNumber(c) })}
        {props.translation ? <Text style={txt.xs}> · {props.translation}</Text> : null}
        {continues ? <Text style={txt.xs}> · {t('content.book.continues', { part: lower(part), verses: versesText(continues) })}</Text> : null}
      </Text>
      {blocks.map((b, i) => <BlockView key={i} block={b} c={c} part={part} recorded={props.recorded} />)}
    </View>
  );
});

function BlockView(props: { block: Block; c: number; part: string; recorded: Set<string> }) {
  const b = props.block;
  const part = lower(props.part);
  if (b.kind === 'card') {
    const recorded = props.recorded.has(b.seg.unitId);
    return (
      <View style={styles.passageCard} accessibilityLabel={t(recorded ? 'content.block.cardLabelRecorded' : 'content.block.cardLabel', { part: props.part, n: formatNumber(b.n), verses: versesText(b.seg) })}>
        <View style={styles.tile}><Ico name="media" size={22} color={C.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.body, { fontWeight: '700' }]}>{props.part} {versesText(b.seg)}</Text>
          <View style={styles.cardSub}>
            {recorded ? <Ico name="check" size={14} color={TINT.greenText} /> : null}
            <Text style={[txt.sm, { color: recorded ? TINT.greenText : C.muted }]}>{recorded ? t('content.block.recorded') : t('content.block.notRecorded')}</Text>
          </View>
        </View>
      </View>
    );
  }
  if (b.kind === 'fia') {
    return (
      <View style={styles.fia}>
        <Ico name="cut" size={16} color={C.muted} />
        <Text style={[txt.sm, { color: C.muted, flex: 1 }]}>{t('content.block.fiaStarts', { chapter: b.at.c, verse: b.at.v })}</Text>
      </View>
    );
  }
  if (b.kind === 'gap') {
    return (
      <Text style={[txt.sm, styles.gap]}>{t('content.block.gap', { verse: b.from, part })}</Text>
    );
  }
  return (
    <Text style={[styles.para, { borderLeftColor: b.seg ? (b.n % 2 ? C.primary : C.soft) : C.border }]}>
      {b.verses.map((v) => (
        <Text key={v.v} accessibilityLabel={t('content.block.verseLabel', { chapter: props.c, verse: v.v })}>
          <Text style={styles.verseNo}>{v.v} </Text>
          {v.text ?? <Text style={{ color: C.muted }}>{t('content.block.versePlaceholder', { verse: v.v })}</Text>}{' '}
        </Text>
      ))}
    </Text>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  tile: { width: tile.sm, height: tile.sm, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  jumpBar: { backgroundColor: C.card, paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  chapterHead: { paddingTop: space.xl, paddingBottom: space.xs, paddingHorizontal: space.xs },
  passageCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: target.row, marginTop: space.sm, marginBottom: space.xs,
    paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card
  },
  cardSub: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  fia: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, marginVertical: space.xs,
    paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.border
  },
  gap: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: TINT.gray, color: TINT.grayText },
  para: { fontSize: T.base, lineHeight: 30, color: C.dark, paddingLeft: space.md, paddingVertical: space.xs, borderLeftWidth: 3 },
  verseNo: { fontSize: T.xs, fontWeight: '700', color: C.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chapterTile: {
    width: target.primary, height: target.primary, borderRadius: radius.lg, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card,
    alignItems: 'center', justifyContent: 'center'
  }
});

export const contracts = contractsFor('templates_home', 'template_editor', 'book_structure');
