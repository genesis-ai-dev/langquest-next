// Which of the library's standard numberings (library/versifications) a
// Bible's text fits: the books' chapter counts and the last verse of the
// chapters read, against each system's. The server's Bible imports judge a
// Bible with it (numberingOf), an organization's own Bible is judged by it
// too (bibleNumbering), and the survey of Bible Brain's Bibles
// (scripts/bible-survey.ts, scripts/bibleSurvey.ts) chooses the chapters to
// read and names the system that fits. Pure.
import type { SourceBookDoc } from '@langquest-next/core';

/** The standard systems (library/versifications), in the order a tie is settled: the commonest first. */
export const SYSTEMS = ['eng', 'org', 'vul', 'rsc', 'rso', 'lxx'] as const;
export type System = (typeof SYSTEMS)[number];

/** A system's last verse in each chapter of each book (`library/versifications/<code>.json` maxVerses). */
export type LastVerses = Record<string, number[]>;

/** The last verse of a chapter in a system; 0 when the system has no such chapter or book. */
export function expected(system: LastVerses, book: string, chapter: number): number {
  return system[book]?.[chapter - 1] ?? 0;
}

/** A versification file's maxVerses as numbers. */
export function lastVersesOf(maxVerses: Record<string, (string | number)[]>): LastVerses {
  return Object.fromEntries(Object.entries(maxVerses).map(([book, list]) => [book, list.map((v) => Number(v))]));
}

/** What the survey saw in one Bible's text. */
export interface Observed {
  /** Each book's chapters, as Bible Brain lists them. */
  books: { book: string; chapters: number }[];
  /** The last verse of each chapter read; 0 when Bible Brain had no text for it. */
  lastVerse: Record<string, number>;
  /** The text holds only part of its testaments (a size like NTP): a missing chapter or a short book says nothing. */
  partial: boolean;
}

/** Where a Bible and a system part. */
export interface Difference {
  at: string;
  saw: number;
  expected: number;
}

/** How well one system fits what was seen. */
export interface Fit {
  system: System;
  differences: Difference[];
}

/**
 * Every system's fit, best first: the books' chapter counts (Malachi 3 or
 * 4, Joel 3 or 4) and the last verse of every chapter read. Books a system
 * does not have are left out, so a Bible with the deuterocanon still fits
 * the English numbering of the books they share.
 */
export function fits(systems: Record<System, LastVerses>, seen: Observed): Fit[] {
  return SYSTEMS.map((system) => {
    const s = systems[system] ?? {};
    const differences: Difference[] = [];
    for (const { book, chapters } of seen.books) {
      const theirs = s[book]?.length;
      if (!theirs || chapters === theirs) continue;
      if (seen.partial && chapters < theirs) continue;
      differences.push({ at: book, saw: chapters, expected: theirs });
    }
    for (const [at, saw] of Object.entries(seen.lastVerse)) {
      const [book, n] = at.split(' ') as [string, string];
      if (!s[book]) continue;
      if (saw === 0 && seen.partial) continue;
      const want = expected(s, book, Number(n));
      if (saw !== want) differences.push({ at, saw, expected: want });
    }
    return { system, differences };
  }).sort((a, b) => a.differences.length - b.differences.length || SYSTEMS.indexOf(a.system) - SYSTEMS.indexOf(b.system));
}

/** The library's numberings, in the survey's order of preference (English first). */
export const NUMBERINGS: readonly Numbering[] = SYSTEMS;
export type Numbering = System;

/** A versification document's last verses, as the survey reads them. */
export const lastVersesOfDoc = (doc: { maxVerses: Record<string, (string | number)[]> }): LastVerses => lastVersesOf(doc.maxVerses);

const lastOf = (c: SourceBookDoc['chapters'][number]) => (c.verses ?? []).reduce((m, [s, e]) => Math.max(m, s, e), 0);
const countOf = (c: SourceBookDoc['chapters'][number]) => (c.verses ?? []).reduce((n, [s, e]) => n + e - s + 1, 0);

/**
 * Whether a Bible holds only parts of its books: a book with fewer chapters
 * than English gives it, or a chapter missing more than a fifth of its
 * verses (Aquifer's reference and gateway texts are passages, not books).
 */
export function isPartial(books: readonly SourceBookDoc[], english: LastVerses): boolean {
  return books.some((b) => b.chapters.length < (english[b.book]?.length ?? 0) || b.chapters.some((c) => countOf(c) < 0.8 * lastOf(c)));
}

/** Where a Bible parts from English numbering as the KJV, ESV, NASB and NKJV do too (decision 198, `scripts/bible-survey.ts`). */
const englishSplit = (d: Difference) => (d.at === '2CO 13' && d.saw === 13) || (d.at === 'REV 12' && d.saw === 17);

/** How far a chapter's last verse may lie from a numbering's, for the Bible still to have that numbering. */
export const NEAR_VERSES = 3;

/**
 * The library numbering a Bible's text fits. A whole Bible is judged as
 * decision 198's survey judges one, but on all of its chapters: every
 * chapter's last verse and every book's chapter count, and one that parts
 * from English only where 2 Corinthians 13 or Revelation 12 ends is
 * English, as that decision says. Reading every chapter finds what reading
 * forty does not: a verse joined to the next chapter's first, or one more
 * at a chapter's end. So a Bible that parts from the numbering it fits best
 * only at the end of a chapter, by `NEAR_VERSES` or fewer, in two chapters
 * or one in a hundred of its chapters (whichever is more), has that
 * numbering too (decision 2026-12-03-open-bibles-come-from-aquifer). A Bible
 * of passages fits a numbering when none of its verses lies past the end of
 * its chapter there, English first. Null when it fits none.
 */
export function numberingOf(books: readonly SourceBookDoc[], systems: Record<Numbering, LastVerses>): Numbering | null {
  if (isPartial(books, systems.eng ?? {})) {
    return NUMBERINGS.find((n) => books.every((b) => {
      const chapters = systems[n]?.[b.book];
      return !!chapters && b.chapters.every((c) => c.chapter <= chapters.length && lastOf(c) <= (chapters[c.chapter - 1] ?? 0));
    })) ?? null;
  }
  const lastVerse: Record<string, number> = {};
  for (const b of books) for (const c of b.chapters) lastVerse[`${b.book} ${c.chapter}`] = lastOf(c);
  // A numbering the library does not have (no books) fits nothing, rather than everything.
  const all = fits(systems, { books: books.map((b) => ({ book: b.book, chapters: Math.max(...b.chapters.map((c) => c.chapter)) })), lastVerse, partial: false })
    .filter((f) => Object.keys(systems[f.system] ?? {}).length > 0)
    .map((f) => ({ system: f.system, differences: f.system === 'eng' ? f.differences.filter((d) => !englishSplit(d)) : f.differences }))
    .sort((a, b) => a.differences.length - b.differences.length || NUMBERINGS.indexOf(a.system) - NUMBERINGS.indexOf(b.system));
  const best = all[0];
  if (!best) return null;
  const chapters = Object.keys(lastVerse).length;
  const near = best.differences.length <= Math.max(2, Math.floor(chapters / 100))
    // A book with another count of chapters is another numbering, however few verses part.
    && best.differences.every((d) => d.at.includes(' ') && Math.abs(d.saw - d.expected) <= NEAR_VERSES);
  return near ? best.system : null;
}

/**
 * A Bible's numbering when the library's own test (`numberingOf`) finds
 * none: the library numbering whose chapters its verses never run past by
 * more than NEAR_VERSES, in no more chapters than one in a hundred (at least
 * two), and that has every chapter of each of its books. A chapter that
 * stops early is not a difference: many translations leave out a verse
 * (John 7:53) or give a few verses only a note, as eBible's New Testaments
 * often do. Fewest chapters run past first, then the library's order. Null
 * when none fits so; the Bible is left out.
 */
export function numberingByOverruns(books: readonly SourceBookDoc[], systems: Record<Numbering, LastVerses>): Numbering | null {
  const chapters = books.reduce((n, b) => n + b.chapters.length, 0);
  const allowed = Math.max(2, Math.floor(chapters / 100));
  let best: { n: Numbering; over: number } | null = null;
  for (const n of NUMBERINGS) {
    const system = systems[n];
    if (!system || !Object.keys(system).length) continue;
    let over = 0, fits = true;
    for (const b of books) {
      const last = system[b.book];
      if (!last) { fits = false; break; }
      for (const c of b.chapters) {
        const end = last[c.chapter - 1];
        const seen = Math.max(0, ...(c.verses ?? []).map((v) => v[1]));
        if (end === undefined || seen - end > NEAR_VERSES) { fits = false; break; }
        if (seen > end) over++;
      }
      if (!fits) break;
    }
    if (fits && over <= allowed && (!best || over < best.over)) best = { n, over };
  }
  return best?.n ?? null;
}

/**
 * How an organization's own Bible is numbered: as its Paratext project says
 * (`wants`) when its verses fit that, else as the text shows. Null when they
 * fit none: a person has to say.
 */
export function bibleNumbering(books: readonly SourceBookDoc[], systems: Record<Numbering, LastVerses>, wants?: Numbering): Numbering | null {
  // The numberings are the same Bibles' in the books all of them have: a wider canon does not count against one.
  const shared = books.filter((b) => NUMBERINGS.every((n) => !systems[n] || systems[n][b.book]));
  books = shared.length ? shared : books;
  if (!books.length) return null;
  const only = wants && systems[wants] ? ({ [wants]: systems[wants] } as Record<Numbering, LastVerses>) : null;
  return (only ? numberingByOverruns(books, only) : null) ?? numberingOf(books, systems) ?? numberingByOverruns(books, systems);
}
