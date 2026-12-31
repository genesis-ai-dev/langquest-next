/**
 * A USFM file as its markers and the words between them, with nothing
 * dropped: the pieces put together again are the file. From Aquilla
 * (github.com/genesis-ai-dev/aquilla, src/lib/parsers/usfm-tokenize.ts; MIT,
 * LICENSE-aquilla.txt).
 */
import { latinDigits } from '@langquest-next/core';
import { markerName } from './markers';

export interface MarkerToken {
  type: 'marker';
  /** As written: `\v`, `\f*`, `\+xt`. */
  raw: string;
  /** Its plain name: "v", "f", "xt". */
  name: string;
  start: number;
  isEnd: boolean;
  /** Written with a plus: inside another (`\+nd`). */
  nested: boolean;
}
export interface TextToken { type: 'text'; text: string; start: number }
export type UsfmToken = MarkerToken | TextToken;

/** Letters, with dashes for a milestone or an added marker (`\zaln-s`), and a level. */
const MARKER = /\\\+?[a-zA-Z]+(?:-[a-zA-Z]+)*\d*\*?/g;

export function tokenizeUsfm(usfm: string): UsfmToken[] {
  const out: UsfmToken[] = [];
  let last = 0;
  for (const m of usfm.matchAll(MARKER)) {
    if (m.index > last) out.push({ type: 'text', text: usfm.slice(last, m.index), start: last });
    out.push({ type: 'marker', raw: m[0], name: markerName(m[0]), start: m.index, isEnd: m[0].endsWith('*'), nested: m[0].startsWith('\\+') });
    last = m.index + m[0].length;
  }
  if (last < usfm.length) out.push({ type: 'text', text: usfm.slice(last), start: last });
  return out;
}

/** A place in a file more than a word: `\zaln-s …\*`, `\qt-e\*`, `\ts\*`. What it says is for programs, up to its bare `\*`. */
export const isMilestone = (t: MarkerToken): boolean => /-[se]$/.test(t.name) || t.name === 'ts';
/** Paratext projects may add markers of their own that start with a z. */
export const isOwnMarker = (t: MarkerToken): boolean => t.name.startsWith('z');

/** "1-3" is [1, 3], "4a" [4, 4], "5,7" [5, 7]; with what is left of the words after it. Any script's digits. */
export function verseNumber(words: string): { start: number; end: number; part: string; rest: string } | null {
  // A right-to-left file may have direction marks around the dash.
  const m = /^[\s\u200e\u200f\u202a-\u202e]*(\d{1,3})(?!\d)([a-z](?![\p{L}\p{M}]))?(?:[\u200e\u200f]*[-–—,][\u200e\u200f]*(\d{1,3})(?:[a-z](?![\p{L}\p{M}]))?)*[\u200e\u200f.]*/u.exec(latinDigits(words));
  if (!m || Number(m[1]) < 1) return null;
  const start = Number(m[1]);
  // latinDigits keeps the length of a text whose digits take one unit; the ones that take two are counted in the text itself.
  const taken = latinDigits(words).length === words.length ? m[0].length : [...words].slice(0, [...m[0]].length).join('').length;
  return { start, part: m[2] ?? '', end: Math.max(start, Number(m[3] ?? m[1])), rest: words.slice(taken).replace(/^\s/, '') };
}
