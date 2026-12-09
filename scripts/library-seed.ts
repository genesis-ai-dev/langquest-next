/**
 * Publish the LangQuest organization's library (docs/library.md).
 *
 *   npm run library:seed -- --dry-run
 *   npm run library:seed -- [--fia-dir <dir>]... [--fia-terms <file>] [--hosted]
 *   npm run library:seed -- --sources [--timings <dir>] [--bsb-text <file>] [--bsb-audio <file>]
 *   npm run library:seed -- --only <itemId>... [--dry-run | --hosted]
 *   npm run library:seed -- ... [--compare] [--check-files]
 *   npm run library:seed -- --fia-dir <dir> --fia-terms <file> --fia-files <dir> [--allow-missing-files] [--keep-from <version>]...
 *
 * An option it does not know stops it before it reads or publishes anything, and it publishes to a
 * hosted project only from a checkout with every change main has made to what it builds or
 * publishes (`scripts/seed-guards.ts`): on 2026-12-03 a seed from before `--fia-files` ignored it.
 *
 * A guide FIA's material lacks stays as the version published now has it (`scripts/seed-carry.ts`);
 * `--keep-from <hash>` keeps an FIA collection's guides from that earlier version of it instead.
 *
 * The official LangQuest organization (`langquest`) hosts the starters:
 * the six standard versifications, Bible and FIA templates, the standard
 * review flows, FIA study material and FIA's key words. All of it is built
 * here from sources in `library/` and core, into documents named by the
 * SHA-256 of their canonical JSON, and the org events that publish them.
 *
 * Event ids come from what they say (`seed:<itemId>:<docHash>` for a
 * version), so running twice changes nothing: the server keeps the first of
 * each id, and a document it already has is the same document. A changed
 * source publishes a new version of its item and leaves the old ones.
 *
 * `--sources` adds the sources to read and hear (`scripts/sources-seed.ts`):
 * Bible Brain editions, built from FCBH's API with BIBLE_BRAIN_ACCESS_KEY
 * from the environment, and the BSB read by Frederick Surrey with the
 * fia-align timings in `--timings`, each chapter's MP3 named by the hash in
 * `library/bsb-audio.json` (or `--bsb-audio`; `npm run library:bsb-audio`
 * writes it). It needs the network, even with `--dry-run`.
 *
 * `--compare` reads each guide collection's version published now at
 * SUPABASE_URL and stops if the new one would leave a step that has a
 * recording without one, or leave a passage out (`scripts/seed-compare.ts`).
 * `--check-files` asks for every file the guides and key-word lists name
 * before anything is published (`scripts/seed-files.ts`), and stops if any
 * does not load. Both run with `--dry-run` too. With `--hosted`, FIA's guides and key words are published
 * only from FIA's full material (`--fia-dir`, `--fia-terms`), never from the
 * one-passage sample in `library/fia` (`fiaInputsMissing`), and only with
 * LangQuest's copies of their files (`--fia-files`).
 *
 * `--fia-files <dir>` keeps FIA's files for LangQuest
 * (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md,
 * `scripts/fia-files.ts`): every recording, picture and map the guides and key
 * words name is downloaded once into the folder, named by its SHA-256, the
 * guides become `study@2` naming each file by hash beside FIA's address, and
 * before anything is published every file not in R2 yet is uploaded to
 * `langquest/_org/` through the Worker at API_URL (`http://127.0.0.1:8787`
 * locally, `npm run web:dev`) with the service-role key. A file that does not
 * download stops the run, unless `--allow-missing-files` publishes it at
 * FIA's address alone. With `--dry-run` the files download and nothing is
 * uploaded.
 *
 * Publishing goes through the service-role RPCs `library_seed_document`
 * (dependencies first) and `library_seed_events`, at SUPABASE_URL (local by
 * default, its key from `supabase status`) with SUPABASE_SERVICE_ROLE_KEY. A
 * non-local URL needs `--hosted`,
 * and the owner's go-ahead (library/README.md).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLocalUrl, LOCAL_URL, supabaseKey } from './local-supabase';
import {
  bookOrder, canonicalJson, convertWay, DEFAULT_KINDS, encodeHlc, FIA_PERICOPES, FLOWS, kindOfDoc, missingMappings, numberingOf, ORG_STREAM, paratextMappings, parseRef,
  USFM_BOOKS, usfmOf, validateDoc, withDeps,
  type AnyEvent, type CollectionDoc, type FlowDoc, type LabelsDoc, type LibraryDoc, type LibraryKind, type NamesDoc, type StudyDoc, type StudyDoc2,
  type TemplateBook, type TemplateDocV1, type TemplateDocV2, type VersificationDoc
} from '@langquest-next/core';
import { FIA_ATTRIBUTION, fiaLanguages, fiaPericope, fiaStudyDoc, withFiaFiles } from './fia-adapter';
import { fetchFiaFiles, fiaFileOf, FILES_ORG, uploadFiaFiles, type FiaFile, type FiaFileOf } from './fia-files';
import { copiesNamed, copiesRelease, fiaFilmOf, filmId, guideFilms, readVideoCopies, type FiaFilmOf } from './fia-films';
import { FIA_WORDS_ABOUT, fiaKeyWordList, fiaTermLanguages } from './fia-terms';
import type { SupabaseClient } from '@supabase/supabase-js';
import { compareCollections, compareReport, liveGuidesToRead, type CollectionChange, type CompareReport } from './seed-compare';
import { workerBlobs } from '@langquest-next/sync/server';
import { guidesToKeep, refsOverlap } from './seed-carry';
import { checkFiles, filesReport, namedFiles } from './seed-files';
import { argsProblem, seedBehindMain } from './seed-guards';
import { sourcesFor } from './sources-seed';

export const SEED_ORG = { id: 'langquest', name: 'LangQuest' } as const;

const LIBRARY = fileURLToPath(new URL('../library/', import.meta.url));
const DEFAULT_FIA_DIR = join(LIBRARY, 'fia');
/** FIA's key words for the passage in DEFAULT_FIA_DIR; `--fia-terms` gives all of them (FIA's get_terms.py). */
const DEFAULT_FIA_TERMS = join(LIBRARY, 'fia', 'terms.sample.json');

/**
 * The languages LangQuest names the books in (decision 193): the app's own
 * (decision 81), by the code material writes them with, as their catalogs
 * name the books.
 */
const BOOK_NAMES: { code: string; name: string }[] = [
  { code: 'eng', name: 'English' }, { code: 'spa', name: 'Spanish' }, { code: 'por', name: 'Portuguese' }, { code: 'fra', name: 'French' },
  { code: 'arb', name: 'Arabic' }, { code: 'swa', name: 'Swahili' }, { code: 'hau', name: 'Hausa' }, { code: 'amh', name: 'Amharic' },
  { code: 'hin', name: 'Hindi' }, { code: 'ben', name: 'Bengali' }, { code: 'npi', name: 'Nepali' }, { code: 'ind', name: 'Indonesian' },
  { code: 'cmn', name: 'Chinese (Simplified)' }, { code: 'tha', name: 'Thai' }, { code: 'mya', name: 'Burmese' },
  { code: 'tgl', name: 'Tagalog' }
];

/** The standard systems (library/versifications, from versification-tool), in the order people meet them. */
const VERSIFICATIONS: { code: string; name: string; short: string; description: string }[] = [
  { code: 'eng', name: 'English', short: 'English', description: 'Verse numbers as in most English Bibles.' },
  { code: 'org', name: 'Original (Hebrew and Greek)', short: 'Original', description: 'Verse numbers of the Hebrew and Greek texts, which every other system is mapped to.' },
  { code: 'lxx', name: 'Septuagint', short: 'Septuagint', description: 'Verse numbers of the Greek Old Testament.' },
  { code: 'vul', name: 'Vulgate', short: 'Vulgate', description: 'Verse numbers of the Latin Vulgate, as many Catholic Bibles use them.' },
  { code: 'rso', name: 'Russian Orthodox', short: 'Russian Orthodox', description: 'Verse numbers of the Russian Synodal Bible with the deuterocanon.' },
  { code: 'rsc', name: 'Russian Protestant', short: 'Russian Protestant', description: 'Verse numbers of the Russian Synodal Bible, 66 books.' }
];

/** The 66 books of the Protestant canon. */
const P66 = USFM_BOOKS.slice(0, 66) as readonly string[];

/**
 * The numberings LangQuest offers (decision 80, docs/breaking-up-the-bible.md):
 * a source file and exactly one tradition's books. Catholic Bibles numbered
 * like the Hebrew (NABRE) are not here yet: no source file has Daniel with
 * its Greek chapters in that numbering.
 */
const NUMBERINGS: { id: string; from: string; name: string; short: string; description: string; books: string[] }[] = [
  {
    id: 'eng-66', from: 'eng', name: 'Like most English Bibles · 66 books', short: 'Numbered like most English Bibles',
    description: 'Psalm headings have no verse number, and Malachi has 4 chapters. Most English, Spanish and Portuguese Bibles (KJV, NIV, ESV, NLT, Reina-Valera).',
    books: [...P66]
  },
  {
    id: 'org-66', from: 'org', name: 'Like the Hebrew and Greek · 66 books', short: 'Numbered like the Hebrew and Greek',
    description: 'Psalm headings are numbered, Malachi has 3 chapters and Joel 4. Luther 2017, Elberfelder, Bible du Semeur, the Hebrew and Greek texts.',
    books: [...P66]
  },
  {
    id: 'vul-73', from: 'vul', name: 'Like the Latin Vulgate · 73 books (Catholic)', short: 'Numbered like the Latin Vulgate',
    description: 'The shepherd psalm is Psalm 22, and Daniel has 14 chapters. The Douay-Rheims and older Catholic Bibles.',
    books: [...P66.map((b) => (b === 'EST' ? 'ESG' : b)), 'TOB', 'JDT', 'WIS', 'SIR', 'BAR', '1MA', '2MA']
  },
  {
    id: 'rsc-66', from: 'rsc', name: 'Russian Synodal · 66 books', short: 'Numbered like the Russian Synodal Bible',
    description: 'The Russian Synodal Bible as Protestants print it.',
    books: [...P66]
  },
  {
    id: 'rso-77', from: 'rso', name: 'Russian Synodal · 77 books (Orthodox)', short: 'Numbered like the Russian Synodal Bible with the extra books',
    description: 'The Russian Synodal Bible with the books Orthodox churches print.',
    books: [...P66, 'TOB', 'JDT', 'WIS', 'SIR', 'BAR', 'LJE', '1MA', '2MA', '3MA', '1ES', '2ES']
  }
];

const NT_FIRST = bookOrder('MAT');
const NT_LAST = bookOrder('REV');


interface SeedDocument {
  hash: string;
  body: LibraryDoc;
}

interface SeedItem {
  itemId: string;
  kind: LibraryKind;
  name: string;
  description: string;
  docHash: string;
}

interface SeedBuild {
  /** Every document, each after the documents it depends on. */
  documents: SeedDocument[];
  items: SeedItem[];
}

const hashOf = (doc: LibraryDoc) => createHash('sha256').update(canonicalJson(doc)).digest('hex');

/**
 * Only the items named, with the documents they need (`--only`): a hosted
 * project takes one changed item without everything else that changed
 * since it was last seeded.
 */
export function onlyItems(build: SeedBuild, itemIds: string[]): SeedBuild {
  const items = itemIds.map((id) => {
    const it = build.items.find((i) => i.itemId === id);
    if (!it) throw new Error(`the library has no item ${id}`);
    return it;
  });
  const byHash = new Map(build.documents.map((d) => [d.hash, d.body]));
  const needed = new Set<string>();
  const need = (hash: string) => {
    if (needed.has(hash)) return;
    needed.add(hash);
    const body = byHash.get(hash);
    for (const dep of body && 'deps' in body ? body.deps : []) need(dep);
  };
  for (const it of items) need(it.docHash);
  return { documents: build.documents.filter((d) => needed.has(d.hash)), items };
}

/**
 * Why a hosted run may not publish these items, or null. Without `--fia-dir` the FIA guides are
 * built from the one passage in `library/fia` (Genesis 2:4-25), and without `--fia-terms` FIA's key
 * words from its sample: either would be published as the next version of a collection that holds
 * every passage, and the server would move each organization that follows it with automatic updates
 * to that one passage.
 */
export function fiaInputsMissing(items: readonly { itemId: string }[], given: { fiaDirs: readonly string[]; fiaTerms?: string | undefined; fiaFiles?: string | undefined }): string | null {
  const guides = items.filter((i) => i.itemId.startsWith('langquest.fia.')).map((i) => i.itemId);
  const words = items.filter((i) => i.itemId.startsWith('langquest.fia-words.')).map((i) => i.itemId);
  const named = (ids: string[]) => (ids.length > 1 ? `${ids[0]} and ${ids.length - 1} more` : ids[0]);
  const sample = [
    ...(guides.length && !given.fiaDirs.length ? [`${named(guides)} would be built from library/fia alone (one passage, Genesis 2:4-25); give --fia-dir with FIA's full download`] : []),
    ...(words.length && !given.fiaTerms ? [`${named(words)} would be built from library/fia/terms.sample.json (Genesis 2:4-25's words); give --fia-terms with get_terms.py's file`] : [])
  ];
  // FIA deletes a file when it publishes a newer version, so guides that name only its addresses stop playing
  // (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
  const both = [...guides, ...words];
  const files = both.length && !given.fiaFiles
    ? `${named(both)} would name FIA's addresses alone, which FIA deletes when it publishes a newer version; give --fia-files with a folder for LangQuest's copies`
    : null;
  if (!sample.length && !files) return null;
  const said = sample.length ? `${sample.join('; ')}. Organizations that follow them would be moved to that one passage.` : '';
  return [said, files ? `${files}.` : '', 'Or name only the items you mean to publish with --only.'].filter(Boolean).join(' ');
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** Copenhagen JSON writes verse counts as strings; documents carry numbers. */
function versificationDoc(code: string, name: string): VersificationDoc {
  const src = readJson(join(LIBRARY, 'versifications', `${code}.json`)) as Omit<VersificationDoc, 'format' | 'code' | 'name'> & { maxVerses: Record<string, (string | number)[]> };
  return {
    ...src,
    format: 'versification@1',
    code,
    name,
    maxVerses: Object.fromEntries(Object.entries(src.maxVerses).map(([book, vs]) => [book, vs.map(Number)]))
  };
}

/** Every `pericope_*.json` in the directories, by pericope id; a later directory's copy wins. */
function fiaFiles(dirs: string[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const dir of dirs) {
    if (!existsSync(dir)) throw new Error(`no FIA directory at ${dir}`);
    for (const f of readdirSync(dir).filter((n) => /^pericope_.+\.json$/.test(n)).sort()) {
      const json = readJson(join(dir, f));
      out.set(fiaPericope(json).id, json);
    }
  }
  return out;
}

/**
 * Build every document and item. Deterministic: the same sources give the same hashes. `keep`: published
 * FIA guides by language, each kept in its language's collection when no passage of FIA's material covers
 * any of its verses (scripts/seed-carry.ts).
 */
export function buildLibrary(opts: { fiaDirs?: string[]; fiaTerms?: string; examples?: boolean; fiaFiles?: FiaFileOf; films?: FiaFilmOf; keep?: ReadonlyMap<string, readonly (StudyDoc | StudyDoc2)[]> } = {}): SeedBuild {
  const documents = new Map<string, SeedDocument>();
  const items: SeedItem[] = [];
  const put = (doc: LibraryDoc): string => {
    const body = kindOfDoc(doc) === 'versification' ? doc : withDeps(doc);
    const invalid = validateDoc(body);
    if (invalid) throw new Error(`invalid ${body.format} document: ${invalid}`);
    for (const d of 'deps' in body ? body.deps : []) if (!documents.has(d)) throw new Error(`a ${body.format} depends on ${d}, which is not built yet`);
    const hash = hashOf(body);
    if (!documents.has(hash)) documents.set(hash, { hash, body });
    return hash;
  };
  const publish = (itemId: string, name: string, description: string, doc: LibraryDoc) => {
    items.push({ itemId, kind: kindOfDoc(doc), name, description, docHash: put(doc) });
  };

  const bookNames = readJson(join(LIBRARY, 'books.eng.json')) as Record<string, string>;
  const books = (codes: string[]) =>
    [...codes].sort((a, b) => bookOrder(a) - bookOrder(b)).map((book) => {
      const name = bookNames[book];
      if (!name) throw new Error(`library/books.eng.json has no name for ${book}`);
      return { book, name };
    });

  // 1. Versifications.
  const vHash: Record<string, string> = {};
  const vDoc: Record<string, VersificationDoc> = {};
  for (const v of VERSIFICATIONS) {
    vDoc[v.code] = versificationDoc(v.code, v.name);
    vHash[v.code] = put(vDoc[v.code]!);
    items.push({ itemId: `langquest.versification.${v.code}`, kind: 'versification', name: v.name, description: v.description, docHash: vHash[v.code]! });
  }
  const eng = vHash['eng']!;

  // 2. Templates.
  for (const v of VERSIFICATIONS) {
    const name = `Bible chapters (${v.short})`;
    const description = `Every book, divided into chapters, numbered as in the ${v.name} versification. Book names in English.`;
    publish(`langquest.template.bible-chapters-${v.code}`, name, description, {
      format: 'template@1', name, description, structure: 'bible', levels: [{ name: 'Book' }, { name: 'Chapter' }],
      bible: { versification: vHash[v.code]!, books: books(Object.keys(vDoc[v.code]!.maxVerses)), divide: 'chapters' }, deps: []
    } satisfies TemplateDocV1);
  }
  const engBooks = Object.keys(vDoc['eng']!.maxVerses);
  const template = (itemId: string, name: string, description: string, levels: string[], bible: Omit<NonNullable<TemplateDocV1['bible']>, 'versification'>) =>
    publish(itemId, name, description, {
      format: 'template@1', name, description, structure: 'bible', levels: levels.map((l) => ({ name: l })),
      bible: { versification: eng, ...bible }, deps: []
    } satisfies TemplateDocV1);
  template('langquest.template.bible-books-eng', 'Bible books (English)', 'The 66 books of the Protestant canon (no deuterocanon), one part per book.', ['Book'],
    { books: books(engBooks.filter((b) => bookOrder(b) <= NT_LAST)), divide: 'books' });
  template('langquest.template.nt-chapters-eng', 'New Testament chapters (English)', 'The New Testament, divided into chapters, numbered as in English Bibles.', ['Book', 'Chapter'],
    { books: books(engBooks.filter((b) => bookOrder(b) >= NT_FIRST && bookOrder(b) <= NT_LAST)), divide: 'chapters' });
  const fiaPassages = FIA_PERICOPES.map((p) => ({ ref: `${usfmOf(p.book)} ${p.verseRange}` }));
  template('langquest.template.fia-passages-eng', 'FIA passages (English)', "The passages FIA divides the Bible into, in FIA's order, numbered as in English Bibles.", ['Book', 'Passage'],
    { books: books([...new Set(fiaPassages.map((p) => parseRef(p.ref)!.book))]), divide: 'passages', passages: fiaPassages });

  // 2b. The numberings an admin chooses from (decision 80): a source
  // versification with exactly one tradition's books, carrying every
  // Paratext mapping line (library/versifications/paratext/).
  const numbering: Record<string, { doc: VersificationDoc; hash: string; books: { book: string; name: string }[] }> = {};
  for (const n of NUMBERINGS) {
    const src = vDoc[n.from]!;
    const more = missingMappings(src, paratextMappings(readFileSync(join(LIBRARY, 'versifications', 'paratext', `${n.from}.vrs`), 'utf8')));
    const full = more.length ? { ...src, moreMappedVerses: more } : src;
    const doc = numberingOf(full, n.books, n.name);
    const hash = put(doc);
    items.push({ itemId: `langquest.numbering.${n.id}`, kind: 'versification', name: n.name, description: n.description, docHash: hash });
    numbering[n.id] = { doc, hash, books: books(n.books) };
  }

  // 2c. Ways to break up the Bible (decisions 74 and 80), each published in
  // every numbering: written once in English numbering, converted into the
  // others (core convertWay). The English ones keep their item ids. The
  // items above stay as they are for the languages that use them; a new
  // version of them would move those languages' parts.
  const engWays = breakupWays(books(engBooks.filter((b) => bookOrder(b) <= NT_LAST)), vDoc['eng']!);
  for (const way of engWays) {
    const source: TemplateDocV2 = {
      format: 'template@2', name: way.name, description: way.description, structure: 'bible',
      levels: [{ name: 'Book' }, { name: way.part }],
      bible: { versification: eng, books: way.books },
      ...(way.goesWith ? { goesWith: { pattern: way.goesWith } } : {}),
      deps: []
    };
    for (const n of NUMBERINGS) {
      const target = numbering[n.id]!;
      const doc = convertWay(source, numbering['eng-66']!.doc, target);
      const description = `${way.description} ${n.short}.`;
      publish(n.id === 'eng-66' ? `langquest.bible.${way.slug}` : `langquest.bible.${way.slug}.${n.id}`, way.name, description, { ...doc, description });
    }
  }

  // 3. Flows, each carrying the kinds it uses.
  for (const f of FLOWS) {
    const used = new Set(f.steps.flatMap((s) => s.kindIds));
    publish(`langquest.flow.${f.id}`, f.name, f.description, {
      format: 'flow@1', name: f.name, description: f.description,
      kinds: DEFAULT_KINDS.filter((k) => used.has(k.id)),
      steps: f.steps.map((s) => ({ stepId: s.stepId, kindIds: [...s.kindIds], ...(s.checkpoint ? { checkpoint: true } : {}) })),
      deps: []
    } satisfies FlowDoc);
  }

  // 4. Bible book names, one item per language (decision 193): English from
  // books.eng.json, the others from names/<code>.json.
  for (const n of BOOK_NAMES) {
    const names = n.code === 'eng' ? bookNames : readJson(join(LIBRARY, 'names', `${n.code}.json`)) as Record<string, string>;
    const unknown = Object.keys(names).filter((b) => !USFM_BOOKS.includes(b));
    if (unknown.length) throw new Error(`library/names/${n.code}.json names books with no USFM code: ${unknown.join(', ')}`);
    const name = `Bible book names (${n.name})`;
    const description = `What the books of the Bible are called in ${n.name}, for the passages a language translates.`;
    publish(`langquest.names.${n.code}`, name, description, {
      format: 'names@1', name, description, language: n.code,
      books: Object.keys(names).sort((a, b) => bookOrder(a) - bookOrder(b)).map((book) => ({ book, name: names[book]! })),
      deps: []
    } satisfies NamesDoc);
  }

  // 5. FIA study guides, one collection per language: `study@2` naming each file by hash when
  // LangQuest keeps FIA's files (`fiaFiles`), else `study@1` naming FIA's addresses.
  const guides = new Map<string, { name: string; entries: { ref: string; title: string; doc: string }[] }>();
  const addGuide = (lang: string, langName: string, doc: StudyDoc | StudyDoc2) => {
    const g = guides.get(lang) ?? { name: langName, entries: [] };
    g.entries.push({ ref: doc.ref!, title: doc.title, doc: put(doc) });
    guides.set(lang, g);
  };
  for (const json of fiaFiles([DEFAULT_FIA_DIR, ...(opts.fiaDirs ?? [])]).values()) {
    for (const lang of fiaLanguages(json)) {
      const doc = fiaStudyDoc(json, lang.id, eng);
      if (doc) addGuide(lang.id, lang.name, opts.fiaFiles ? withFiaFiles(doc, opts.fiaFiles, opts.films) : doc);
    }
  }
  // A published guide FIA's material no longer gives (its API errored on the passage) stays, numbered
  // in English as the rest and with LangQuest's copies of its files, unless FIA's material covers its verses.
  for (const [lang, docs] of opts.keep ?? []) {
    for (const published of docs) {
      if (guides.get(lang)?.entries.some((e) => refsOverlap(e.ref, published.ref!))) continue;
      const doc = { ...published, versification: eng, deps: [] };
      addGuide(lang, guides.get(lang)?.name ?? lang, doc.format === 'study@1' && opts.fiaFiles ? withFiaFiles(doc, opts.fiaFiles, opts.films) : doc);
    }
  }
  // The two guides written for the partner demo in FIA's format are not
  // FIA's content, so they are their own collection, and only published
  // when asked for (not by default on a hosted project).
  const examples: { ref: string; title: string; doc: string }[] = [];
  if (opts.examples ?? true) {
    for (const f of readdirSync(DEFAULT_FIA_DIR).filter((n) => n.endsWith('.study.json')).sort()) {
      const src = readJson(join(DEFAULT_FIA_DIR, f)) as Omit<StudyDoc, 'versification'> & { versification: string };
      const hash = vHash[src.versification];
      if (!hash) throw new Error(`${f}: unknown versification ${src.versification}`);
      const doc = { ...src, versification: hash };
      examples.push({ ref: doc.ref, title: doc.title, doc: put(doc) });
    }
  }
  const refOrder = (ref: string) => {
    const r = parseRef(ref)!;
    return [bookOrder(r.book), r.start.chapter, r.start.verse] as const;
  };
  for (const [lang, g] of [...guides].sort(([a], [b]) => (a === 'eng' ? -1 : b === 'eng' ? 1 : a < b ? -1 : 1))) {
    const entries = [...g.entries].sort((a, b) => {
      const [x, y] = [refOrder(a.ref), refOrder(b.ref)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a.doc < b.doc ? -1 : 1);
    });
    const title = `FIA study guides (${g.name})`;
    const description = `FIA's study guides in ${g.name}, found by the verses a passage covers. ${FIA_ATTRIBUTION}.`;
    publish(`langquest.fia.${lang}`, title, description, {
      format: 'collection@1', title, description, language: lang, pattern: 'FIA', versification: eng, entries, deps: []
    } satisfies CollectionDoc);
  }

  // 6. FIA's key words, one list per language (decision 172), placed on FIA's passages.
  const passageAt = new Map(fiaPassageList().map((p, order) => [p.id, { ref: p.ref, order }]));
  const termsJson = readJson(opts.fiaTerms ?? DEFAULT_FIA_TERMS);
  for (const lang of fiaTermLanguages(termsJson)) {
    const doc = fiaKeyWordList(termsJson, lang.id, eng, (id) => passageAt.get(id) ?? null, opts.fiaFiles);
    if (!doc) continue;
    publish(`langquest.fia-words.${lang.id}`, doc.title, `${FIA_WORDS_ABOUT} In ${lang.name}. ${FIA_ATTRIBUTION}.`, doc);
  }

  if (examples.length) {
    const title = 'Example study guides (English)';
    const description = "Written for the partner demo in FIA's format; not FIA's own content.";
    const inOrder = [...examples].sort((a, b) => {
      const [x, y] = [refOrder(a.ref), refOrder(b.ref)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    });
    publish('langquest.examples.eng', title, description, {
      format: 'collection@1', title, description, language: 'eng', versification: eng, entries: inOrder, deps: []
    } satisfies CollectionDoc);
  }

  // 7. What LangQuest's items are called in the app's other languages (decision 195), one set
  // per language: from labels/<code>.json, by the English name (and description) each item is
  // published with. A template, numbering, flow or set of book names with no name there stops
  // the build; reference material keeps its own (the app names it in the language showing).
  const named = [...items];
  for (const n of BOOK_NAMES.filter((b) => b.code !== 'eng')) {
    const file = readJson(join(LIBRARY, 'labels', `${n.code}.json`)) as { names: Record<string, string>; descriptions: Record<string, string> };
    const missing = [...new Set(named.filter((it) => it.kind !== 'material' && !file.names[it.name]).map((it) => it.name))];
    if (missing.length) throw new Error(`library/labels/${n.code}.json has no name for ${missing.join(', ')}`);
    const name = `Library names (${n.name})`;
    const description = `What LangQuest's templates, numberings, review flows and book names are called in ${n.name}.`;
    publish(`langquest.labels.${n.code}`, name, description, {
      format: 'labels@1', name, description, language: n.code,
      items: named.flatMap((it) => {
        const label = file.names[it.name];
        const about = file.descriptions[it.description];
        return label ? [{ itemId: it.itemId, name: label, ...(about ? { description: about } : {}) }] : [];
      }),
      deps: []
    } satisfies LabelsDoc);
  }

  return { documents: [...documents.values()], items };
}

// ---- ways to break up the Bible ---------------------------------------------------------

/** OpenBible.info's OSIS book names, as USFM codes. */
export const OSIS: Record<string, string> = {
  Gen: 'GEN', Exod: 'EXO', Lev: 'LEV', Num: 'NUM', Deut: 'DEU', Josh: 'JOS', Judg: 'JDG', Ruth: 'RUT', '1Sam': '1SA', '2Sam': '2SA',
  '1Kgs': '1KI', '2Kgs': '2KI', '1Chr': '1CH', '2Chr': '2CH', Ezra: 'EZR', Neh: 'NEH', Esth: 'EST', Job: 'JOB', Ps: 'PSA', Prov: 'PRO',
  Eccl: 'ECC', Song: 'SNG', Isa: 'ISA', Jer: 'JER', Lam: 'LAM', Ezek: 'EZK', Dan: 'DAN', Hos: 'HOS', Joel: 'JOL', Amos: 'AMO',
  Obad: 'OBA', Jonah: 'JON', Mic: 'MIC', Nah: 'NAM', Hab: 'HAB', Zeph: 'ZEP', Hag: 'HAG', Zech: 'ZEC', Mal: 'MAL', Matt: 'MAT',
  Mark: 'MRK', Luke: 'LUK', John: 'JHN', Acts: 'ACT', Rom: 'ROM', '1Cor': '1CO', '2Cor': '2CO', Gal: 'GAL', Eph: 'EPH', Phil: 'PHP',
  Col: 'COL', '1Thess': '1TH', '2Thess': '2TH', '1Tim': '1TI', '2Tim': '2TI', Titus: 'TIT', Phlm: 'PHM', Heb: 'HEB', Jas: 'JAS',
  '1Pet': '1PE', '2Pet': '2PE', '1John': '1JN', '2John': '2JN', '3John': '3JN', Jude: 'JUD', Rev: 'REV'
};

interface Way {
  slug: string;
  name: string;
  description: string;
  part: string;
  goesWith?: string;
  books: TemplateBook[];
}

/** "1:19b" -> [1, 19, "b"]. */
const at = (s: string) => {
  const m = /^(\d+):(\d+)([a-z]?)$/.exec(s.trim());
  if (!m) throw new Error(`unreadable verse ${s}`);
  return { c: Number(m[1]), v: Number(m[2]), part: m[3] ?? '' };
};

/**
 * FIA's passages (library/fia/pericopes.tsv, FIA's API list) with their
 * verses, in canon order and FIA's order within each book.
 */
function fiaPassageList(): { id: string; book: string; ref: string }[] {
  const rows = readFileSync(join(LIBRARY, 'fia', 'pericopes.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
  return rows.map(([id, bookId, , seq, split, start, end]) => {
    const book = usfmOf(bookId!);
    const a = at(start!);
    const b = at(end!);
    const ref = a.c === b.c ? `${book} ${start}-${b.v}${b.part}` : `${book} ${start}-${end}`;
    if (!parseRef(ref)) throw new Error(`FIA passage ${ref} does not read`);
    return { id: id!, book, ref, seq: Number(seq), split: split ?? '' };
  })
    .sort((x, y) => bookOrder(x.book) - bookOrder(y.book) || x.seq - y.seq || (x.split < y.split ? -1 : 1))
    .map(({ id, book, ref }) => ({ id, book, ref }));
}

/** Passages from where each starts, the last running to the end of the book. */
function fromStarts(book: string, starts: { c: number; v: number }[], v11n: VersificationDoc): { ref: string }[] {
  const max = v11n.maxVerses[book] ?? [];
  const sorted = [...starts].sort((a, b) => a.c - b.c || a.v - b.v).filter((s, i, all) => i === 0 || s.c !== all[i - 1]!.c || s.v !== all[i - 1]!.v);
  return sorted.map((s, i) => {
    const next = sorted[i + 1];
    let end: { c: number; v: number };
    if (next) end = next.v > 1 ? { c: next.c, v: next.v - 1 } : { c: next.c - 1, v: max[next.c - 2] ?? 1 };
    else end = { c: max.length, v: max[max.length - 1] ?? 1 };
    if (s.c === end.c) return { ref: s.v === end.v ? `${book} ${s.c}:${s.v}` : `${book} ${s.c}:${s.v}-${end.v}` };
    return { ref: `${book} ${s.c}:${s.v}-${end.c}:${end.v}` };
  });
}

/**
 * The ways LangQuest offers (decision 74): by chapter; FIA's passages
 * (library/fia/pericopes.tsv, FIA's API list); unfoldingWord's chunks
 * (library/divisions/unfoldingword-chunks.json); OpenBible.info's sections
 * where at least 15, 10 or 5 of 20 English Bibles start one
 * (library/divisions/openbible-section-counts.tsv); and every book left to
 * break up later.
 */
export function breakupWays(books: { book: string; name: string }[], v11n: VersificationDoc): Way[] {
  const chapters = (part: string) => books.map((b) => ({ ...b, divide: 'chapters' as const, part }));
  const passages = (part: string, byBook: Map<string, { ref: string }[]>) =>
    books.map((b): TemplateBook => {
      const list = byBook.get(b.book);
      return list && list.length ? { ...b, divide: 'passages', part, passages: list } : { ...b };
    });

  // FIA, in FIA's order within each book.
  const fiaByBook = new Map<string, { ref: string }[]>();
  for (const p of fiaPassageList()) fiaByBook.set(p.book, [...(fiaByBook.get(p.book) ?? []), { ref: p.ref }]);

  const uw = (readJson(join(LIBRARY, 'divisions', 'unfoldingword-chunks.json')) as { starts: Record<string, string[]> }).starts;
  const uwByBook = new Map(Object.entries(uw).map(([book, starts]) => [book, fromStarts(book, starts.map(at), v11n)]));

  const counts = new Map<string, number>();
  for (const line of readFileSync(join(LIBRARY, 'divisions', 'openbible-section-counts.tsv'), 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [start, , , n] = line.split('\t');
    counts.set(start!, (counts.get(start!) ?? 0) + Number(n));
  }
  const openBible = (atLeast: number) => {
    const starts = new Map<string, { c: number; v: number }[]>();
    for (const [start, n] of counts) {
      const [osis, c, v] = start.split('.');
      const book = OSIS[osis!];
      if (!book) throw new Error(`unknown OpenBible book ${osis}`);
      if (n < atLeast && !(c === '1' && v === '1')) continue;
      starts.set(book, [...(starts.get(book) ?? []), { c: Number(c), v: Number(v) }]);
    }
    return new Map([...starts].map(([book, s]) => [book, fromStarts(book, s, v11n)]));
  };
  const OB = 'Section breaks from OpenBible.info (openbible.info/labs/bible-section-sankeys), CC BY 4.0.';
  return [
    { slug: 'chapters', name: 'By chapter', part: 'Chapter', description: 'Every book, one part a chapter, numbered as in English Bibles.', books: chapters('Chapter') },
    {
      slug: 'fia', name: 'FIA passages', part: 'Passage', goesWith: 'FIA',
      description: `The passages FIA divides the Bible into, in FIA's order; books FIA has no passages for wait to be broken up. Made for FIA's study guides. ${FIA_ATTRIBUTION}.`,
      books: passages('Passage', fiaByBook)
    },
    {
      slug: 'unfoldingword', name: 'unfoldingWord chunks', part: 'Chunk',
      description: "Short pieces of two or three verses, where unfoldingWord's Unlocked Literal Bible marks its chunks (api.unfoldingword.org). unfoldingWord, CC BY-SA 4.0.",
      books: passages('Chunk', uwByBook)
    },
    { slug: 'openbible-long', name: 'OpenBible: long sections', part: 'Section', description: `Sections where at least 15 of 20 English Bibles start one. ${OB}`, books: passages('Section', openBible(15)) },
    { slug: 'openbible-usual', name: 'OpenBible: usual sections', part: 'Section', description: `Sections where at least 10 of 20 English Bibles start one. ${OB}`, books: passages('Section', openBible(10)) },
    { slug: 'openbible-short', name: 'OpenBible: short sections', part: 'Section', description: `Sections where at least 5 of 20 English Bibles start one. ${OB}`, books: passages('Section', openBible(5)) },
    { slug: 'book-by-book', name: 'Book by book', part: 'Passage', description: 'Every book, waiting to be broken up one at a time.', books: books.map((b) => ({ ...b })) }
  ];
}

// ---- events -------------------------------------------------------------------------

const short = (value: unknown) => createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 12);

/**
 * The org events that publish a build. Each id is decided by its content, so
 * a second run sends only what changed. `now` stamps the clocks, rising in
 * the order given, so a new version is the item's latest (the server
 * restamps them with its own clock, in the same order).
 */
export function seedEvents(build: SeedBuild, now: number): AnyEvent[] {
  let counter = 0;
  const envelope = (id: string, type: string, payload: Record<string, unknown>) => ({
    id, type, orgId: SEED_ORG.id, streamId: ORG_STREAM, actorId: 'service', deviceId: 'library-seed',
    hlc: encodeHlc(now, counter++, 'library-seed'), payload
  }) as unknown as AnyEvent;
  const out: AnyEvent[] = [envelope(`seed:${SEED_ORG.id}:created`, 'v1.OrgCreated', { name: SEED_ORG.name })];
  for (const it of build.items) {
    const defined = { itemId: it.itemId, kind: it.kind, name: it.name, description: it.description };
    const sharing = { itemId: it.itemId, kind: it.kind, shared: true, subscribable: true };
    out.push(envelope(`seed:${it.itemId}:defined:${short(defined)}`, 'v1.LibraryItemDefined', defined));
    out.push(envelope(`seed:${it.itemId}:${it.docHash}`, 'v1.LibraryVersionPublished', { itemId: it.itemId, kind: it.kind, docHash: it.docHash }));
    out.push(envelope(`seed:${it.itemId}:sharing:${short(sharing)}`, 'v1.LibrarySharingSet', sharing));
  }
  return out;
}

// ---- publishing -----------------------------------------------------------------------

/**
 * The version of a LangQuest item the target publishes now, or null when it has none. Only its own
 * row is asked for: the function answers every document the version depends on as well, and the
 * API stops at 1,000 rows (`max_rows`), which English's FIA guides pass, so the version itself was
 * cut off and `--compare` took English as not published (2026-12-03).
 */
export async function publishedDoc(db: SupabaseClient, itemId: string): Promise<LibraryDoc | null> {
  const { data, error } = await db.rpc('library_docs_for_publisher', { p_org: SEED_ORG.id, p_item: itemId }).eq('is_current', true);
  if (error) throw new Error(`reading ${itemId} as published: ${error.message}`);
  const row = ((data ?? []) as { body: string; is_current: boolean }[]).find((r) => r.is_current);
  return row ? (JSON.parse(row.body) as LibraryDoc) : null;
}

/** Published documents by hash, fifty to a request. */
async function publishedDocs(db: SupabaseClient, hashes: readonly string[]): Promise<Map<string, LibraryDoc>> {
  const out = new Map<string, LibraryDoc>();
  for (let i = 0; i < hashes.length; i += 50) {
    const { data, error } = await db.from('library_documents').select('hash, body').in('hash', hashes.slice(i, i + 50));
    if (error) throw new Error(`reading published guides: ${error.message}`);
    for (const r of (data ?? []) as { hash: string; body: string }[]) out.set(r.hash, JSON.parse(r.body) as LibraryDoc);
  }
  return out;
}

/**
 * For each FIA guide collection the build would publish, the guides the version published now has
 * and FIA's material does not give (scripts/seed-carry.ts), by language: `buildLibrary`'s `keep`.
 * `from` names, by item id, an earlier published version to keep them from instead (`--keep-from`).
 */
export async function publishedGuidesToKeep(db: SupabaseClient, build: SeedBuild, from: ReadonlyMap<string, string> = new Map()): Promise<Map<string, (StudyDoc | StudyDoc2)[]>> {
  const byHash = new Map(build.documents.map((d) => [d.hash, d.body]));
  const out = new Map<string, (StudyDoc | StudyDoc2)[]>();
  for (const it of build.items.filter((i) => i.itemId.startsWith('langquest.fia.'))) {
    const next = byHash.get(it.docHash);
    const named = from.get(it.itemId);
    const live = named ? (await publishedDocs(db, [named])).get(named) : await publishedDoc(db, it.itemId);
    if (next?.format !== 'collection@1' || live?.format !== 'collection@1') continue;
    const entries = guidesToKeep(live, next.entries.map((e) => e.ref));
    if (!entries.length) continue;
    const docs = await publishedDocs(db, entries.map((e) => e.doc));
    const guides = entries.map((e) => docs.get(e.doc)).filter((d): d is StudyDoc | StudyDoc2 => d?.format === 'study@1' || d?.format === 'study@2');
    out.set(it.itemId.slice('langquest.fia.'.length), guides);
    const version = named ? `version ${named.slice(0, 12)}…'s` : 'published';
    console.log(`${it.itemId}: keeps ${guides.length} ${version} guide${guides.length === 1 ? '' : 's'} FIA's material lacks: ${entries.map((e) => e.ref).join(', ')}`);
  }
  return out;
}

/**
 * `--keep-from`: for each version hash named, the FIA guide collection this run builds that it is a
 * published version of, by item id. The seed keeps that collection's guides from it instead of from
 * the version published now: after a run that dropped guides FIA's material lacks (English on
 * 2026-12-03, from a seed that predated keeping), the version published now no longer has them.
 */
export async function keepFromVersions(db: SupabaseClient, hashes: readonly string[], build: SeedBuild): Promise<Map<string, string>> {
  const building = build.items.map((i) => i.itemId).filter((id) => id.startsWith('langquest.fia.'));
  const out = new Map<string, string>();
  for (const hash of hashes) {
    const { data, error } = await db.from('library_versions').select('item_id').eq('org_id', SEED_ORG.id).eq('doc_hash', hash);
    if (error) throw new Error(`reading version ${hash}: ${error.message}`);
    const items = [...new Set(((data ?? []) as { item_id: string }[]).map((r) => r.item_id))].filter((id) => building.includes(id));
    if (!items.length) {
      throw new Error(`--keep-from ${hash} is not a published version of an FIA guide collection this run builds (${building.join(', ') || 'none'}); nothing was published`);
    }
    for (const id of items) {
      if (out.has(id)) throw new Error(`--keep-from names two versions of ${id}; nothing was published`);
      out.set(id, hash);
    }
  }
  return out;
}

/** Each guide collection the build would publish, against the version the target publishes now (`--compare`). */
async function compareWithPublished(db: SupabaseClient, build: SeedBuild): Promise<CompareReport> {
  const byHash = new Map(build.documents.map((d) => [d.hash, d.body]));
  const changes: { itemId: string; change: CollectionChange | null }[] = [];
  for (const it of build.items) {
    const next = byHash.get(it.docHash);
    if (next?.format !== 'collection@1') continue;
    const live = await publishedDoc(db, it.itemId);
    if (live?.format !== 'collection@1') {
      changes.push({ itemId: it.itemId, change: null });
      continue;
    }
    const liveGuides = await publishedDocs(db, liveGuidesToRead(live, next));
    changes.push({ itemId: it.itemId, change: compareCollections(live, (h) => liveGuides.get(h), next, (h) => byHash.get(h)) });
  }
  return compareReport(changes);
}

function summary(build: SeedBuild, events: AnyEvent[]): string {
  const byFormat = new Map<string, number>();
  for (const d of build.documents) byFormat.set(d.body.format, (byFormat.get(d.body.format) ?? 0) + 1);
  const lines = [
    `${build.documents.length} documents (${[...byFormat].map(([f, n]) => `${n} ${f}`).join(', ')})`,
    `${build.items.length} items, ${events.length} events`,
    ...build.items.map((it) => `  ${it.docHash}  ${it.kind.padEnd(13)} ${it.itemId}  ${it.name}`)
  ];
  return lines.join('\n');
}

async function main(argv: string[]) {
  const problem = argsProblem(argv);
  if (problem) throw new Error(problem);
  const values = (name: string) => argv.flatMap((a, i) => (a === `--${name}` && argv[i + 1] !== undefined ? [argv[i + 1]!] : []));
  const fiaDirs = values('fia-dir');
  const fiaTerms = values('fia-terms')[0];
  const fiaFilesDir = values('fia-files')[0];
  const only = values('only');
  const keepFrom = values('keep-from');
  const listed = (name: string, tsv: string) => {
    const list = join(tmpdir(), `langquest-seed-${name}-${Date.now()}.tsv`);
    writeFileSync(list, tsv);
    return list;
  };
  const url = process.env['SUPABASE_URL'] ?? LOCAL_URL;
  let client: SupabaseClient | null = null;
  const connect = async (): Promise<SupabaseClient> => {
    if (client) return client;
    if (!isLocalUrl(url) && !argv.includes('--hosted')) {
      throw new Error(`${url} is not local; seeding a hosted project needs --hosted and the owner's go-ahead`);
    }
    const key = supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url);
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(url, key, { auth: { persistSession: false } });
    return client;
  };
  // A hosted project takes only what main's seed would publish (scripts/seed-guards.ts).
  if (!isLocalUrl(url) && !argv.includes('--dry-run')) {
    let behind: string[];
    try {
      behind = seedBehindMain((args) => execFileSync('git', args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (e) {
      throw new Error(`could not see whether this checkout has main's seed (${e instanceof Error ? e.message.split('\n')[0] : String(e)}); nothing was published`);
    }
    if (behind.length) {
      throw new Error(`this checkout lacks ${behind.length} change${behind.length === 1 ? '' : 's'} main has made to what the seed builds or publishes (${behind.slice(0, 5).join('; ')}${behind.length > 5 ? '; …' : ''}); nothing was published. Publish from main, up to date.`);
    }
  }

  // The demo's example guides go to a hosted project only with --with-examples.
  const options = { fiaDirs, ...(fiaTerms ? { fiaTerms } : {}), examples: !argv.includes('--hosted') || argv.includes('--with-examples') };
  // The addresses the guides and key words would name by hash, found by building them without LangQuest's
  // copies of FIA's files: the same guides `study@1`.
  const asked = new Set<string>();
  const probeOptions = { ...options, fiaFiles: (u: string) => { asked.add(u); return undefined; } };
  let probe = buildLibrary(probeOptions);
  // A guide FIA's material no longer gives stays as published (scripts/seed-carry.ts): read before building.
  let keep = new Map<string, (StudyDoc | StudyDoc2)[]>();
  const probed = only.length ? onlyItems(probe, only) : probe;
  if (keepFrom.length && !probed.items.some((i) => i.itemId.startsWith('langquest.fia.'))) {
    throw new Error('--keep-from names a version of an FIA guide collection, and this run builds none; nothing was published');
  }
  if (probed.items.some((i) => i.itemId.startsWith('langquest.fia.'))) {
    try {
      const db = await connect();
      keep = await publishedGuidesToKeep(db, probed, await keepFromVersions(db, keepFrom, probed));
    } catch (e) {
      if (!argv.includes('--dry-run') || keepFrom.length) throw e;
      console.warn(`could not read the guides published now (${e instanceof Error ? e.message : String(e)}); this dry run keeps none of them`);
    }
    if (keep.size) probe = buildLibrary({ ...probeOptions, keep });
  }
  // LangQuest's copies of FIA's files (scripts/fia-files.ts), downloaded into the folder once.
  let kept: { dir: string; index: Map<string, FiaFile> } | null = null;
  // Files that did not download, published at FIA's address alone with --allow-missing-files: not asked for again.
  const allowedMissing = new Set<string>();
  if (fiaFilesDir) {
    const urls = [...namedFiles((only.length ? onlyItems(probe, only) : probe).documents).keys()].filter((u) => asked.has(u));
    const got = await fetchFiaFiles(urls, fiaFilesDir, { log: (l) => console.log(l) });
    console.log(`fia files: ${got.fetched} downloaded, ${got.index.size} kept${got.failed.length ? `, ${got.failed.length} did not download` : ''}`);
    if (got.failed.length) {
      const list = listed('fia-files', got.failed.map((f) => `${f.answer}\t${f.url}\n`).join(''));
      const said = `${got.failed.length} of FIA's files did not download (every one is in ${list})`;
      if (!argv.includes('--allow-missing-files')) {
        throw new Error(`${said}; nothing was published. Run again to try them again, or with --allow-missing-files to publish them at FIA's address alone.`);
      }
      console.warn(`${said}: published at FIA's address alone.`);
      for (const f of got.failed) allowedMissing.add(f.url);
    }
    kept = { dir: fiaFilesDir, index: got.index };
  }
  // The films the guides show, with LangQuest's phone copy of each beside FIA's address (scripts/fia-films.ts):
  // the copies come into the folder from the video-copies release and go to R2 with FIA's other files.
  let films: FiaFilmOf | undefined;
  const copyFiles: FiaFile[] = [];
  if (kept) {
    const release = copiesRelease();
    const shown = guideFilms((only.length ? onlyItems(probe, only) : probe).documents);
    const known = fiaFilmOf(await readVideoCopies(release));
    const named = copiesNamed(shown, known, release);
    const got = await fetchFiaFiles([...named.keys()], kept.dir, { log: (l) => console.log(l) });
    // A copy that did not come, or came with other bytes than the manifest says, is left out: its film plays from FIA's address.
    const whole = new Set([...named].filter(([u, hash]) => got.index.get(u)?.sha256 === hash).map(([u]) => u));
    for (const u of whole) copyFiles.push(got.index.get(u)!);
    films = (url) => {
      const c = known(url);
      return c && whole.has(`${release.replace(/\/$/, '')}/${c.mp4.hash}.mp4`) ? c : undefined;
    };
    const without = [...shown].filter((u) => !films!(u));
    console.log(`fia films: ${shown.size} in the guides, ${shown.size - without.length} with a phone copy`);
    if (without.length) {
      const ids = [...new Set(without.map((u) => filmId(u) ?? u))].sort();
      console.warn(`${without.length} films have no phone copy yet and play only online: ${ids.join(', ')}. To make their copies, run:\n  gh workflow run video-copies.yml -R genesis-ai-dev/langquest-next -f films=${ids.join(',')}\nthen seed again.`);
    }
  }
  const all = buildLibrary({ ...options, keep, ...(kept ? { fiaFiles: fiaFileOf(kept.index), ...(films ? { films } : {}) } : {}) });
  if (argv.includes('--sources')) {
    const versifications = all.items.filter((it) => it.kind === 'versification').map((it) => {
      const body = all.documents.find((d) => d.hash === it.docHash)!.body as VersificationDoc;
      return { code: body.code, hash: it.docHash, books: Object.keys(body.maxVerses) };
    });
    const sources = await sourcesFor(versifications, {
      timingsDir: values('timings')[0], bsbTextPath: values('bsb-text')[0], bsbAudioPath: values('bsb-audio')[0], key: process.env['BIBLE_BRAIN_ACCESS_KEY']
    });
    const have = new Set(all.documents.map((d) => d.hash));
    all.documents.push(...sources.documents.filter((d) => !have.has(d.hash)));
    all.items.push(...sources.items);
  }
  const build = only.length ? onlyItems(all, only) : all;
  const missing = argv.includes('--hosted') ? fiaInputsMissing(build.items, { fiaDirs, fiaTerms, fiaFiles: fiaFilesDir }) : null;
  if (missing) throw new Error(missing);
  const events = seedEvents(build, Date.now());
  console.log(summary(build, events));

  if (argv.includes('--compare')) {
    const report = await compareWithPublished(await connect(), build);
    console.log(report.text);
    if (report.blocking) {
      throw new Error(`${report.blocking} steps would lose their recording or passages be left out (every one is in ${listed('compare', report.tsv)}); nothing was published. Run again without --compare to publish anyway.`);
    }
  }
  if (argv.includes('--check-files')) {
    const named = namedFiles(build.documents);
    for (const u of allowedMissing) named.delete(u);
    console.log(`asking for the ${named.size} files the guides and key-word lists name${allowedMissing.size ? ` (not the ${allowedMissing.size} that did not download)` : ''}…`);
    const report = filesReport(named, await checkFiles([...named.keys()]));
    console.log(report.text);
    if (report.failed.length) {
      throw new Error(`${report.failed.length} of ${report.total} files did not load (every one is in ${listed('files', report.tsv)}); nothing was published. Run again without --check-files to publish anyway.`);
    }
  }
  if (argv.includes('--dry-run')) return;

  const db = await connect();

  // FIA's files before the guides that name them, so a phone that finds a guide finds its files.
  if (kept) {
    const named = new Map<string, FiaFile>();
    for (const u of namedFiles(build.documents).keys()) {
      const f = kept.index.get(u);
      if (f) named.set(f.sha256, f);
    }
    for (const f of copyFiles) named.set(f.sha256, f);
    const api = process.env['API_URL'] ?? 'http://127.0.0.1:8787';
    if (isLocalUrl(api) !== isLocalUrl(url)) {
      throw new Error(`API_URL (${api}) must be the Worker in front of ${url}, where FIA's files go to ${FILES_ORG}/_org; nothing was published`);
    }
    const up = await uploadFiaFiles([...named.values()], kept.dir, workerBlobs(api, supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url)), { log: (l) => console.log(l) });
    console.log(`fia files: ${up.uploaded} uploaded to ${FILES_ORG}/_org, ${up.had} there already`);
  }

  // The server names a document by the SHA-256 of the text it is sent, so it is sent canonical.
  for (const d of build.documents) {
    const { data, error } = await db.rpc('library_seed_document', { p_org: SEED_ORG.id, p_body: canonicalJson(d.body) });
    if (error) throw new Error(`library_seed_document ${d.hash}: ${error.message}`);
    if (data !== d.hash) throw new Error(`the server named ${d.body.format} ${d.hash} ${String(data)}`);
  }
  console.log(`documents: ${build.documents.length} stored`);

  // The server stamps its own clock, in the order sent, and skips ids it already has.
  let appended = 0;
  for (let i = 0; i < events.length; i += 200) {
    const batch = events.slice(i, i + 200).map((e) => ({ id: e.id, type: e.type, actorId: e.actorId, payload: e.payload }));
    const { data, error } = await db.rpc('library_seed_events', { p_org: SEED_ORG.id, p_events: batch });
    if (error) throw new Error(`library_seed_events: ${error.message}`);
    appended += Number(data ?? 0);
  }
  console.log(`events: ${events.length} sent, ${appended} new`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
