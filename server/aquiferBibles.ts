/**
 * Open Bibles as Bible Aquifer publishes them, into library sources
 * (docs/publisher-imports.md, importer `aquifer-bibles`,
 * docs/decisions/2026-12-03-open-bibles-come-from-aquifer.md). Each Bible is
 * a repository with a folder a language: a JSON file a book, an article a
 * verse (`index_reference` "08001001" is Ruth 1:1, its `content` the verse
 * as HTML), and for a Bible with a recording a timing file a book under
 * `audio/`, which names each chapter's MP3 on Aquifer's server and where
 * each verse starts in it.
 *
 * A Bible becomes a `source@1` of the library kind, with a `sourceBook@1` a
 * book holding its verses and, where it has a recording, each chapter's MP3
 * by its address. Its numbering is the one of the library's versifications
 * that its chapters' last verses fit (decision 198's survey, on the whole
 * text). Pure: JSON in, documents out.
 */
import { withDeps, type SourceBookDoc, type SourceDoc, type TimingDoc } from '@langquest-next/core';
import { fits, lastVersesOf, SYSTEMS, type Difference, type LastVerses, type System } from '../scripts/bibleSurvey';
import { BOOKS, type AquiferArticle } from './fiaAquifer';

/** What Aquifer's catalog says of a Bible in one language. */
export interface BibleEdition {
  resource_code: string;
  language: string;
  display_name?: string;
  aquifer_type?: string;
  has_audio?: boolean;
  license_slug?: string;
  license_label?: string;
  publisher_name?: string;
}

/**
 * Bibles LangQuest offers already, left out so that a team is not offered
 * the same Bible twice: the Berean Standard Bible is LangQuest's own, with its
 * recording and verse timings; the others come from Bible Brain with audio.
 */
export const BIBLES_LANGQUEST_HAS: Readonly<Record<string, string>> = {
  BereanStandardBible: 'langquest.source.bsb-fs',
  WorldEnglishBible: 'langquest.source.web',
  BiblicaOpenNewArabicVersion2012: 'langquest.source.arbbib',
  OpenHindiContemporaryVersion: 'langquest.source.hinohc',
  LouisSegond1910: 'langquest.source.frntls',
  TerjemahanBaruIndonesia: 'langquest.source.indasv',
  RussianSynodalBible: 'langquest.source.russyn'
};

/** The languages with an open Bible from Aquifer that LangQuest does not offer yet (Aquifer's codes, as its catalog gives them), by name. */
export const BIBLE_LANGUAGES: Readonly<Record<string, string>> = {
  arb: 'Arabic', bis: 'Bislama', eng: 'English', fas: 'Persian', fra: 'French', grc: 'Ancient Greek', guj: 'Gujarati', hau: 'Hausa',
  heb: 'Hebrew', hin: 'Hindi', ibo: 'Igbo', ind: 'Indonesian', nep: 'Nepali', por: 'Portuguese', spa: 'Spanish', swh: 'Swahili',
  vie: 'Vietnamese', zhs: 'Chinese (Simplified)', zht: 'Chinese (Traditional)'
};

/** A licence that lets anyone copy and share the text: not a non-commercial (NC) or no-derivatives (ND) one. */
export const isOpenLicence = (slug: string | undefined): boolean => !!slug && !/(^|-)(nc|nd)(-|$)/i.test(slug);

/** The Bibles to bring in for one language, in the catalog's order of codes. */
export function biblesIn(editions: readonly BibleEdition[], lang: string): BibleEdition[] {
  return editions
    .filter((e) => e.aquifer_type === 'Bible' && e.language === lang && isOpenLicence(e.license_slug) && !(e.resource_code in BIBLES_LANGQUEST_HAS))
    .sort((a, b) => a.resource_code.localeCompare(b.resource_code));
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };

/** A verse's words from its HTML: no verse number, tags or entities, spaces made single. */
export function verseText(html: string): string {
  return html
    .replace(/<sup[^>]*>[^<]*<\/sup>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** "रूत 1:1" -> "रूत": a verse's title is its book's name in the Bible's language, then its place. */
const bookName = (title: string): string => title.replace(/\s*\d+\s*[:：.]\s*\d+(?:\s*[-–]\s*\d+)?\s*$/, '').trim();

/** The last verse number a verse's HTML gives itself: "38-39" for a bridge, else its own. */
function bridgeEnd(html: string, verse: number): number {
  const m = /<sup[^>]*>\s*(\d+)\s*[-–]\s*(\d+)\s*<\/sup>/i.exec(html);
  return m && Number(m[1]) === verse && Number(m[2]) > verse ? Number(m[2]) : verse;
}

/**
 * One book of a Bible from its file's articles: its verses by chapter, in
 * order, and its name as the Bible writes it. Null for a file that holds no
 * verse of the 66 books.
 */
export function bibleBook(articles: readonly AquiferArticle[]): { doc: SourceBookDoc; name: string } | null {
  let book: string | undefined;
  let name = '';
  const chapters = new Map<number, [number, number, string][]>();
  for (const a of articles) {
    const m = /^(\d{2})(\d{3})(\d{3})$/.exec(a.index_reference ?? '');
    const code = m ? BOOKS[Number(m[1]) - 1] : undefined;
    if (!m || !code || (book && code !== book)) continue;
    book = code;
    const chapter = Number(m[2]);
    const verse = Number(m[3]);
    const text = verseText(a.content ?? '');
    if (chapter < 1 || verse < 1 || !text) continue;
    if (!name) name = bookName(a.title ?? '');
    const rows = chapters.get(chapter) ?? [];
    rows.push([verse, bridgeEnd(a.content ?? '', verse), text]);
    chapters.set(chapter, rows);
  }
  if (!book || !chapters.size) return null;
  const doc: SourceBookDoc = {
    format: 'sourceBook@1', book,
    chapters: [...chapters].sort(([a], [b]) => a - b).map(([chapter, verses]) => ({ chapter, verses: verses.sort((x, y) => x[0] - y[0]) })),
    deps: []
  };
  return { doc, name: name || book };
}

/** Each chapter's recording in one book's timing file: its MP3's address and how long it is (to its last verse's end). */
export function chapterAudio(timing: unknown): Map<number, { url: string; durationMs?: number }> {
  const out = new Map<number, { url: string; durationMs?: number }>();
  const groups = (timing as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return out;
  for (const g of groups as { documents?: { docid?: unknown }[]; records?: { references?: unknown[][] }[] }[]) {
    const url = g.documents?.find((d) => typeof d.docid === 'string' && d.docid.startsWith('https://'))?.docid as string | undefined;
    if (!url || !/^https:\/\/cdn\.aquifer\.bible\/\S+\.mp3$/.test(url)) continue;
    let chapter: number | undefined;
    let endMs = 0;
    for (const r of g.records ?? []) {
      const [times, refs] = r.references ?? [];
      const ref = /^[1-4A-Z]{3} (\d+):\d+/.exec(String(refs?.[0] ?? ''));
      if (ref && chapter === undefined) chapter = Number(ref[1]);
      const end = /-->\s*(\d+):(\d+):(\d+(?:\.\d+)?)\s*$/.exec(String(times?.[0] ?? ''));
      if (end) endMs = Math.max(endMs, Math.round(((Number(end[1]) * 60 + Number(end[2])) * 60 + Number(end[3])) * 1000));
    }
    if (chapter === undefined || out.has(chapter)) continue;
    out.set(chapter, { url, ...(endMs > 0 ? { durationMs: endMs } : {}) });
  }
  return out;
}

/** One chapter's recording and where each verse starts and ends in it, as a book's timing file marks them. */
export interface ChapterTimes {
  url: string;
  segments: { verseStart: number; verseEnd: number; startMs: number; endMs: number }[];
}

const msOf = (h: string, m: string, s: string) => Math.round(((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000);

/**
 * Each chapter's verse times in one book's timing file: a group a chapter,
 * its MP3 on Aquifer's server, a record a verse or a run of verses
 * ("RUT 1:1", "RUT 1:2-3") with its start and end ("000:00:08.000 -->
 * 000:00:24.000"). A record of another book or chapter, or whose times do
 * not read, is left out; a chapter with none is left out.
 */
export function chapterTimes(timing: unknown, book: string): Map<number, ChapterTimes> {
  const out = new Map<number, ChapterTimes>();
  const groups = (timing as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return out;
  for (const g of groups as { documents?: { docid?: unknown }[]; records?: { references?: unknown[][] }[] }[]) {
    const url = g.documents?.find((d) => typeof d.docid === 'string' && d.docid.startsWith('https://'))?.docid as string | undefined;
    if (!url || !/^https:\/\/cdn\.aquifer\.bible\/\S+\.mp3$/.test(url)) continue;
    let chapter: number | undefined;
    const segments: ChapterTimes['segments'] = [];
    for (const r of g.records ?? []) {
      const [times, refs] = r.references ?? [];
      const ref = /^([1-4A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/.exec(String(refs?.[0] ?? '').trim());
      const t = /^(\d+):(\d+):(\d+(?:\.\d+)?)\s*-->\s*(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(String(times?.[0] ?? '').trim());
      if (!ref || !t || ref[1] !== book) continue;
      chapter ??= Number(ref[2]);
      if (Number(ref[2]) !== chapter) continue;
      const verseStart = Number(ref[3]);
      const verseEnd = ref[4] ? Number(ref[4]) : verseStart;
      const startMs = msOf(t[1]!, t[2]!, t[3]!);
      const endMs = msOf(t[4]!, t[5]!, t[6]!);
      if (verseStart < 1 || verseEnd < verseStart || endMs < startMs) continue;
      segments.push({ verseStart, verseEnd, startMs, endMs });
    }
    if (chapter === undefined || !segments.length || out.has(chapter)) continue;
    out.set(chapter, { url, segments: segments.sort((a, b) => a.startMs - b.startMs) });
  }
  return out;
}

/**
 * A chapter's verse times as a library timing, named by its recording's
 * SHA-256 and the Bible's numbering. Aquifer's times are marked by hand
 * (whole seconds, in the main), so the timing says `manual`.
 */
export function timingDoc(book: string, chapter: number, versification: string, times: ChapterTimes,
  audio: { sha256: string; durationMs: number; bytes: number }): TimingDoc {
  return withDeps({
    format: 'timing@1', book, chapter, versification,
    audio: { sha256: audio.sha256, durationMs: audio.durationMs, bytes: audio.bytes, codec: 'mp3', source: { url: times.url } },
    introEndMs: times.segments[0]?.startMs ?? 0,
    segments: times.segments,
    source: 'manual',
    deps: []
  });
}

/** The book a timing file is for: "audio/08RUTIRVHin.timing.json" is Ruth. */
export function timingBook(file: string): string | null {
  const m = /^audio\/(\d{2})([1-4A-Z]{3})[^/]*\.timing\.json$/.exec(file);
  return m && BOOKS[Number(m[1]) - 1] === m[2] ? m[2]! : null;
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
      const chapters = systems[n][b.book];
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

/** What the folder's `metadata.json` says of the Bible: its title, short name and licence. */
export interface BibleMeta {
  title?: string;
  short_name?: string;
  license_info?: { copyright?: { dates?: string | null; holder?: { name?: string } }; licenses?: Record<string, { name?: string }>[] };
}

/** The Bible's copyright line, as its licence asks: "© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0". */
export function bibleCredit(e: BibleEdition, meta: BibleMeta): string {
  const holder = meta.license_info?.copyright?.holder?.name ?? e.publisher_name;
  const dates = meta.license_info?.copyright?.dates;
  const licence = e.license_label ?? Object.values(meta.license_info?.licenses?.[0] ?? {})[0]?.name ?? '';
  const who = holder ? `${dates ? `© ${dates} ` : ''}${holder}` : '';
  return [who, licence].filter(Boolean).join(', ');
}

/** A short name for lists ("IRV"): the Bible's own, else the capitals of its code. */
export function bibleAbbreviation(e: BibleEdition, meta: BibleMeta): string {
  const own = meta.short_name?.trim();
  if (own && own.length <= 12) return own;
  const caps = e.resource_code.replace(/[^A-Z0-9]/g, '');
  return (caps || e.resource_code).slice(0, 8);
}

/** The library item of one Bible: `aquifer-bible.<language>.<code>`, in lower case as item ids are (`import_run_finish`). */
export const bibleItemId = (e: BibleEdition): string => `aquifer-bible.${e.language}.${e.resource_code.toLowerCase()}`;

/**
 * The `source@1` of one Bible: its books in canon order, each with its
 * document; text and recording may be kept offline, as their licences allow.
 */
export function bibleSource(
  e: BibleEdition, meta: BibleMeta, versification: string, books: readonly { book: string; name: string; doc: string }[], withAudio: boolean
): { itemId: string; name: string; description: string; doc: SourceDoc } {
  const name = (meta.title ?? e.display_name ?? e.resource_code).trim();
  const credit = bibleCredit(e, meta);
  const doc = withDeps<SourceDoc>({
    format: 'source@1', name, abbreviation: bibleAbbreviation(e, meta), language: e.language,
    description: `${name}, from Bible Aquifer: its text${withAudio ? ' and a recording of each chapter' : ''}, which can be kept offline.`,
    versification, provider: { kind: 'library' }, offline: 'allowed',
    copyright: { ...(credit ? { text: credit } : {}), ...(withAudio && credit ? { audio: credit } : {}) },
    ...(e.license_label ? { license: e.license_label } : {}),
    books: [...books].sort((a, b) => BOOKS.indexOf(a.book) - BOOKS.indexOf(b.book)).map((b) => ({ book: b.book, name: b.name, doc: b.doc })),
    deps: []
  });
  return { itemId: bibleItemId(e), name, description: `${doc.description}${credit ? ` ${credit}.` : ''}`, doc };
}
