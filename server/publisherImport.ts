/**
 * Publisher imports (decisions.md 174, docs/publisher-imports.md): the
 * runs organizations' admins ask for, built by the app Worker's schedule.
 * Each step takes the oldest open run (`import_run_next`, which holds it for
 * a while), builds one more part of it, keeps the documents for the run
 * (nobody can read them yet) and saves where it got to; a run with nothing
 * left finishes with the items an admin then publishes from the app. A step
 * that dies leaves the run to the next one, which starts that part again:
 * documents are named by their content, so nothing is kept twice.
 *
 * The FIA importer builds one language a step, from Bible Aquifer's
 * repositories under the importer's source (server/fiaAquifer.ts). The
 * Aquifer Open Study Notes importer (`aquifer-notes`, server/aquiferNotes.ts)
 * builds a language a few books a step, then its set of notes and its people;
 * unfoldingWord's (`aquifer-uw`, server/aquiferUw.ts) its Translation Notes
 * the same way, a big book in parts, then its Translation Words; the United
 * Bible Societies' lexicons (`aquifer-ubs`, server/aquiferUbs.ts) a lexicon
 * a step, each a key-word list, then UBS's pictures, a set of pictures on
 * verses: the run reads the English pictures once, and each language takes
 * them with its own titles.
 *
 * Once a day the same schedule looks at the source of each published import
 * (`checkImports`) and counts what is new since, for the importer's row in
 * the app.
 *
 * LangQuest's own organization has no admin in the app: staff ask for its
 * runs from scripts/publisher-import.ts, and each schedule publishes the
 * ones that are ready (`publishStaffImports`).
 */
import { BIBLE_BOOKS, withDeps, type HelpBookDoc, type HelpsDoc, type KeyWordDoc, type SourceBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BOOKS, contentFiles, fiaCollection, fiaGuide, guideArticles, guideIds, languageNameOf, picturesFrom, sourceChanges, termsFrom,
  type AquiferArticle, type AquiferMetadata, type FiaResources
} from './fiaAquifer';
import { languoidOf, withLanguoid } from './languoidLink';
import { docFits, ImportProblem, keepVersification, libraryVersification, MAX_DOC_BYTES, rpc, RunDocs, SourceBusy } from './importDocs';
import { continueEbible, ebibleNews, importEbibleLanguage } from './ebibleImport';

export { docFits, ImportProblem, MAX_DOC_BYTES, SourceBusy };
import { AOSN_REPOS, bookFile, peopleList, studyNotesBook, studyNotesSet } from './aquiferNotes';
import { uwCredit, uwNotesBook, uwNotesSet, uwQuestionsBook, uwQuestionsSet, uwWordsList, UW_REPOS, wordArticle } from './aquiferUw';
import { bibleBook, biblesIn, bibleSource, chapterAudio, chapterTimes, lastVersesOfDoc, numberingOf, NUMBERINGS, timingBook, timingDoc, type BibleEdition, type BibleMeta, type Numbering } from './aquiferBibles';
import { mp3DurationMs } from './mp3';
import { DblBusy, DblPreparing, DblRefused, entryDetails, entryFiles, type DblDeps, type DblDetails, type DblKey } from './dblApi';
import { audioFiles, dblLanguage, dblPart, dblSource, numberingOfVrs, textFiles, usxBook, vrsLastVerses, withAudio, type AudioChapterFile, type KeptChapter } from './dblBibles';
import { AQUIFER_DICTIONARIES, dictEntry, dictionaryDocs, DICT_REPOS, lexiconEntry, lexiconVerses, VIDEO_COPIES_RELEASE, videoCopiesOf, videoEntry, videoSource, type AquiferDictionary, type VideoCopies, type VideoCopy } from './aquiferDict';
import { pictureOfRow, ubsLexiconList, ubsPicture, ubsPictureBooks, ubsPictureBooksIn, ubsPicturesSet, ubsPictureTitles, ubsTerms, UBS_LEXICONS, UBS_PICTURES, type UbsLexicon, type UbsPicture } from './aquiferUbs';

/** What a step was given: the run, as `import_run_next` answers it. */
export interface OpenRun {
  id: string;
  orgId: string;
  importer: string;
  source: string;
  options: { languages?: string[]; entries?: string[] };
  cursor: Cursor;
  done: number;
  total: number | null;
}

/** An item the run made, as the admin's app publishes it. */
export interface ImportedItem { itemId: string; kind: 'material'; name: string; description: string; docHash: string; count: number; language: string }

/** A book of a set of notes as a run keeps it: its document and how many rows it holds; a part of a big book also its chapters. */
export interface BookDoc { doc: string; rows: number; chapters?: [number, number] }

/**
 * Where a run has got to: what each finished part made, the parts its source
 * lacks, failed tries of the part in hand, and how far that part has got when
 * it takes more than one step (`at`: for notes, each book built so far, in
 * parts when it is big, null for a book the language has no notes for).
 */
export interface Cursor {
  items?: ImportedItem[];
  missing?: string[];
  /** The parts finished, for an importer whose parts are not languages (`dbl`: a Bible each). */
  parts?: string[];
  tries?: number;
  /**
   * unfoldingWord's questions keep their books apart from its notes
   * (`questions`); UBS's lexicons and pictures each list or set built so
   * far, null for one with nothing in it (`lists`, by lexicon, the pictures
   * as `pictures`).
   */
  at?: {
    part: string; books: Record<string, BookDoc | BookDoc[] | null>; questions?: Record<string, BookDoc[] | null>; lists?: Record<string, ImportedItem | null>;
    /** A DBL Bible with a recording: its books' names, numbering, releases, language and each chapter's recording kept so far (`[hash, format]`, by "BOOK chapter"). */
    names?: Record<string, string>; v11n?: string; ids?: string[]; language?: string; audio?: Record<string, KeptChapter>;
    /** An Aquifer Bible whose books are kept and whose chapters' verse timings are being made (`BibleTimings`). */
    bible?: BibleTimings;
  };
  /**
   * The English set of UBS's pictures the run built first, by hash: every
   * language's pictures are built from it with that language's titles, so a
   * run reads Aquifer's 1,054 pictures once, not once a language.
   */
  pictures?: string;
}

/** A book's documents as the cursor keeps them, one or in parts. */
const docsOfBook = (v: BookDoc | BookDoc[] | null | undefined): BookDoc[] => (!v ? [] : Array.isArray(v) ? v : [v]);

export interface ImportDeps {
  fetch: typeof fetch;
  /** Milliseconds; a test's clock. */
  now?: () => number;
  /**
   * The source's JSON read so far, in characters, and the files asked for: a
   * schedule stops taking new steps past `IMPORT_BYTES` (a Worker's CPU is
   * limited) or `IMPORT_REQUESTS` (so are its requests).
   */
  meter?: { bytes: number; requests?: number };
  /** Where DBL's API is (`DBL_API_URL`); its own address unless set. */
  dblBase?: string;
  /**
   * Keep a file in the organization's files (`<org>/_org/<hash>.<ext>`, the
   * Worker's R2 bucket), named by its SHA-256: a DBL recording, whose links
   * last minutes.
   */
  keepFile?: (orgId: string, hash: string, bytes: Uint8Array | KeptStream, format: string) => Promise<void>;
  /** Whether the organization's files hold this one already: a film copied for one language is not copied again for the next. */
  hasFile?: (orgId: string, hash: string, format: string) => Promise<boolean>;
  /** Where LangQuest's small copies of films are (`VIDEO_COPIES_RELEASE` unless set: a test's, or the local stack's). */
  videoCopies?: string;
}

/** A file kept as it arrives, its length known first (R2 needs it): a film's copy is too big to hold whole in a Worker. */
export interface KeptStream { body: ReadableStream<Uint8Array>; length: number }

/** The importers there are, and what each is called where a person reads it. */
export const IMPORTER_WORKS: Record<string, string> = {
  fia: 'FIA', 'aquifer-notes': 'Aquifer Open Study Notes', 'aquifer-uw': 'unfoldingWord® Translation Notes, Words or Questions',
  'aquifer-ubs': 'United Bible Societies lexicons of animals, plants or human-made things, or UBS Images',
  'aquifer-bibles': 'open Bibles', 'aquifer-dict': 'Bible dictionaries',
  dbl: 'Bibles from the Digital Bible Library', ebible: 'Bibles from eBible.org'
};

/** UBS's repositories, in the order a language builds them: the lexicons, then the pictures. */
const UBS_REPOS = [...(Object.keys(UBS_LEXICONS) as UbsLexicon[]).map((k) => UBS_LEXICONS[k].repo), UBS_PICTURES.repo];

/** How long a step holds its run: longer than one part takes, short enough that a dead step's run is soon taken up. */
export const LEASE_SECONDS = 15 * 60;
/** How often the source of a published import is looked at for what is new. */
export const CHECK_EVERY_SECONDS = 24 * 60 * 60;
/** Sources looked at in one schedule, at most. */
const CHECKS_PER_SCHEDULE = 5;
/** A part that fails this many times fails the run. */
export const MAX_TRIES = 3;
/**
 * How long a run waits after GitHub answers "too many requests" (HTTP 429):
 * the try is not counted, since nothing is wrong with the run, and the import
 * tick comes every minute (decision 174, amended 2026-12-04).
 */
export const RATE_LIMIT_WAIT_SECONDS = 10 * 60;
/** Books of Aquifer's notes a step builds: three files each, about 0.2 MB a book in English. */
export const BOOKS_PER_STEP = 12;
/** The source's JSON a step of unfoldingWord's notes reads before it saves and lets the next step go on: English Psalms alone is 11 MB. */
export const STEP_BYTES = 20_000_000;
/** The source's JSON a schedule reads before it takes no more steps: parsing and converting it is most of a step's CPU. */
export const IMPORT_BYTES = 40_000_000;
/**
 * The source's files a schedule asks for before it takes no more steps: a
 * Worker may make 10,000 requests a run, and one step of UBS's pictures asks
 * for 1,055.
 */
export const IMPORT_REQUESTS = 5_000;
/** Aquifer's catalog: each resource's release in each language, and how many articles it has. */
export const AQUIFER_CATALOG = 'https://catalog.aquifer.bible/api/catalog';





async function getJson<T>(deps: ImportDeps, url: string): Promise<T | null> {
  const res = await deps.fetch(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return null;
  if (res.status === 429) throw new SourceBusy(`${url}: HTTP 429`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (deps.meter) {
    deps.meter.bytes += text.length;
    deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  }
  return JSON.parse(text) as T;
}

/**
 * The items of a JSON array at `url`, one at a time as the response arrives:
 * a big file (UBS's Hebrew lexicon has a 14 MB one) never sits whole in a
 * Worker's 128 MB, as text or as objects. Only the array's own items are cut
 * out (depth 1); each is parsed alone. Null on 404.
 */
export async function* jsonArrayItems<T>(deps: ImportDeps, url: string): AsyncGenerator<T> {
  const res = await deps.fetch(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return;
  if (res.status === 429) throw new SourceBusy(`${url}: HTTP 429`);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let depth = 0; let inString = false; let escaped = false; let started = false;
  let item: string[] = []; let from = -1;
  for (;;) {
    const { done, value } = await reader.read();
    const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
    if (deps.meter && value) deps.meter.bytes += value.length;
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (inString) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') { inString = true; if (depth === 1 && from < 0) from = i; continue; }
      if (c === '[' || c === '{') {
        if (!started) { if (c !== '[') throw new ImportProblem(`${url} is not a list.`); started = true; depth = 1; continue; }
        if (depth === 1) from = i;
        depth++;
      } else if (c === ']' || c === '}') {
        depth--;
        if (depth === 0 && from >= 0) { item.push(text.slice(from, i)); const last = item.join('').trim(); if (last) yield JSON.parse(last) as T; item = []; from = -1; }
        else if (depth === 1 && from >= 0) { item.push(text.slice(from, i + 1)); yield JSON.parse(item.join('')) as T; item = []; from = -1; }
      } else if (depth === 1 && from < 0 && c !== ',' && c.trim()) from = i;
      else if (depth === 1 && from >= 0 && c === ',') { item.push(text.slice(from, i)); yield JSON.parse(item.join('')) as T; item = []; from = -1; }
    }
    if (from >= 0) { item.push(text.slice(from)); from = 0; }
    if (done) break;
  }
  if (depth !== 0 || !started) throw new ImportProblem(`${url} ended before its list did.`);
}

const raw = (owner: string, repo: string, path: string) => `https://raw.githubusercontent.com/${owner}/${repo}/main/${path}`;

/** Every article in one language's folder of one repository; null when the repository has no such language. */
async function folder(deps: ImportDeps, owner: string, repo: string, lang: string): Promise<{ meta: AquiferMetadata; articles: () => AsyncGenerator<AquiferArticle[]>; eachArticle: () => AsyncGenerator<AquiferArticle> } | null> {
  const meta = await getJson<AquiferMetadata>(deps, raw(owner, repo, `${lang}/metadata.json`));
  if (!meta) return null;
  return {
    meta,
    async *articles() {
      for (const file of contentFiles(meta)) {
        const list = await getJson<AquiferArticle[]>(deps, raw(owner, repo, `${lang}/${file}`));
        if (!Array.isArray(list)) throw new ImportProblem(`${repo}/${lang}/${file} is not a list of articles.`);
        yield list;
      }
    },
    /** Each article of every file, one at a time as it arrives (`jsonArrayItems`). */
    async *eachArticle() {
      for (const file of contentFiles(meta)) yield* jsonArrayItems<AquiferArticle>(deps, raw(owner, repo, `${lang}/${file}`));
    }
  };
}

async function all(f: Awaited<ReturnType<typeof folder>>): Promise<AquiferArticle[]> {
  const out: AquiferArticle[] = [];
  if (f) for await (const list of f.articles()) out.push(...list);
  return out;
}



/** The English versification FIA numbers its passages by: LangQuest's own document, which the run keeps a copy of. */
async function englishVersification(sb: SupabaseClient, docs: RunDocs): Promise<string> {
  const current = await libraryVersification(sb, 'eng');
  if (!current) throw new ImportProblem('LangQuest has no English versification to number FIA\'s passages by.');
  return keepVersification(docs, current);
}

/** LangQuest's versification of the Greek and Hebrew texts (`org`), kept by the run: a lexicon's verse index is numbered by it. */
async function originalVersification(sb: SupabaseClient, docs: RunDocs): Promise<string> {
  const current = await libraryVersification(sb, 'org');
  if (!current) throw new ImportProblem('LangQuest has no versification of the original texts to number a lexicon\'s verses by.');
  return keepVersification(docs, current);
}

/** The alignment files a folder lists, a book a file, in order ("alignments/json/40.alignment.json"). */
export function alignmentFiles(meta: AquiferMetadata): string[] {
  return Object.keys(meta.scripture_burrito?.ingredients ?? {}).filter((f) => /^alignments\/json\/\d+\.alignment\.json$/.test(f)).sort();
}

/** One language of FIA: its guides, then the collection that lists them. Null when Aquifer has no FIA in that language. */
export async function importFiaLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<ImportedItem | null> {
  const guidesFolder = await folder(deps, run.source, 'FIATranslationGuide', lang);
  if (!guidesFolder) return null;
  const languageName = languageNameOf(guidesFolder.meta, lang);
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  // Terms and pictures in the language, else English's; maps are English only.
  const terms = termsFrom(await all(await folder(deps, run.source, 'FIAKeyTerms', lang) ?? await folder(deps, run.source, 'FIAKeyTerms', 'eng')));
  const pictures = picturesFrom(await all(await folder(deps, run.source, 'FIAImages', lang) ?? await folder(deps, run.source, 'FIAImages', 'eng')));
  const maps = picturesFrom(await all(await folder(deps, run.source, 'FIAMaps', lang) ?? await folder(deps, run.source, 'FIAMaps', 'eng')));
  const res: FiaResources = { terms, pictures, maps };
  const entries: { ref: string; title: string; doc: string }[] = [];
  for await (const list of guidesFolder.articles()) {
    for (const { text, audio } of guideArticles(list)) {
      const guide = fiaGuide(text, audio, res, lang, languageName, versification);
      if (guide) entries.push({ ref: guide.ref, title: guide.title, doc: await docs.put(guide) });
    }
  }
  if (!entries.length) throw new ImportProblem(`Bible Aquifer's FIA in ${languageName} has no guides LangQuest can read.`);
  const c = fiaCollection(lang, languageName, versification, entries);
  const docHash = await docs.put(withLanguoid(c.doc, await languoidOf(sb, lang)));
  await docs.flush();
  // What the language took, so a later look at the source can tell what is new.
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: guideIds(guidesFolder.meta) });
  return { itemId: c.itemId, kind: 'material', name: c.name, description: c.description, docHash, count: entries.length, language: lang };
}

/** One book's articles in a repository that keeps one file a book; null when that language or book has none. */
async function bookArticles(deps: ImportDeps, owner: string, repo: string, lang: string, book: string): Promise<AquiferArticle[] | null> {
  const file = bookFile(book);
  const list = file ? await getJson<AquiferArticle[]>(deps, raw(owner, repo, `${lang}/${file}`)) : null;
  if (list !== null && !Array.isArray(list)) throw new ImportProblem(`${repo}/${lang}/${file} is not a list of articles.`);
  return list;
}

/** One catalog row: a resource in a language. */
interface CatalogEdition extends BibleEdition { resource_code: string; language: string; release_tag?: string; article_count?: number; publisher_name?: string }

/** Aquifer's catalog, or null when it does not answer: what is new at the source is then looked at another day. */
async function catalog(deps: ImportDeps): Promise<CatalogEdition[] | null> {
  try {
    const c = await getJson<{ editions?: CatalogEdition[] }>(deps, AQUIFER_CATALOG);
    return Array.isArray(c?.editions) ? c.editions : null;
  } catch {
    return null;
  }
}

/** What a language took from Aquifer's notes, as each resource's release and size ("AquiferOpenStudyNotes@v2026-11-30#16923"). */
export function releaseIds(editions: readonly CatalogEdition[], lang: string, resources: readonly string[] = Object.values(AOSN_REPOS)): string[] {
  const repos = new Set<string>(resources);
  return editions.filter((e) => e.language === lang && repos.has(e.resource_code))
    .map((e) => `${e.resource_code}@${e.release_tag ?? ''}#${e.article_count ?? 0}`).sort();
}

/**
 * What is new in a language since an import took `before`: articles added
 * (the resources' sizes grown), and resources at a new release. Nothing when
 * the import's releases were not known.
 */
export function releaseChanges(before: readonly string[], now: readonly string[]): { added: number; updated: number } {
  const read = (ids: readonly string[]) => new Map(ids.flatMap((id) => {
    const m = /^([^@]+)@([^#]*)#(\d+)$/.exec(id);
    return m ? [[m[1]!, { tag: m[2]!, count: Number(m[3]) }] as const] : [];
  }));
  const was = read(before), is = read(now);
  if (!was.size) return { added: 0, updated: 0 };
  let added = 0, updated = 0;
  for (const [code, r] of is) {
    const old = was.get(code);
    if (!old) { added += r.count; continue; }
    if (old.tag !== r.tag) updated++;
    added += Math.max(0, r.count - old.count);
  }
  return { added, updated };
}

/**
 * One language of Aquifer Open Study Notes, `BOOKS_PER_STEP` books a step:
 * each book's notes, introduction and summary as a `helpBook@1`. Once every
 * book is built, the language's set of notes and its people. Answers the
 * items it made (none when Aquifer has no notes in that language), or where
 * it got to, for the next step.
 */
export async function importNotesLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  const going = run.cursor.at?.part === lang;
  if (!going) {
    // A language Aquifer has no notes in is passed over in one look at its catalog, not 198 files that are not there.
    const editions = await catalog(deps);
    if (editions && !releaseIds(editions, lang).some((id) => !id.startsWith(`${AOSN_REPOS.profiles}@`))) return { items: [] };
  }
  const books = { ...(going ? run.cursor.at!.books : {}) };
  let built = 0;
  for (const book of BOOKS) {
    if (book in books) continue;
    if (built >= BOOKS_PER_STEP) {
      await docs.flush();
      return { at: { part: lang, books } };
    }
    const [notes, intros, summaries] = await Promise.all([
      bookArticles(deps, run.source, AOSN_REPOS.notes, lang, book),
      bookArticles(deps, run.source, AOSN_REPOS.intros, lang, book),
      bookArticles(deps, run.source, AOSN_REPOS.summaries, lang, book)
    ]);
    built++;
    const doc = studyNotesBook(book, notes ?? [], intros ?? [], summaries ?? []);
    books[book] = doc ? { doc: await docs.put(doc), rows: doc.rows.length } : null;
  }
  const present = BOOKS.flatMap((book) => docsOfBook(books[book]).map((d) => ({ book, ...d })));
  if (!present.length) return { items: [] };
  const items: ImportedItem[] = [];
  const languoid = await languoidOf(sb, lang);
  const set = studyNotesSet(lang, versification, present);
  items.push({ itemId: set.itemId, kind: 'material', name: set.name, description: set.description, docHash: await docs.put(withLanguoid(set.doc, languoid)), count: present.reduce((n, b) => n + b.rows, 0), language: lang });
  const people = peopleList(lang, versification, await all(await folder(deps, run.source, AOSN_REPOS.profiles, lang)));
  if (people) items.push({ itemId: people.itemId, kind: 'material', name: people.name, description: people.description, docHash: await docs.put(withLanguoid(people.doc, languoid)), count: people.doc.terms!.length, language: lang });
  await docs.flush();
  // What the language took, so a later look at Aquifer's catalog can tell what is new.
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(await catalog(deps) ?? [], lang) });
  return { items };
}

/**
 * One language of unfoldingWord's Translation Notes, Words and Questions:
 * the notes and the questions a few books a step (`BOOKS_PER_STEP`, or
 * `STEP_BYTES` of JSON), each book a `helpBook@1` or, when big, several by
 * chapter; then the words in a step of their own; then the language's set of
 * notes, set of questions and key words. Each item credits the publisher
 * Aquifer's catalog names for that language, so a step that cannot read the
 * catalog tries again later. Answers the items it made (none when Aquifer
 * has none of them in that language), or where it got to.
 */
export async function importUwLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const edition = (code: string) => editions.find((e) => e.resource_code === code && e.language === lang);
  const notesEd = edition(UW_REPOS.notes), wordsEd = edition(UW_REPOS.words), questionsEd = edition(UW_REPOS.questions);
  if (!notesEd && !wordsEd && !questionsEd) return { items: [] };
  const docs = new RunDocs(sb, run.id);
  const versification = await englishVersification(sb, docs);
  const going = run.cursor.at?.part === lang;
  const books = { ...(going ? run.cursor.at!.books : {}) };
  const questions = { ...(going ? run.cursor.at!.questions ?? {} : {}) };
  const at = () => ({ part: lang, books, ...(questionsEd ? { questions } : {}) });
  const read = () => deps.meter?.bytes ?? 0;
  const from = read();
  const kept = async (parts: { doc: HelpBookDoc; chapters?: [number, number] }[]) => {
    const out: BookDoc[] = [];
    for (const p of parts) out.push({ doc: await docs.put(p.doc), rows: p.doc.rows.length, ...(p.chapters ? { chapters: p.chapters } : {}) });
    return out.length ? out : null;
  };
  let built = 0;
  for (const book of notesEd || questionsEd ? BOOKS : []) {
    const notesDue = !(book in books), questionsDue = !!questionsEd && !(book in questions);
    if (!notesDue && !questionsDue) continue;
    if (built >= BOOKS_PER_STEP || read() - from >= STEP_BYTES) {
      await docs.flush();
      return { at: at() };
    }
    built++;
    // One book's JSON at a time, kept only until its documents are built: English Psalms' notes are 11 MB of it.
    if (notesDue) books[book] = notesEd ? await kept(uwNotesBook(book, await bookArticles(deps, run.source, UW_REPOS.notes, lang, book) ?? [])) : null;
    if (questionsDue) questions[book] = await kept(uwQuestionsBook(book, await bookArticles(deps, run.source, UW_REPOS.questions, lang, book) ?? []));
  }
  // The words are a step of their own: English's are 25 files, 17 MB of JSON.
  if (built && wordsEd) {
    await docs.flush();
    return { at: at() };
  }
  const items: ImportedItem[] = [];
  const languoid = await languoidOf(sb, lang);
  const setItem = async (set: ReturnType<typeof uwNotesSet>, present: { rows: number }[]) =>
    items.push({ itemId: set.itemId, kind: 'material', name: set.name, description: set.description, docHash: await docs.put(withLanguoid(set.doc, languoid)), count: present.reduce((n, b) => n + b.rows, 0), language: lang });
  const presentNotes = BOOKS.flatMap((book) => docsOfBook(books[book]).map((d) => ({ book, ...d })));
  if (presentNotes.length) await setItem(uwNotesSet(lang, versification, uwCredit('Translation Notes', lang, notesEd?.publisher_name), presentNotes), presentNotes);
  const presentQuestions = BOOKS.flatMap((book) => docsOfBook(questions[book]).map((d) => ({ book, ...d })));
  if (presentQuestions.length) await setItem(uwQuestionsSet(lang, versification, uwCredit('Translation Questions', lang, questionsEd?.publisher_name), presentQuestions), presentQuestions);
  const articles: AquiferArticle[] = [];
  const wordsFolder = wordsEd ? await folder(deps, run.source, UW_REPOS.words, lang) : null;
  if (wordsFolder) for await (const list of wordsFolder.articles()) articles.push(...list.map(wordArticle));
  const words = wordsEd ? uwWordsList(lang, versification, uwCredit('Translation Words', lang, wordsEd.publisher_name), articles) : null;
  // A list the server would refuse is left out, so the language's notes and questions still come in.
  if (words && !docFits(words.doc)) console.warn(`${words.itemId}: the list is over ${MAX_DOC_BYTES} bytes; left out`);
  else if (words) items.push({ itemId: words.itemId, kind: 'material', name: words.name, description: words.description, docHash: await docs.put(withLanguoid(words.doc, languoid)), count: words.doc.terms!.length, language: lang });
  await docs.flush();
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, Object.values(UW_REPOS)) });
  return { items };
}

/**
 * One language of the United Bible Societies' lexicons (animals, plants,
 * human-made things) and pictures: one lexicon a step, each a key-word list,
 * for each lexicon Aquifer's catalog has in the language; then its pictures,
 * a set of pictures on verses (`ubsPictures`). Answers the items it made
 * (none when Aquifer has none of them in that language), or where it got to,
 * with the run's English pictures once it has read them.
 */
export async function importUbsLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<({ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }) & { pictures?: string }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const has = (repo: string) => editions.some((e) => e.resource_code === repo && e.language === lang);
  const keys = (Object.keys(UBS_LEXICONS) as UbsLexicon[]).filter((k) => has(UBS_LEXICONS[k].repo));
  const withPictures = has(UBS_PICTURES.repo);
  if (!keys.length && !withPictures) return { items: [] };
  const docs = new RunDocs(sb, run.id);
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const at = () => ({ part: lang, books: {}, lists });
  const left = () => keys.some((k) => !(k in lists)) || (withPictures && !('pictures' in lists));
  const next = keys.find((k) => !(k in lists));
  if (next) {
    const versification = await englishVersification(sb, docs);
    // A file of a lexicon at a time, kept only as its entries: English's human-made things are 6 MB of JSON in 145 files.
    const terms: KeyWordDoc[] = [];
    const lexicon = await folder(deps, run.source, UBS_LEXICONS[next].repo, lang);
    if (lexicon) for await (const list of lexicon.articles()) terms.push(...ubsTerms(next, list));
    const list = ubsLexiconList(next, lang, versification, terms);
    lists[next] = list ? { itemId: list.itemId, kind: 'material', name: list.name, description: list.description, docHash: await docs.put(withLanguoid(list.doc, await languoidOf(sb, lang))), count: list.doc.terms!.length, language: lang } : null;
    await docs.flush();
    if (left()) return { at: at() };
  }
  let english: string | undefined;
  if (!next && withPictures && !('pictures' in lists)) {
    const r = await ubsPictures(sb, deps, run, lang, docs);
    english = r.english;
    if (r.item === undefined) return { at: at(), ...(english ? { pictures: english } : {}) };
    lists['pictures'] = r.item;
  }
  const kept = english ? { pictures: english } : {};
  if (left()) return { at: at(), ...kept };
  const items = [...keys, 'pictures'].flatMap((k) => (lists[k] ? [lists[k]] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, UBS_REPOS) });
  return { items, ...kept };
}

/**
 * One language's dictionaries (decision 2026-12-07-dictionaries-are-a-kind-of-reference-material):
 * one dictionary a step, a file of its articles at a time, for each one
 * Aquifer's catalog has in the language. Answers the items it made (none
 * when the language has none), or where it got to.
 */
export async function importDictLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const keys = (Object.keys(AQUIFER_DICTIONARIES) as AquiferDictionary[]).filter((k) => editions.some((e) => e.resource_code === AQUIFER_DICTIONARIES[k].repo && e.language === lang));
  if (!keys.length) return { items: [] };
  const lists = { ...(run.cursor.at?.part === lang ? run.cursor.at.lists ?? {} : {}) };
  const next = keys.find((k) => !(k in lists));
  if (next && AQUIFER_DICTIONARIES[next].kind === 'videos') {
    const item = await videoDictionary(sb, deps, run, lang, next);
    if (item === undefined) return { at: { part: lang, books: {}, lists } };
    lists[next] = item;
    if (keys.some((k) => !(k in lists))) return { at: { part: lang, books: {}, lists } };
  } else if (next) {
    const docs = new RunDocs(sb, run.id);
    const d = AQUIFER_DICTIONARIES[next];
    const lexicon = d.kind === 'lexicon';
    // A lexicon's verses are numbered as the Greek or Hebrew text is, by Aquifer's alignments to it.
    const versification = lexicon ? await originalVersification(sb, docs) : await englishVersification(sb, docs);
    // English's Bible dictionary is 21 MB of JSON in 26 files: each file is let go once its articles are kept as markdown.
    const f = await folder(deps, run.source, d.repo, lang);
    // A lexicon's verse index first, a book's alignments at a time (Genesis in BDB is 6 MB), each kept and let go before the next.
    const verses = lexicon && f ? await lexiconVerses((async function* () {
      for (const file of alignmentFiles(f.meta)) yield await getJson<unknown>(deps, raw(run.source, d.repo, `${lang}/${file}`));
    })(), (doc) => docs.put(doc)) : undefined;
    const entries = [];
    // An article at a time as each file arrives: UBS's Hebrew lexicon has a 14 MB file.
    if (f) for await (const a of f.eachArticle()) { const e = lexicon ? lexiconEntry(a) : dictEntry(next, a); if (e) entries.push(e); }
    const made = await dictionaryDocs(next, lang, versification, entries, (doc) => docs.put(doc), verses);
    lists[next] = made ? { itemId: made.itemId, kind: 'material', name: made.name, description: made.description, docHash: await docs.put(withLanguoid(made.dict, await languoidOf(sb, lang))), count: made.dict.words.length, language: lang } : null;
    await docs.flush();
    if (keys.some((k) => !(k in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = keys.flatMap((k) => (lists[k] ? [lists[k]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, DICT_REPOS) });
  return { items };
}

/** Films copied into the file store a step: each is about 3 MB, read from the release and written to R2 as it arrives. */
export const VIDEOS_PER_STEP = 12;

/** LangQuest's small copies of films (`VideoCopies`); null while there is no list, and then films play from their own address. */
async function videoCopies(deps: ImportDeps): Promise<VideoCopies | null> {
  try {
    return videoCopiesOf(await getJson<unknown>(deps, `${(deps.videoCopies ?? VIDEO_COPIES_RELEASE).replace(/\/$/, '')}/manifest.json`));
  } catch (e) {
    console.warn(`video copies: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Copy into the organization's files (`<org>/_org/<hash>.<ext>`) the films'
 * copies and still pictures it lacks, `VIDEOS_PER_STEP` films at most.
 * Answers how many are left: a film copied for one language is there for the next.
 */
async function copyVideos(deps: ImportDeps, orgId: string, copies: readonly VideoCopy[]): Promise<number> {
  if (!deps.keepFile || !deps.hasFile) throw new Error('this importer has no file store to keep films in');
  const base = (deps.videoCopies ?? VIDEO_COPIES_RELEASE).replace(/\/$/, '');
  let copied = 0;
  let left = 0;
  for (const c of copies) {
    const files = [{ ...c.mp4, format: 'mp4' }, ...(c.jpg ? [{ ...c.jpg, format: 'jpg' }] : [])];
    const missing: typeof files = [];
    for (const f of files) if (!(await deps.hasFile(orgId, f.hash, f.format))) missing.push(f);
    if (!missing.length) continue;
    if (copied >= VIDEOS_PER_STEP) { left++; continue; }
    for (const f of missing) {
      const res = await deps.fetch(`${base}/${f.hash}.${f.format}`);
      if (res.status === 429) throw new SourceBusy('video copies: HTTP 429');
      if (!res.ok || !res.body) throw new Error(`a film's copy ${f.hash}.${f.format}: HTTP ${res.status}`);
      if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
      await deps.keepFile(orgId, f.hash, { body: res.body, length: f.bytes }, f.format);
    }
    copied++;
  }
  return left;
}

/**
 * One language's video dictionary: its films' copies kept in the
 * organization's files first, over as many steps as that takes, then its
 * articles. Answers the item, null when the language has none, or undefined
 * while films are still to copy.
 */
async function videoDictionary(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string, key: AquiferDictionary): Promise<ImportedItem | null | undefined> {
  const d = AQUIFER_DICTIONARIES[key];
  const f = await folder(deps, run.source, d.repo, lang);
  if (!f) return null;
  const articles: AquiferArticle[] = [];
  for await (const a of f.eachArticle()) articles.push(a);
  const copies = await videoCopies(deps);
  const copyOf = (a: AquiferArticle) => { const src = videoSource(a); return src ? copies?.videos[src.url] : undefined; };
  const wanted = [...new Map(articles.flatMap((a) => { const c = copyOf(a); return c ? [[c.mp4.hash, c] as const] : []; })).values()];
  if (wanted.length && (await copyVideos(deps, run.orgId, wanted)) > 0) return undefined;
  const folderUrl = raw(run.source, d.repo, `${lang}/json`);
  const entries = articles.map((a) => videoEntry(a, folderUrl, copyOf(a))).filter((e): e is NonNullable<typeof e> => !!e);
  articles.length = 0;
  const docs = new RunDocs(sb, run.id);
  const made = await dictionaryDocs(key, lang, await englishVersification(sb, docs), entries, (doc) => docs.put(doc));
  const item = made ? { itemId: made.itemId, kind: 'material' as const, name: made.name, description: made.description, docHash: await docs.put(withLanguoid(made.dict, await languoidOf(sb, lang))), count: made.dict.words.length, language: lang } : null;
  await docs.flush();
  return item;
}

/**
 * One language's open Bibles: one Bible a step, each a library source
 * (`bibleSource`), for each open Bible Aquifer's catalog has in the language
 * that LangQuest does not offer already (`biblesIn`). Answers the items it
 * made (none when the language has no such Bible), or where it got to.
 */
export async function importBiblesLanguage(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string): Promise<{ items: ImportedItem[] } | { at: NonNullable<Cursor['at']> }> {
  const editions = await catalog(deps);
  if (!editions) throw new Error('Aquifer\'s catalog did not answer');
  const bibles = biblesIn(editions, lang);
  if (!bibles.length) return { items: [] };
  const at = run.cursor.at?.part === lang ? run.cursor.at : undefined;
  const lists = { ...(at?.lists ?? {}) };
  const timing = at?.bible;
  const next = (timing && bibles.find((e) => e.resource_code === timing.code)) ?? bibles.find((e) => !(e.resource_code in lists));
  if (next) {
    const r = await importBible(sb, deps, run, next, timing?.code === next.resource_code ? timing : undefined);
    if ('timings' in r) return { at: { part: lang, books: {}, lists, bible: r.timings } };
    lists[next.resource_code] = r.item;
    if (bibles.some((e) => !(e.resource_code in lists))) return { at: { part: lang, books: {}, lists } };
  }
  const items = bibles.flatMap((e) => (lists[e.resource_code] ? [lists[e.resource_code]!] : []));
  if (items.length) await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: lang, p_ids: releaseIds(editions, lang, bibles.map((e) => e.resource_code)) });
  return { items };
}

/**
 * An Aquifer Bible between steps while its verse timings are made: its
 * books as kept (each book's document is kept again with its chapters'
 * timings once they are all made), its numbering, its timing files a book
 * each, the next one to read, and the timings of that book's chapters made
 * so far (by chapter; '' for one whose recording did not come).
 */
export interface BibleTimings {
  code: string;
  v11n: string;
  kept: { book: string; name: string; doc: string }[];
  withAudio: boolean;
  files: string[];
  next: number;
  times?: Record<string, string>;
}

/** How much of the recordings a step reads to time a Bible's chapters: about a minute's share of the source (`IMPORT_BYTES`). */
export const TIMING_BYTES = 30 * 1024 * 1024;
export const TIMING_CHAPTERS = 40;

/** A file's SHA-256, in hex. */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * One Bible: its books a file at a time, each chapter's recording from its
 * book's timing file when it has one, numbered by the library versification
 * its text fits. Null when its folder is gone, it has no verse, or its
 * numbering is none of the library's (it is left out, and the log says so).
 * A Bible with a recording then gets each chapter's verse timings, over as
 * many steps as its recordings take (`timeBible`): it answers where it got to.
 */
async function importBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition, timing?: BibleTimings): Promise<{ item: ImportedItem | null } | { timings: BibleTimings }> {
  const f = await folder(deps, run.source, e.resource_code, e.language);
  if (!f) return { item: null };
  if (timing) return timeBible(sb, deps, run, e, f.meta, timing);
  const books: NonNullable<ReturnType<typeof bibleBook>>[] = [];
  for await (const list of f.articles()) {
    const b = bibleBook(list);
    if (b) books.push(b);
  }
  if (!books.length) return { item: null };
  let withAudio = false;
  const timed: string[] = [];
  if (e.has_audio) {
    const timings = Object.keys(f.meta.scripture_burrito?.ingredients ?? {}).filter((k) => timingBook(k)).sort();
    for (const file of timings) {
      const b = books.find((x) => x.doc.book === timingBook(file));
      if (!b) continue;
      const audio = chapterAudio(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)));
      for (const c of b.doc.chapters) {
        const a = audio.get(c.chapter);
        if (a) { c.audio = { url: a.url, format: 'mp3', ...(a.durationMs ? { durationMs: a.durationMs } : {}) }; withAudio = true; }
      }
      if (b.doc.chapters.some((c) => c.audio)) timed.push(file);
    }
  }
  const systems = {} as Record<Numbering, ReturnType<typeof lastVersesOfDoc>>;
  const found = new Map<Numbering, { hash: string; body: string }>();
  for (const n of NUMBERINGS) {
    const v = await libraryVersification(sb, n);
    if (v) found.set(n, v);
    systems[n] = v ? lastVersesOfDoc(JSON.parse(v.body) as { maxVerses: Record<string, (string | number)[]> }) : {};
  }
  const numbering = numberingOf(books.map((b) => b.doc), systems);
  const versification = numbering ? found.get(numbering) : undefined;
  if (!versification) {
    console.warn(`aquifer-bibles: ${e.resource_code} (${e.language}) fits none of the library's numberings; left out`);
    return { item: null };
  }
  const docs = new RunDocs(sb, run.id);
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string }[] = [];
  // Each book is let go once kept, so a whole Bible is not held twice, as books and as the bodies RunDocs sends.
  for (let b = books.shift(); b; b = books.shift()) kept.push({ book: b.doc.book, name: b.name, doc: await docs.put(b.doc) });
  await docs.flush();
  if (timed.length) return { timings: { code: e.resource_code, v11n, kept, withAudio, files: timed, next: 0 } };
  return finishBible(sb, e, f.meta, docs, v11n, kept, withAudio);
}

/** A Bible's source once its books are kept. */
async function finishBible(sb: SupabaseClient, e: BibleEdition, metadata: AquiferMetadata, docs: RunDocs, v11n: string,
  kept: { book: string; name: string; doc: string }[], withAudio: boolean): Promise<{ item: ImportedItem }> {
  const meta = (metadata as { resource_metadata?: BibleMeta }).resource_metadata ?? {};
  const source = bibleSource(e, meta, v11n, kept, withAudio);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, e.language)));
  await docs.flush();
  return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: kept.length, language: e.language } };
}

/**
 * A step of a Bible's verse timings: Aquifer marks where each verse starts
 * in each chapter's MP3, and a library timing names that recording by its
 * SHA-256 and how long it plays, so each MP3 is read once to measure it
 * (`timingDoc`, `mp3DurationMs`). About 30 MB of recordings a step; a book
 * whose chapters are all timed is kept again naming them. Once every book
 * is, the Bible's source is made.
 */
async function timeBible(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, e: BibleEdition, metadata: AquiferMetadata, t: BibleTimings): Promise<{ item: ImportedItem | null } | { timings: BibleTimings }> {
  const docs = new RunDocs(sb, run.id);
  const state: BibleTimings = { ...t, kept: t.kept.map((k) => ({ ...k })), ...(t.times ? { times: { ...t.times } } : {}) };
  let bytes = 0;
  let chapters = 0;
  while (state.next < state.files.length) {
    const file = state.files[state.next]!;
    const book = timingBook(file)!;
    const at = state.kept.findIndex((k) => k.book === book);
    const times = at < 0 ? new Map() : chapterTimes(await getJson<unknown>(deps, raw(run.source, e.resource_code, `${e.language}/${file}`)), book);
    const made = state.times ?? {};
    for (const [chapter, c] of [...times].sort((a, b) => a[0] - b[0])) {
      if (String(chapter) in made) continue;
      if (bytes >= TIMING_BYTES || chapters >= TIMING_CHAPTERS) {
        await docs.flush();
        return { timings: { ...state, times: made } };
      }
      const res = await deps.fetch(c.url);
      if (res.status === 429) throw new SourceBusy(`${c.url}: HTTP 429`);
      if (!res.ok) { made[String(chapter)] = ''; continue; }
      const audio = new Uint8Array(await res.arrayBuffer());
      bytes += audio.length;
      chapters++;
      if (deps.meter) {
        deps.meter.bytes += audio.length;
        deps.meter.requests = (deps.meter.requests ?? 0) + 1;
      }
      const durationMs = mp3DurationMs(audio) ?? c.segments[c.segments.length - 1]!.endMs;
      made[String(chapter)] = await docs.put(timingDoc(book, chapter, state.v11n, c, { sha256: await sha256Hex(audio), durationMs, bytes: audio.length }));
    }
    // The book's chapters are all timed: its document again, each chapter whose recording is the one timed naming its timing.
    if (at >= 0 && Object.values(made).some(Boolean)) {
      const prior = (await runDocs<SourceBookDoc>(sb, deps, run.id, [state.kept[at]!.doc])).get(state.kept[at]!.doc);
      if (!prior) throw new Error(`aquifer-bibles: ${e.resource_code} ${book} is not among the run's documents`);
      const doc = withDeps({ ...prior, chapters: prior.chapters.map((ch) => {
        const hash = made[String(ch.chapter)];
        return hash && ch.audio?.url === times.get(ch.chapter)?.url ? { ...ch, timing: hash } : ch;
      }) });
      state.kept[at]!.doc = await docs.put(doc);
    }
    state.next++;
    delete state.times;
  }
  return finishBible(sb, e, metadata, docs, state.v11n, state.kept, state.withAudio);
}

/** The organization's DBL key, from the database's Vault (`dbl_key_for`); null once an admin removed it. */
async function dblKeyOf(sb: SupabaseClient, org: string): Promise<DblKey | null> {
  const key = await rpc<DblKey | null>(sb, 'dbl_key_for', { p_org: org });
  return key && typeof key.token === 'string' && typeof key.secret === 'string' ? key : null;
}

/** A file of a DBL release by its short-lived link, counted as the source's text is. */
async function dblFile(deps: ImportDeps, url: string): Promise<string> {
  const res = await deps.fetch(url);
  if (res.status === 429) throw new SourceBusy('DBL: HTTP 429');
  if (!res.ok) throw new Error(`a DBL file: HTTP ${res.status}`);
  const text = await res.text();
  if (deps.meter) {
    deps.meter.bytes += text.length;
    deps.meter.requests = (deps.meter.requests ?? 0) + 1;
  }
  return text;
}

/** DBL's answers as the run's: a refused key stops the run; "busy" and "preparing" wait without counting a try. */
async function asRun<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof DblRefused) throw new ImportProblem('The Digital Bible Library refused your organization\'s key. Enter the key again, then import.');
    if (e instanceof DblBusy || e instanceof DblPreparing) throw new SourceBusy(e.message);
    throw e;
  }
}

/**
 * One Bible from the Digital Bible Library, by DBL's id for it, with the
 * organization's own key: its books from the USX files of its latest
 * release, numbered by its versification file when that is one of the
 * library's, else by its text (as Aquifer's Bibles are). Null when DBL has
 * no text of it the key opens, or its numbering is none of the library's
 * (the log says so).
 */
async function dblText(sb: SupabaseClient, deps: ImportDeps, dbl: DblDeps, key: DblKey, uid: string, docs: RunDocs): Promise<{
  details: DblDetails; language: string; v11n: string; revision: number; books: { book: string; name: string; doc: string; chapters: number }[];
} | null> {
  const details = await asRun(() => entryDetails(dbl, key, uid));
  if (!details || (details.medium && details.medium !== 'text')) return null;
  const language = dblLanguage(details.language?.isoCode);
  if (!/^[a-z]{3}$/.test(language)) {
    console.warn(`dbl: ${uid} has no ISO 639-3 language (${String(details.language?.isoCode)}); left out`);
    return null;
  }
  const files = await asRun(() => entryFiles(dbl, key, uid));
  const picked = files ? textFiles(files.publications) : null;
  if (!files || !picked) return null;
  const books: NonNullable<ReturnType<typeof usxBook>>[] = [];
  for (const { file } of picked.books) {
    const b = usxBook(await dblFile(deps, file.presignedURL));
    if (b) books.push(b);
  }
  if (!books.length) return null;
  const systems = {} as Record<Numbering, ReturnType<typeof lastVersesOfDoc>>;
  const found = new Map<Numbering, { hash: string; body: string }>();
  for (const n of NUMBERINGS) {
    const v = await libraryVersification(sb, n);
    if (v) found.set(n, v);
    systems[n] = v ? lastVersesOfDoc(JSON.parse(v.body) as { maxVerses: Record<string, (string | number)[]> }) : {};
  }
  const vrs = picked.versification ? vrsLastVerses(await dblFile(deps, picked.versification.presignedURL)) : null;
  const numbering = (vrs ? numberingOfVrs(vrs, books.map((b) => b.doc.book), systems) : null) ?? numberingOf(books.map((b) => b.doc), systems);
  const versification = numbering ? found.get(numbering) : undefined;
  if (!versification) {
    console.warn(`dbl: ${uid} (${language}) fits none of the library's numberings; left out`);
    return null;
  }
  const v11n = await keepVersification(docs, versification);
  const kept: { book: string; name: string; doc: string; chapters: number }[] = [];
  for (let b = books.shift(); b; b = books.shift()) kept.push({ book: b.doc.book, name: b.name, doc: await docs.put(b.doc), chapters: b.doc.chapters.length });
  return { details, language, v11n, revision: files.revision, books: kept };
}

/** Chapters of a DBL recording a step copies into the organization's files: a chapter is 1 to 10 MB. */
export const DBL_CHAPTERS_PER_STEP = 10;
/** A chapter's recording larger than this is left out: a step holds one in memory, and a Worker has 128 MB. */
export const DBL_MAX_CHAPTER_BYTES = 60_000_000;

/** What a DBL part keeps between its steps while its recordings are copied (`Cursor.at`). */
interface DblAt {
  part: string;
  books: Record<string, BookDoc | BookDoc[] | null>;
  names?: Record<string, string>;
  v11n?: string;
  ids?: string[];
  language?: string;
  audio?: Record<string, KeptChapter>;
}

/** SHA-256 of bytes, in hex, as the file store names a file. */
async function bytesHash(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Copy a recording's next chapters from DBL's short-lived links into the
 * organization's files (`<org>/_org/<hash>.<ext>`, `ImportDeps.keepFile`),
 * a chapter at a time. Answers how many chapters are left.
 */
async function copyDblChapters(deps: ImportDeps, run: OpenRun, chapters: AudioChapterFile[], kept: Record<string, KeptChapter>): Promise<number> {
  if (!deps.keepFile) throw new Error('this importer has no file store to keep recordings in');
  let copied = 0;
  const left = chapters.filter((c) => !kept[`${c.book} ${c.chapter}`]);
  for (const c of left) {
    if (copied >= DBL_CHAPTERS_PER_STEP) break;
    const res = await deps.fetch(c.file.presignedURL);
    if (res.status === 429) throw new SourceBusy('DBL: HTTP 429');
    if (!res.ok) throw new Error(`a DBL recording: HTTP ${res.status}`);
    const length = Number(res.headers.get('content-length') ?? c.file.size ?? 0);
    if (length > DBL_MAX_CHAPTER_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      console.warn(`dbl: ${c.book} ${c.chapter} is ${length} bytes; left out`);
      kept[`${c.book} ${c.chapter}`] = ['', c.format];
      copied++;
      continue;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (deps.meter) deps.meter.requests = (deps.meter.requests ?? 0) + 1;
    const hash = await bytesHash(bytes);
    await deps.keepFile(run.orgId, hash, bytes, c.format);
    kept[`${c.book} ${c.chapter}`] = [hash, c.format];
    copied++;
  }
  return left.length - copied;
}

/**
 * One part of a DBL run (`dblPart`): a text Bible, as one step; a text Bible
 * with its recording, or a recording alone, over several steps, since each
 * chapter's recording is copied into the organization's files (DBL's links
 * last minutes). Answers the item, null when DBL gave nothing LangQuest can
 * use, or where the part has got to. Remembers each release, so the daily
 * look can tell when DBL has a newer one.
 */
export async function importDblPart(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, part: string): Promise<{ item: ImportedItem | null } | { at: DblAt }> {
  const key = await dblKeyOf(sb, run.orgId);
  if (!key) throw new ImportProblem('Your organization\'s Digital Bible Library key was removed. Enter it again, then import.');
  const dbl: DblDeps = { fetch: deps.fetch, ...(deps.dblBase ? { base: deps.dblBase } : {}) };
  const p = dblPart(part);
  const docs = new RunDocs(sb, run.id);
  const prior = run.cursor.at?.part === part ? (run.cursor.at as DblAt) : null;
  let audioUid = p.audio;
  let at: DblAt;
  if (prior) {
    // Only a part with a recording takes more than one step.
    at = { ...prior, audio: { ...(prior.audio ?? {}) } };
    audioUid ??= p.lone;
  } else {
    if (p.lone) {
      const lone = await asRun(() => entryDetails(dbl, key, p.lone!));
      if (!lone) return { item: null };
      if (lone.medium === 'audio') audioUid = p.lone;
    }
    if (!audioUid) {
      const text = await dblText(sb, deps, dbl, key, p.lone!, docs);
      if (!text) return { item: null };
      const source = dblSource(text.details, text.language, text.v11n, text.books);
      const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, text.language)));
      await docs.flush();
      await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: part, p_ids: [`rev.${text.revision}`] });
      return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: text.books.length, language: text.language } };
    }
    if (p.text) {
      const text = await dblText(sb, deps, dbl, key, p.text, docs);
      if (!text) return { item: null };
      await docs.flush();
      at = {
        part, books: Object.fromEntries(text.books.map((b) => [b.book, { doc: b.doc, rows: b.chapters }])),
        names: Object.fromEntries(text.books.map((b) => [b.book, b.name])), v11n: text.v11n, ids: [`rev.${text.revision}`], language: text.language, audio: {}
      };
      // The text is built: the recordings start in the next step, with the tries counted again.
      return { at };
    }
    // A recording alone is numbered as English Bibles are: it has no text to judge by.
    const english = await libraryVersification(sb, 'eng');
    if (!english) throw new Error('the library has no English numbering');
    at = { part, books: {}, names: {}, v11n: await keepVersification(docs, english), ids: [], audio: {} };
  }
  const audioDetails = await asRun(() => entryDetails(dbl, key, audioUid!));
  if (!audioDetails || audioDetails.medium !== 'audio') {
    if (p.text) throw new ImportProblem(`The Digital Bible Library has no recording ${audioUid} your organization's key opens.`);
    return { item: null };
  }
  const language = at.language ?? dblLanguage(audioDetails.language?.isoCode);
  if (!/^[a-z]{3}$/.test(language)) {
    console.warn(`dbl: ${audioUid} has no ISO 639-3 language (${String(audioDetails.language?.isoCode)}); left out`);
    return { item: null };
  }
  const files = await asRun(() => entryFiles(dbl, key, audioUid!));
  const picked = files ? audioFiles(files.publications) : null;
  if (!files || !picked) {
    if (p.text) throw new ImportProblem(`The Digital Bible Library gave no chapter recordings of ${audioUid}.`);
    return { item: null };
  }
  const left = await copyDblChapters(deps, run, picked.chapters, at.audio!);
  if (left > 0) return { at };
  // Every chapter is kept: each book's document is made again with its recordings.
  const kept = Object.fromEntries(Object.entries(at.audio!).filter(([, [hash]]) => hash));
  const bookIds = [...new Set([...Object.keys(at.books), ...Object.keys(kept).map((k) => k.split(' ')[0]!)])].sort((a, b) => BOOKS.indexOf(a) - BOOKS.indexOf(b));
  const textDocs = await runDocs<SourceBookDoc>(sb, deps, run.id, Object.values(at.books).flatMap((b) => docsOfBook(b).map((d) => d.doc)));
  const books: { book: string; name: string; doc: string }[] = [];
  for (const book of bookIds) {
    const textDoc = docsOfBook(at.books[book])[0];
    const doc = withAudio(book, textDoc ? textDocs.get(textDoc.doc) ?? null : null, kept);
    books.push({ book, name: at.names?.[book] ?? BIBLE_BOOKS[BOOKS.indexOf(book)]?.label ?? book, doc: await docs.put(doc) });
  }
  if (!books.length) return { item: null };
  const textDetails = p.text ? await asRun(() => entryDetails(dbl, key, p.text!)) : null;
  const source = textDetails ? dblSource(textDetails, language, at.v11n!, books, audioDetails) : dblSource(audioDetails, language, at.v11n!, books);
  const docHash = await docs.put(withLanguoid(source.doc, await languoidOf(sb, language)));
  await docs.flush();
  await rpc(sb, 'import_run_put_part', { p_run: run.id, p_part: part, p_ids: [...(at.ids ?? []), `${p.text ? 'audio.' : ''}rev.${files.revision}`] });
  return { item: { itemId: source.itemId, kind: 'material', name: source.name, description: source.description, docHash, count: books.length, language } };
}

/**
 * One language's UBS pictures. The run reads Aquifer's English pictures
 * once, a file each (1,054), into the English set, and answers its hash
 * (`english`) for the next step to go on from; each language then takes the
 * English set's pictures and places with its own titles, from the English
 * folder's `metadata.json`. The few pictures a language has that English
 * has not are left out. Its item is null when the language has none with a
 * title, and none yet when the step read the English pictures for another
 * language (the next step goes on).
 */
async function ubsPictures(sb: SupabaseClient, deps: ImportDeps, run: OpenRun, lang: string, docs: RunDocs): Promise<{ english?: string; item?: ImportedItem | null }> {
  const versification = await englishVersification(sb, docs);
  // Each book is kept as it is made, so a step holds one book of a language at a time, not the whole set.
  const kept: { book: string; doc: string; rows: number }[] = [];
  const shown = new Set<string>();
  const keep = async (b: HelpBookDoc) => {
    kept.push({ book: b.book, doc: await docs.put(b), rows: b.rows.length });
    for (const r of b.rows) shown.add(pictureOfRow(r));
  };
  const setItem = async (language: string) => {
    const set = ubsPicturesSet(language, versification, kept, shown.size);
    const docHash = await docs.put(withLanguoid(set.doc, await languoidOf(sb, language)));
    await docs.flush();
    return { itemId: set.itemId, kind: 'material' as const, name: set.name, description: set.description, docHash, count: shown.size, language };
  };
  if (!run.cursor.pictures) {
    const english = await folder(deps, run.source, UBS_PICTURES.repo, 'eng');
    if (!english) throw new ImportProblem(`${UBS_PICTURES.repo} has no English folder to take its pictures from.`);
    const pictures: UbsPicture[] = [];
    for await (const list of english.articles()) pictures.push(...list.flatMap((a) => ubsPicture(a) ?? []));
    const books = ubsPictureBooks(pictures);
    if (!books.length) throw new ImportProblem(`${UBS_PICTURES.repo} has no English picture on a verse.`);
    for (const [i, b] of books.entries()) {
      await keep(b);
      if (i % PICTURE_BOOKS === PICTURE_BOOKS - 1) await docs.flush();
    }
    const item = await setItem('eng');
    // English is its own: its set is the run's English pictures.
    return lang === 'eng' ? { english: item.docHash, item } : { english: item.docHash };
  }
  const english = await runDocs<HelpsDoc>(sb, deps, run.id, [run.cursor.pictures]);
  const set = english.get(run.cursor.pictures);
  if (!set?.books) throw new Error('the run\'s English pictures are gone');
  if (lang === 'eng') {
    return { item: { itemId: `${UBS_PICTURES.prefix}.eng`, kind: 'material', name: set.title, description: set.description ?? '', docHash: run.cursor.pictures, count: set.pictures ?? 0, language: 'eng' } };
  }
  const titles = ubsPictureTitles(await getJson<unknown>(deps, raw(run.source, UBS_PICTURES.repo, 'eng/metadata.json')), lang);
  // A few English books at a time (Isaiah's is 0.4 MB), each made over in the language's titles and kept.
  for (let i = 0; i < set.books.length; i += PICTURE_BOOKS) {
    const page = set.books.slice(i, i + PICTURE_BOOKS);
    const got = await runDocs<HelpBookDoc>(sb, deps, run.id, page.map((b) => b.doc));
    for (const b of page) {
      const book = got.get(b.doc);
      if (!book) throw new Error('some of the run\'s English pictures are gone');
      for (const mine of ubsPictureBooksIn([book], titles)) await keep(mine);
    }
    await docs.flush();
  }
  return { item: kept.length ? await setItem(lang) : null };
}

/** How many of the run's English books of pictures a step reads back at once. */
const PICTURE_BOOKS = 8;

/** Documents the run kept, by hash (`import_run_documents`, 200 a call), their JSON counted as the source's is. */
async function runDocs<T>(sb: SupabaseClient, deps: ImportDeps, run: string, hashes: readonly string[]): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  for (let i = 0; i < hashes.length; i += 200) {
    const rows = await rpc<{ hash: string; body: string }[]>(sb, 'import_run_documents', { p_run: run, p_hashes: hashes.slice(i, i + 200) });
    for (const r of rows ?? []) {
      if (deps.meter) deps.meter.bytes += r.body.length;
      out.set(r.hash, JSON.parse(r.body) as T);
    }
  }
  return out;
}

/** The parts of a run, in order: its languages. */
const partsOf = (run: OpenRun) =>
  (run.importer === 'dbl' ? [...(run.options.entries ?? [])].map((u) => u.toLowerCase()) : IMPORTER_WORKS[run.importer] ? [...(run.options.languages ?? [])] : []);

/**
 * One step of a run: the next part, then where it got to. Answers the run
 * with its new place when parts are left, and null when the run is over
 * (finished, failed, withdrawn).
 */
export async function importStep(sb: SupabaseClient, deps: ImportDeps, run: OpenRun): Promise<OpenRun | null> {
  const parts = partsOf(run);
  const cursor: Cursor = {
    items: [...(run.cursor.items ?? [])], missing: [...(run.cursor.missing ?? [])], tries: run.cursor.tries ?? 0,
    ...(run.cursor.parts ? { parts: [...run.cursor.parts] } : {}),
    ...(run.cursor.at ? { at: run.cursor.at } : {}), ...(run.cursor.pictures ? { pictures: run.cursor.pictures } : {})
  };
  // A DBL run's parts are Bibles, and two may be in one language: it keeps its finished parts by name.
  const done = new Set([...(run.importer === 'dbl' ? cursor.parts ?? [] : cursor.items!.map((i) => i.language)), ...cursor.missing!]);
  const next = parts.find((p) => !done.has(p));
  if (!next) {
    if (!cursor.items!.length) {
      const failure = run.importer === 'dbl'
        ? 'The Digital Bible Library gave no Bible text or recording that LangQuest can use for what you chose.'
        : run.importer === 'ebible' ? `eBible.org has no Bible LangQuest can share in ${cursor.missing!.join(', ')}.`
        : `Bible Aquifer has no ${IMPORTER_WORKS[run.importer] ?? run.importer} in ${cursor.missing!.join(', ')}.`;
      await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: failure });
      return null;
    }
    await rpc(sb, 'import_run_finish', { p_run: run.id, p_manifest: cursor.items });
    return null;
  }
  // Count the try before making it, so a part that kills its step still counts.
  if (cursor.tries! >= MAX_TRIES) {
    await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: `The import stopped at ${next} after ${MAX_TRIES} tries.` });
    return null;
  }
  const save = (c: Cursor, n: number, lease = LEASE_SECONDS) =>
    rpc<boolean>(sb, 'import_run_save', { p_run: run.id, p_cursor: c, p_done: n, p_total: parts.length, p_lease_seconds: lease });
  if (!await save({ ...cursor, tries: cursor.tries! + 1 }, done.size)) return null;
  try {
    if (run.importer === 'aquifer-notes' || run.importer === 'aquifer-uw' || run.importer === 'aquifer-ubs' || run.importer === 'aquifer-bibles' || run.importer === 'aquifer-dict' || run.importer === 'ebible') {
      const by = { 'aquifer-notes': importNotesLanguage, 'aquifer-uw': importUwLanguage, 'aquifer-ubs': importUbsLanguage, 'aquifer-bibles': importBiblesLanguage, 'aquifer-dict': importDictLanguage, ebible: importEbibleLanguage }[run.importer];
      const r: Awaited<ReturnType<typeof by>> & { pictures?: string } = await by(sb, deps, { ...run, cursor }, next);
      if (r.pictures) cursor.pictures = r.pictures;
      if ('at' in r) {
        // Part of the language is built: the next step goes on from here, and the tries start again.
        const on: Cursor = { ...cursor, tries: 0, at: r.at };
        if (!await save(on, done.size)) return null;
        return { ...run, cursor: on, done: done.size, total: parts.length };
      }
      if (r.items.length) cursor.items!.push(...r.items); else cursor.missing!.push(next);
      delete cursor.at;
    } else if (run.importer === 'dbl') {
      const r = await importDblPart(sb, deps, { ...run, cursor }, next);
      if ('at' in r) {
        // Part of the Bible is kept: the next step goes on from here, and the tries start again.
        const on: Cursor = { ...cursor, tries: 0, at: r.at };
        if (!await save(on, done.size)) return null;
        return { ...run, cursor: on, done: done.size, total: parts.length };
      }
      if (r.item) { cursor.items!.push(r.item); cursor.parts = [...(cursor.parts ?? []), next]; } else cursor.missing!.push(next);
      delete cursor.at;
    } else {
      const item = run.importer === 'fia' ? await importFiaLanguage(sb, deps, run, next) : null;
      if (item) cursor.items!.push(item); else cursor.missing!.push(next);
    }
  } catch (e) {
    if (e instanceof ImportProblem) {
      await rpc(sb, 'import_run_fail', { p_run: run.id, p_failure: e.message });
      return null;
    }
    // The try is given back, and the run waits longer than a failed step's hold.
    if (e instanceof SourceBusy) await save(cursor, done.size, RATE_LIMIT_WAIT_SECONDS);
    throw e;
  }
  cursor.tries = 0;
  if (!await save(cursor, done.size + 1)) return null;
  return { ...run, cursor, done: done.size + 1, total: parts.length };
}

/**
 * Steps until `budgetMs` has gone or no run is open: what the Worker's
 * schedule runs. A run keeps its step until it is over or time is up; then
 * it is let go, for the next schedule to take up. `budgetBytes` and
 * `budgetRequests` are a Worker's share of the source; a build on a local
 * stack, where no next schedule comes, passes `Infinity` for both.
 */
export async function runImports(
  sb: SupabaseClient, deps: ImportDeps, budgetMs: number, budgetBytes = IMPORT_BYTES, budgetRequests = IMPORT_REQUESTS
): Promise<{ steps: number; errors: number; firstError?: unknown }> {
  const now = deps.now ?? Date.now;
  const until = now() + budgetMs;
  const metered: ImportDeps = { ...deps, meter: deps.meter ?? { bytes: 0 } };
  const spent = () => now() >= until || metered.meter!.bytes >= budgetBytes || (metered.meter!.requests ?? 0) >= budgetRequests;
  let steps = 0, errors = 0;
  let firstError: unknown;
  while (!spent()) {
    let run = await rpc<OpenRun | null>(sb, 'import_run_next', { p_lease_seconds: LEASE_SECONDS });
    if (!run) break;
    try {
      while (run) {
        steps++;
        run = await importStep(sb, metered, run);
        if (run && spent()) {
          await rpc(sb, 'import_run_save', { p_run: run.id, p_cursor: run.cursor, p_done: run.done, p_total: run.total, p_lease_seconds: 60 });
          break;
        }
      }
    } catch (e) {
      // Left to a later schedule, once its hold runs out; the tries it counted stop it going round for ever.
      errors++;
      if (errors === 1) firstError = e;
      console.error(`import ${run?.id ?? ''}`, e);
      break;
    }
  }
  return { steps, errors, ...(errors ? { firstError } : {}) };
}

/**
 * Publish LangQuest's own ready runs that staff asked for
 * (`import_publish_staff_runs`): nobody administers its organization in the
 * app, so its imports publish themselves, shared for every organization to
 * follow, then asks for eBible's next languages (`continueEbible`) when
 * `deps` is given. Answers how many runs it published.
 */
export async function publishStaffImports(sb: SupabaseClient, deps?: ImportDeps): Promise<number> {
  const n = await rpc<unknown>(sb, 'import_publish_staff_runs', {});
  const published = typeof n === 'number' ? n : 0;
  // eBible's languages come a run at a time: the next is asked for once one is published. Its failure is logged, and the next schedule tries again.
  if (deps) await continueEbible(sb, deps).catch((e: unknown) => console.error('ebible: asking for the next languages', e));
  return published;
}

/** A source to look at, as `import_check_next` answers it: what the latest published import of each part took. */
export interface CheckJob { orgId: string; importer: string; source: string; parts: Record<string, string[]> }

/** What is new at the source, by part; only parts with something new. */
export type Found = Record<string, { added: number; updated: number }>;

/** What the source has now that the published imports did not take. A part the source no longer has finds nothing. */
export async function sourceNews(deps: ImportDeps, job: CheckJob, sb?: SupabaseClient): Promise<Found> {
  const found: Found = {};
  if (job.importer === 'dbl') {
    // A Bible DBL has a newer release of than the one published: its revision number has grown.
    const key = sb ? await dblKeyOf(sb, job.orgId) : null;
    if (!key) return found;
    const dbl: DblDeps = { fetch: deps.fetch, ...(deps.dblBase ? { base: deps.dblBase } : {}) };
    // A Bible with its recording (`<text>-<audio>`) remembers each release: the recording's as `audio.rev.N`.
    const release = (ids: readonly string[], prefix: string) => Math.max(0, ...ids.map((id) => Number(new RegExp(`^${prefix}rev\\.(\\d+)$`).exec(id)?.[1] ?? 0)));
    for (const [part, before] of Object.entries(job.parts)) {
      const p = dblPart(part);
      const looks: [string, string][] = p.text ? [[p.text, ''], [p.audio!, 'audio\\.']] : [[p.lone!, '']];
      for (const [uid, prefix] of looks) {
        const now = (await entryDetails(dbl, key, uid))?.revision ?? 0;
        if (now > release(before, prefix)) { found[part] = { added: 0, updated: 1 }; break; }
      }
    }
    return found;
  }
  if (job.importer === 'aquifer-notes' || job.importer === 'aquifer-uw' || job.importer === 'aquifer-ubs' || job.importer === 'aquifer-bibles' || job.importer === 'aquifer-dict') {
    const editions = await catalog(deps);
    if (!editions) throw new Error('Aquifer\'s catalog did not answer');
    const repos = job.importer === 'aquifer-uw' ? Object.values(UW_REPOS) : job.importer === 'aquifer-ubs' ? UBS_REPOS : job.importer === 'aquifer-dict' ? DICT_REPOS : undefined;
    for (const [lang, before] of Object.entries(job.parts)) {
      const c = releaseChanges(before, releaseIds(editions, lang, job.importer === 'aquifer-bibles' ? biblesIn(editions, lang).map((e) => e.resource_code) : repos));
      if (c.added || c.updated) found[lang] = c;
    }
    return found;
  }
  if (job.importer === 'ebible') return ebibleNews(deps, job.parts);
  if (job.importer !== 'fia') return found;
  for (const [lang, before] of Object.entries(job.parts)) {
    const meta = await getJson<AquiferMetadata>(deps, raw(job.source, 'FIATranslationGuide', `${lang}/metadata.json`));
    if (!meta) continue;
    const c = sourceChanges(before, guideIds(meta));
    if (c.added || c.updated) found[lang] = c;
  }
  return found;
}

/**
 * Looks at the sources of published imports not looked at for a day (or
 * `staleSeconds`), a few a schedule, and saves what is new at each. A look
 * that fails waits for the next day.
 */
export async function checkImports(sb: SupabaseClient, deps: ImportDeps, staleSeconds = CHECK_EVERY_SECONDS): Promise<{ checked: number; errors: number; firstError?: unknown }> {
  let checked = 0, errors = 0;
  let firstError: unknown;
  const seen = new Set<string>();
  for (let i = 0; i < CHECKS_PER_SCHEDULE; i++) {
    const job = await rpc<CheckJob | null>(sb, 'import_check_next', { p_stale_seconds: staleSeconds });
    // Each source once a pass, however short `staleSeconds` is.
    if (!job || seen.has(`${job.orgId} ${job.importer}`)) break;
    seen.add(`${job.orgId} ${job.importer}`);
    try {
      await rpc(sb, 'import_check_save', { p_org: job.orgId, p_importer: job.importer, p_found: await sourceNews(deps, job, sb) });
      checked++;
    } catch (e) {
      errors++;
      if (errors === 1) firstError = e;
      console.error(`import check ${job.orgId} ${job.importer}`, e);
    }
  }
  return { checked, errors, ...(errors ? { firstError } : {}) };
}
