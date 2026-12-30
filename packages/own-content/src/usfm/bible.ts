/**
 * One book of a Bible from its USFM file. Every run of words goes to one
 * place: a verse (what the app shows), or beside it (a heading, a footnote,
 * a cross reference), with where it stood, so an admin can see what the app
 * shows of the file and what it does not, and nothing is lost unseen.
 *
 * USFM is written by many programs and by hand, so what a marker is comes
 * from Aquilla's list of them (markers.ts), and what the text says goes
 * before what its markers say: a verse that starts right after a heading,
 * with no paragraph opened, is still a verse.
 */
import { latinDigits, USFM_BOOKS, type SourceBookDoc } from '@langquest-next/core';
import { checkUsfm, type BibleProblem } from './check';
import { markerSpec } from './markers';
import { isMilestone, tokenizeUsfm, verseNumber, type MarkerToken } from './tokenize';

/** What a paragraph's words are: a piece, or a name of the book, a chapter's number, nothing to read. */
type ParaKind = PieceKind | 'name' | 'number' | 'skip';

/** Where words of the file go. `loose`: Scripture that stands in no verse. */
export type PieceKind = 'verse' | 'heading' | 'introduction' | 'footnote' | 'reference' | 'caption' | 'loose';

export interface BiblePiece {
  kind: PieceKind;
  /** 0 before the first chapter. */
  chapter: number;
  /** The verse it is of or stands in, 0 before the first; `end` when the file joins verses ("4-5"). */
  verse: number;
  end?: number;
  /** The first words after a verse's number, not the rest of the verse on a later line. */
  starts?: true;
  /** The marker of its paragraph or note: "q1", "s1", "f". */
  marker: string;
  text: string;
}

export interface BibleBook {
  /** The code after `\id`: "LUK"; also one of a book the app does not have ("TOB", "GLO"). */
  code: string;
  /** What the file calls the book: its header, short and long contents lines, and title. */
  names: { h?: string; toc1?: string; toc2?: string; toc3?: string; mt?: string };
  pieces: BiblePiece[];
  /** The verses, joined and in order; empty for a file with none. */
  chapters: SourceBookDoc['chapters'];
  problems: BibleProblem[];
}

export const APP_BOOKS: ReadonlySet<string> = new Set(USFM_BOOKS);
/** Is a text a book of a Bible? Paratext lets a project choose any ending for its files' names. */
export const looksLikeUsfm = (start: string): boolean => /^\uFEFF?\s*\\id\s+[A-Za-z0-9]{3}\b/.test(start);

/** Paragraphs with a letter or a note about the psalm in them, not Scripture. */
const NOT_TEXT = new Set(['qa', 'lit', 'pb']);
/** Inside a line and not read as text: another numbering's numbers, how a word is said, what a program sorts by. */
const NUMBERS = new Set(['va', 'vp', 'ca', 'pro', 'cat']);

/** What a note's marker opens: a footnote or an endnote, a cross reference; null for any other. */
const noteKind = (name: string): 'footnote' | 'reference' | null => (/^(f|fe|ef)$/.test(name) ? 'footnote' : /^(x|ex)$/.test(name) ? 'reference' : null);

const clean = (s: string) => s.replace(/[^\S\u00a0]+/g, ' ');

/** Is a verse's number the last of its chapter's words, with none of its own? */
function emptyLast(tokens: ReturnType<typeof tokenizeUsfm>, at: number): boolean {
  for (let i = at + 1; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.type === 'marker') { if (t.name === 'c') return true; continue; }
    if (i === at + 1 ? verseNumber(t.text)?.rest.trim() !== '' : t.text.trim()) return false;
  }
  return true;
}

/** Paragraphs marked as a psalm's title (`\d`) after its verses began: "For the choir director" at the end is Scripture, a letter of the alphabet between verses is a heading. */
function endingTitles(tokens: ReturnType<typeof tokenizeUsfm>): ReadonlySet<number> {
  const out = new Set<number>();
  let open: number[] = [];
  tokens.forEach((t, i) => {
    if (t.type !== 'marker' || t.isEnd) return;
    if (t.name === 'c') { for (const x of open) out.add(x); open = []; }
    // A number with no words, last in its chapter ("\v 20" at the end of Habakkuk 3), is no verse the title could stand before.
    else if (t.name === 'v' && emptyLast(tokens, i)) return;
    // The title's own verse number makes it Scripture, as in a Bible with the Hebrew numbering.
    else if (t.name === 'v') { const last = open.at(-1); if (last !== undefined && tokens.slice(last + 1, i).every((x) => x.type === 'text' && !x.text.trim())) out.add(last); open = []; }
    else if (t.name === 'd') open.push(i);
  });
  for (const x of open) out.add(x);
  return out;
}

/** A book and what is wrong or missing in its file. */
export function readUsfm(usfm: string): BibleBook {
  const book = readBook(usfm);
  return { ...book, problems: book.chapters.length ? checkUsfm(usfm, book.pieces) : [] };
}

/** A book as LangQuest's own imports read it, with no look for problems: a step of an import has little time. */
export function readBook(usfm: string): Omit<BibleBook, 'problems'> {
  const tokens = tokenizeUsfm(usfm.replace(/^\uFEFF/, ''));
  const names: BibleBook['names'] = {};
  const pieces: BiblePiece[] = [];
  const titles = endingTitles(tokens);
  let code = '', chapter = 0;
  let verse: { start: number; end: number } | null = null;
  /** The paragraph the words are in, and what its words are. */
  let para = '', paraKind: ParaKind = 'skip';
  let chars: string[] = [];
  let note: { name: string; kind: PieceKind; first: boolean } | null = null;
  let sidebar = false;
  let last: BiblePiece | null = null;
  // A space between two paragraphs, two cells or two parts of a verse, put before the next words.
  let gap = false;
  let starts = false;

  const add = (kind: PieceKind, marker: string, text: string, fresh = false) => {
    if (!text) return;
    const at = { chapter, verse: verse?.start ?? 0 };
    if (!fresh && last && last.kind === kind && last.marker === marker && last.chapter === at.chapter && last.verse === at.verse) { last.text += text; return; }
    if (!text.trim() && kind !== 'verse') return;
    last = { kind, ...at, ...(verse && verse.end > verse.start ? { end: verse.end } : {}), ...(starts && kind === 'verse' && text.trim() ? { starts: true as const } : {}), marker, text };
    if (last.starts) starts = false;
    pieces.push(last);
  };
  /** The names already read: a second title line is not more of the first. */
  const named = new Set<string>();
  const block = (t: MarkerToken, i: number) => {
    for (const k of Object.keys(names)) named.add(k);
    chars = []; note = null; gap = true; last = null;
    para = t.raw.slice(1);
    const spec = markerSpec(t.raw)!;
    if (t.name === 'esb') { sidebar = true; paraKind = 'introduction'; return; }
    if (t.name === 'esbe') { sidebar = false; paraKind = 'loose'; return; }
    if (sidebar) { paraKind = 'introduction'; return; }
    switch (spec.category) {
      case 'identification': paraKind = /^(h|toc)$/.test(t.name) ? 'name' : 'skip'; break;
      case 'introduction': case 'peripheral': paraKind = 'introduction'; break;
      case 'title': paraKind = 'heading'; break;
      case 'heading': paraKind = t.name === 'd' && titles.has(i) ? 'verse' : 'heading'; break;
      case 'chapter': paraKind = t.name === 'c' ? 'number' : 'heading'; break;
      default: paraKind = NOT_TEXT.has(t.name) ? 'heading' : 'verse';
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.type === 'marker') {
      if (isMilestone(t)) {
        // What it says runs to its bare "\*", which stands in the words after it.
        const next = tokens[i + 1];
        if (next?.type === 'text' && next.text.includes('\\*')) { tokens[i + 1] = { ...next, text: next.text.slice(next.text.indexOf('\\*') + 2) }; }
        continue;
      }
      const spec = markerSpec(t.raw);
      if (t.isEnd) {
        // A note opened as an endnote is often closed as a footnote ("\fe ... \f*"): the words after it are the verse's.
        if (note && noteKind(t.name) === (note as { kind: PieceKind }).kind) { note = null; continue; }
        const at = chars.lastIndexOf(t.name);
        if (at >= 0) chars = chars.slice(0, at);
        continue;
      }
      if (spec?.block && !t.nested) {
        if (t.name !== 'v') { block(t, i); continue; }
        // A verse starts wherever its number stands: after a heading, a chapter's number, a note nobody closed.
        note = null; chars = []; gap = true; last = null;
        if (paraKind !== 'verse') { para = 'p'; paraKind = sidebar ? 'introduction' : 'verse'; }
        const next = tokens[i + 1];
        const n = next?.type === 'text' ? verseNumber(next.text) : null;
        // A number nobody can read: its words stay with the verse before it, and the check says so.
        if (n && next?.type === 'text') { starts = true; verse = { start: n.start, end: n.end }; tokens[i + 1] = { ...next, text: n.rest }; if (!chapter) chapter = 1; }
        continue;
      }
      const opens = t.nested ? null : noteKind(t.name);
      if (!note && opens) { note = { name: t.name, kind: opens, first: true }; continue; }
      if (note) continue;
      if (spec?.category === 'table') { chars = []; gap = true; para = t.raw.slice(1); continue; }
      // Without a plus, a new one ends the one before it.
      chars = t.nested ? [...chars, t.name] : [t.name];
      if (t.name === 'fig' || t.name === 'rq') last = null;
      continue;
    }
    // A tilde is USFM's no-break space.
    let text = t.text.replace(/\\\*?/g, '').replace(/~/g, '\u00a0');
    // The space that ends a marker is the marker's, not the text's: "“\wj Come" is “Come.
    const before = tokens[i - 1];
    if (before?.type === 'marker' && !before.isEnd && !isMilestone(before)) text = text.replace(/^\s/, '');
    if (note) {
      const open = note as { name: string; kind: PieceKind; first: boolean };
      // The sign that calls the note ("+", "-", "a") is not its words.
      if (open.first) text = text.replace(/^\s*\S(?=\s|$)/, '');
      add(open.kind, open.name, clean(text), open.first);
      open.first = false;
      continue;
    }
    // A word's attributes stand after a bar: \w grace|strong="G5485"\w*.
    if (chars.length && text.includes('|')) text = text.slice(0, text.indexOf('|'));
    if (chars.some((c) => NUMBERS.has(c))) continue;
    if (chars.includes('fig')) { add('caption', 'fig', clean(text)); continue; }
    let here = paraKind as ParaKind;
    if (here === 'skip') { if (para === 'id') { code = /^\s*([A-Za-z0-9]{3})\b/.exec(text)?.[1]?.toUpperCase() ?? code; para = ''; } continue; }
    if (here === 'number') {
      const n = /^\s*(\d{1,3})/.exec(latinDigits(text));
      if (n) { chapter = Number(n[1]); verse = null; }
      // Words on the line of the number belong to no paragraph.
      paraKind = here = 'loose';
      text = n ? text.replace(/^\s*\S+/, '') : text;
      if (!text.trim()) continue;
    }
    text = clean(text.replace(/\/\//g, ' '));
    if (here === 'name' || /^mt1?$/.test(para)) {
      const k = (para === 'toc' ? 'toc1' : para.startsWith('mt') ? 'mt' : para.replace(/^h\d$/, 'h')) as keyof BibleBook['names'];
      if (['h', 'toc1', 'toc2', 'toc3', 'mt'].includes(k) && !named.has(k)) names[k] = `${names[k] ?? ''}${text}`;
      if (here === 'name') continue;
    }
    if (here === 'verse' && chars.includes('rq')) { add('reference', 'rq', text); last = null; continue; }
    const kind = here === 'verse' && !verse ? 'loose' : here;
    add(kind, para, gap && kind === 'verse' ? ` ${text}` : text);
    gap = false;
  }
  for (const k of Object.keys(names) as (keyof typeof names)[]) { names[k] = names[k]!.trim(); if (!names[k]) delete names[k]; }
  const chapters = chaptersOf(pieces);
  const kept = pieces.flatMap((p) => (p.text.trim() ? [{ ...p, text: clean(p.text).trim() }] : []));
  return { code, names, pieces: kept, chapters };
}

/** The verses the pieces make: a verse in parts ("4a", "4b", or one number twice) is one, joined verses one row. */
function chaptersOf(pieces: readonly BiblePiece[]): SourceBookDoc['chapters'] {
  const chapters = new Map<number, Map<number, { end: number; words: string[] }>>();
  for (const p of pieces) {
    if (p.kind !== 'verse') continue;
    const rows = chapters.get(p.chapter) ?? new Map<number, { end: number; words: string[] }>();
    chapters.set(p.chapter, rows);
    const row = rows.get(p.verse) ?? { end: p.verse, words: [] };
    rows.set(p.verse, row);
    row.end = Math.max(row.end, p.end ?? p.verse);
    row.words.push(p.text);
  }
  return [...chapters].sort(([a], [b]) => a - b).map(([chapter, rows]) => ({
    chapter,
    verses: [...rows].sort(([a], [b]) => a - b)
      .map(([start, r]) => [start, r.end, clean(r.words.join('')).trim()] as [number, number, string])
      .filter(([, , words]) => words.length > 0)
  })).filter((c) => c.verses.length > 0);
}
