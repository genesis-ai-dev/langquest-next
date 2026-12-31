/**
 * What is wrong in a USFM file, each with the place to look at. From
 * Aquilla's structure check, which does Paratext's own "Chapter/Verse
 * Numbers" and "Markers" checks (github.com/genesis-ai-dev/aquilla,
 * src/lib/parsers/usfm-structure-check.ts; MIT, LICENSE-aquilla.txt).
 *
 * Left out of it: headings with and without a level in one file, and an
 * introduction after the first chapter, which change nothing in the app.
 * Added: a verse with no words, Scripture in no verse, and letters lost
 * because the file was not saved as Unicode. A verse in parts ("4a", "4b")
 * is not one number twice.
 */
import { latinDigits } from '@langquest-next/core';
import type { BiblePiece } from './bible';
import { markerSpec } from './markers';
import { isMilestone, isOwnMarker, tokenizeUsfm, verseNumber, type MarkerToken } from './tokenize';

export type BibleProblemCode =
  | 'letters_lost' | 'text_outside_verse'
  | 'chapter_twice' | 'chapter_missing' | 'chapter_order' | 'chapter_number' | 'chapter_empty'
  | 'verse_twice' | 'verse_missing' | 'verse_order' | 'verse_number' | 'verse_before_chapter' | 'verse_empty'
  | 'marker_unknown' | 'marker_not_closed' | 'marker_not_opened';

export interface BibleProblem {
  code: BibleProblemCode;
  /** `error`: the file is broken there. `look`: a translation may be so on purpose (a verse that its source does not have). */
  severity: 'error' | 'look';
  chapter: number;
  verse: number;
  /** The marker or number, as written. */
  detail: string;
}

const LOOK: ReadonlySet<BibleProblemCode> = new Set(['chapter_missing', 'verse_missing', 'verse_empty', 'chapter_empty', 'marker_unknown', 'text_outside_verse']);
/** One slip ("chapter 1", then "chapter 999") is not a thousand findings. */
const MAX_GAP = 25;

export function checkUsfm(usfm: string, pieces: readonly BiblePiece[]): BibleProblem[] {
  const tokens = tokenizeUsfm(usfm);
  const out: BibleProblem[] = [];
  let chapter = 0, verse = 0, highChapter = 0, highVerse = 0;
  const add = (code: BibleProblemCode, detail: string, at: { chapter?: number; verse?: number } = {}) =>
    out.push({ code, severity: LOOK.has(code) ? 'look' : 'error', chapter: at.chapter ?? chapter, verse: at.verse ?? verse, detail });
  const chapters = new Set<number>();
  let verses = new Map<number, Set<string>>();
  /** Markers with an end that are open now, the outside one first. */
  let open: { t: MarkerToken; chapter: number; verse: number }[] = [];
  const close = () => {
    // The outside one alone: what is inside it ends with it.
    if (open[0]) add('marker_not_closed', open[0].t.raw, open[0]);
    open = [];
  };

  tokens.forEach((t, i) => {
    if (t.type === 'text') return;
    const next = tokens[i + 1];
    const after = next?.type === 'text' ? next.text : '';
    const spec = markerSpec(t.raw);
    if (!spec && !isOwnMarker(t) && !isMilestone(t)) add('marker_unknown', t.raw);
    if (spec?.paired && !isMilestone(t)) {
      if (!t.isEnd) open.push({ t, chapter, verse });
      else {
        const at = open.map((o) => o.t.name).lastIndexOf(t.name);
        if (at < 0) add('marker_not_opened', t.raw); else open.length = at;
      }
    }
    if (spec?.block && !t.isEnd && !t.nested) close();
    if (t.isEnd) return;
    if (t.name === 'c') {
      const n = Number(/^\s*(\d{1,3})(?!\d)/.exec(latinDigits(after))?.[1] ?? 0);
      if (!n) { add('chapter_number', after.trim().split(/\s+/)[0] ?? ''); return; }
      if (chapters.has(n)) add('chapter_twice', String(n), { chapter: n, verse: 0 });
      else if (n < highChapter) add('chapter_order', String(n), { chapter: n, verse: 0 });
      else for (let m = highChapter + 1; m < n && m <= highChapter + MAX_GAP; m++) add('chapter_missing', String(m), { chapter: m, verse: 0 });
      chapters.add(n);
      chapter = n; highChapter = Math.max(highChapter, n);
      verses = new Map(); verse = 0; highVerse = 0;
    } else if (t.name === 'v') {
      const n = verseNumber(after);
      if (!n) { add('verse_number', after.trim().split(/\s+/)[0] ?? ''); return; }
      if (!chapter) { add('verse_before_chapter', String(n.start), { chapter: 1, verse: n.start }); chapter = 1; highChapter = 1; chapters.add(1); }
      const had = verses.get(n.start);
      if (had?.has(n.part) || (had && !n.part)) add('verse_twice', String(n.start), { verse: n.start });
      else if (!had && n.start < highVerse) add('verse_order', String(n.start), { verse: n.start });
      else for (let m = highVerse + 1; m < n.start && m <= highVerse + MAX_GAP; m++) add('verse_missing', String(m), { verse: m });
      for (let m = n.start; m <= n.end; m++) verses.set(m, new Set([...(verses.get(m) ?? []), n.part]));
      verse = n.start; highVerse = Math.max(highVerse, n.end);
    }
  });
  close();

  const full = new Set(pieces.flatMap((p) => (p.kind === 'verse' ? [`${p.chapter}:${p.verse}`] : [])));
  // A verse left out with a note that says why is as the translators want it.
  const told = new Set(pieces.flatMap((p) => (p.kind === 'footnote' ? [`${p.chapter}:${p.verse}`] : [])));
  const written = new Set(pieces.flatMap((p) => (p.kind === 'verse' ? [p.chapter] : [])));
  let c = 0;
  const seen = new Set<string>();
  tokens.forEach((t, i) => {
    if (t.type === 'text' || t.isEnd) return;
    const next = tokens[i + 1];
    const after = next?.type === 'text' ? next.text : '';
    if (t.name === 'c') c = Number(/^\s*(\d{1,3})(?!\d)/.exec(latinDigits(after))?.[1] ?? c);
    if (t.name !== 'v') return;
    const n = verseNumber(after);
    if (!n) return;
    // A chapter nobody has written in yet is one thing to look at, not one for each verse.
    const at = written.has(c || 1) ? `${c || 1}:${n.start}` : `${c || 1}`;
    if (full.has(at) || told.has(at) || seen.has(at)) return;
    seen.add(at);
    if (written.has(c || 1)) add('verse_empty', String(n.start), { chapter: c || 1, verse: n.start });
    else add('chapter_empty', String(c || 1), { chapter: c || 1, verse: 0 });
  });
  for (const p of pieces) if (p.kind === 'loose') add('text_outside_verse', p.text.slice(0, 60), p);
  if (usfm.includes('\ufffd')) {
    const p = pieces.find((x) => x.text.includes('\ufffd'));
    add('letters_lost', '', { chapter: p?.chapter ?? 0, verse: p?.verse ?? 0 });
  }
  return out.sort((a, b) => a.chapter - b.chapter || a.verse - b.verse);
}
