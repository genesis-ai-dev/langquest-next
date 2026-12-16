// Which of the library's standard numberings (library/versifications) a
// Bible's text fits: the books' chapter counts and the last verse of the
// chapters read, against each system's. The server's Bible imports judge a
// Bible with it (server/aquiferBibles.ts numberingOf), and the survey of
// Bible Brain's Bibles (scripts/bible-survey.ts, scripts/bibleSurvey.ts)
// chooses the chapters to read and names the system that fits. Pure.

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
    const s = systems[system];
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
