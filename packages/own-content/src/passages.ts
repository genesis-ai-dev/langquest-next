/**
 * Finding which passage a file, a heading or a cell is about: "Luke 10:25-37",
 * "LUK_10_25-37.docx", "Lucas 10.25–37", in the book names of the content's
 * own language as well as in English and by USFM code.
 */
import { BIBLE_BOOKS, formatRef, latinDigits, parseRef, parseVerseSpan, USFM_BOOKS, usfmOf, type VerseRange } from '@langquest-next/core';

/** Other ways English books are written, beside their names and codes. */
const SHORT: Record<string, string> = {
  GEN: 'gn', EXO: 'ex exod', LEV: 'lv', NUM: 'nm numb', DEU: 'dt deut', JOS: 'josh', JDG: 'judg jdgs', '1SA': '1sam 1sm', '2SA': '2sam 2sm', '1KI': '1kgs 1kin', '2KI': '2kgs 2kin',
  '1CH': '1chr 1chron', '2CH': '2chr 2chron', EST: 'esth', PSA: 'ps pss psalm psalms', PRO: 'prov prv', ECC: 'eccl eccles qoh', SNG: 'song sos songofsolomon songofsongs canticles',
  LAM: 'lm', EZK: 'ezek eze', DAN: 'dn', HOS: 'hs', JOL: 'joel jl', OBA: 'obad ob', JON: 'jnh', NAM: 'nah', ZEP: 'zeph', HAG: 'hg', ZEC: 'zech', MAL: 'ml',
  MAT: 'matt mt', MRK: 'mark mk', LUK: 'lk', JHN: 'john jn joh', ROM: 'rm', '1CO': '1cor', '2CO': '2cor', GAL: 'gl', PHP: 'phil', COL: 'cl', '1TH': '1thess 1thes', '2TH': '2thess 2thes',
  '1TI': '1tim 1tm', '2TI': '2tim 2tm', PHM: 'phlm philem', JAS: 'jam jm', '1PE': '1pet 1pt', '2PE': '2pet 2pt', '1JN': '1john 1jhn', '2JN': '2john 2jhn', '3JN': '3john 3jhn', JUD: 'jude', REV: 'rv apocalypse revelations'
};

const VERSES = new Map(BIBLE_BOOKS.map((b) => [usfmOf(b.itemId), b.verses as readonly number[]]));
/** The verses of a chapter as an English Bible numbers them. */
export const versesIn = (book: string, chapter: number): number | undefined => VERSES.get(book)?.[chapter - 1];

/** A name with nothing but its letters and digits: "1 Coríntios" is "1corintios". */
export const bare = (s: string) => latinDigits(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

export interface BookNames {
  /** The passage a text names, and where in the text it ends: the first with verses, else the first whole chapter (`whole`). */
  find(text: string): { ref: string; index: number; whole: boolean; end: number } | null;
  /** The book a text names without a place in it ("en_tn_42-LUK.tsv"). */
  book(text: string): string | null;
  name(book: string): string;
}

/**
 * A finder over English names and codes and the ones given (a `names@1`
 * document's books in the content's language), which win where they differ.
 */
export function bookNames(own: readonly { book: string; name: string }[] = []): BookNames {
  const codes = new Map<string, string>();
  const names = new Map<string, string>();
  const put = (alias: string, book: string) => { const b = bare(alias); if (b && !codes.has(b)) codes.set(b, book); };
  for (const b of own) { put(b.name, b.book); names.set(b.book, b.name); }
  for (const b of BIBLE_BOOKS) { const u = usfmOf(b.itemId); put(b.label, u); if (!names.has(u)) names.set(u, b.label); }
  for (const u of USFM_BOOKS) put(u, u);
  for (const [u, list] of Object.entries(SHORT)) for (const a of list.split(' ')) put(a, u);
  const longest = Math.max(...[...codes.keys()].map((k) => k.length));

  /** The book whose name ends right before `at`, the longest that fits. */
  const before = (text: string, at: number): { book: string; from: number } | null => {
    let end = at;
    while (end > 0 && /[\s._\-–:,]/.test(text[end - 1]!)) end--;
    let best: { book: string; from: number } | null = null;
    for (let from = end - 1; from >= Math.max(0, end - longest - 6); from--) {
      // A name starts where a word does.
      const prev = text[from - 1];
      if (prev !== undefined && /[\p{L}\p{M}]/u.test(prev) && /[\p{L}\p{M}]/u.test(text[from]!)) continue;
      if (prev !== undefined && /\d/.test(prev) && /\d/.test(text[from]!)) continue;
      const book = codes.get(bare(text.slice(from, end)));
      if (book) best = { book, from };
    }
    return best;
  };

  const make = (book: string, span: string): { ref: string; whole: boolean } | null => {
    const s = parseVerseSpan(span);
    if (!s) return null;
    const verses = VERSES.get(book);
    if (verses && (s.start.chapter > verses.length || s.end.chapter > verses.length)) return null;
    const last = s.end.verse ?? versesIn(book, s.end.chapter) ?? 999;
    const max = versesIn(book, s.start.chapter);
    // Two past the end lets another numbering through; "Luke 10:250" is not a place.
    if (max !== undefined && s.start.verse > max + 2) return null;
    const r: VerseRange = { book, start: s.start, end: { chapter: s.end.chapter, verse: last } };
    return { ref: formatRef(r), whole: s.end.verse === null };
  };

  const SPAN = /(\d{1,3})(?:\s*[:.,]\s*|[_ ]+v?|\s*v\.?\s*)(\d{1,3})[a-z]?(?:\s*(?:[-–—]|_)\s*(?:(\d{1,3})\s*[:._,]\s*)?(\d{1,3})[a-z]?)?|(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/g;

  return {
    name: (book) => names.get(book) ?? book,
    book(raw) {
      const words = latinDigits(raw).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
      for (let n = 3; n >= 1; n--) {
        for (let i = 0; i + n <= words.length; i++) {
          // One short word alone must be written as a code is: "LUK", never "act" or "job" in a sentence.
          const alias = words.slice(i, i + n).join('');
          const book = codes.get(bare(alias));
          if (book && (alias.length > 3 || alias === alias.toUpperCase())) return book;
        }
      }
      return null;
    },
    find(raw) {
      const text = latinDigits(raw);
      let chapterOnly: { ref: string; index: number; whole: boolean; end: number } | null = null;
      for (const m of text.matchAll(SPAN)) {
        const at = m.index;
        const b = before(text, at);
        if (!b) continue;
        const n = (x: string | undefined) => (x === undefined ? undefined : String(Number(x)));
        const span = m[1] !== undefined
          ? `${n(m[1])}:${n(m[2])}${m[4] !== undefined ? `-${m[3] !== undefined ? `${n(m[3])}:` : ''}${n(m[4])}` : ''}`
          : `${n(m[5])}${m[6] !== undefined ? `-${n(m[6])}` : ''}`;
        const r = make(b.book, span);
        if (!r) continue;
        const hit = { ref: r.ref, index: b.from, whole: r.whole, end: at + m[0].length };
        if (!r.whole) return hit;
        chapterOnly ??= hit;
      }
      return chapterOnly;
    }
  };
}

/** Do two references share a verse? */
export function overlaps(a: string, b: string): boolean {
  const x = parseRef(a), y = parseRef(b);
  if (!x || !y || x.book !== y.book) return false;
  const n = (v: { chapter: number; verse: number }) => v.chapter * 1000 + v.verse;
  return n(x.start) <= n(y.end) && n(y.start) <= n(x.end);
}
