// What the coverage screen and the "What helps here" screen decide
// (screens/reference.tsx; docs/reference-material.md): a language's passages
// against the template's numbering, which recommended material reaches them,
// what the coverage list shows, and, for one passage, the helps it shows (with
// what each says there), the ones hidden, the ones to add and the event that
// shows or hides one. Pure: no React, so it is tested.
import {
  helpBooksFor, libraryUnitRange, linkedTo, languagePassages, passageLink, recommendedFor, rowsOnPassage, unitTitle, versesInChapter,
  unitParent, type HelpsDoc, type Indexes, type KeyTermView, type LanguageState, type LibraryDoc, type MaterialView, type OrgState, type PassageNote,
  type DictionaryWord, type PlacedRow, type RecommendationSource, type TemplateDoc, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { t } from '../i18n';
import type { HelpPreview } from '../helps/helps';
import { keyLabel, plain, refInPassage } from '../helps/helpsModel';
import { termsInText } from '../recording/workspaceModel';
import { bestGuide } from '../study/guideMatch';
import type { IconName } from '../ui/kit';
import { coverage, type Reach, type ReachWhy } from './coverage';
import { chosenGuideLanguage, chosenOnly, noGuideInLine } from './guideSets';
import { followedMedia, mediaRank } from './openMediaModel';
import { docLanguage, languagesLine } from './languages';
import { refKindLabel, sourceFacts, sourceSummary, type RefKind } from './model';
import { offeredGuideSources } from './offered';
import type { RefItem } from './useReference';

type Get = (hash: string | null | undefined) => LibraryDoc | null;

/** A language's passages with their verses in its template's numbering. */
interface LanguagePassages {
  passages: { unitId: string; label: string; range: VerseRange | null }[];
  versification: VersificationDoc | null;
}

/** The versification of a language's template, when the template (`doc`) and its versification are loaded. */
export function templateVersification(doc: TemplateDoc | null, get: (hash: string) => LibraryDoc | null | undefined): VersificationDoc | null {
  return doc?.bible ? (get(doc.bible.versification) as VersificationDoc | null) : null;
}

/** The language's passages with their verses, in its template's numbering (`v11n`), when that is known. */
export function languagePassageList(state: LanguageState, indexes: Indexes, v11n: VersificationDoc | null): LanguagePassages {
  const versesIn = v11n ? (b: string, c: number) => versesInChapter(v11n, b, c) : undefined;
  const passages = languagePassages(state, indexes).map((unitId) => ({ unitId, label: unitTitle(state, unitId), range: libraryUnitRange(unitId, versesIn) }));
  return { passages, versification: v11n };
}

/** What the organization and the language recommend, of the items the library actually has. */
export function offeredAmong(orgRecs: Parameters<typeof recommendedFor>[0], state: LanguageState | null, rows: { it: { itemId: string } }[]): Map<string, RecommendationSource> {
  const have = new Set(rows.map((r) => r.it.itemId));
  return new Map([...recommendedFor(orgRecs, state)].filter(([id]) => have.has(id)));
}

function parentsOf(state: LanguageState, unitId: string) {
  const out: string[] = [];
  let at = unitParent(state, unitId);
  while (at && out.length < 20) { out.push(at); at = unitParent(state, at); }
  return out;
}

/** The team's choices plus placements by hand here or on a parent. */
export function passageChoices(org: Pick<OrgState, 'recommendations'> | null, state: LanguageState | null, unitId: string) {
  const chosen = new Set(recommendedFor(org?.recommendations, state).keys());
  if (state) for (const id of [unitId, ...parentsOf(state, unitId)]) {
    for (const item of linkedTo(state, id)) chosen.add(item);
  }
  return chosen;
}

/** Coverage of a language's passages by these items, with the language's links and hides. */
export function coverageFor(state: LanguageState, passages: LanguagePassages, offered: Map<string, RecommendationSource>, rows: RefItem[], get: Get, honourHides = true) {
  return coverage({
    passages: passages.passages, versification: passages.versification, offered,
    docs: new Map(rows.map((r) => [r.it.itemId, r.doc])), get,
    link: (u, i) => (honourHides ? passageLink(state, u, i) : passageLink(state, u, i) === true ? true : undefined),
    linkedHere: (u) => linkedTo(state, u),
    ancestors: id => parentsOf(state, id)
  });
}

// ---- the coverage list ----------------------------------------------------------------

export type CoverFilter = 'all' | 'bare' | 'notes';

const hasGuideOrNote = (reach: Reach[]) => reach.some((r) => r.kind === 'guide' || r.kind === 'note');

/** The passages the filter keeps: all, those no guide or note reaches, or those with a note. */
export function coverageShown<P extends { unitId: string }>(passages: P[], map: Map<string, Reach[]> | null, filter: CoverFilter): P[] {
  return passages.filter((p) => {
    const reach = map?.get(p.unitId) ?? [];
    if (filter === 'bare') return !hasGuideOrNote(reach);
    if (filter === 'notes') return reach.some((r) => r.kind === 'note');
    return true;
  });
}

const COVER_ORDER: Record<RefKind, number> = { source: 0, guide: 1, note: 2, dictionary: 3, words: 4, other: 5, questions: 6, pictures: 7 };

/** One passage's row: what reaches it (Bibles, then guides, notes and the rest, by name) and whether no guide or note does. */
export function coverageRow(reach: Reach[], names: Map<string, string>): { what: string[]; bare: boolean } {
  return {
    bare: !hasGuideOrNote(reach),
    what: [...reach].sort((a, b) => COVER_ORDER[a.kind] - COVER_ORDER[b.kind]).map((r) => names.get(r.itemId) ?? r.itemId)
  };
}

/** What each item is called on the coverage list: a Bible by its abbreviation, anything else by name. */
export function coverageNames(rows: RefItem[]): Map<string, string> {
  return new Map(rows.map((r) => [r.it.itemId, r.doc?.format === 'source@1' ? r.doc.abbreviation : r.it.name]));
}

// ---- one passage ------------------------------------------------------------------------

export function whyLabel(why: ReachWhy): string {
  switch (why) {
    case 'organization': return t('reference.rec.byOrganization');
    case 'language': return t('reference.rec.forLanguage');
    case 'linked': return t('reference.passage.placedByHand');
  }
}

/** Guides first, then notes, other material, questions and pictures; the Bibles, which the text above already opens, last. */
const ORDER: Record<RefKind, number> = { guide: 0, note: 1, dictionary: 1, words: 2, other: 3, questions: 4, pictures: 5, source: 6 };

export const refIcon = (kind: RefKind): IconName =>
  (kind === 'source' ? 'book' : kind === 'guide' ? 'sparkle' : kind === 'note' ? 'note' : kind === 'words' ? 'key' : kind === 'pictures' ? 'camera' : kind === 'dictionary' ? 'search' : 'layers');

/** What reaches one passage: shown here, and recommended but hidden here by hand. */
export function passageHelps(state: LanguageState, passage: LanguagePassages['passages'][number], v11n: VersificationDoc | null, offered: Map<string, RecommendationSource>, rows: RefItem[], get: Get) {
  const range = libraryUnitRange(passage.unitId, v11n ? (b, c) => versesInChapter(v11n, b, c) : undefined);
  const ps = { passages: [{ ...passage, range }], versification: v11n };
  const here = coverageFor(state, ps, offered, rows, get).get(passage.unitId) ?? [];
  const all = coverageFor(state, ps, offered, rows, get, false).get(passage.unitId) ?? [];
  const hidden = all.filter((r) => !here.some((h) => h.itemId === r.itemId));
  return { here, hidden, range, versification: v11n };
}

type Helps = ReturnType<typeof passageHelps>;

/** A Bible, an empty book index or a hidden item cannot replace a guide.
 * A study using references has no steps to finish or count on the Map. */
export function referenceStudy(c: {
  here: readonly Pick<Reach, 'itemId' | 'kind'>[];
  notesOf: (id: string) => readonly PlacedRow[] | null | undefined;
  articlesOf: (id: string) => readonly DictionaryWord[] | null | undefined;
  hasWords: boolean; hasWritten: boolean;
}) {
  let available = c.hasWords || c.hasWritten;
  const previews = new Map<string, PlacedRow>();
  for (const r of c.here) {
    if (r.kind === 'source' || r.kind === 'guide' || r.kind === 'words') continue;
    if (r.kind === 'dictionary') {
      if (c.articlesOf(r.itemId)?.length) available = true;
      continue;
    }
    const notes = c.notesOf(r.itemId);
    if (r.kind === 'other' || notes?.length || (r.kind === 'note' && notes === undefined)) available = true;
    for (const n of notes ?? []) {
      const hash = n.row.pictureFile?.hash;
      if (hash && previews.size < 3 && !previews.has(hash)) previews.set(hash, n);
    }
  }
  return { available, pictures: [...previews.values()] };
}

/** The materials written in the app for a passage that show beside the library's: not questions or key terms. */
export const writtenHelps = (all: MaterialView[]): MaterialView[] => all.filter((m) => m.kind !== 'questions' && m.kind !== 'key_terms');

/** The notes translators see on this passage: on a verse, a run of verses, or the whole of it. */
export const visibleNotes = (all: PassageNote[]): PassageNote[] => all.filter((n) => n.anchor.kind === 'verse' || n.anchor.kind === 'passage');

/**
 * With nothing recommended or placed here that has a study, translators get one from the rest of the
 * organization's library (reference/offered.ts): it shows here too, and hiding it here takes it away.
 * Returns its item id, or null when something already has a study here or nothing fits.
 */
export function ownGuideItem(c: { org: OrgState | null; state: LanguageState; helps: Helps; unitId: string; rows: RefItem[]; get: Get; reads: string }): string | null {
  if (c.helps.here.some((r) => r.kind === 'guide')) return null;
  const o = offeredGuideSources(c.org?.library ?? {}, c.org?.recommendations, c.state, null);
  const [, own = []] = chosenOnly([o.recommended, o.own], (h) => c.get(h));
  const hit = bestGuide({ unitId: c.unitId, range: c.helps.range, versification: c.helps.versification }, [own], c.get, c.reads);
  const item = hit ? c.rows.find((r) => r.kind === 'guide' && r.it.current === hit.source.hash) : undefined;
  return item ? item.it.itemId : null;
}

/**
 * With no guide here, where the team chose a guide set's languages: the line
 * the passage's path shows, "No FIA guide in Swahili for this passage"
 * (LAN-383). `chosenOnly` leaves the set's other languages out, so What helps
 * says why it has no guide card. Null when a guide shows, or none was chosen.
 */
export function noGuideLine(c: { org: OrgState | null; state: LanguageState; helps: Helps; ownGuide: string | null; unitId: string; get: Get }): string | null {
  if (c.ownGuide || c.helps.here.some((r) => r.kind === 'guide')) return null;
  const o = offeredGuideSources(c.org?.library ?? {}, c.org?.recommendations, c.state, c.unitId);
  return noGuideInLine(chosenGuideLanguage(o.recommended, (h) => c.get(h)));
}

/** Each guide's study for this passage (a collection's entry), by item id, to show its first step. */
export function guideStudies(c: { helps: Helps; ownGuide: string | null; unitId: string; rows: RefItem[]; get: Get; reads: string }): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of [...c.helps.here, ...c.helps.hidden, ...(c.ownGuide ? [{ itemId: c.ownGuide, kind: 'guide' as const }] : [])]) {
    const row = c.rows.find((x) => x.it.itemId === r.itemId);
    if (r.kind !== 'guide' || !row?.it.current) continue;
    const hit = bestGuide({ unitId: c.unitId, range: c.helps.range, versification: c.helps.versification }, [[{ key: r.itemId, hash: row.it.current }]], c.get, c.reads);
    if (hit) out.set(r.itemId, hit.hash);
  }
  return out;
}

const studyOf = (doc: LibraryDoc | null | undefined) => (doc && (doc.format === 'study@1' || doc.format === 'study@2') ? doc : undefined);

/** How many steps a guide's study for this passage has, when it is loaded. */
export function studySteps(doc: LibraryDoc | null | undefined): number | null {
  return studyOf(doc)?.steps.length ?? null;
}

/**
 * The books each set of notes on the passage needs, by item id: the
 * documents of its book (or of the part of a big book) whose chapters meet
 * the passage, in the set's numbering (core helpDocs.ts `helpBooksFor`).
 */
export function noteBooks(c: { helps: Helps; rows: RefItem[]; get: Get }): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const range = c.helps.range;
  if (!range) return out;
  for (const r of [...c.helps.here, ...c.helps.hidden]) {
    const doc = c.rows.find((x) => x.it.itemId === r.itemId)?.doc;
    if (doc?.format !== 'helps@1') continue;
    const hashes = helpBooksFor(doc, range, c.helps.versification, c.get(doc.versification) as VersificationDoc | null);
    if (hashes.length) out.set(r.itemId, hashes);
  }
  return out;
}

/**
 * One set's notes on the passage, from its books' documents: on its verses,
 * a whole chapter, or an introduction where the passage starts one. A set of
 * pictures shows each picture once, at the first verse it shows here. Null
 * while a book is still loading.
 */
export function notesHere(set: HelpsDoc, books: readonly string[], range: VerseRange | null, passageV11n: VersificationDoc | null, get: Get): PlacedRow[] | null {
  if (!range) return [];
  const setV11n = get(set.versification) as VersificationDoc | null;
  const out: PlacedRow[] = [];
  for (const hash of books) {
    const book = get(hash);
    if (!book) return null;
    if (book.format === 'helpBook@1') out.push(...rowsOnPassage(book, range, passageV11n, setV11n));
  }
  if (set.kind !== 'pictures') return out;
  const seen = new Set<string>();
  return out.filter((p) => {
    const key = p.row.picture ?? p.row.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Where a note sits on the passage, as its heading in the list: the verse it starts on, else an introduction. */
export const noteAt = (at: string | undefined): string => (at ? keyLabel(at) : t('reference.studyNotes.introduction'));

/** What one library item says on this passage: a Bible's facts, a guide's first step, a note's key words or first words, a set's first note here. */
export function helpPreview(c: {
  doc: LibraryDoc | null | undefined; study: LibraryDoc | null | undefined; range: VerseRange | null; verseText: string;
  get: Get; detail: (bibleId: string) => Parameters<typeof sourceFacts>[2];
  /** A set of notes' notes on the passage (`notesHere`); null while they load. */
  notes?: readonly PlacedRow[] | null;
  /** A dictionary's articles on this passage (reference/dictionaryModel.ts `articlesHere`); null while they load. */
  articles?: readonly DictionaryWord[] | null;
}): HelpPreview | null {
  const doc = c.doc;
  if (!doc) return null;
  switch (doc.format) {
    case 'source@1': return { text: sourceSummary(sourceFacts(doc, c.get, doc.provider.kind === 'biblebrain' ? c.detail(doc.provider.bibleId) : null)) };
    case 'study@1': case 'study@2': case 'collection@1': {
      const first = studyOf(c.study)?.steps[0];
      return first ? { lead: t('reference.passageText.step', { n: 1 }), text: plain(first.title) } : null;
    }
    case 'material@1': {
      const refs = (doc.links ?? []).flatMap((l) => ('ref' in l ? [l.ref] : []));
      const lead = refInPassage(refs, c.range);
      const found = doc.terms?.filter((x) => termsInText(c.verseText, [{ termId: x.id, term: x.term }]).length > 0).map((x) => x.term) ?? [];
      const words = found.length ? found.join(' · ') : plain(doc.body ?? doc.fields?.[0]?.text ?? '');
      return words || lead ? { ...(lead ? { lead } : {}), text: words } : null;
    }
    case 'helps@1': {
      if (!c.notes) return null;
      const first = c.notes[0];
      // Pictures say what each one shows; a note on some words (unfoldingWord's) says which first.
      if (first && doc.kind === 'pictures') return { lead: noteAt(first.at), text: c.notes.map((n) => plain(n.row.text)).join(' · ') };
      if (first) return { lead: noteAt(first.at), text: plain(first.row.quote ? `${first.row.quote} · ${first.row.text}` : first.row.text) };
      return { text: doc.kind === 'questions' ? t('reference.studyNotes.questionsNone') : doc.kind === 'pictures' ? t('reference.studyNotes.picturesNone') : t('reference.studyNotes.none') };
    }
    // A dictionary's card lists its articles' words under it; with none here, it says so.
    case 'dictionary@1': return c.articles && !c.articles.length ? { text: t('reference.dictionary.none') } : null;
    default: return null;
  }
}

/** A help's card on one passage: what it is, what it says here, and whether it shows. */
interface HelpRow {
  key: string;
  order: number;
  icon: IconName;
  name: string;
  sub: string;
  preview: HelpPreview | null;
  shown: boolean;
  onSet?: (shown: boolean) => void;
  /** The key words to show as chips under this card, when it is the key words card. */
  terms?: Pick<KeyTermView, 'termId' | 'term'>[];
  /** And the words of key-word lists the team uses that are on this passage (decision 172), after the team's. */
  words?: { key: string; term: string }[];
  /** A set of notes' notes on this passage, for its card to open them all. */
  notes?: readonly PlacedRow[];
  /** When the set is of questions (unfoldingWord's Translation Questions), not notes. */
  questions?: boolean;
  /** When the set is of pictures (UBS's), not notes. */
  pictures?: boolean;
  /** A dictionary's articles on this passage, as chips that open each (decision 2026-12-07). */
  articles?: readonly DictionaryWord[];
  /** When the card is a dictionary's: it offers Look up a word. */
  dictionary?: boolean;
}

/**
 * Every card of the passage's helps, in order: what reaches it (and, for an
 * admin, what is hidden here), the organization's own guide, the notes
 * translators left, what was written in the app and the key words in its
 * verses. `onLink` shows or hides one: an admin sees Show here / Hide here.
 */
export function helpCards(c: {
  state: LanguageState; unitId: string; helps: Helps; ownGuide: string | null; canManage: boolean;
  byId: Map<string, RefItem>; studies: { get(hash: string | null | undefined): LibraryDoc | null | undefined };
  guideFor: Map<string, string>; verseText: string; get: Get; detail: (bibleId: string) => Parameters<typeof sourceFacts>[2];
  notes: PassageNote[]; inApp: MaterialView[]; termsHere: Pick<KeyTermView, 'termId' | 'term'>[];
  languages?: readonly string[];
  /** Present only when a held recording should win over a network request. */
  heldAudio?: (hash: string) => boolean;
  /** Each set of notes' notes on this passage, by item id (`notesHere`); null while they load. */
  notesOf?: (itemId: string) => readonly PlacedRow[] | null | undefined;
  /** Each dictionary's articles on this passage, by item id (reference/dictionaryModel.ts `articlesHere`); null while they load. */
  articlesOf?: (itemId: string) => readonly DictionaryWord[] | null | undefined;
  /** Key-word lists' words on this passage that the team has not made its own (keyTerms/listsModel.ts `wordsOnPassage`). */
  wordsHere?: { key: string; term: string }[];
  onLink: (itemId: string, linked: boolean, message: string) => void;
}): HelpRow[] {
  const studyFor = (itemId: string) => c.studies.get(c.guideFor.get(itemId));
  // A choice placed by hand always stands on its own. Fill gaps only
  // from verified official editions offered for this language.
  const media = new Map(c.helps.here.map(r => {
    const item = c.byId.get(r.itemId);
    return [r.itemId, followedMedia(item?.it.subscription, item?.doc)] as const;
  }));
  const rank = (r: Reach) => {
    const m = media.get(r.itemId);
    return !m || r.why === 'linked' ? -1 : mediaRank(m.language, c.languages ?? []);
  };
  const ordered = [...c.helps.here].sort((a, b) => rank(a) - rank(b));
  const fallback = new Set(ordered.filter(r => rank(r) >= 0).map(r => r.itemId));
  const local = new Set<string>();
  if (c.heldAudio) for (const r of ordered) {
    if (media.get(r.itemId)?.kind !== 'speech') continue;
    for (const { row } of c.notesOf?.(r.itemId) ?? []) {
      if (row.audio && c.heldAudio(row.audio.hash)) local.add(row.id);
    }
  }
  const available = new Set<string>();
  for (const r of ordered) {
    const source = media.get(r.itemId);
    if (source && c.notesOf?.(r.itemId)?.length) available.add(source.kind);
  }
  const used = new Set<string>();
  const seen = new Set<string>();
  const empty = new Set<string>();
  const pictureKey = (p: PlacedRow) => p.row.pictureFile?.hash ?? p.row.picture;
  const libraryRow = (r: Pick<Reach, 'itemId' | 'kind'>, why: string, shown: boolean): HelpRow => {
    const item = c.byId.get(r.itemId);
    const name = item?.it.name ?? r.itemId;
    const steps = r.kind === 'guide' ? studySteps(studyFor(r.itemId)) : null;
    let notes = item?.doc?.format === 'helps@1' ? c.notesOf?.(r.itemId) ?? null : undefined;
    const questions = item?.doc?.format === 'helps@1' && item.doc.kind === 'questions';
    const pictures = item?.doc?.format === 'helps@1' && item.doc.kind === 'pictures';
    const source = media.get(r.itemId);
    const fill = shown && fallback.has(r.itemId);
    // A missing book can stay missing for weeks offline. Leave its
    // controls with the admin and show the reader the usable alternative.
    if (fill && source && notes === null && available.has(source.kind)) empty.add(r.itemId);
    if (shown && notes && fallback.size) {
      // A translation shares its episode id. The audio and the text
      // can each have a different best available language.
      if (source && !pictures) {
        notes = notes.filter(({ row }) => {
          const id = source.kind + '/' + row.id;
          if (fill && (used.has(id) || (source.kind === 'speech' && local.has(row.id)
            && (!row.audio || !c.heldAudio?.(row.audio.hash))))) return false;
          used.add(id);
          return true;
        });
      }
      if (pictures && fallback.has(r.itemId)) notes = notes.filter(p => !seen.has(pictureKey(p) ?? ''));
      if (pictures) for (const p of notes) {
        const key = pictureKey(p);
        if (key) seen.add(key);
      }
      if (!notes.length && fallback.has(r.itemId)) empty.add(r.itemId);
    }
    const dictionary = item?.doc?.format === 'dictionary@1';
    let articles = dictionary ? c.articlesOf?.(r.itemId) ?? null : undefined;
    if (shown && source?.kind === 'topics' && articles) {
      articles = articles.filter(a => {
        const id = 'topics/' + a.id;
        if (fill && used.has(id)) return false;
        used.add(id);
        return true;
      });
    }
    return {
      key: r.itemId, order: ORDER[r.kind], icon: refIcon(r.kind), name, shown,
      sub: [
        steps ? t('reference.passageText.steps', { count: steps }) : null,
        !notes?.length ? null : questions ? t('reference.passageText.questionsSub', { count: notes.length })
          : pictures ? t('reference.passageText.picturesSub', { count: notes.length }) : t('reference.passageText.notesSub', { count: notes.length }),
        articles?.length ? t('reference.dictionary.articlesSub', { count: articles.length }) : null,
        languagesLine([docLanguage(item?.doc)]), shown ? why : t('reference.passage.hiddenHere')
      ].filter(Boolean).join(' · '),
      preview: helpPreview({ doc: item?.doc, study: studyFor(r.itemId), range: c.helps.range, verseText: c.verseText, get: c.get, detail: c.detail, ...(notes !== undefined ? { notes } : {}), ...(articles !== undefined ? { articles } : {}) }),
      ...(notes?.length ? { notes } : {}),
      ...(questions ? { questions } : {}),
      ...(pictures ? { pictures } : {}),
      ...(dictionary ? { dictionary, ...(articles?.length ? { articles } : {}) } : {}),
      ...(c.canManage ? {
        onSet: (on: boolean) => {
          if (on === shown) return;
          if (on) c.onLink(r.itemId, true, t('reference.passage.shownAgain', { name }));
          else c.onLink(r.itemId, false, t('reference.passage.hidden', { name }));
        }
      } : {})
    };
  };

  const ownShown = !!c.ownGuide && passageLink(c.state, c.unitId, c.ownGuide) !== false;
  const cards: HelpRow[] = [
    ...ordered
      .map((r) => libraryRow(r, whyLabel(r.why), true))
      .filter(card => c.canManage || !empty.has(card.key)),
    ...(c.canManage ? c.helps.hidden.map((r) => libraryRow(r, whyLabel(r.why), false)) : []),
    ...(c.ownGuide && (ownShown || c.canManage) ? [libraryRow({ itemId: c.ownGuide, kind: 'guide' }, t('reference.passageText.fromOwn'), ownShown)] : [])
  ];
  if (c.notes.length) {
    const latest = c.notes[c.notes.length - 1]!;
    cards.push({
      key: 'notes', order: 2, icon: 'chat', name: t('reference.passage.notes'), shown: true,
      sub: t('reference.passageText.notesSub', { count: c.notes.length }),
      preview: {
        lead: latest.anchor.kind === 'verse' ? keyLabel(latest.anchor.verse) : t('reference.passageText.wholePassage'),
        text: latest.text ? plain(latest.text) : t('common.voiceNote')
      }
    });
  }
  for (const m of c.inApp) {
    const first = m.fields.find((f) => f.text?.trim())?.text;
    cards.push({ key: m.materialId, order: 2, icon: 'note', name: m.title, sub: t('reference.passage.placedInApp'), shown: true, preview: first ? { text: plain(first) } : null });
  }
  const words = c.wordsHere ?? [];
  if (c.termsHere.length || words.length) {
    cards.push({
      key: 'terms', order: 5, icon: 'key', name: t('reference.passageText.keyWords'), shown: true,
      sub: t('reference.passageText.keyWordsSub', { count: c.termsHere.length + words.length }), preview: null, terms: c.termsHere,
      ...(words.length ? { words } : {})
    });
  }
  return cards.sort((a, b) => a.order - b.order);
}

/** The library's items an admin can still place on this passage, narrowed by what they typed. */
export function addableHelps(rows: RefItem[], here: Pick<Reach, 'itemId'>[], query: string): RefItem[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((r) => r.kind && r.kind !== 'questions' && !r.it.archived && !here.some((h) => h.itemId === r.it.itemId))
    .filter((r) => !needle || r.it.name.toLowerCase().includes(needle));
}

/** A row in the Add a help list: the item's kind and language. */
export const addableLine = (r: RefItem): string => [refKindLabel(r.kind!), languagesLine([docLanguage(r.doc)])].join(' · ');

/** The event that shows (`linked`) or hides one item on a passage; `id` is a fresh event id. */
export function passageLinkSpec(id: string, unitId: string, itemId: string, linked: boolean) {
  return [{ id, type: 'v1.PassageReferenceLinked' as const, payload: { unitId, itemId, linked } }];
}
