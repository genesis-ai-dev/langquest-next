/**
 * Bibles from the Digital Bible Library, as an organization's own key opens
 * them, into library sources (docs/publisher-imports.md, importer `dbl`,
 * docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md).
 * A DBL text release is a bundle of files: a USX file a book
 * (`release/USX_1/GEN.usx`), the release's versification
 * (`release/versification.vrs`, Paratext's format), `metadata.xml` and, with
 * a licence, `license.xml`.
 *
 * A Bible becomes a `source@1` of the library kind with a `sourceBook@1` a
 * book, as Bible Aquifer's open Bibles do (server/aquiferBibles.ts). Its
 * numbering is the library numbering its versification file gives, chapter
 * for chapter; one that matches none is judged from its text, as Aquifer's
 * are. Pure: text in, documents out.
 */
import { withDeps, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import type { LastVerses } from '../scripts/bibleSurvey';
import { BOOKS } from './fiaAquifer';
import { NUMBERINGS, type Numbering } from './aquiferBibles';
import type { DblDetails, DblFile } from './dblApi';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };

/** XML text with its entities read. */
export function xmlText(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** An element's attributes, read from its start tag. */
function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z_:][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]!] = xmlText(m[3] ?? m[4] ?? '');
  return out;
}

/**
 * Paragraphs whose words are the Bible's text. Headings, titles, the book's
 * introduction, chapter labels, parallel references and remarks are not.
 * A Psalm's title (`d`) is text only where a verse is open in it: a Bible
 * numbered as the Hebrew is puts verse 1 in the title.
 */
export const TEXT_PARA = /^(p|m|mi|nb|pc|pi\d?|po|pr|pmo|pm|pmc|pmr|ph\d?|q\d?|qc|qr|qm\d?|qd|d|li\d?|lim\d?|lf|cls|b|tr|tc\d?|th\d?)$/;
/** Words inside a paragraph that are not the text: alternate and published numbers, figures' captions. */
export const SKIP_CHAR = /^(va|vp|ca|cp|fig|rq)$/;

/** "1-3" -> [1, 3]; "4a" -> [4, 4]; "5,7" -> [5, 7]; null for a number that is none. */
export function verseRange(number: string): [number, number] | null {
  const nums = [...number.matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (!nums.length || nums[0]! < 1) return null;
  const end = Math.max(...nums);
  return [nums[0]!, end];
}

/**
 * One book of a Bible from its USX file (versions 2 and 3): its verses by
 * chapter, a bridge as one row and a verse in parts (`4a`, `4b`) as one, and
 * its name as the Bible writes it (its running header, else its short
 * contents line, else its title). Null for a file with no verse of the 66
 * books.
 */
export function usxBook(xml: string): { doc: SourceBookDoc; name: string } | null {
  let book: string | undefined;
  const names: Record<string, string> = {};
  const chapters = new Map<number, Map<number, { end: number; words: string[] }>>();
  let chapter = 0;
  let verse: { start: number; end: number } | null = null;
  // The paragraph and the elements open around the words now: what they are tells whether the words are the text.
  let para: string | null = null;
  let paraWords: string[] | null = null;
  const stack: { name: string; style: string }[] = [];
  let skipping = 0;
  const add = (words: string) => {
    if (!verse || !chapter || skipping || !para || !TEXT_PARA.test(para)) return;
    const rows = chapters.get(chapter) ?? new Map<number, { end: number; words: string[] }>();
    chapters.set(chapter, rows);
    const row = rows.get(verse.start) ?? { end: verse.end, words: [] };
    row.end = Math.max(row.end, verse.end);
    row.words.push(words);
    rows.set(verse.start, row);
  };
  const close = (name: string) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i]!.name !== name) continue;
      const [gone] = stack.splice(i, 1);
      if (gone!.name === 'note' || gone!.name === 'figure' || (gone!.name === 'char' && SKIP_CHAR.test(gone!.style))) skipping--;
      return;
    }
  };
  const re = /<(\/?)([A-Za-z_][\w.:-]*)([^>]*?)(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)/g;
  for (const m of xml.matchAll(re)) {
    const text = m[6] ?? m[5];
    if (text !== undefined) {
      const words = xmlText(text);
      if (!words) continue;
      if (paraWords && !skipping) paraWords.push(words);
      add(words);
      continue;
    }
    if (!m[2]) continue;
    const [closing, name, rest, selfClosing] = [m[1] === '/', m[2], m[3] ?? '', m[4] === '/'];
    if (closing) {
      if (name === 'para') {
        if (para && paraWords && /^(h|toc[123]|mt1?)$/.test(para) && !(para in names)) names[para] = paraWords.join('').replace(/\s+/g, ' ').trim();
        if (verse) add(' ');
        para = null; paraWords = null;
      } else if (name === 'book') {
        para = null;
      } else close(name);
      continue;
    }
    const a = attrsOf(rest);
    if (name === 'book') {
      const code = (a['code'] ?? '').toUpperCase();
      if (BOOKS.includes(code)) book = code;
      if (!selfClosing) para = 'id';
    } else if (name === 'chapter') {
      if (a['number'] !== undefined) {
        const n = Number(a['number']);
        chapter = Number.isInteger(n) && n > 0 ? n : 0;
        verse = null;
      } else if (a['eid'] !== undefined) verse = null;
    } else if (name === 'verse') {
      if (a['number'] !== undefined) {
        const r = verseRange(a['number']);
        verse = r ? { start: r[0], end: r[1] } : null;
        // A verse's second part ("4b") goes on after its first with a space between.
        if (verse && chapters.get(chapter)?.has(verse.start)) add(' ');
      } else if (a['eid'] !== undefined) verse = null;
    } else if (name === 'para') {
      para = a['style'] ?? '';
      paraWords = [];
      if (selfClosing) { para = null; paraWords = null; }
    } else if (!selfClosing && (name === 'note' || name === 'figure' || name === 'char' || name === 'ref' || name === 'sidebar' || name === 'table' || name === 'row' || name === 'cell')) {
      stack.push({ name, style: a['style'] ?? '' });
      if (name === 'note' || name === 'figure' || (name === 'char' && SKIP_CHAR.test(a['style'] ?? ''))) skipping++;
      if (name === 'cell') { para = a['style'] ?? 'tc1'; paraWords = []; }
    } else if (name === 'optbreak' && verse) add(' ');
  }
  if (!book || !chapters.size) return null;
  const doc: SourceBookDoc = {
    format: 'sourceBook@1', book,
    chapters: [...chapters].sort(([a], [b]) => a - b).map(([n, rows]) => ({
      chapter: n,
      verses: [...rows].sort(([a], [b]) => a - b)
        .map(([start, r]) => [start, r.end, r.words.join('').replace(/\s+/g, ' ').trim()] as [number, number, string])
        .filter(([, , words]) => words.length > 0)
    })).filter((c) => c.verses.length > 0),
    deps: []
  };
  if (!doc.chapters.length) return null;
  return { doc, name: names['h'] || names['toc2'] || names['toc1'] || names['mt1'] || names['mt'] || book };
}

/** Each book's last verse in each chapter, as a Paratext versification file (`.vrs`) gives them; mapping lines are not read. */
export function vrsLastVerses(vrs: string): LastVerses {
  const out: LastVerses = {};
  for (const raw of vrs.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line || line.includes('=') || line.startsWith('&') || line.startsWith('-')) continue;
    const [book, ...rest] = line.split(/\s+/);
    if (!book || !/^[0-9A-Z]{3}$/.test(book)) continue;
    const verses: number[] = [];
    for (const cv of rest) {
      const m = /^(\d+):(\d+)$/.exec(cv);
      if (!m) continue;
      verses[Number(m[1]) - 1] = Number(m[2]);
    }
    if (verses.length) out[book] = Array.from(verses, (v) => v ?? 0);
  }
  return out;
}

/**
 * The library numbering a versification file names: the one whose last
 * verses equal the file's in every chapter of every book the Bible has,
 * English first. Null when none does (a Bible with a numbering of its own),
 * and its text is judged instead.
 */
export function numberingOfVrs(vrs: LastVerses, books: readonly string[], systems: Record<Numbering, LastVerses>): Numbering | null {
  if (!books.length) return null;
  return NUMBERINGS.find((n) => {
    const system = systems[n];
    if (!system || !Object.keys(system).length) return false;
    return books.every((b) => {
      const want = system[b], got = vrs[b];
      return !!want && !!got && want.length === got.length && want.every((v, i) => v === got[i]);
    });
  }) ?? null;
}

/** A DBL file's place in its bundle, without the folder of its publication: "release/USX_1/GEN.usx". */
const usxBookOf = (uri: string): string | null => {
  const m = /(?:^|\/)([0-9A-Z]{3})\.usx$/i.exec(uri);
  const code = m?.[1]?.toUpperCase();
  return code && BOOKS.includes(code) ? code : null;
};

/**
 * The files of the publication to take from a release: the one with the
 * most books in USX, and its versification file. Null when no publication
 * has a USX book (a release of another kind).
 */
export function textFiles(publications: Record<string, DblFile[]>): { publication: string; books: { book: string; file: DblFile }[]; versification?: DblFile; license?: DblFile } | null {
  let best: ReturnType<typeof textFiles> = null;
  for (const [publication, files] of Object.entries(publications)) {
    const books: { book: string; file: DblFile }[] = [];
    const seen = new Set<string>();
    for (const f of files) {
      const book = usxBookOf(f.fileURI);
      if (book && !seen.has(book)) { seen.add(book); books.push({ book, file: f }); }
    }
    if (!books.length || (best && best.books.length >= books.length)) continue;
    books.sort((a, b) => BOOKS.indexOf(a.book) - BOOKS.indexOf(b.book));
    const versification = files.find((f) => /(?:^|\/)versification\.vrs$/i.test(f.fileURI));
    const license = files.find((f) => /(?:^|\/)license\.xml$/i.test(f.fileURI));
    best = { publication, books, ...(versification ? { versification } : {}), ...(license ? { license } : {}) };
  }
  return best;
}

/** HTML in DBL's copyright statement ("<p>© 2012, Wycliffe…</p>") as plain words. */
export const plainStatement = (html: string | undefined): string =>
  xmlText((html ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>\s*<p[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The library item of one DBL Bible: `dbl.<language>.<uid>`, in lower case as item ids are (`import_run_finish`). */
export const dblItemId = (language: string, uid: string): string => `dbl.${language.toLowerCase()}.${uid.toLowerCase()}`;

/** A DBL language code as the library keeps it: the ISO 639-3 code, without a script or region ("swh", not "swh-Latn"). */
export const dblLanguage = (iso: string | undefined): string => (iso ?? '').toLowerCase().split(/[-_]/)[0]!.replace(/[^a-z]/g, '').slice(0, 3);

/** A short name for lists: the Bible's own abbreviation when it is short, else the capitals of its name. */
export function dblAbbreviation(d: DblDetails): string {
  for (const own of [d.nameAbbreviation, d.nameAbbreviationLocal]) if (own && own.trim().length <= 12) return own.trim();
  const caps = (d.name ?? '').replace(/[^A-Z0-9]/g, '');
  return (caps || 'DBL').slice(0, 8);
}

/**
 * The `source@1` of one DBL Bible: its books in canon order, each with its
 * document, its copyright as DBL states it. It may be kept offline: the
 * organization's licence is its own, and its teams work offline (the
 * decision's reason). `audio` is the recording joined to the text, when
 * there is one; a recording alone is `d` itself (its medium is audio).
 */
export function dblSource(
  d: DblDetails, language: string, versification: string, books: readonly { book: string; name: string; doc: string }[], audio?: DblDetails
): { itemId: string; name: string; description: string; doc: SourceDoc } {
  const name = (d.nameLocal || d.name || d.uid).trim();
  const lone = d.medium === 'audio';
  const credit = plainStatement(d.copyrightStatement);
  const heard = audio ? plainStatement(audio.copyrightStatement) : '';
  const licensor = d.primaryLicensorOrg?.name ?? d.providedByOrg?.name;
  const what = lone ? 'its recordings, which can be kept offline' : audio ? 'its text and recordings, which can be kept offline' : 'its text, which can be kept offline';
  const doc = withDeps<SourceDoc>({
    format: 'source@1', name, abbreviation: dblAbbreviation(d), language,
    description: `${name}, from the Digital Bible Library${licensor ? ` (${licensor})` : ''}: ${what}.`,
    versification, provider: { kind: 'library' }, offline: 'allowed',
    copyright: lone ? (credit ? { audio: credit } : {}) : { ...(credit ? { text: credit } : {}), ...(heard ? { audio: heard } : {}) },
    books: [...books].sort((a, b) => BOOKS.indexOf(a.book) - BOOKS.indexOf(b.book)).map((b) => ({ book: b.book, name: b.name, doc: b.doc })),
    deps: []
  });
  const credits = [...new Set([credit, heard].filter(Boolean))].join(' ');
  return { itemId: dblItemId(language, d.uid), name, description: `${doc.description}${credits ? ` ${credits}` : ''}`, doc };
}

/** The audio formats a phone keeps a source's chapter in (apps/mobile sources/offlineModel.ts `audioFormatOf`). */
const AUDIO_FORMATS: Record<string, 'mp3' | 'm4a' | 'wav'> = { mp3: 'mp3', m4a: 'm4a', wav: 'wav' };

/** The New Testament's books in canon order, as FCBH's file names count them (`B01` is Matthew). */
const NT_FIRST = BOOKS.indexOf('MAT');

/**
 * The book and chapter one audio file of a release holds, from its place in
 * the bundle, or null. DBL's audio releases name a chapter's file with the
 * book's USFM code and the chapter's number (`release/audio/MAT/MAT_001.mp3`,
 * `audio/RUT_1.mp3`), or as Faith Comes By Hearing does (`B01___01_Matthew_____ENGESVN2DA.mp3`:
 * A for the Old Testament, B for the New, the book's place, then the chapter).
 * A file of no single chapter (an introduction, a whole book) is none.
 */
export function audioChapterOf(uri: string): { book: string; chapter: number; format: 'mp3' | 'm4a' | 'wav' } | null {
  const name = uri.split('/').pop() ?? '';
  const format = AUDIO_FORMATS[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''];
  if (!format) return null;
  const fcbh = /^([AB])(\d{2})_+(\d{1,3})_/i.exec(name);
  if (fcbh) {
    const book = BOOKS[(fcbh[1]!.toUpperCase() === 'B' ? NT_FIRST : 0) + Number(fcbh[2]) - 1];
    const chapter = Number(fcbh[3]);
    return book && chapter > 0 && (fcbh[1]!.toUpperCase() === 'A' ? BOOKS.indexOf(book) < NT_FIRST : true) ? { book, chapter, format } : null;
  }
  const own = /^([0-9A-Z]{3})[ _.-]*0*(\d{1,3})\.[a-z0-9]+$/i.exec(name);
  const book = own?.[1]?.toUpperCase();
  const chapter = Number(own?.[2]);
  return book && BOOKS.includes(book) && chapter > 0 ? { book, chapter, format } : null;
}

/** One chapter's recording in a release. */
export interface AudioChapterFile { book: string; chapter: number; format: 'mp3' | 'm4a' | 'wav'; file: DblFile }

/**
 * The chapter files of the publication to take from an audio release: the
 * one with the most chapters, in canon order, each chapter once. Null when
 * no publication has a chapter's recording.
 */
export function audioFiles(publications: Record<string, DblFile[]>): { publication: string; chapters: AudioChapterFile[] } | null {
  let best: ReturnType<typeof audioFiles> = null;
  for (const [publication, files] of Object.entries(publications)) {
    const seen = new Set<string>();
    const chapters: AudioChapterFile[] = [];
    for (const file of files) {
      const c = audioChapterOf(file.fileURI);
      if (!c || seen.has(`${c.book} ${c.chapter}`)) continue;
      seen.add(`${c.book} ${c.chapter}`);
      chapters.push({ ...c, file });
    }
    if (!chapters.length || (best && best.chapters.length >= chapters.length)) continue;
    chapters.sort((a, b) => BOOKS.indexOf(a.book) - BOOKS.indexOf(b.book) || a.chapter - b.chapter);
    best = { publication, chapters };
  }
  return best;
}

/** A DBL part: a text Bible, a text Bible with its recording (`<text>-<audio>`: a part's name may hold no `+`, `import_run_parts`), or a recording alone. */
export function dblPart(part: string): { text?: string; audio?: string; lone?: string } {
  const [a, b] = part.toLowerCase().split('-');
  return b ? { text: a!, audio: b } : { lone: a! };
}

/** One chapter's recording as the run keeps it: `[hash, format]`. */
export type KeptChapter = [string, string];

/**
 * A book's document with its recordings added: each chapter the release has
 * a recording of names it by hash (the organization's file store keeps it;
 * DBL's links last minutes). A recording of a chapter the text lacks is a
 * chapter of its own; a book with no text is recordings only.
 */
export function withAudio(book: string, doc: SourceBookDoc | null, audio: Record<string, KeptChapter>): SourceBookDoc {
  const chapters = new Map<number, SourceBookDoc['chapters'][number]>((doc?.chapters ?? []).map((c) => [c.chapter, { ...c }]));
  for (const [where, [hash, format]] of Object.entries(audio)) {
    const m = /^([0-9A-Z]{3}) (\d+)$/.exec(where);
    if (!m || m[1] !== book) continue;
    const n = Number(m[2]);
    const c = chapters.get(n) ?? { chapter: n };
    chapters.set(n, { ...c, audio: { hash, format } });
  }
  return withDeps<SourceBookDoc>({ format: 'sourceBook@1', book, chapters: [...chapters.values()].sort((a, b) => a.chapter - b.chapter), deps: [] });
}
