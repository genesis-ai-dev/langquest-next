// Reference material by level (docs/reference-material.md; app-only screens,
// reasons in test/specParity.test.ts). The demo's one Reference Library
// (config.tsx ReferenceLibraryScreen, ORG-8) grows into what the owner asked
// for: an organization recommends options, a language narrows or adds to
// them for its team, translators still choose for themselves, and everyone
// sees what has audio and what can be kept offline.
//   Bibles        recommended sources at this level, adding one (LangQuest's or Bible Brain's)
//   Bible         one source: text, audio, timings per testament, offline, copyright; verse timings
//   Guides/Notes  guides and notes with recommendations and a filter
//   Coverage      which recommended material reaches each of a language's passages
//   What helps    one passage: its text a tap away in a Bible you choose, what each help says
//                 there, Show here / Hide here, and Add a help, a note for translators first
//                 (demo ADR-042; design principles 12, 13)
// One main action per screen, the rest one labelled tap away (decision 56).
// Pure reading lives in src/reference/ (model.ts, coverage.ts, timings.ts, offered.ts).
import { newCommandId, derivePassage, sourceCredit, keyTermsForUnit, languageName, type libraryUnitRange, materialsFor, unitTitle,
  type RecommendationSource, type SourceDoc, type TemplateDoc, type VersificationDoc
} from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { HelpRow } from '../helpMode/helpBadge';
import { creditText, licenceName } from '../sources/licence';
import { LicenceDetails } from '../sources/LicenceSheet';
import { Badge, Banner, Card, Chip, ChipRow, ChipWrap, Disclosure, EmptyState, GhostBtn, Group, Header, PrimaryBtn, ProgressBar, Row, Screen, SearchField, SectionLabel, Sheet, ShowMore, SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { sourceLine, type SharedItem } from '../library/model';
import { useLibrary, useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { noteExpected } from '../diagnostics/report';
import { BibleError, bibleDetail, biblesIn, bibleSearchAvailable, heldDetail, type BibleDetail, type BibleSummary } from '../sources/bibleBrainAdmin';
import { coverageSummary, itemReaches } from '../reference/coverage';
import {
  offlineLine, orgLevelCan, recActions, recLabel, recOn, recState, recTone,
  sourceFacts, sourceFromBible, sourceSummary, testamentLines, timingsNeeded, type Level
} from '../reference/model';
import { bibleBrainIds, bibleLine, findReady, offeredBibleLanguages, providerName, readySources, splitBibles } from '../reference/biblesModel';
import { withoutEmpty } from '../reference/offeredLanguagesModel';
import { timingsOffer, bookTimingLine, failReason, jobView, publicationLine, timedBookCount, type JobOutcome } from '../reference/timingsModel';
import { KIND_FILTERS, activeFilterCount, filterGuides, filterOptions, guideItems, guideLine, guideRows, kindFilterLabel, type KindFilter } from '../reference/guidesModel';
import {
  addableHelps, addableLine, coverageFor, coverageNames, coverageRow, coverageShown, guideStudies, helpCards, noGuideLine, noteBooks, notesHere, offeredAmong, ownGuideItem,
  passageChoices, passageHelps, passageLinkSpec, refIcon, templateVersification, visibleNotes, writtenHelps, type CoverFilter
} from '../reference/passagesModel';
import { usePassages } from '../reference/usePassages';
import { useRecommend, useRefItems, useTimingJobs, useTimingPublisher, type TimingJob } from '../reference/useReference';
import { addBibleBrainSource, publishTimingJob, requestTimings } from '../reference/referenceActions';
import { levelOf, referenceFailure } from '../reference/failureModel';
import { useFilesHere } from '../audio/useFilesHere';
import { listedMedia, subscribedMedia } from '../reference/openMediaModel';
import { teamLanguage, teamLanguages, languageLabel } from '../reference/languages';
import { termsInText } from '../recording/workspaceModel';
import { HelpCard, PassageTextBar, WordChip } from '../helps/helps';
import { NotesSheet } from '../helps/NotesSheet';
import { KeptPictures } from '../helps/KeptPictures';
import { DictionarySheet } from '../helps/lazyDictionary';
import type { ArticleAt } from '../helps/DictionarySheet';
import { articleTermId, articlesHere, dictionariesOf, dictionaryBooks, firstSentence, wordLabel } from '../reference/dictionaryModel';
import { DashedBtn } from '../recording/blocks';
import { useBible } from '../helps/useBible';
import { AddWordSheet, ListWordSheet } from '../helps/reference';
import { usePassageKeyWords } from '../keyTerms/usePassageKeyWords';
import type { WordHere } from '../keyTerms/listsModel';
import { bookOf } from '../recording/model';
import { contractsFor } from '../shell/screenContracts';
import { bibleErrorText } from '../sources/bibleBrain';
import { useBibleBrainBibles } from '../sources/useBibleBrainBibles';
import { useBibleBrainLanguages } from '../sources/useBibleBrainLanguages';
import { FIND_FROM } from '../reference/kindFoldModel';
import { useOfferedLanguageSearch } from '../reference/useOfferedLanguageSearch';
import { LanguoidPicker } from '../org/languoidPicker';
import type { LanguoidHit } from '../org/languoidModel';
import { space, TINT } from '../ui/theme';

const STEP = 25;

/** May this person change recommendations here? The organization's need an organization-wide role; a language's, Manage Reference there. */
function canActAt(ctx: Ctx, level: Level): boolean {
  return level.kind === 'org' ? orgLevelCan(ctx.org.state, ctx.session.actorId, 'manage_reference') : ctx.session.can('manage_reference');
}

function levelName(ctx: Ctx, level: Level): string {
  if (level.kind === 'language') return languageName(ctx.org.state, level.languageId);
  return ctx.org.state?.org?.value.name ?? t('reference.organization');
}

const levelParams = (level: Level): Record<string, string> => (level.kind === 'language' ? { languageId: level.languageId } : {});

function Intro(props: { children: ReactNode }) {
  return <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{props.children}</Text>;
}

/** What a recommendation button does, for help mode: who gets the item, or stops getting it. */
function recHelp(level: Level, r: ReturnType<typeof recState>): string {
  if (level.kind === 'org') return r.org ? t('reference.rec.stopOrgHelp') : t('reference.rec.recommendOrgHelp');
  return recOn(r) ? t('reference.rec.stopLanguageHelp') : t('reference.rec.recommendLanguageHelp');
}

/** Recommend, stop, hide or follow the organization, for one item at this level. */
function RecButtons(props: { ctx: Ctx; level: Level; itemId: string; name: string; rec: ReturnType<typeof useRecommend> }) {
  const r = recState(props.ctx.org.state?.recommendations, props.ctx.language.state, props.level, props.itemId);
  return (
    <View style={styles.actions}>
      {/* help-each: one button, its help said for what it does now */}
      {recActions(r, props.level).map((a) => (
        <SmallBtn key={a.id} label={a.label} tone={(props.level.kind === 'org' ? r.org : recOn(r)) ? 'plain' : 'primary'} disabled={props.rec.busy} help={recHelp(props.level, r)}
          onPress={() => void props.rec.run(props.level, props.itemId, props.name, a.id)} />
      ))}
    </View>
  );
}

// ─── Bibles ──────────────────────────────────────────────────────────────────────────

export function ReferenceBibles(ctx: Ctx) {
  const level = levelOf(ctx);
  const beside = useOpenDetail();
  const { lib, rows, docs } = useRefItems(ctx, it => !subscribedMedia(it.subscription));
  const canAct = canActAt(ctx, level);
  const rec = useRecommend(ctx);
  const shared = useSharedItems('material', lib.orgId);
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState(STEP);

  // Bible Brain's detail says whether FCBH has timings and what may be kept offline; asked once a session.
  const [, setDetails] = useState(0);
  const bibleIds = bibleBrainIds(rows);
  useEffect(() => {
    if (!bibleIds || !bibleSearchAvailable) return;
    let active = true;
    void Promise.all(bibleIds.split(',').filter((id) => !heldDetail(id)).map((id) => bibleDetail(id).catch((e: unknown) => noteExpected('bible detail', e))))
      .then(() => { if (active) setDetails((x) => x + 1); });
    return () => { active = false; };
  }, [bibleIds]);

  if (!ctx.language.state || !ctx.org.state) return <Screen header={<Header title={t('reference.bibles.title')} onBack={ctx.back} />}><EmptyState title={t('common.loading')} /></Screen>;
  const { loading, on, hidden, off } = splitBibles(rows, ctx.org.state?.recommendations, ctx.language.state, level);
  // With none recommended, it says only what this person can do here: add one, recommend one listed below, both or neither (UI audit, finding 56).
  const canAdd = lib.canWrite('material');
  const below = canAct && off.length > 0;
  const noneLine = canAdd && below ? t('reference.bibles.noneRecommended') : canAdd ? t('reference.bibles.noneRecommendedAdd')
    : below ? t('reference.bibles.noneRecommendedBelow') : t('reference.bibles.noneRecommendedYet');

  const card = ({ r }: (typeof on)[number]) => {
    const doc = r.doc as SourceDoc;
    const facts = sourceFacts(doc, docs.get, doc.provider.kind === 'biblebrain' ? heldDetail(doc.provider.bibleId) : null);
    const st = recState(ctx.org.state?.recommendations, ctx.language.state, level, r.it.itemId);
    const label = recLabel(st, level);
    return (
      <HelpRow key={r.it.itemId} of="reference.bibleCard">
        <Card current={beside?.screen === 'reference_source' && beside.params['itemId'] === r.it.itemId}
          onPress={() => ctx.go('reference_source', { itemId: r.it.itemId, ...levelParams(level) })} accessibilityLabel={t('reference.itemLabel', { name: r.it.name, state: label })}
          help={t('reference.bibles.cardHelp')}>
          <View style={styles.titleRow}>
            <Text style={[txt.h3, styles.titleText]}>{r.it.name}</Text>
            <Badge label={label} tone={recTone(st)} />
          </View>
          <Text style={txt.xs}>{[doc.abbreviation, languageLabel(doc.language), providerName(doc.provider.kind), sourceLine(r.it)].join(' · ')}</Text>
          <Text style={txt.sm}>{sourceSummary(facts)}</Text>
          {canAct ? <RecButtons ctx={ctx} level={level} itemId={r.it.itemId} name={r.it.name} rec={rec} /> : null}
        </Card>
      </HelpRow>
    );
  };

  return (
    <Screen header={<Header title={t('reference.bibles.title')} sub={levelName(ctx, level)} onBack={ctx.back} />}
      // Adding a Bible follows LangQuest's or publishes Bible Brain's in the organization's library (`mayWriteLibrary`).
      footer={canAdd ? <PrimaryBtn help={t('help.stock.addBible')} label={t('reference.bibles.add')} icon="plus" onPress={() => setAdding(true)} /> : undefined}>
      <Intro>{level.kind === 'org' ? t('reference.bibles.introOrg') : t('reference.bibles.introLanguage')}</Intro>
      <SectionLabel label={t('reference.bibles.recommended', { n: on.length })} />
      {on.length ? on.slice(0, n).map(card) : (
        <Card><Text style={txt.smMuted}>{loading ? t('common.loading') : noneLine}</Text></Card>
      )}
      <ShowMore remaining={on.length - n} step={STEP} onMore={() => setN(n + STEP)} />
      {hidden.length ? (
        <>
          <SectionLabel label={t('reference.bibles.hidden', { n: hidden.length })} />
          {hidden.map(card)}
        </>
      ) : null}
      {off.length ? (
        <>
          <SectionLabel label={t('reference.bibles.notRecommended', { n: off.length })} />
          {off.map(card)}
        </>
      ) : null}
      {adding ? <AddBibleSheet ctx={ctx} level={level} shared={shared} rec={rec} onClose={() => setAdding(false)} /> : null}
    </Screen>
  );
}

/** Add a Bible: one of LangQuest's ready sources (followed, updating itself), or one from Bible Brain (published here). Either is then recommended at this level. */
function AddBibleSheet(props: { ctx: Ctx; level: Level; shared: ReturnType<typeof useSharedItems>; rec: ReturnType<typeof useRecommend>; onClose: () => void }) {
  const { ctx, level, shared, rec } = props;
  const lib = useLibrary(ctx);
  const [tab, setTab] = useState<'ready' | 'biblebrain'>('ready');
  const [busy, setBusy] = useState(false);
  const sharedV = useSharedItems('versification', lib.orgId);
  const readyDocs = useLibraryDocs(lib.orgId, shared.rows.filter(s => !listedMedia(s)).map((s) => s.latest_hash));
  const ready = readySources(shared.rows, readyDocs, lib.items('material'), teamLanguages(ctx.org.state, ctx.language.state, ctx.language.languageId));
  // LangQuest has dozens of Bibles: a long list is found by typing, like any picker.
  const [readyQ, setReadyQ] = useState('');
  const readyShown = findReady(ready, readyDocs, readyQ);
  // The team's language to start, its Bibles listed; Change types another, from only the languages Bible Brain has Bibles in.
  const fallback = teamLanguage(ctx.org.state, ctx.language.state, ctx.language.languageId);
  const [q, setQ] = useState('');
  const [lang, setLang] = useState<LanguoidHit | null>(() => ({ id: `picked:${fallback}`, name: languageLabel(fallback), dialect: false, parentName: null, alsoCalled: null, code: fallback }));
  const [bibles, setBibles] = useState<BibleSummary[] | null>(null);
  const [picked, setPicked] = useState<BibleDetail | null>(null);
  // A LangQuest Bible shows what it is before it is added, as Bible Brain's do (UI audit, finding 60).
  const [readyPicked, setReadyPicked] = useState<SharedItem | null>(null);
  const [error, setError] = useState('');
  const searching = tab === 'biblebrain' && bibleSearchAvailable && !lang;
  const bibleLanguages = useBibleBrainLanguages(searching);
  const offered = useMemo(() => (bibleLanguages ? offeredBibleLanguages(bibleLanguages) : null), [bibleLanguages]);
  const found = useOfferedLanguageSearch(q, offered, searching);
  // Each language says how many Bibles open when it is picked, once Bible Brain says (useBibleBrainBibles); one with none goes.
  const opens = useBibleBrainBibles(found.hits.slice(0, 12).map((h) => h.code));
  const search = withoutEmpty(found, (code) => opens.get(code)?.length === 0);
  const count = (h: LanguoidHit) => {
    const n = h.code === lang?.code ? bibles?.length : opens.get(h.code)?.length;
    return n === undefined ? null : t('referenceLanguage.bibles', { count: n });
  };

  useEffect(() => {
    if (!lang) { setBibles(null); return; }
    let active = true;
    setBibles(null);
    biblesIn(lang.code).then((bs) => { if (active) setBibles(bs); }).catch((e: unknown) => { if (active) setError(searchFailure(e)); });
    return () => { active = false; };
  }, [lang]);

  async function addReady(s: SharedItem) {
    setBusy(true);
    try {
      const itemId = await lib.subscribe(s, true);
      await rec.run(level, itemId, s.name, 'recommend');
      props.onClose();
    } catch (e) {
      ctx.toast(t('reference.addBible.notAdded', { reason: referenceFailure('add ready source', e) }), 'problem'); // i18n-ignore: 'add ready source' is a log label
    } finally {
      setBusy(false);
    }
  }
  async function pick(b: BibleSummary) {
    setBusy(true);
    try { setPicked(await bibleDetail(b.bibleId)); } catch (e) { ctx.toast(referenceFailure('bible detail', e), 'problem'); } finally { setBusy(false); } // i18n-ignore: 'bible detail' is a log label
  }
  async function addBibleBrain(d: BibleDetail) {
    setBusy(true);
    try {
      const itemId = await addBibleBrainSource(lib, d, sharedV.rows);
      await rec.run(level, itemId, d.name, 'recommend');
      props.onClose();
    } catch (e) {
      ctx.toast(t('reference.addBible.notAdded', { reason: referenceFailure('add bible brain source', e) }), 'problem'); // i18n-ignore: 'add bible brain source' is a log label
    } finally {
      setBusy(false);
    }
  }

  const readyDoc = readyPicked ? readyDocs.get(readyPicked.latest_hash) as SourceDoc | null : null;
  const pickedDoc = picked ? sourceFromBible(picked, '0'.repeat(64)) : null;
  const facts = pickedDoc && picked ? sourceFacts(pickedDoc, () => null, picked)
    : readyDoc ? sourceFacts(readyDoc, readyDocs.get) : null;
  // Who owns it and its licence, said once by one name, with what the licence lets the team do (LAN-2).
  const credit = pickedDoc ? sourceCredit(pickedDoc) : readyDoc ? sourceCredit(readyDoc) : null;
  const unpick = () => { setPicked(null); setReadyPicked(null); };
  const shown = picked ? { name: picked.name, sub: [picked.abbreviation, picked.languageName, providerName('biblebrain')].join(' · '), add: () => void addBibleBrain(picked) }
    : readyPicked && readyDoc ? { name: readyPicked.name, sub: [readyDoc.abbreviation, languageLabel(readyDoc.language), readyPicked.org_name].join(' · '), add: () => void addReady(readyPicked) }
    : null;
  return (
    <Sheet visible title={shown ? shown.name : t('reference.addBible.title')} onClose={props.onClose}
      onBack={shown ? unpick : undefined}
      sub={shown ? shown.sub : t('reference.addBible.sub')}
      footer={shown ? (
        <>
          <PrimaryBtn help={t('help.stock.addRecommend')} label={t('reference.addBible.addAndRecommend')} onPress={shown.add} busy={busy} />
          <GhostBtn label={t('reference.addBible.backToList')} help={t('reference.addBible.backToListHelp')} onPress={unpick} />
        </>
      ) : undefined}>
      {shown && facts ? (
        <>
          <Group>
            {testamentLines(facts).map((l, i, all) => <Row key={l.testament} icon="book" label={l.label} sub={l.line} last={i === all.length - 1} />)}
          </Group>
          <Text style={txt.sm}>{offlineLine(facts)}</Text>
          {credit ? <LicenceDetails credit={credit} /> : null}
        </>
      ) : (
        <>
          <ChipWrap>
            <Chip label={t('reference.addBible.fromLangQuest')} on={tab === 'ready'} help={t('reference.addBible.fromLangQuestHelp')} onPress={() => setTab('ready')} />
            <Chip label={providerName('biblebrain')} icon="search" on={tab === 'biblebrain'} help={t('reference.addBible.bibleBrainHelp')} onPress={() => setTab('biblebrain')} />
          </ChipWrap>
          {tab === 'ready' ? (
            !shared.loaded ? <Text style={txt.smMuted}>{t('common.loading')}</Text>
              : ready.length === 0 ? <Text style={txt.smMuted}>{shared.error ? t('reference.addBible.listNotLoaded') : t('reference.addBible.nothingMore')}</Text>
              : (
                <>
                  {ready.length >= FIND_FROM ? <SearchField value={readyQ} onChangeText={setReadyQ} placeholder={t('reference.addBible.readySearchPlaceholder')} help={t('reference.addBible.readySearchHelp')} /> : null}
                  {readyShown.length === 0 ? <Text style={txt.smMuted}>{t('common.nothingMatches', { query: readyQ.trim() })}</Text> : (
                    <Group>
                      {readyShown.map((s, i) => {
                        const doc = readyDocs.get(s.latest_hash) as SourceDoc;
                        // Its licence by its one name only (Caleb, 2026-12-15); a tap on the row shows the details.
                        const licence = sourceCredit(doc).licence;
                        return (
                          <HelpRow key={`${s.org_id}/${s.item_id}`} of="reference.readyBible">
                            <Row icon="book" label={s.name} disabled={busy} last={i === readyShown.length - 1}
                              sub={[s.org_name, languageLabel(doc.language), sourceSummary(sourceFacts(doc, readyDocs.get)), licence ? licenceName(licence) : ''].filter(Boolean).join(' · ')} help={t('reference.addBible.bibleHelp')} onPress={() => setReadyPicked(s)} />
                          </HelpRow>
                        );
                      })}
                    </Group>
                  )}
                </>
              )
          ) : !bibleSearchAvailable ? (
            <Text style={txt.smMuted}>{t('reference.addBible.noServer')}</Text>
          ) : (
            <>
              {lang ? null : <SearchField value={q} onChangeText={setQ} placeholder={t('reference.addBible.searchPlaceholder')} help={t('reference.addBible.searchHelp')} />}
              {/* sheet-problem-ignore: the search's own answer, under its search field; this part of the sheet has no footer */}
              {error ? <Text style={txt.error}>{error}</Text> : null}
              <LanguoidPicker search={search} picked={lang} onPick={(h) => { setLang(h); setQ(''); setError(''); }} detail={count}
                unlisted={t('reference.addBible.listed')} noMatch={t('reference.addBible.noMatch')} unreachable={t('reference.addBible.unreachable')} />
              {lang && bibles === null && !error ? <Text style={txt.smMuted}>{t('common.loading')}</Text> : null}
              {bibles && bibles.length === 0 ? <Text style={txt.smMuted}>{t('reference.addBible.noneInLanguage')}</Text> : null}
              {bibles && bibles.length ? (
                <Group>
                  {bibles.map((b, i) => (
                    <HelpRow key={b.bibleId} of="reference.bible">
                      <Row icon="book" label={b.name} disabled={busy} last={i === bibles.length - 1}
                        sub={`${b.abbreviation} · ${bibleLine(b)}`} help={t('reference.addBible.bibleHelp')} onPress={() => void pick(b)} />
                    </HelpRow>
                  ))}
                </Group>
              ) : null}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Why a Bible Brain search failed, plainly: a server without the Bible routes answers 404. */
function searchFailure(e: unknown): string {
  if (e instanceof BibleError && e.status === 404) return t('reference.addBible.noSearch');
  // Bible Brain's errors are already in the language showing; anything else is said plainly.
  return e instanceof BibleError ? e.message : bibleErrorText(e);
}

// ─── One Bible ───────────────────────────────────────────────────────────────────────

export function ReferenceSource(ctx: Ctx) {
  const level = levelOf(ctx);
  const itemId = ctx.params['itemId'] ?? '';
  const { lib, rows, docs } = useRefItems(ctx, (it) => it.itemId === itemId);
  const row = rows[0];
  const it = row?.it ?? null;
  const source = row?.doc?.format === 'source@1' ? row.doc : null;
  // This one Bible's books and their timings, to say what each book has (sources load without them).
  const bookDocs = useLibraryDocs(lib.orgId, source?.books.map((b) => b.doc) ?? []);
  const canAct = canActAt(ctx, level);
  const canManage = ctx.session.can('manage_reference');
  const rec = useRecommend(ctx);
  const bibleId = source?.provider.kind === 'biblebrain' ? source.provider.bibleId : null;
  const [detail, setDetail] = useState<BibleDetail | null>(bibleId ? heldDetail(bibleId) : null);
  const [detailError, setDetailError] = useState('');
  const [asking, setAsking] = useState(false);
  const booksOpen = ctx.details(`reference:source:${itemId}:books`);
  useEffect(() => {
    if (!bibleId || detail) return;
    let active = true;
    bibleDetail(bibleId).then((d) => { if (active) setDetail(d); }).catch((e: unknown) => { if (active) setDetailError(referenceFailure('bible detail', e)); }); // i18n-ignore: 'bible detail' is a log label
    return () => { active = false; };
  }, [bibleId, detail]);
  // Asking for timings and publishing them are organization-wide acts (request_timings, the source's next version).
  const canOrg = orgLevelCan(ctx.org.state, ctx.session.actorId, 'manage_reference');
  const timed = !!bibleId && canManage;
  const { jobs, refresh } = useTimingJobs(lib.orgId, it?.itemId ?? null, timed);
  const outcomes = useTimingPublisher(ctx, lib, it, jobs, timed && canOrg);

  if (!it || !source) {
    return <Screen header={<Header title={t('reference.source.title')} onBack={ctx.back} />}><EmptyState icon="book" title={it && !row?.doc ? t('common.loading') : t('reference.source.gone')} /></Screen>;
  }
  const facts = sourceFacts(source, (h) => bookDocs.get(h) ?? docs.get(h), detail);
  const need = timingsNeeded(source, facts, detail);
  const r = recState(ctx.org.state?.recommendations, ctx.language.state, level, it.itemId);
  const label = recLabel(r, level);
  const { followed, viaLangQuest, booksToTime, mayAsk } = timingsOffer(it, need, canOrg, jobs);

  async function ask() {
    if (!it || !source || asking) return;
    setAsking(true);
    try {
      const versification = (docs.get(source.versification) as VersificationDoc | null)?.code ?? 'eng';
      for (const q of need.requests) {
        await requestTimings(lib.orgId, { itemId: it.itemId, bibleId: q.bibleId, audioFileset: q.audioFileset, textFileset: q.textFileset, books: q.books, versification,
          ...(viaLangQuest ? { publishTo: viaLangQuest } : {}) });
      }
      ctx.toast(t('reference.source.asked', { count: booksToTime }));
      await refresh();
    } catch (e) {
      ctx.toast(t('reference.source.notAsked', { reason: referenceFailure('request timings', e) }), 'problem'); // i18n-ignore: 'request timings' is a log label
    } finally {
      setAsking(false);
    }
  }

  const timedBooks = timedBookCount(facts);
  return (
    <Screen header={<Header title={it.name} sub={[source.abbreviation, languageLabel(source.language), providerName(source.provider.kind)].join(' · ')} onBack={ctx.back} />}
      footer={mayAsk ? <PrimaryBtn label={t('reference.source.generate')} icon="clock" help={t('reference.source.generateHelp')} onPress={() => void ask()} busy={asking} /> : undefined}>
      <Card>
        <View style={styles.titleRow}>
          <Text style={[txt.h3, styles.titleText]}>{levelName(ctx, level)}</Text>
          <Badge label={label} tone={recTone(r)} />
        </View>
        {canAct ? <RecButtons ctx={ctx} level={level} itemId={it.itemId} name={it.name} rec={rec} /> : null}
      </Card>

      <SectionLabel label={t('reference.source.offers')} />
      <Group>
        {testamentLines(facts).map((l, i, all) => <Row key={l.testament} icon="book" label={l.label} sub={l.line} last={i === all.length - 1} />)}
      </Group>
      <Text style={[txt.sm, { paddingHorizontal: space.xs }]}>{offlineLine(facts)}</Text>
      {detailError && source.provider.kind === 'biblebrain' ? <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{t('reference.source.detailFailed', { reason: detailError })}</Text> : null}
      {creditText(sourceCredit(source)) ? (
        <Card>
          <LicenceDetails credit={sourceCredit(source)} />
          {source.provider.kind === 'biblebrain' ? <Text style={txt.xs}>{t('reference.source.fromBibleBrain')}</Text> : null}
        </Card>
      ) : null}
      <Text style={[txt.xs, { paddingHorizontal: space.xs }]}>{sourceLine(it)}</Text>

      <Disclosure icon="clock" title={t('reference.source.timingsByBook')} summary={t('reference.source.booksTimed', { timed: timedBooks, count: facts.books.length })} {...booksOpen}>
        {facts.books.map((b, i) => (
          <Row key={b.book} label={b.name} last={i === facts.books.length - 1} sub={bookTimingLine(facts, b)} />
        ))}
      </Disclosure>

      {source.provider.kind === 'biblebrain' && canManage ? (
        <>
          <SectionLabel label={t('reference.source.generating')} />
          {need.reason ? <Banner icon="lock" tone="amber" title={t('reference.source.cannotGenerate')} body={need.reason} /> : null}
          {followed && need.requests.length && !viaLangQuest ? <Banner icon="link"
            title={it.subscription?.sourceOrgName ? t('reference.source.follows', { org: it.subscription.sourceOrgName }) : t('reference.source.followsAnother')}
            body={t('reference.source.followsBody')} /> : null}
          {viaLangQuest && need.requests.length ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.source.viaLangQuest')}</Text> : null}
          {!need.reason && need.requests.length === 0 && detail ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.source.allTimed')}</Text> : null}
          {!detail && !detailError ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.source.checking')}</Text> : null}
          {mayAsk ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.source.untimedBooks', { count: booksToTime })}</Text> : null}
          {jobs.map((j) => <HelpRow key={j.id} of="reference.timingJob"><JobCard job={j} outcome={outcomes[j.id]} ctx={ctx} onRetry={async () => {
            try { await publishTimingJob(lib, it, j.id); ctx.toast(t('reference.source.published')); } catch (e) { ctx.toast(t('reference.source.notPublished', { reason: referenceFailure('publish timings', e) }), 'problem'); } // i18n-ignore: 'publish timings' is a log label
          }} /></HelpRow>)}
        </>
      ) : null}
    </Screen>
  );
}

function JobCard(props: { ctx: Ctx; job: TimingJob; outcome?: JobOutcome; onRetry: () => Promise<void> }) {
  const { job: j, outcome } = props;
  const failedOpen = props.ctx.details(`reference:job:${j.id}:failed`);
  const { what, state, badge, tone, percent } = jobView(j);
  const failed = outcome && 'failed' in outcome ? outcome.failed : [];
  return (
    <Card>
      <View style={styles.titleRow}>
        <Text style={[txt.h3, styles.titleText]}>{what}</Text>
        <Badge label={badge} tone={tone} />
      </View>
      <Text style={txt.sm}>{state}</Text>
      {percent !== null ? (
        <ProgressBar value={percent} />
      ) : null}
      {outcome && 'error' in outcome ? (
        <>
          <Text style={txt.error}>{t('reference.job.notPublishedYet', { reason: outcome.error })}</Text>
          <SmallBtn label={t('common.tryAgain')} icon="restart" help={t('reference.job.tryAgainHelp')} onPress={() => void props.onRetry()} />
        </>
      ) : null}
      {outcome && 'placed' in outcome ? (
        <Text style={txt.xs}>{publicationLine(outcome)}</Text>
      ) : null}
      {failed.length ? (
        <Disclosure icon="flag" title={t('reference.job.didNotPass')} summary={t('reference.job.notPublishedChapters', { count: failed.length })} {...failedOpen}
          {...(failedOpen.open ? {} : { help: t('reference.job.didNotPassHelp') })}>
          {failed.map((f, i) => <Row key={`${f.book}.${f.chapter}`} label={`${f.book} ${formatNumber(f.chapter)}`} sub={failReason(f.reason)} last={i === failed.length - 1} />)}
        </Disclosure>
      ) : null}
    </Card>
  );
}

// ─── Guides and notes ────────────────────────────────────────────────────────────────

export function ReferenceGuides(ctx: Ctx) {
  const level = levelOf(ctx);
  const state = ctx.language.state;
  const beside = useOpenDetail();
  const { lib, rows, docs } = useRefItems(ctx);
  // Guides and notes for every language are the organization's library (`mayWriteLibrary`); a language's own
  // manager writes a note in the language instead (UI audit, findings 54 and 55).
  const mayWrite = lib.canWrite('material');
  const canAct = canActAt(ctx, level);
  const rec = useRecommend(ctx);
  const [filtering, setFiltering] = useState(false);
  const [kind, setKind] = useState<KindFilter>('all');
  const [language, setLanguage] = useState<string | null>(null);
  const [book, setBook] = useState<string | null>(null);
  const [covers, setCovers] = useState(false);
  const [n, setN] = useState(STEP);
  const languageId = level.kind === 'language' ? level.languageId : null;
  const passages = usePassages(ctx, covers && !!languageId);
  const items = guideItems(rows);
  const reach = useMemo(() => {
    if (!covers || !passages || !state) return null;
    const all = new Map<string, RecommendationSource>(items.map((r) => [r.it.itemId, 'organization']));
    return coverageFor(state, passages, all, items, docs.get);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- items changes with rows
  }, [covers, passages, state, rows, docs.get]);
  // Material written in the app belongs to a language: shown at that language's level.
  const inApp = useMemo(() => (state && languageId ? writtenHelps(materialsFor(state)) : []), [state, languageId]);

  if (!state) return <Screen header={<Header title={t('reference.guides.title')} onBack={ctx.back} />}><EmptyState title={t('common.loading')} /></Screen>;
  const { languages, books } = filterOptions(items);
  const shown = filterGuides(items, { kind, language, book, covers }, reach);
  const active = activeFilterCount({ kind, language, book, covers });
  const withRec = guideRows(shown, ctx.org.state?.recommendations, state, level);
  const noteTo: Record<string, string> | null = mayWrite ? { itemId: 'new', kind: 'note', ...levelParams(level) }
    : languageId && ctx.session.can('manage_reference') ? { languageId } : null;
  const ownGuide = (r: (typeof withRec)[number]['r']) => r.doc?.format === 'study@2' && r.it.source !== 'subscription' && mayWrite;

  return (
    <Screen header={<Header title={t('reference.guides.title')} sub={levelName(ctx, level)} onBack={ctx.back} />}
      footer={noteTo ? <PrimaryBtn help={t('help.stock.newGuideNote')} label={t('reference.guides.newNote')} icon="plus" onPress={() => ctx.go('material_editor', noteTo)} /> : undefined}>
      <Intro>{t('reference.guides.intro')}</Intro>
      {/* Write your own, beside following others' (design principle 12; Get ready promises it). */}
      {mayWrite ? (
        <Group>
          <Row icon="sparkle" label={t('config.reference.writeGuide')} sub={t('config.reference.writeGuideSub')} last
            onPress={() => ctx.go('guide_editor', levelParams(level))} />
        </Group>
      ) : null}
      <ChipRow>
        <Chip label={active ? t('reference.guides.filterCount', { n: active }) : t('common.filter')} icon="filter" on={active > 0} help={t('reference.guides.filterHelp')} onPress={() => setFiltering(true)} />
        {active ? <Chip label={t('reference.guides.clear')} on={false} help={t('reference.guides.clearHelp')} onPress={() => { setKind('all'); setLanguage(null); setBook(null); setCovers(false); }} /> : null}
      </ChipRow>
      <SectionLabel label={t('reference.guides.inLibrary', { n: shown.length })} />
      {covers && !reach ? <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('reference.guides.workingOut')}</Text> : null}
      {withRec.length === 0 ? (
        <Card><Text style={txt.smMuted}>{items.length ? t('reference.guides.nothingMatches') : t('reference.guides.empty')}</Text></Card>
      ) : withRec.slice(0, n).map(({ r, st, label }) => (
        <HelpRow key={r.it.itemId} of="reference.guide"><Card current={beside?.screen === 'material_editor' && beside.params['itemId'] === r.it.itemId}
          onPress={() => (ownGuide(r)
            ? ctx.go('guide_editor', { itemId: r.it.itemId, ...levelParams(level) })
            : ctx.go('material_editor', { itemId: r.it.itemId, ...levelParams(level) }))} accessibilityLabel={t('reference.itemLabel', { name: r.it.name, state: label })}
          help={ownGuide(r) ? t('reference.guides.editHelp') : t('reference.guides.openHelp')}>
          <View style={styles.titleRow}>
            <Text style={[txt.h3, styles.titleText]}>{r.it.name}</Text>
            <Badge label={label} tone={recTone(st)} />
          </View>
          <Text style={txt.xs}>{guideLine(r, reach ? itemReaches(reach, r.it.itemId) : null)}</Text>
          {canAct ? <RecButtons ctx={ctx} level={level} itemId={r.it.itemId} name={r.it.name} rec={rec} /> : null}
        </Card></HelpRow>
      ))}
      <ShowMore remaining={withRec.length - n} step={STEP} onMore={() => setN(n + STEP)} />

      {inApp.length ? (
        <>
          <SectionLabel label={t('reference.writtenInApp', { n: inApp.length })} />
          <Group>
            {inApp.slice(0, STEP).map((m, i) => (
              <Row key={m.materialId} icon="note" label={m.title} last={i === Math.min(inApp.length, STEP) - 1}
                sub={m.scope.unitId ? t('reference.guides.onPassage', { passage: unitTitle(state, m.scope.unitId) }) : t('reference.guides.forTeam')} />
            ))}
          </Group>
          <Intro>{t('reference.guides.inAppNote')}</Intro>
        </>
      ) : null}

      <Sheet visible={filtering} title={t('common.filter')} onClose={() => setFiltering(false)} footer={<PrimaryBtn help={t('help.stock.closeFilter')} label={t('reference.guides.showItems', { count: shown.length })} onPress={() => setFiltering(false)} />}>
        <Text style={txt.xsStrong}>{t('reference.guides.whatKind')}</Text>
        {/* help-each: each kind shows different material */}
        <ChipRow>{KIND_FILTERS.map((k) => <Chip key={k} label={kindFilterLabel(k)} on={kind === k} help={k === 'all' ? t('reference.guides.kindAllHelp') : t('reference.guides.kindHelp')} onPress={() => setKind(k)} />)}</ChipRow>
        {languages.length ? (
          <>
            <Text style={txt.xsStrong}>{t('reference.guides.language')}</Text>
            <ChipRow>
              <Chip label={t('reference.guides.any')} on={!language} help={t('reference.guides.anyLanguageHelp')} onPress={() => setLanguage(null)} />
              {languages.map((l) => <HelpRow key={l} of="reference.filterLanguage"><Chip label={languageLabel(l)} on={language === l} help={t('reference.guides.languageHelp')} onPress={() => setLanguage(l)} /></HelpRow>)}
            </ChipRow>
          </>
        ) : null}
        {books.length ? (
          <>
            <Text style={txt.xsStrong}>{t('reference.guides.book')}</Text>
            <ChipRow>
              <Chip label={t('reference.guides.any')} on={!book} help={t('reference.guides.anyBookHelp')} onPress={() => setBook(null)} />
              {books.slice(0, 40).map((b) => <HelpRow key={b} of="reference.filterBook"><Chip label={b} on={book === b} help={t('reference.guides.bookHelp')} onPress={() => setBook(b)} /></HelpRow>)}
            </ChipRow>
          </>
        ) : null}
        {languageId ? (
          <Group>
            <Row label={t('reference.guides.covers')} sub={t('reference.guides.coversSub')} role="switch" checked={covers} onPress={() => setCovers(!covers)} last />
          </Group>
        ) : <Text style={txt.xs}>{t('reference.guides.coversFromLanguage')}</Text>}
      </Sheet>
    </Screen>
  );
}

// ─── Coverage ────────────────────────────────────────────────────────────────────────

export function ReferenceCoverage(ctx: Ctx) {
  const state = ctx.language.state;
  const level = levelOf(ctx);
  // Coverage is read against a language's template: the one in the params, else the open one.
  const languageId = level.kind === 'language' ? level.languageId : ctx.language.languageId || null;
  const beside = useOpenDetail();
  const { rows, docs } = useRefItems(ctx);
  const passages = usePassages(ctx, !!languageId);
  const [filter, setFilter] = useState<CoverFilter>('all');
  const [n, setN] = useState(STEP);
  const offered = useMemo(() => offeredAmong(ctx.org.state?.recommendations, state, rows), [ctx.org.state, state, rows]);
  const map = useMemo(() => (state && passages ? coverageFor(state, passages, offered, rows, docs.get) : null),
    [state, passages, offered, rows, docs.get]);
  const names = useMemo(() => coverageNames(rows), [rows]);

  if (!state) return <Screen header={<Header title={t('reference.coverage.title')} onBack={ctx.back} />}><EmptyState title={t('common.loading')} /></Screen>;
  if (!languageId || !passages) {
    return <Screen header={<Header title={t('reference.coverage.title')} onBack={ctx.back} />}><EmptyState icon="map" title={t('reference.coverage.noLanguage')} sub={t('reference.coverage.noLanguageSub')} /></Screen>;
  }
  const summary = map ? coverageSummary(map) : null;
  const shown = coverageShown(passages.passages, map, filter);
  return (
    <Screen header={<Header title={t('reference.coverage.title')} sub={languageName(ctx.org.state, languageId)} onBack={ctx.back} />}>
      <Intro>{t('reference.coverage.intro')}</Intro>
      {summary ? (
        <Card>
          <Text style={txt.h3}>{t('reference.passages', { count: summary.passages })}</Text>
          <Text style={txt.sm}>{t('reference.coverage.counts', { source: summary.withSource, guide: summary.withGuide, note: summary.withNote })}</Text>
          {summary.bare ? <Text style={[txt.sm, { color: TINT.amberText }]}>{t('reference.coverage.bare', { count: summary.bare })}</Text> : null}
          {offered.size === 0 ? <Text style={txt.xs}>{t('reference.coverage.nothingOffered')}</Text> : null}
        </Card>
      ) : <Card><Text style={txt.smMuted}>{t('reference.coverage.workingOut')}</Text></Card>}
      <ChipRow>
        <Chip label={t('reference.coverage.all')} on={filter === 'all'} help={t('reference.coverage.allHelp')} onPress={() => setFilter('all')} />
        <Chip label={t('reference.coverage.noGuide')} on={filter === 'bare'} count={summary?.bare} help={t('reference.coverage.noGuideHelp')} onPress={() => setFilter('bare')} />
        <Chip label={t('reference.coverage.withNotes')} on={filter === 'notes'} count={summary?.withNote} help={t('reference.coverage.withNotesHelp')} onPress={() => setFilter('notes')} />
      </ChipRow>
      {shown.length === 0 ? <Card><Text style={txt.smMuted}>{t('reference.coverage.noPassages')}</Text></Card> : (
        <Group>
          {shown.slice(0, n).map((p, i) => {
            const { what, bare } = coverageRow(map?.get(p.unitId) ?? [], names);
            return (
              <HelpRow key={p.unitId} of="reference.passage">
                <Row label={p.label} last={i === Math.min(n, shown.length) - 1}
                  current={beside?.screen === 'passage_reference' && beside.params['unitId'] === p.unitId}
                  sub={what.length ? what.join(' · ') : t('reference.coverage.nothingReaches')}
                  badge={bare ? t('reference.coverage.noGuideBadge') : undefined} badgeTone={bare ? 'amber' : undefined}
                  help={t('reference.coverage.passageHelp')} onPress={() => ctx.go('passage_reference', { unitId: p.unitId, languageId })} />
              </HelpRow>
            );
          })}
        </Group>
      )}
      <ShowMore remaining={shown.length - n} step={STEP} onMore={() => setN(n + STEP)} />
    </Screen>
  );
}

// ─── One passage ─────────────────────────────────────────────────────────────────────

/**
 * What helps on one passage (demo ADR-042 `PassageHelps`, design principle
 * 13): the passage in a Bible the admin chooses is one tap away at the top,
 * with key words and notes marked in it; each help says what it says here
 * (a guide's first step, a note's first words, the key words) above Show
 * here / Hide here; Add a help writes a note for translators first, or
 * places something from the library.
 */
export function PassageReference(ctx: Ctx) {
  const state = ctx.language.state;
  const unitId = ctx.params['unitId'] ?? '';
  const languageId = ctx.params['languageId'] ?? ctx.languageId ?? '';
  const [adding, setAdding] = useState(false);
  // The picker needs every option. Reading a passage needs only this
  // team's media, even in an organization that follows every edition.
  const chosen = useMemo(() => passageChoices(ctx.org.state, state, unitId), [ctx.org.state, state, unitId]);
  const { rows, docs } = useRefItems(ctx, it => adding || chosen.has(it.itemId) || !subscribedMedia(it.subscription));
  const canManage = ctx.session.can('manage_reference');
  const canNote = ctx.session.can('translate') || ctx.session.can('review') || ctx.session.can('fill_reference');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const text = ctx.details(`reference:passage:${unitId}:text`);
  const passage = useMemo(() => {
    if (!state || !state.units[unitId] || languageId !== ctx.language.languageId) return null;
    return { unitId, label: unitTitle(state, unitId), range: null as ReturnType<typeof libraryUnitRange> };
  }, [state, unitId, languageId, ctx.language.languageId]);
  const bible = useBible(ctx, passage ? unitId : null, languageId, { hidden: !text.open });
  const sel = state?.template?.value;
  const tdocs = useLibraryDocs(ctx.language.orgId, [sel?.docHash]);
  const offered = useMemo(() => offeredAmong(ctx.org.state?.recommendations, state, rows), [ctx.org.state, state, rows]);
  const result = useMemo(() => {
    if (!state || !passage) return null;
    const template = sel?.docHash ? (tdocs.get(sel.docHash) as TemplateDoc | null) : null;
    return passageHelps(state, passage, templateVersification(template, (h) => tdocs.get(h)), offered, rows, docs.get);
  }, [state, passage, sel?.docHash, tdocs, offered, rows, docs.get]);
  const inApp = useMemo(() => (state && passage ? writtenHelps(materialsFor(state, { unitId })) : []), [state, passage, unitId]);
  // Notes translators see on this passage: on a verse, a run of verses, or the whole of it.
  const notes = useMemo(() => (state && passage ? visibleNotes(derivePassage(state, unitId, indexesFor(state)).notes) : []),
    [state, passage, unitId]);
  // The language's key words in these verses, as the recorder finds them.
  const terms = useMemo(() => (state && passage ? keyTermsForUnit(state, unitId) : []), [state, passage, unitId]);
  const verseText = bible.rows?.map((r) => r.text).join(' ') ?? '';
  // And the words of the key-word lists the team uses that are on this passage (decision 172).
  const fromLists = usePassageKeyWords(ctx, passage ? unitId : null, { rows: bible.rows, rowsLanguage: bible.option?.language ?? null });
  const [openedWord, setOpenedWord] = useState<WordHere | null>(null);
  const termsHere = useMemo(() => {
    const found = verseText ? termsInText(verseText, terms) : [];
    return [...found, ...fromLists.own.filter((o) => !found.some((x) => x.termId === o.termId))];
  }, [verseText, terms, fromLists.own]);
  const reads = teamLanguage(ctx.org.state, state, languageId);
  // With nothing recommended or placed here that has a study, translators get one from the rest of the
  // organization's library (reference/offered.ts): it shows here too, and hiding it here takes it away.
  const ownGuide = useMemo(
    () => (state && result ? ownGuideItem({ org: ctx.org.state, state, helps: result, unitId, rows, get: docs.get, reads }) : null),
    [state, result, ctx.org.state, docs.get, unitId, reads, rows]);
  // No guide card, where the team chose a guide set's languages: one line says none of them has one here (LAN-383).
  const noGuide = useMemo(
    () => (state && result ? noGuideLine({ org: ctx.org.state, state, helps: result, ownGuide, unitId, get: docs.get }) : null),
    [state, result, ctx.org.state, ownGuide, unitId, docs.get]);
  // Each guide's study for this passage (a collection's entry), to show its first step.
  const guideFor = useMemo(
    () => (result ? guideStudies({ helps: result, ownGuide, unitId, rows, get: docs.get, reads }) : new Map<string, string>()),
    [result, ownGuide, rows, docs.get, unitId, reads]);
  const studies = useLibraryDocs(ctx.language.orgId, [...guideFor.values()]);
  // Each set of notes' books this passage needs (one book, or the part of a big book), fetched only for it.
  const bookFor = useMemo(() => (result ? noteBooks({ helps: result, rows, get: docs.get }) : new Map<string, string[]>()), [result, rows, docs.get]);
  const noteDocs = useLibraryDocs(ctx.language.orgId, [...bookFor.values()].flat(), { deps: false });
  const onPassage = new Map<string, ReturnType<typeof notesHere>>();
  const notesOf = (itemId: string) => {
    if (onPassage.has(itemId)) return onPassage.get(itemId);
    const set = rows.find((r) => r.it.itemId === itemId)?.doc;
    const books = bookFor.get(itemId);
    if (set?.format !== 'helps@1' || !result) return null;
    const found = books ? notesHere(set, books, result.range, result.versification, (h) => noteDocs.get(h) ?? docs.get(h)) : [];
    onPassage.set(itemId, found);
    return found;
  };
  const offline = ctx.language.online === false;
  const held = ctx.language.blobs.store;
  useFilesHere(held, offline ? (result?.here ?? []).flatMap(r =>
    (notesOf(r.itemId) ?? []).flatMap(p => p.row.audio ? [p.row.audio.hash] : [])) : []);
  const [openedNotes, setOpenedNotes] = useState<string | null>(null);
  // The dictionaries on this passage (decision 2026-12-07): each book's index, fetched only for it, says which articles speak of its verses.
  const dicts = useMemo(() => (result ? dictionariesOf(rows.filter((r) => [...result.here, ...(canManage ? result.hidden : [])].some((h) => h.itemId === r.it.itemId))) : []),
    [result, rows, canManage]);
  const dictBookFor = useMemo(() => (result ? dictionaryBooks(dicts, result.range, result.versification, docs.get) : new Map<string, string>()), [result, dicts, docs.get]);
  const dictDocs = useLibraryDocs(ctx.language.orgId, [...dictBookFor.values()], { deps: false });
  const articlesOf = (itemId: string) => {
    const d = dicts.find((x) => x.itemId === itemId);
    return d && result ? articlesHere(d, dictBookFor.get(itemId), result.range, result.versification, (h) => dictDocs.get(h) ?? docs.get(h)) : null;
  };
  // The dictionary sheet: an article, or the search (start null); and a word on its way to the team's key words.
  const [reading, setReading] = useState<{ start: ArticleAt | null } | null>(null);
  const [allArticles, setAllArticles] = useState<string | null>(null);
  const [addingWord, setAddingWord] = useState<{ term: string; gloss: string; termId: string } | null>(null);
  const canAddWord = ctx.session.can('fill_reference') || ctx.session.can('manage_reference');

  if (!state || !passage || !result) {
    return <Screen header={<Header title={t('passage.else.whatHelps')} onBack={ctx.back} />}><EmptyState icon="book" title={state ? t('reference.passage.gone') : t('common.loading')} /></Screen>;
  }
  const byId = new Map(rows.map((r) => [r.it.itemId, r]));

  async function link(itemId: string, linked: boolean, message: string) {
    if (busy) return;
    setBusy(true);
    try {
      await ctx.act(passageLinkSpec(newCommandId(ctx.session.actorId, Crypto.randomUUID()), unitId, itemId, linked), message);
    } catch {
      // ctx.act has already said "Not saved" and why.
    } finally {
      setBusy(false);
    }
  }

  const cards = helpCards({
    state, unitId, helps: result, ownGuide, canManage, byId, studies, guideFor, verseText, get: docs.get, detail: heldDetail, notes, inApp, termsHere, notesOf, articlesOf,
    languages: fromLists.languages,
    ...(offline && held ? { heldAudio: (hash: string) => held.has(hash) } : {}),
    wordsHere: fromLists.words.map((w) => ({ key: `${w.list.itemId}:${w.word.id}`, term: w.word.term })),
    onLink: (itemId, linked, message) => void link(itemId, linked, message)
  });

  const addable = addableHelps(rows, result.here, q);

  return (
    <Screen header={<Header title={t('passage.else.whatHelps')} sub={languageName(ctx.org.state, languageId)} onBack={ctx.back} />}
      footer={<PrimaryBtn label={t('common.done')} icon="check" help={t('help.details.done')} onPress={ctx.back} />}>
      <PassageTextBar ctx={ctx} bible={bible} title={passage.label} open={text.open} onToggle={text.onToggle} terms={termsHere} notes={notes} />
      {noGuide ? <Card testID="what-helps-no-guide"><Text style={txt.smMuted}>{noGuide}</Text></Card> : null}
      {cards.length === 0 ? <Card><Text style={txt.smMuted}>{t('reference.passageText.none')}</Text></Card> : null}
      {cards.map((c) => (
        <HelpRow key={c.key} of={c.terms ? 'reference.keyWords' : 'reference.help'}>
          <HelpCard icon={c.icon} name={c.name} sub={c.sub} preview={c.preview} shown={c.shown} busy={busy} {...(c.onSet ? { onSet: c.onSet } : {})}>
            {c.terms ? (
              <View style={styles.words}>
                {c.terms.map((term) => (
                  <HelpRow key={term.termId} of="reference.keyWord">
                    <WordChip label={term.term} help={t('reference.keyWords.openHelp')}
                      onPress={() => ctx.go('key_term_detail', { termId: term.termId, unitId, languageId })} />
                  </HelpRow>
                ))}
                {(c.words ?? []).map((w) => (
                  <HelpRow key={w.key} of="reference.listWord">
                    <WordChip label={w.term} help={t('keyTerms.lists.openHelp')}
                      onPress={() => setOpenedWord(fromLists.words.find((x) => `${x.list.itemId}:${x.word.id}` === w.key) ?? null)} />
                  </HelpRow>
                ))}
              </View>
            ) : null}
            {c.dictionary ? (
              <View style={{ gap: space.sm }}>
                {c.articles?.length ? (
                  <View style={styles.words}>
                    {(allArticles === c.key ? c.articles : c.articles.slice(0, ARTICLES_SHOWN)).map((a) => (
                      <HelpRow key={a.id} of="reference.dictionary.article">
                        <WordChip label={wordLabel(a, dicts.find((x) => x.itemId === c.key)?.dict.kind)} help={t('reference.dictionary.openHelp')} onPress={() => setReading({ start: { itemId: c.key, id: a.id } })} />
                      </HelpRow>
                    ))}
                    {allArticles !== c.key && c.articles.length > ARTICLES_SHOWN
                      ? <WordChip label={t('reference.dictionary.more', { count: c.articles.length - ARTICLES_SHOWN })} help={t('reference.dictionary.moreHelp')} onPress={() => setAllArticles(c.key)} />
                      : null}
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row' }}>
                  <SmallBtn label={t('reference.dictionary.lookUp')} icon="search" help={t('reference.dictionary.lookUpHelp')} onPress={() => setReading({ start: null })} />
                </View>
              </View>
            ) : null}
            {c.shown && c.pictures && c.notes ? <KeptPictures notes={c.notes} /> : null}
            {c.notes ? (
              <View style={{ flexDirection: 'row' }}>
                {c.questions
                  ? <SmallBtn label={t('reference.studyNotes.readQuestions', { count: c.notes.length })} icon="note" help={t('reference.studyNotes.readQuestionsHelp')} onPress={() => setOpenedNotes(c.key)} />
                  : c.pictures
                    ? <SmallBtn label={t('reference.studyNotes.seePictures', { count: c.notes.length })} icon="camera" help={t('reference.studyNotes.seePicturesHelp')} onPress={() => setOpenedNotes(c.key)} />
                    : <SmallBtn label={t('reference.studyNotes.read', { count: c.notes.length })} icon="note" help={t('reference.studyNotes.readHelp')} onPress={() => setOpenedNotes(c.key)} />}
              </View>
            ) : null}
          </HelpCard>
        </HelpRow>
      ))}
      {canManage ? <DashedBtn label={t('reference.passageText.addHelp')} icon="plus" hint={t('reference.passageText.addHelpHint')} onPress={() => setAdding(true)} /> : null}
      {openedNotes ? (() => {
        const card = cards.find((c) => c.key === openedNotes);
        const set = byId.get(openedNotes)?.doc;
        return card?.notes && set?.format === 'helps@1'
          ? <NotesSheet name={card.name} sub={passage.label} notes={card.notes} source={set.source} orgId={ctx.language.orgId} onClose={() => setOpenedNotes(null)} />
          : null;
      })() : null}
      {reading ? (
        <DictionarySheet orgId={ctx.language.orgId} dicts={dicts} start={reading.start} onClose={() => setReading(null)}
          {...(canAddWord ? {
            onAddWord: (a: { dict: (typeof dicts)[number]; id: string; headword: string; body: string }) => {
              setReading(null);
              setAddingWord({ term: a.headword, gloss: firstSentence(a.body), termId: articleTermId(a.dict.dict, a.id, a.dict.itemId) });
            }
          } : {})} />
      ) : null}
      {addingWord ? (
        <AddWordSheet ctx={ctx} v={{ languageId, language: languageName(ctx.org.state, languageId), unitId, title: passage.label, p: derivePassage(state, unitId, indexesFor(state)) }}
          draftTakeId={undefined} rows={bible.rows} bibleName={bible.option?.abbreviation ?? ''} onClose={() => setAddingWord(null)}
          prefill={{ term: addingWord.term, gloss: addingWord.gloss, taken: { termId: addingWord.termId, term: addingWord.term } }} />
      ) : null}
      {openedWord ? (
        <ListWordSheet ctx={ctx} list={openedWord.list} word={openedWord.word} rows={bible.rows} bibleName={bible.option?.abbreviation ?? ''} onClose={() => setOpenedWord(null)}
          onPage={(word) => { setOpenedWord(null); ctx.go('key_term_detail', { languageId, unitId, listId: openedWord.list.itemId, wordId: word.id }); }}
          place={{ languageId, language: languageName(ctx.org.state, languageId), unitId, title: passage.label, p: derivePassage(state, unitId, indexesFor(state)) }}
          {...(text.open && openedWord.verses.length ? {
            verses: { keys: openedWord.verses, book: bookOf(passage.label), onPlay: (key: string) => { setOpenedWord(null); bible.playVerse(key); } }
          } : {})} />
      ) : null}
      <Sheet visible={adding} title={t('reference.passageText.addHelp')} sub={passage.label} onClose={() => setAdding(false)}>
        {/* Your own first, set apart from the library (design principle 12). */}
        {canNote ? (
          <Group>
            <Row icon="mic" label={t('reference.passageText.writeNote')} sub={t('reference.passageText.writeNoteSub')} last
              onPress={() => { setAdding(false); ctx.go('material_editor', { unitId, languageId, note: 'new' }); }} />
          </Group>
        ) : null}
        <SectionLabel label={t('reference.passageText.fromLibrary')} />
        <SearchField value={q} onChangeText={setQ} placeholder={t('reference.passage.searchPlaceholder')} />
        {addable.length === 0 ? <Text style={txt.smMuted}>{q ? t('common.nothingMatches', { query: q }) : t('reference.passage.allHere')}</Text> : (
          <Group>
            {addable.slice(0, 50).map((r, i) => (
              <HelpRow key={r.it.itemId} of="reference.addable">
                <Row icon={refIcon(r.kind!)} label={r.it.name}
                  sub={addableLine(r)} last={i === Math.min(addable.length, 50) - 1} disabled={busy}
                  help={t('reference.passage.placeHelp')}
                  onPress={() => { setAdding(false); void link(r.it.itemId, true, t('reference.passage.placed', { name: r.it.name })); }} />
              </HelpRow>
            ))}
          </Group>
        )}
      </Sheet>
    </Screen>
  );
}

/** How many of a dictionary's articles show as chips before "+ N". */
const ARTICLES_SHOWN = 8;

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  // The badge sits beside the title while both fit, else under it: neither is squeezed.
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  titleText: { flexGrow: 1, flexShrink: 1 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }
});

export const contracts = contractsFor('reference_bibles', 'reference_source', 'reference_guides', 'reference_coverage', 'passage_reference');
