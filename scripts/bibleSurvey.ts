// Which numbering each of Bible Brain's Bibles uses (scripts/bible-survey.ts,
// docs/breaking-up-the-bible.md "Bibles from Bible Brain"). Pure, so the
// choice of chapters to read and the verdict are tested: the survey reads a
// Bible's books and chapters, then the last verse of the chapters where the
// standard systems disagree, and names the system that fits every one
// (server/bibleNumberings.ts fits, which the server's Bible imports share).

import { expected, SYSTEMS, type Difference, type Fit, type LastVerses, type System } from '../server/bibleNumberings';

/** One chapter, as `BOOK n` ("PSA 3"). */
export const chapterKey = (book: string, chapter: number) => `${book} ${chapter}`;

const PAIRS = SYSTEMS.flatMap((a, i) => SYSTEMS.slice(i + 1).map((b) => [a, b] as const));

/**
 * The chapters to read in a Bible with these books. First the fewest the
 * greedy choice finds so that every two systems differ in at least `perPair`
 * of them, where the books allow (a New Testament cannot tell the Hebrew
 * numbering from the English). Then `spread` more, evenly over every other
 * chapter where any two systems differ, in book order: where numberings
 * part is where a Bible's own numbering would part from them too.
 */
export function chaptersToRead(
  systems: Record<System, LastVerses>,
  books: { book: string; chapters: number }[],
  opts: { perPair?: number; spread?: number } = {}
): { book: string; chapter: number }[] {
  const { perPair = 4, spread = 30 } = opts;
  const candidates: { book: string; chapter: number; splits: Set<number> }[] = [];
  for (const { book, chapters } of books) {
    // A chapter past the Bible's own last one says nothing about its numbering.
    for (let chapter = 1; chapter <= chapters; chapter++) {
      const splits = new Set<number>();
      PAIRS.forEach(([a, b], i) => {
        // A system without the book says nothing about it (fits() leaves it out too).
        if (!systems[a][book] || !systems[b][book]) return;
        if (expected(systems[a], book, chapter) !== expected(systems[b], book, chapter)) splits.add(i);
      });
      if (splits.size) candidates.push({ book, chapter, splits });
    }
  }
  const need = PAIRS.map((_, i) => Math.min(perPair, candidates.filter((c) => c.splits.has(i)).length));
  const chosen: { book: string; chapter: number }[] = [];
  const left = [...candidates];
  for (;;) {
    let best = -1;
    let bestGain = 0;
    left.forEach((c, i) => {
      let gain = 0;
      for (const p of c.splits) if (need[p]! > 0) gain++;
      if (gain > bestGain) [best, bestGain] = [i, gain];
    });
    if (best < 0) break;
    const [c] = left.splice(best, 1);
    for (const p of c!.splits) if (need[p]! > 0) need[p]!--;
    chosen.push({ book: c!.book, chapter: c!.chapter });
  }
  const step = left.length / Math.min(spread, left.length);
  for (let i = 0; i < Math.min(spread, left.length); i++) {
    const c = left[Math.floor(i * step)]!;
    chosen.push({ book: c.book, chapter: c.chapter });
  }
  return chosen;
}

/** The survey's word on one Bible. */
export interface Verdict {
  /** The system every chapter read agrees with, or custom when none does. */
  numbering: System | 'custom';
  /** For custom: the system that fits best, and where the Bible parts from it. */
  nearest?: System;
  differences?: Difference[];
  /** Other systems that fit as well (a New Testament alone cannot tell English from Hebrew numbering). */
  alsoFits?: System[];
}

export function verdict(all: Fit[]): Verdict {
  const best = all[0]!;
  if (best.differences.length > 0) return { numbering: 'custom', nearest: best.system, differences: best.differences };
  const alsoFits = all.slice(1).filter((f) => f.differences.length === 0).map((f) => f.system);
  return { numbering: best.system, ...(alsoFits.length ? { alsoFits } : {}) };
}

/** `[verseStart, verseEnd]` rows to the chapter's last verse; 0 for none. */
export function lastVerseOf(rows: [number, number, ...unknown[]][]): number {
  return rows.reduce((m, [start, end]) => Math.max(m, start, end), 0);
}
