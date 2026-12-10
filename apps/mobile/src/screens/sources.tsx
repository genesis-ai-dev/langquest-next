// More Bibles (`bible_explore`): app-only, not in the partner demo
// (docs/reference-material.md; the drift log in test/specParity.test.ts
// names its edges). Translators choose for themselves: from the source
// reader beside a passage, they see Bible Brain's Bibles in the team's
// reference languages, one language at a time with a chip for each (the
// reader's language first, then the main one, then each one added), or
// search another language, read and listen to any chapter, and
// add a Bible to My Bibles, which is kept on this phone for this language.
// Sources in the organization's library that nobody recommended can be
// added the same way. Every Bible says whether it has audio and whether it
// can be kept offline.
import { chaptersInBook, libraryItems, testamentOf, type SourceDoc, type VersificationDoc, type VerseRange } from '@langquest-next/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { readerFirst, readerLanguage, sameCodes, teamLanguages } from '../reference/languages';
import { languageLabel } from '../admin/adminModel';
import { screenTitle } from '../shell/flow';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import { writeFailureCode } from '../drafts/draftFailure';
import { formatNumber } from '../i18n/format';
import { Badge, Card, Chip, ChipWrap, EmptyState, Group, Header, LinkBtn, PrimaryBtn, Row, Screen, SearchField, SectionLabel } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { useLibraryDocs } from '../library/useLibrary';
import { contractsFor } from '../shell/screenContracts';
import { bibleErrorText, type BibleDetail, type BibleLanguage, type BibleSummary } from '../sources/bibleBrain';
import { mediaLine, mergeBibles, offersFor, offlineAllowed, refText, unitCoordinates, type SourceOption } from '../sources/model';
import { SourceView } from '../sources/SourceReader';
import { bibleBrain, type MyBible } from '../sources/store';
import { useBibleBrainBibles } from '../sources/useBibleBrainBibles';
import { useBibleBrainLanguages } from '../sources/useBibleBrainLanguages';
import { useOfferedLanguageSearch } from '../reference/useOfferedLanguageSearch';
import { offeredBibleLanguages } from '../reference/biblesModel';
import { withoutEmpty } from '../reference/offeredLanguagesModel';
import { LanguoidPicker } from '../org/languoidPicker';
import { useMyBibles } from '../sources/useMyBibles';
import { C, space } from '../ui/theme';
import { MoreBelow } from '../ui/MoreBelow';
import { useMoreBelow } from '../ui/useMoreBelow';

/** The language most of these Bibles name ("English" from "English: USA", "English: Aboriginal"). */
function languageOf(bibles: BibleSummary[] | null): string {
  const counts = new Map<string, number>();
  for (const b of bibles ?? []) { const n = b.languageName.split(':')[0]!.trim(); counts.set(n, (counts.get(n) ?? 0) + 1); }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

type Picked = { kind: 'biblebrain'; bibleId: string } | { kind: 'library'; itemId: string };

export function BibleExplore(ctx: Ctx) {
  const state = ctx.language.state;
  const languageId = ctx.params['languageId'] ?? ctx.languageId ?? null;
  const unitId = ctx.params['unitId'];
  const mine = useMyBibles(ctx.session.actorId, ctx.language.orgId, languageId);
  // Bibles are explored in the team's reference languages, the one this person reads the app in first, then the main one,
  // then each one the team added (decision 84, LAN-381): a Kabwa team that reads English and Swahili sees Swahili Bibles without a search.
  const team = readerFirst(teamLanguages(ctx.org.state, languageId === ctx.language.languageId ? state : null, languageId), readerLanguage());
  // One language's Bibles at a time, chosen with a chip for each team language at the top (Caleb Koster, 2026-12-04):
  // a long list of English Bibles never buries the Swahili ones. The reader's language comes first and shows first.
  // A language found by a search gets a chip of its own and shows.
  const [lang, setLang] = useState<{ code: string; name: string } | null>(() => (ctx.params['lang'] ? { code: ctx.params['lang'], name: '' } : null));
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const shownKey = lang ? lang.code : chosen !== null && team.includes(chosen) ? chosen : team[0]!;
  const chips = lang && !team.includes(lang.code) ? [...team, lang.code] : team;
  const [sections, setSections] = useState<{ code: string; bibles: BibleSummary[]; problem: string }[] | null>(null);
  // Opened on one of the library's Bibles (Get ready's play button, UI audit finding 57): that Bible, and Back leaves.
  const opened = ctx.params['itemId'];
  const [picked, setPicked] = useState<Picked | null>(() => (opened ? { kind: 'library', itemId: opened } : null));

  // Bibles in each language shown, by every code the language is written with (Swahili: FIA's `swa`, Bible Brain's `swh`).
  useEffect(() => {
    const client = bibleBrain;
    if (!client) return;
    let live = true;
    setSections(null);
    void Promise.all(shownKey.split(',').map(async (code) => {
      try {
        return { code, bibles: mergeBibles(await Promise.all(sameCodes(code).map((c) => client.bibles(c)))), problem: '' };
      } catch (e: unknown) {
        return { code, bibles: [], problem: bibleErrorText(e) };
      }
    })).then((s) => { if (live) setSections(s); });
    return () => { live = false; };
  }, [shownKey]);

  // Typing finds another language among only those Bible Brain has Bibles in (useOfferedLanguageSearch).
  const bibleLanguages = useBibleBrainLanguages(!!bibleBrain && query.trim().length > 0);
  const offered = useMemo(() => (bibleLanguages ? offeredBibleLanguages(bibleLanguages) : null), [bibleLanguages]);
  const found = useOfferedLanguageSearch(query, offered, !!bibleBrain);
  // Each language says how many Bibles open when it is picked, once Bible Brain says (useBibleBrainBibles); one with none goes.
  const opens = useBibleBrainBibles(found.hits.slice(0, 12).map((h) => h.code));
  const search = withoutEmpty(found, (code) => opens.get(code)?.length === 0);

  // Sources in this organization's library, to choose one nobody recommended.
  const libraryItemsList = useMemo(() => libraryItems(ctx.org.state?.library ?? {}, 'material').filter((i) => i.current && !i.archived), [ctx.org.state]);
  const docs = useLibraryDocs(ctx.language.orgId, libraryItemsList.map((i) => i.current));
  const librarySources = libraryItemsList.flatMap((i) => {
    const doc = docs.get<SourceDoc>(i.current);
    return doc && doc.format === 'source@1' ? [{ itemId: i.itemId, doc, hash: i.current! }] : [];
  });

  const passageLabel = unitId && state?.units[unitId] ? state.units[unitId]!.label : undefined;
  const back = () => (picked && !opened ? setPicked(null) : ctx.back());
  // A phone's Back from one Bible goes back to the list, as the header's arrow does (decision 137).
  useHardwareBack(!!picked && !opened, () => setPicked(null));
  const header = <Header title={screenTitle('bible_explore')} sub={passageLabel ? t('sources.explore.forPassage', { passage: passageLabel }) : t('sources.explore.sub')} onBack={back} />;

  if (picked) {
    const lib = picked.kind === 'library' ? librarySources.find((s) => s.itemId === picked.itemId) : undefined;
    return <BibleDetailView ctx={ctx} picked={picked} lib={lib} languageId={languageId} unitId={unitId} mine={mine} header={header} />;
  }

  return (
    <Screen header={header}>
      {!bibleBrain ? (
        <EmptyState icon="globe" title={t('sources.explore.notSetUp')} sub={t('sources.explore.notSetUpSub')} />
      ) : (
        <>
          <SearchField value={query} onChangeText={setQuery} placeholder={t('sources.explore.searchPlaceholder')} help={t('sources.explore.searchHelp')} />
          <LanguoidPicker search={search} picked={null} onPick={(h) => { if (h) { setLang({ code: h.code, name: h.name }); setQuery(''); } }}
            detail={(h) => (opens.has(h.code) ? t('referenceLanguage.bibles', { count: opens.get(h.code)!.length }) : null)}
            unlisted={t('reference.addBible.listed')} noMatch={t('reference.addBible.noMatch')} unreachable={t('reference.addBible.unreachable')} />
          {chips.length > 1 ? (
            <ChipWrap>
              {chips.map((code) => (
                <HelpRow key={code} of="sources.language">
                  <Chip label={lang && code === lang.code && !team.includes(code) ? lang.name || code : languageLabel(code)} on={code === shownKey}
                    help={t('sources.explore.languageHelp')} onPress={() => { setChosen(code); if (lang && code !== lang.code) setLang(null); }} />
                </HelpRow>
              ))}
            </ChipWrap>
          ) : null}
          {sections === null ? (
            <>
              <SectionLabel label={t('sources.explore.biblesIn', { language: lang ? lang.name || lang.code : languageLabel(shownKey) })} />
              <Text style={txt.smMuted}>{t('common.loading')}</Text>
            </>
          ) : sections.map(({ code, bibles, problem }) => (
            <View key={code}>
              <SectionLabel label={t('sources.explore.biblesIn', { language: lang ? lang.name || languageOf(bibles) || lang.code : languageLabel(code) })} />
              {bibles.length === 0 ? (
                <Card><Text style={txt.smMuted}>{problem || t('sources.explore.noBibles')}</Text></Card>
              ) : (
                <Group>
                  {bibles.map((b, i) => (
                    <HelpRow key={b.bibleId} of="sources.bible">
                      <Row label={`${b.abbreviation} · ${b.name}`} sub={mediaLine(b)} help={t('sources.explore.bibleHelp')}
                        {...(mine.has(`biblebrain.${b.bibleId}`) ? { badge: t('sources.explore.myBible'), badgeTone: 'brand' as const } : {})}
                        onPress={() => setPicked({ kind: 'biblebrain', bibleId: b.bibleId })} last={i === bibles.length - 1} />
                    </HelpRow>
                  ))}
                </Group>
              )}
            </View>
          ))}
        </>
      )}
      {librarySources.length > 0 ? (
        <>
          <SectionLabel label={t('sources.explore.inLibrary')} />
          <Group>
            {librarySources.map((s, i) => (
              <HelpRow key={s.itemId} of="sources.bible">
                <Row label={`${s.doc.abbreviation} · ${s.doc.name}`} sub={s.doc.offline === 'allowed' ? t('sources.explore.keptOffline') : t('sources.explore.streamsOnlyLine')}
                  help={t('sources.explore.bibleHelp')}
                  {...(mine.has(s.itemId) ? { badge: t('sources.explore.myBible'), badgeTone: 'brand' as const } : {})}
                  onPress={() => setPicked({ kind: 'library', itemId: s.itemId })} last={i === librarySources.length - 1} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
      <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{t('sources.explore.footnote')}</Text>
    </Screen>
  );
}

/** A sideways row of chips that keeps the lit one in view, as RefChips does (recording/blocks.tsx). */
function LitInView(props: { lit: string | null; keys: string[]; children: (key: string) => ReactNode }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const xs = useRef(new Map<string, number>());
  useEffect(() => {
    const x = props.lit === null ? undefined : xs.current.get(props.lit);
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - space.lg), animated: true });
  }, [props.lit]);
  return (
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {/* help-each: each chip is drawn by the caller, in its own HelpRow */}
      {props.keys.map((k) => (
        <View key={k} onLayout={(e) => {
          const x = e.nativeEvent.layout.x;
          xs.current.set(k, x);
          if (k === props.lit && x > space.lg) scroll.current?.scrollTo({ x: x - space.lg, animated: false });
        }}>
          {props.children(k)}
        </View>
      ))}
    </ScrollView>
  );
}

/** My Bibles could not be kept on this device: a full phone is expected; anything else is a fault. The toast says it either way. */
function myBiblesFailed(where: string, e: unknown): void {
  const code = writeFailureCode(e);
  if (code === 'nospace') noteExpected(where, e, code);
  else reportError(where, e, false, code);
}

/** One Bible: what it has, any chapter to read and hear, and Add to My Bibles. */
function BibleDetailView(props: {
  ctx: Ctx; picked: Picked; lib: { itemId: string; doc: SourceDoc; hash: string } | undefined; languageId: string | null; unitId: string | undefined;
  mine: ReturnType<typeof useMyBibles>; header: React.ReactNode;
}) {
  const { ctx, picked, lib, mine } = props;
  const [bible, setBible] = useState<BibleDetail | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const bibleId = picked.kind === 'biblebrain' ? picked.bibleId : lib?.doc.provider.kind === 'biblebrain' ? lib.doc.provider.bibleId : null;
  useEffect(() => {
    if (!bibleId || !bibleBrain) return;
    let live = true;
    bibleBrain.bible(bibleId).then((b) => { if (live) setBible(b); }).catch((e: unknown) => { if (live) setProblem(bibleErrorText(e)); });
    return () => { live = false; };
  }, [bibleId]);

  const option: SourceOption | undefined = picked.kind === 'library'
    ? (lib ? { itemId: lib.itemId, kind: 'library', from: 'mine', name: lib.doc.name, abbreviation: lib.doc.abbreviation, language: lib.doc.language, doc: lib.doc, docHash: lib.hash, ...(bible ? { bible } : {}) } : undefined)
    : (bible ? { itemId: `biblebrain.${bible.bibleId}`, kind: 'biblebrain', from: 'mine', name: bible.name, abbreviation: bible.abbreviation, language: bible.language, bible } : undefined);

  // Which chapter to show: the passage's own when this Bible has it, else its first (UI audit, finding 37).
  const passageRange = props.unitId ? unitCoordinates(props.unitId) : null;
  const passageBook = passageRange?.book ?? (props.unitId ? /\/([A-Z0-9]{3})/.exec(props.unitId)?.[1] : undefined);
  const books = useMemo(() => {
    if (picked.kind === 'library') return (lib?.doc.books ?? []).map((b) => ({ book: b.book, name: b.name, chapters: 0 }));
    return (bible?.books ?? []).map((b) => ({ book: b.book, name: b.name, chapters: b.chapters }));
  }, [picked.kind, lib, bible]);
  const [book, setBook] = useState<string | null>(null);
  const current = book ?? (books.find((b) => b.book === passageBook)?.book ?? books[0]?.book ?? null);
  const chapters = books.find((b) => b.book === current)?.chapters ?? 0;
  // The passage's chapter in the passage's book, unless this Bible's book is shorter.
  const startOf = (b: string | null, count: number) => {
    const c = b === passageBook ? passageRange?.start.chapter ?? 1 : 1;
    return count > 0 && c > count ? 1 : c;
  };
  const [shownChapter, setChapter] = useState<number | null>(null);
  const chapter = shownChapter ?? startOf(current, chapters);
  const range: VerseRange | null = current ? { book: current, start: { chapter, verse: 1 }, end: { chapter, verse: 999 } } : null;
  const { get } = useLibraryDocs(ctx.language.orgId, picked.kind === 'library' ? [lib?.doc.versification] : []);
  // A library Bible's last chapter of the book, from its numbering; unknown until that document is here.
  const v11n = picked.kind === 'library' && lib ? get<VersificationDoc>(lib.doc.versification) : null;
  const lastChapter = v11n && current ? chaptersInBook(v11n, current) || null : null;
  const passage = { range, ref: range ? refText(range) : '', versification: null, options: option ? [option] : [], loading: !option, notOnDevice: false, get };

  const has = option ? mine.has(option.itemId) : false;
  const offers = option && current ? offersFor(option, current) : null;
  const entry = (o: SourceOption): MyBible => ({
    itemId: o.itemId, kind: o.kind === 'library' ? 'library' : 'biblebrain', name: o.name, abbreviation: o.abbreviation,
    language: o.language, ...(o.kind === 'biblebrain' && bible ? { bibleId: bible.bibleId } : {})
  });
  async function add() {
    if (!option || !props.languageId) return;
    setBusy(true);
    try {
      await mine.add(entry(option));
      ctx.toast(t('sources.explore.added', { abbr: option.abbreviation }));
      ctx.back();
    } catch (e) {
      myBiblesFailed('my bibles: add', e); // i18n-ignore: log label
      ctx.toast(t('sources.explore.notAdded'), 'problem');
    } finally { setBusy(false); }
  }
  // Removing says so; the footer then offers Add to My Bibles again (STUDY-032).
  async function remove() {
    if (!option) return;
    try {
      await mine.remove(option.itemId);
      ctx.toast(t('sources.explore.removed', { abbr: option.abbreviation }));
    } catch (e) {
      myBiblesFailed('my bibles: remove', e); // i18n-ignore: log label
      ctx.toast(t('sources.explore.notRemoved'), 'problem');
    }
  }

  const footer = option && props.languageId ? (
    has ? <PrimaryBtn label={t('sources.explore.inMyBibles')} icon="check" disabled onPress={() => undefined} />
      : <PrimaryBtn label={t('sources.explore.addToMyBibles')} icon="plus" busy={busy} help={t('sources.explore.addHelp')} onPress={() => void add()} />
  ) : undefined;

  const page = useRef<ScrollViewInstance>(null);
  const more = useMoreBelow(page);
  return (
    <Screen fixed header={props.header} footer={footer}>
      <ScrollView ref={page} {...more.scrollProps} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {!option ? (
          <EmptyState icon="book" title={problem || t('common.loading')} />
        ) : (
          <>
            <Card>
              <Text style={txt.title}>{option.name}</Text>
              <Text style={txt.xs}>{option.abbreviation} · {bible?.languageName ?? option.language}</Text>
              <View style={styles.badges}>
                <Badge label={offlineAllowed(option) ? t('sources.explore.keptOffline') : t('sources.explore.streamsOnly')} tone={offlineAllowed(option) ? 'green' : 'default'} />
                {bible ? <Badge label={mediaLine(bible)} /> : null}
                {offers && !offers.audio && current ? <Badge label={testamentOf(current) === 'OT' ? t('sources.explore.noAudioOT') : t('sources.explore.noAudioNT')} tone="amber" /> : null}
              </View>
              {has ? <LinkBtn label={t('sources.explore.remove')} color={C.muted} style={{ alignSelf: 'flex-start' }} help={t('sources.explore.removeHelp')} onPress={() => void remove()} /> : null}
            </Card>
            {books.length > 1 ? (
              <LitInView lit={current} keys={books.map((b) => b.book)}>
                {(k) => {
                  const b = books.find((x) => x.book === k)!;
                  return (
                    <HelpRow of="sources.book">
                      <Chip label={b.name} on={b.book === current} help={t('sources.explore.bookHelp')} onPress={() => { setBook(b.book); setChapter(startOf(b.book, b.chapters)); }} />
                    </HelpRow>
                  );
                }}
              </LitInView>
            ) : null}
            {chapters > 1 ? (
              <LitInView lit={String(chapter)} keys={Array.from({ length: chapters }, (_, i) => String(i + 1))}>
                {(k) => {
                  const c = Number(k);
                  return (
                    <HelpRow of="sources.chapter">
                      <Chip label={formatNumber(c)} on={c === chapter} accessibilityLabel={t('sources.explore.chapter', { n: c })} help={t('sources.explore.chapterHelp', { n: c })} onPress={() => setChapter(c)} />
                    </HelpRow>
                  );
                }}
              </LitInView>
            ) : picked.kind === 'library' ? (
              <View style={styles.chapterStep}>
                <LinkBtn label={t('sources.explore.previousChapter')} help={t('sources.explore.previousChapterHelp')} onPress={() => setChapter(Math.max(1, chapter - 1))} />
                <Text style={txt.sm}>{t('sources.explore.chapter', { n: chapter })}</Text>
                {/* Stops at the book's last chapter (STUDY-034). */}
                {lastChapter === null || chapter < lastChapter
                  ? <LinkBtn label={t('sources.explore.nextChapter')} help={t('sources.explore.nextChapterHelp')} onPress={() => setChapter(lastChapter === null ? chapter + 1 : Math.min(lastChapter, chapter + 1))} />
                  : <View />}
              </View>
            ) : null}
            <SourceView ctx={ctx} unitId={props.unitId ?? ''} languageId={props.languageId ?? ''} passage={passage} option={option} chips={false} />
          </>
        )}
      </ScrollView>
      <MoreBelow show={more.show} onPress={more.scrollDown} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chips: { gap: space.sm, paddingVertical: 2 },
  chapterStep: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.md }
});

export const contracts = contractsFor('bible_explore');
