import { BIBLE_BOOKS } from './catalogData';
import { sourceChapters } from './sourceBibles';
import type { LanguageState } from './state';
import { libraryUnitRange, parseVerseSpan, type VerseSpan } from './versification';

/**
 * Where a unit sits in the Bible (MAP-4, MAP-5): its book, chapters and
 * canon order, its verses when only its label says them, and its title
 * with the book as the language names it. Pure.
 */

export interface UnitPlace {
  bookId: string | null;
  bookLabel: string;
  /** Chapters the unit covers (empty when unknown). */
  chapters: number[];
  /** Canon index 0..65, or 999 when unknown. */
  canon: number;
  testament: 'ot' | 'nt' | null;
}

/** Book and chapters of a unit, for the Map (MAP-4, MAP-5). */
export function unitPlace(state: LanguageState, unitId: string): UnitPlace {
  const chapters = sourceChapters(unitId);
  let bookId: string | null = chapters[0]?.book ?? null;
  if (!bookId) {
    // A hand-added unit: its parent book unit, or a label like "Luke 15:11-32".
    const label = state.units[unitId]?.label ?? '';
    const book = BIBLE_BOOKS.find((b) => label === b.label || label.startsWith(`${b.label} `));
    bookId = book?.itemId ?? null;
    const span = book ? parseVerseSpan(label.slice(book.label.length + 1), { leading: true, asWritten: true }) : null;
    if (span) {
      const last = Math.max(span.start.chapter, span.end.chapter);
      for (let c = span.start.chapter; c <= last; c++) chapters.push({ book: book!.itemId, chapter: c, label: `${book!.label} ${c}` });
    }
  }
  const canon = bookId ? BIBLE_BOOKS.findIndex((b) => b.itemId === bookId) : -1;
  // What the language calls the book (decisions 74, 193), else its template's name for it (the book unit's label).
  const lib = libraryUnitRange(unitId);
  const ownBook = lib ? bookNameOf(state, lib.book) || unitLabel(state, unitParent(state, unitId) ?? unitId) : undefined;
  return {
    bookId,
    bookLabel: ownBook ?? (canon >= 0 ? BIBLE_BOOKS[canon]!.label : unitLabel(state, unitParent(state, unitId) ?? '') ?? 'Other'),
    chapters: chapters.map((c) => c.chapter),
    canon: canon >= 0 ? canon : 999,
    testament: canon < 0 ? null : canon < 39 ? 'ot' : 'nt'
  };
}

/**
 * The verses an older unit's label names after its book ("Luke 15:11-32",
 * "Luke 12:9b-20", read by `parseVerseSpan`), with core's book id ("luk").
 * Null for a whole book or a label that names no chapter. A library unit's
 * verses are in its id (`libraryUnitRange`), which callers read first.
 */
export function unitLabelVerses(state: LanguageState, unitId: string): { bookId: string; span: VerseSpan } | null {
  const label = state.units[unitId]?.label ?? '';
  const place = unitPlace(state, unitId);
  if (!place.bookId || !label.startsWith(`${place.bookLabel} `)) return null;
  const span = parseVerseSpan(label.slice(place.bookLabel.length + 1));
  return span ? { bookId: place.bookId, span } : null;
}

/** A unit's reference as people say it: "Luke 15:11-32", "Genesis 3", with the book as the language names it. */
export function unitTitle(state: LanguageState, unitId: string): string {
  const label = unitLabel(state, unitId) ?? unitId;
  return withBookName(state, unitId, label);
}

/**
 * A unit's label: the team's own title for it (`v1.UnitTitleSet`), else its
 * template's (`templateLabel`). Undefined for a unit the language does not have.
 */
export function unitLabel(state: LanguageState, unitId: string): string | undefined {
  return state.unitTitles?.[unitId]?.value || templateLabel(state, unitId);
}

/**
 * What the language's template calls a unit: the name a later version gave it
 * (`v1.UnitRenamed`, a folder or story renamed on the map), else the one it
 * was added with.
 */
export function templateLabel(state: LanguageState, unitId: string): string | undefined {
  return state.unitLabels?.[unitId]?.value || state.units[unitId]?.label;
}

/** The team's own title for a unit said aloud, or null (`v1.UnitTitleRecordingSet`). */
export function unitTitleRecording(state: LanguageState, unitId: string): { blobHash: string; durationMs: number } | null {
  const said = state.unitTitleRecordings?.[unitId]?.value;
  return said?.blobHash ? said : null;
}

/** What says where units sit: a language's state, or a file plan's part of it. */
export interface UnitTree { units: LanguageState['units']; unitPlaces?: LanguageState['unitPlaces'] | undefined }

/** What a unit is in: where a later template version put it (`v1.UnitPlaced`), else where it was added. Null at the top, or for a unit the language does not have. */
export function unitParent(state: UnitTree, unitId: string): string | null {
  const placed = state.unitPlaces?.[unitId]?.value;
  return placed ? placed.parentUnitId : state.units[unitId]?.parentUnitId ?? null;
}

/** A unit's place among the others, compared as text: where a later template version put it, else where it was added. */
export function unitOrder(state: UnitTree, unitId: string): string | undefined {
  return state.unitPlaces?.[unitId]?.value.order ?? state.units[unitId]?.order;
}

/**
 * What a language calls a Bible book (USFM code), or undefined when it uses
 * its template's name: its own name for the book (`v1.BookNameSet`, decision
 * 74), else the name in the library book names it uses
 * (`v1.BookNamesSelected`, decision 193).
 */
export function bookNameOf(state: LanguageState, book: string): string | undefined {
  return state.bookNames?.[book]?.value || state.bookNamesFrom?.value.names[book] || undefined;
}

/**
 * A library Bible unit's label with the language's own name for its book
 * (`bookNameOf`): the template's book name at the start of the label is
 * swapped for it ("Genesis 3" -> "1 Moses 3", "Matthew 1:1-17" -> "मत्ती
 * 1:1-17"). A passage the template named itself ("The lost son") keeps its
 * name.
 */
function withBookName(state: LanguageState, unitId: string, label: string): string {
  const r = libraryUnitRange(unitId);
  const own = r ? bookNameOf(state, r.book) : undefined;
  if (!r || !own) return label;
  const templateName = state.units[`${unitId.slice(0, unitId.indexOf('/'))}/${r.book}`]?.label;
  if (!templateName) return label;
  if (label === templateName) return own;
  return label.startsWith(`${templateName} `) ? own + label.slice(templateName.length) : label;
}
