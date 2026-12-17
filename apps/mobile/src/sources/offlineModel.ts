// Which source audio a phone wants to keep (the pure half of offline.ts).
//
// Given a language's state, the organization's library and recommendations,
// and what the person picked, this says which chapters of which sources
// fall inside the offline scope. Fetching, hashing and the index are
// offline.ts; nothing here touches storage, files or the network.
import { isHash, libraryItemView, recommendedFor, type LanguageState, type OrgState, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import type { BlobFile } from '../sync/blobs';
import { chaptersOf, filesetsFor, unitCoordinates, type SourceOption } from './model';

export type AudioFormat = BlobFile['format'];

/** A person's own pick of a Bible, as `my-bibles:` keeps it. */
interface MyPick {
  itemId: string;
  kind: string;
  bibleId?: string;
}

export const bbKey = (fileset: string, book: string, chapter: number) => `bb:${fileset}:${book}:${chapter}`;
const libKey = (hash: string) => `lib:${hash}`;
/** A library chapter's audio: by its hash when the document gives one, else by its link. */
export const libAudioKey = (a: { hash?: string; url?: string }) => (a.hash ? libKey(a.hash) : `url:${a.url ?? ''}`);

/** A library audio's format as the store names it. */
export function audioFormatOf(format: string | undefined): AudioFormat {
  return format === 'm4a' || format === 'wav' ? format : 'mp3';
}

export interface Want {
  key: string;
  /** Library audio: its URL and the hash it must have. */
  url?: string;
  hash?: string;
  /**
   * Library audio with no URL: a file of the organization's own
   * (`<org>/_org/<hash>.<ext>`), as a DBL Bible's recordings are kept.
   */
  orgFile?: true;
  format?: AudioFormat;
  /** Bible Brain audio: asked for at download time. */
  fileset?: string;
  book: string;
  chapter: number;
}

/** The current document hash of every recommended library item and every pick of the person's. */
export function sourceHashes(org: Pick<OrgState, 'library' | 'recommendations'> | null | undefined, state: LanguageState, mine: readonly MyPick[]): Set<string> {
  const out = new Set<string>();
  for (const itemId of [...recommendedFor(org?.recommendations, state).keys(), ...mine.map((m) => m.itemId)]) {
    const h = libraryItemView(org?.library ?? {}, itemId)?.current;
    if (h) out.add(h);
  }
  return out;
}

/**
 * The library source options a language offers for downloading: recommended
 * sources and the person's own picks, kept only when the document says
 * `offline: 'allowed'`. A stream-only source never appears.
 */
export function offlineOptions(
  org: Pick<OrgState, 'library' | 'recommendations'> | null | undefined, state: LanguageState, mine: readonly (MyPick & { kind: string })[],
  getDoc: (h: string) => SourceDoc | null
): SourceOption[] {
  const out: SourceOption[] = [];
  const library = org?.library ?? {};
  const recs = recommendedFor(org?.recommendations, state);
  const ids = new Set([...recs.keys(), ...mine.filter((m) => m.kind === 'library').map((m) => m.itemId)]);
  for (const itemId of ids) {
    const hash = libraryItemView(library, itemId)?.current;
    const doc = hash ? getDoc(hash) : null;
    if (doc && doc.format === 'source@1') out.push({ itemId, kind: 'library', from: recs.get(itemId) ?? 'mine', name: doc.name, abbreviation: doc.abbreviation, language: doc.language, doc, docHash: hash! });
  }
  return out.filter((o) => o.doc?.offline === 'allowed');
}

/**
 * The Bibles whose text Bible Brain gives, for kept passages to read ahead (helps/helpsAhead.ts): of `library`
 * (`offlineOptions`), LangQuest's editions from Bible Brain whose document says phones may keep them (the seed found
 * FCBH's `/download` allows their text and their audio), and of `picks`, the person's own whose last answer from the
 * Worker allows their text. A library Bible's own text is its books' documents, which the Bible pass brings.
 */
export function textAheadOptions(library: readonly SourceOption[], picks: readonly SourceOption[]): SourceOption[] {
  return [
    ...library.filter((o) => o.doc?.provider.kind === 'biblebrain' && o.doc.offline === 'allowed'),
    ...picks.filter((o) => o.kind === 'biblebrain' && !!o.bible?.offline.text)
  ];
}

/** A library Bible's book, counted as text: its document is its text. */
export const libraryTextKey = (bookHash: string): string => `text:doc:${bookHash}`;
/** A chapter of a Bible Brain text fileset, counted as text. */
export const bibleBrainTextKey = (fileset: string, book: string, chapter: number): string => `text:bb:${fileset}/${book}/${chapter}`;

/** A passage's Bible text, as its download counts it: a library Bible's book document, or a chapter from Bible Brain. */
export type TextWant = { key: string; book: string } & ({ hash: string } | { fileset: string; chapter: number });

/**
 * Each passage's Bible text, as its download counts it
 * (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md): of each library Bible its choice takes the
 * text of, the document of its book, which is the text (the Bible pass brings it); of each Bible from Bible Brain whose
 * text phones may keep (`textAheadOptions`), its chapters (the text read ahead brings them, helps/helpsAhead.ts).
 * `wants`: each key once.
 */
export function textWantsByUnit(
  scope: Iterable<string>, library: readonly SourceOption[], bibleBrain: readonly SourceOption[], takes?: Takes
): { wants: Map<string, TextWant>; perUnit: Map<string, string[]> } {
  const wants = new Map<string, TextWant>();
  const perUnit = new Map<string, string[]>();
  for (const unitId of scope) {
    const keys = new Set<string>();
    perUnit.set(unitId, []);
    const range = unitCoordinates(unitId);
    if (!range) continue;
    const { book } = range;
    const add = (w: TextWant) => { keys.add(w.key); if (!wants.has(w.key)) wants.set(w.key, w); };
    for (const o of library) {
      if (o.doc?.provider.kind !== 'library' || (takes && !takes(unitId, o, 'text'))) continue;
      const hash = o.doc.books.find((b) => b.book === book)?.doc;
      if (hash) add({ key: libraryTextKey(hash), book, hash });
    }
    for (const o of bibleBrain) {
      if (takes && !takes(unitId, o, 'text')) continue;
      const fileset = filesetsFor(o, book).text;
      if (fileset) for (const chapter of chaptersOf(range)) add({ key: bibleBrainTextKey(fileset, book, chapter), book, fileset, chapter });
    }
    perUnit.set(unitId, [...keys]);
  }
  return { wants, perUnit };
}

/**
 * Does this passage take this Bible along: its text, or its recordings? What each kept passage's
 * choice says (docs/offline-content-plan.md section 2); absent, every passage takes every Bible.
 */
export type Takes = (unitId: string, o: SourceOption, what: 'text' | 'audio') => boolean;

/**
 * The book documents of the options for the books the scope's passages are in (a source lists every book it has): only
 * of a Bible the passage takes the text or the recordings of, since a book's document is its text and names its recordings.
 */
export function bookHashesFor(scope: Iterable<string>, options: readonly SourceOption[], takes?: Takes): Set<string> {
  const out = new Set<string>();
  for (const unitId of scope) {
    const book = unitCoordinates(unitId)?.book;
    for (const o of options) {
      if (takes && !takes(unitId, o, 'text') && !takes(unitId, o, 'audio')) continue;
      const h = book ? o.doc?.books.find((b) => b.book === book)?.doc : undefined;
      if (h) out.add(h);
    }
  }
  return out;
}

/**
 * Every chapter of every option that the scope's passages touch. A library
 * chapter is wanted when its document gives a link or a hash; a Bible Brain one
 * when the option has an audio fileset for the book.
 */
export function wantedChapters(scope: Iterable<string>, options: readonly SourceOption[], docs: ReadonlyMap<string, unknown>): Want[] {
  const wants: Want[] = [];
  for (const unitId of scope) {
    const range = unitCoordinates(unitId);
    if (!range) continue;
    for (const o of options) {
      const chapters = chaptersOf(range);
      if (o.doc?.provider.kind === 'library') {
        const bookHash = o.doc.books.find((b) => b.book === range.book)?.doc;
        const book = bookHash ? (docs.get(bookHash) as SourceBookDoc | undefined) : undefined;
        for (const c of chapters) {
          const a = book?.chapters.find((x) => x.chapter === c)?.audio;
          if (a?.url) wants.push({ key: libAudioKey(a), url: a.url, ...(isHash(a.hash) ? { hash: a.hash } : {}), format: audioFormatOf(a.format), book: range.book, chapter: c });
          // Named only by its hash: the organization's own file (a DBL Bible's recording, copied there on import).
          else if (a && isHash(a.hash)) wants.push({ key: libAudioKey(a), hash: a.hash, orgFile: true, format: audioFormatOf(a.format), book: range.book, chapter: c });
        }
      } else {
        const fileset = filesetsFor(o, range.book).audio;
        if (fileset) for (const c of chapters) wants.push({ key: bbKey(fileset, range.book, c), fileset, book: range.book, chapter: c });
      }
    }
  }
  return wants;
}

/**
 * Each passage's chapters of reference audio, for its download button to
 * count (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md,
 * amended 2026-11-23): the chapter keys each passage wants, and every want
 * once, to fetch. `unknown`: passages whose wants cannot be told yet, since a
 * document they need is not on this device and could not be read
 * (`readFailed`); their button must not call them ready. A document the
 * server answered without is not there at all, and wants nothing. A passage
 * with no place in the Bible wants nothing whatever is read. `takes`: a
 * passage wants the recordings only of the Bibles its choice includes.
 */
export function wantsByUnit(
  scope: Iterable<string>, options: readonly SourceOption[], docs: ReadonlyMap<string, unknown>, readFailed: { sources: boolean; books: boolean },
  takes?: Takes
): { wants: Want[]; perUnit: Map<string, string[]>; unknown: Set<string> } {
  const wants = new Map<string, Want>();
  const perUnit = new Map<string, string[]>();
  const unknown = new Set<string>();
  for (const unitId of scope) {
    const taken = takes ? options.filter((o) => takes(unitId, o, 'audio')) : options;
    const mine = wantedChapters([unitId], taken, docs);
    perUnit.set(unitId, [...new Set(mine.map((w) => w.key))]);
    for (const w of mine) if (!wants.has(w.key)) wants.set(w.key, w);
    const book = unitCoordinates(unitId)?.book;
    if (!book) continue;
    if (readFailed.sources) { unknown.add(unitId); continue; }
    const bookMissing = (o: SourceOption) => {
      const h = o.doc?.provider.kind === 'library' ? o.doc.books.find((b) => b.book === book)?.doc : undefined;
      return !!h && !docs.has(h);
    };
    if (readFailed.books && taken.some(bookMissing)) unknown.add(unitId);
  }
  return { wants: [...wants.values()], perUnit, unknown };
}

/**
 * The chapters to free when a person removes a Bible's recordings from what they keep, or lets a book go
 * (docs/offline-content-plan.md section 2, "A kept book can change"): those this language wanted when last worked
 * out (`before`) and wants no longer (`now`), unless another language on this phone still wants them (`others`).
 * Never a chapter this language did not itself want before: another language's files are its own to free.
 */
export function keysToFree(before: Iterable<string>, now: ReadonlySet<string>, others: ReadonlySet<string>): string[] {
  return [...new Set(before)].filter((k) => !now.has(k) && !others.has(k));
}
