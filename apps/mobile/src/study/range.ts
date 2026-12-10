// Which verses a unit covers, read from its label ("Luke 15:11-32",
// "Genesis 1:1-2:3", "Luke 15") by core's `unitLabelVerses`. Study guides
// and passage text are matched to units by book and verse overlap (STUDY-1,
// STUDY-5), so a chapter unit, a FIA pericope and a hand-added passage all
// find the same material. Pure: no I/O.
import { parseVerseSpan, unitLabelVerses, type LanguageState } from '@langquest-next/core';

export interface VerseRange {
  /** Core's book id ("gen", "luk", "joh"). */
  book: string;
  start: { chapter: number; verse: number };
  /** `verse: null` runs to the end of the chapter. */
  end: { chapter: number; verse: number | null };
}

/** "15:11-32", "1:1-2:3", "15", "14-16" (chapters), "15:11" after the book's name, as core reads them; null when it is not a reference. */
export function parseRange(book: string, ref: string): VerseRange | null {
  const span = parseVerseSpan(ref);
  return span ? { book, ...span } : null;
}

const cache = new Map<string, VerseRange | null>();

/** The verses a unit covers; null for a whole book or a label that names no chapter. */
export function unitRange(state: LanguageState, unitId: string): VerseRange | null {
  const label = state.units[unitId]?.label ?? '';
  const key = `${unitId}\u0000${label}`;
  if (cache.has(key)) return cache.get(key)!;
  const read = unitLabelVerses(state, unitId);
  const out = read ? { book: read.bookId, ...read.span } : null;
  cache.set(key, out);
  return out;
}

const pos = (chapter: number, verse: number | null) => chapter * 1000 + (verse ?? 999);

/** How many verse positions two ranges share (0 when none, or different books). Open chapter ends count as 999. */
export function overlap(a: VerseRange, b: VerseRange): number {
  if (a.book !== b.book) return 0;
  const lo = Math.max(pos(a.start.chapter, a.start.verse), pos(b.start.chapter, b.start.verse));
  const hi = Math.min(pos(a.end.chapter, a.end.verse), pos(b.end.chapter, b.end.verse));
  return hi >= lo ? hi - lo + 1 : 0;
}

/**
 * Every verse in a range, chapter by chapter. `versesIn(chapter)` says how
 * long a chapter is; null when a chapter the range runs to the end of is not known.
 */
export function versesOf(r: VerseRange, versesIn: (chapter: number) => number | undefined): { chapter: number; verse: number }[] | null {
  const out: { chapter: number; verse: number }[] = [];
  for (let c = r.start.chapter; c <= r.end.chapter; c++) {
    const first = c === r.start.chapter ? r.start.verse : 1;
    const endVerse = c === r.end.chapter ? r.end.verse : null;
    const last = endVerse ?? versesIn(c);
    if (last === undefined) return null;
    for (let v = first; v <= last; v++) out.push({ chapter: c, verse: v });
  }
  return out;
}
