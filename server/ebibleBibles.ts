/**
 * Bibles from eBible.org (docs/publisher-imports.md, importer `ebible`,
 * docs/decisions/2026-12-08-ebible-bibles-come-in-with-their-licences.md):
 * every Bible eBible.org lets anyone share, under a licence that allows it
 * (public domain, CC0 or a Creative Commons licence, non-commercial and
 * no-derivatives ones too), into LangQuest's own library, shared for every
 * organization to follow.
 *
 * eBible's list of Bibles is `translations.csv`; a Bible's licence and its
 * credit are on its copyright page (`https://ebible.org/<id>/copyright.htm`),
 * and its text is one zip of USFM files, a book a file
 * (`https://ebible.org/Scriptures/<id>_usfm.zip`). A Bible becomes a
 * `source@1` of the library kind with a `sourceBook@1` a book, as Bible
 * Aquifer's and DBL's do; its words and punctuation are kept as they are,
 * since a no-derivatives licence allows no change. Pure: text in, documents
 * out.
 */
import { withDeps, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import { BOOKS } from './fiaAquifer';
import { SKIP_CHAR, TEXT_PARA, verseRange } from './dblBibles';
import { NEAR_VERSES, NUMBERINGS, type Numbering } from './aquiferBibles';
import type { LastVerses } from './bibleNumberings';

const EBIBLE = 'https://ebible.org';
/** eBible's list of Bibles. */
export const EBIBLE_CATALOG = `${EBIBLE}/Scriptures/translations.csv`;
/** How a request from LangQuest's importer names itself to eBible, which refuses some unnamed scripts. */
export const EBIBLE_AGENT = 'LangQuest-Importer/1.0 (+https://next.langquest.org)';
export const ebibleZip = (id: string): string => `${EBIBLE}/Scriptures/${id}_usfm.zip`;
export const ebibleCopyright = (id: string): string => `${EBIBLE}/${id}/copyright.htm`;

/** One Bible as eBible's list gives it. */
export interface EbibleRow {
  id: string;
  language: string;
  title: string;
  shortTitle: string;
  description: string;
  downloadable: boolean;
  books: number;
  updated: string;
}

/** The rows of a CSV file, quoted fields with doubled quotes inside them read as one field. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/**
 * Bibles eBible files under a wrong or retired language code, by eBible's
 * id, with the right one: Larrakia (Australia) is "lrg" (eBible's "lng" is
 * Langobardic); "Zul" (Nigeria) is "zlu", one of the languages ISO 639-3
 * split Polci ("plj") into.
 */
const EBIBLE_LANGUAGE_FIXES: Readonly<Record<string, string>> = { lrg: 'lrg', plj: 'zlu' };

/** eBible's list of Bibles, from `translations.csv`. */
export function ebibleCatalog(text: string): EbibleRow[] {
  const [head, ...rows] = csvRows(text);
  if (!head) return [];
  const col = (name: string) => head.indexOf(name);
  const at = (r: string[], name: string) => (r[col(name)] ?? '').trim();
  const num = (r: string[], name: string) => Number(at(r, name)) || 0;
  return rows.map((r) => ({
    id: at(r, 'translationId'),
    language: EBIBLE_LANGUAGE_FIXES[at(r, 'translationId').toLowerCase()] ?? at(r, 'languageCode').toLowerCase(),
    title: at(r, 'title'),
    shortTitle: at(r, 'shortTitle'),
    description: at(r, 'description'),
    downloadable: at(r, 'downloadable').toLowerCase() === 'true',
    books: num(r, 'OTbooks') + num(r, 'NTbooks'),
    updated: at(r, 'UpdateDate') || at(r, 'sourceDate')
  })).filter((b) => /^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/.test(b.id) && /^[a-z]{3}$/.test(b.language));
}

/**
 * eBible's copies of Bibles LangQuest offers already (by eBible's id, in
 * lower case), left out so that a team is not offered the same Bible twice:
 * LangQuest's own, and Bible Aquifer's open Bibles (server/aquiferBibles.ts),
 * many of which came from eBible.
 */
const EBIBLE_LANGQUEST_HAS: Readonly<Record<string, string>> = {
  arbnav: 'langquest.source.arbbib', 'arb-vd': 'aquifer-bible.arb.arabicvandyckbible',
  cmncbs: 'aquifer-bible.zhs.biblicaopenchinesecontemporary2023simplified', cmncbt: 'aquifer-bible.zht.biblicaopenchinesecontemporary2023traditional',
  'cmn-cu89s': 'aquifer-bible.zhs.chineseunionversionsimplified', 'cmn-cu89t': 'aquifer-bible.zht.chineseunionversiontraditional',
  engbsb: 'langquest.source.bsb', 'eng-kjv': 'langquest.source.kjv', 'eng-kjv2006': 'langquest.source.kjv',
  engwebp: 'langquest.source.web', engwebu: 'aquifer-bible.eng.worldenglishbibleupdated',
  fralsg: 'langquest.source.frntls', grcsbl: 'aquifer-bible.grc.sblgnt',
  guj2017: 'aquifer-bible.guj.indianrevisedversiongujarati', hausa: 'aquifer-bible.hau.biblicaopenhausacontemporarybible2020',
  hbowlc: 'aquifer-bible.heb.westminsterleningradcodex', hebwlc: 'aquifer-bible.heb.westminsterleningradcodex',
  hin2017: 'aquifer-bible.hin.indianrevisedversion', hincv: 'langquest.source.hinohc',
  ibo: 'aquifer-bible.ibo.biblicaopenigbocontemporarybible2020',
  npioncb: 'aquifer-bible.nep.biblicaopennepalicontemporaryversion', npiulb: 'aquifer-bible.nep.nepaliunlockedliteralbible',
  pesopcb: 'aquifer-bible.fas.biblicaopenpersiancontemporarybible2022', russyn: 'langquest.source.russyn',
  swhonen: 'aquifer-bible.swh.openkiswahilicontemporaryversion', swhonmm: 'aquifer-bible.swh.openkiswahilicontemporaryscriptures2024',
  vieovcb: 'aquifer-bible.vie.biblicaopenvietnamesecontemporarybible2015'
};

/** The Bibles to bring in for one language: those eBible lets anyone download, with a book, that LangQuest does not offer already, by id. */
export function ebiblesIn(rows: readonly EbibleRow[], lang: string): EbibleRow[] {
  return rows
    .filter((b) => b.language === lang && b.downloadable && b.books > 0 && !(b.id.toLowerCase() in EBIBLE_LANGQUEST_HAS))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Every language eBible has a Bible to bring in for, in code order. */
const ebibleLanguages = (rows: readonly EbibleRow[]): string[] =>
  [...new Set(rows.filter((b) => b.downloadable && b.books > 0).map((b) => b.language))].sort();

/** Languages a run asks for at most (`_import_request`), and Bibles: a run keeps every item it made in its cursor (64 KB) and its list (200). */
const EBIBLE_RUN_LANGUAGES = 40;
const EBIBLE_RUN_BIBLES = 120;

/**
 * The languages the next run asks for: those eBible has a Bible for that no
 * run so far took (`covered`), in code order, up to EBIBLE_RUN_LANGUAGES of
 * them and EBIBLE_RUN_BIBLES Bibles between them (always one language, so a
 * language with more Bibles still has a run). Empty when every language is
 * covered.
 */
export function ebibleChunk(rows: readonly EbibleRow[], covered: ReadonlySet<string>): string[] {
  const out: string[] = [];
  let bibles = 0;
  for (const lang of ebibleLanguages(rows)) {
    if (covered.has(lang)) continue;
    const n = ebiblesIn(rows, lang).length;
    if (out.length && (out.length >= EBIBLE_RUN_LANGUAGES || bibles + n > EBIBLE_RUN_BIBLES)) break;
    out.push(lang);
    bibles += n;
  }
  return out;
}

/** What a Bible's release is, for the daily look for news: its id and the date eBible last changed it. */
export const ebibleRelease = (b: EbibleRow): string => `${b.id.toLowerCase()}@${b.updated}`;

/** The library item of one Bible: `ebible.<language>.<id>`, in lower case as item ids are (`import_run_finish`). */
const ebibleItemId = (b: EbibleRow): string => `ebible.${b.language}.${b.id.toLowerCase()}`;

/** A Bible's licence as its copyright page states it, and the credit the licence asks to be shown with it. */
interface EbibleLicence { slug: string; label: string; credit: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', copy: '©' };
const htmlText = (html: string): string =>
  html.replace(/<br\s*\/?>/gi, '; ').replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ').replace(/\s*;\s*(;\s*)*/g, '; ').replace(/^[;\s]+|[;\s]+$/g, '').trim();

/** The Creative Commons licences a Bible may come in under, by their slug. All allow sharing it unchanged, with its credit, for nothing. */
const CC: Record<string, string> = {
  by: 'CC BY', 'by-sa': 'CC BY-SA', 'by-nd': 'CC BY-ND', 'by-nc': 'CC BY-NC', 'by-nc-sa': 'CC BY-NC-SA', 'by-nc-nd': 'CC BY-NC-ND'
};

/**
 * A Bible's licence from its copyright page: the Creative Commons licence it
 * links to, CC0, or the public domain. Null for a page that grants none of
 * them ("all rights reserved"): such a Bible is left out. The credit is the
 * page's first paragraph that names a copyright, with its language,
 * translator and contributor lines, as the licence asks it be shown.
 */
export function ebibleLicence(html: string): EbibleLicence | null {
  const body = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  const paragraphs = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => htmlText(m[1]!)).filter(Boolean);
  const credit = paragraphs.find((p) => /copyright|©/i.test(p) && !/creative commons|public domain/i.test(p)) ?? '';
  const cc = /creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(\d(?:\.\d)?)/i.exec(body);
  if (cc && CC[cc[1]!.toLowerCase()]) {
    const slug = cc[1]!.toLowerCase();
    // "/4/" in the address is version 4.0: the licence's one name has the ".0" (LAN-2).
    return { slug: `cc-${slug}`, label: `${CC[slug]} ${/^\d$/.test(cc[2]!) ? `${cc[2]}.0` : cc[2]}`, credit };
  }
  if (/creativecommons\.org\/publicdomain\/zero/i.test(body)) return { slug: 'cc0', label: 'CC0 1.0', credit };
  const words = htmlText(body);
  if (/\bpublic domain\b/i.test(words) && !/all rights reserved/i.test(words)) return { slug: 'public-domain', label: 'Public domain', credit: credit || 'Public domain' };
  return null;
}

/** USFM markers that start a paragraph; others start words inside one. */
const PARA = /^(id|ide|h\d?|toc\d|toca\d|mt\d?|mte\d?|ms\d?|mr|s\d?|sr|r|d|sp|sd\d?|c|cl|cd|cp|p|m|po|pr|cls|pmo|pm|pmc|pmr|pi\d?|mi|nb|pc|ph\d?|lit|q\d?|qr|qc|qa|qm\d?|qd|lh|li\d?|lf|lim\d?|b|tr|th\d?|thr\d?|tc\d?|tcr\d?|imt\d?|imte\d?|is\d?|ip|ipi|im|imi|ipq|imq|ipr|iq\d?|ib|ili\d?|iot|io\d?|iex|ie|rem|sts|restore|periph|usfm|pb)$/;
/** Footnotes, endnotes and cross references: not the text. */
const NOTE = /^(f|fe|ef|x|ex)$/;

/**
 * One book of a Bible from its USFM file: its verses by chapter, a bridge as
 * one row and a verse in parts (`4a`, `4b`) as one, and its name as the
 * Bible writes it (its running header, else its short contents line, else
 * its title), as `usxBook` reads a USX file. Notes, headings, the book's
 * introduction and a word's attributes (`\w word|strong="H1"\w*`) are not the
 * text; the words and punctuation are kept as written. Null for a file with
 * no verse of the 66 books.
 */
export function usfmBook(usfm: string): { doc: SourceBookDoc; name: string } | null {
  let book: string | undefined;
  const names: Record<string, string> = {};
  const chapters = new Map<number, Map<number, { end: number; words: string[] }>>();
  let chapter = 0;
  let verse: { start: number; end: number } | null = null;
  let para: string | null = null;
  let paraWords: string[] | null = null;
  let note: string | null = null;
  let sidebar = false;
  const chars: { name: string; skip: boolean }[] = [];
  // What the next run of words is: a book's code, a chapter's number or a verse's, else words.
  let expect: 'id' | 'c' | 'v' | null = null;
  const skipping = () => note !== null || sidebar || chars.some((c) => c.skip);
  const add = (words: string) => {
    if (!verse || !chapter || skipping() || !para || !TEXT_PARA.test(para)) return;
    const rows = chapters.get(chapter) ?? new Map<number, { end: number; words: string[] }>();
    chapters.set(chapter, rows);
    const row = rows.get(verse.start) ?? { end: verse.end, words: [] };
    row.end = Math.max(row.end, verse.end);
    row.words.push(words);
    rows.set(verse.start, row);
  };
  const endPara = () => {
    if (para && paraWords && /^(h|toc[123]|mt1?)$/.test(para) && !(para in names)) names[para] = paraWords.join('').replace(/\s+/g, ' ').trim();
    if (verse) add(' ');
    chars.length = 0;
    para = null; paraWords = null;
  };
  const words = (raw: string) => {
    let text = raw;
    if (expect) {
      const m = /^\s*(\S+)\s?([\s\S]*)$/.exec(text);
      const what = expect;
      expect = null;
      if (!m) return;
      text = m[2]!;
      if (what === 'id') { const code = m[1]!.toUpperCase(); if (BOOKS.includes(code)) book = code; return; }
      if (what === 'c') { const n = Number(m[1]); chapter = Number.isInteger(n) && n > 0 ? n : 0; verse = null; text = ''; }
      if (what === 'v') {
        const r = verseRange(m[1]!);
        verse = r ? { start: r[0], end: r[1] } : null;
        // A verse's second part ("4b") goes on after its first with a space between.
        if (verse && chapters.get(chapter)?.has(verse.start)) add(' ');
      }
      if (!text) return;
    }
    if (skipping()) return;
    // A word's attributes follow a bar ("\w grace|strong="G5485"\w*"): only the word is the text.
    if (chars.length && text.includes('|')) text = text.slice(0, text.indexOf('|'));
    text = text.replace(/~/g, ' ').replace(/\/\//g, ' ');
    if (paraWords) paraWords.push(text);
    add(text);
  };
  for (const m of usfm.matchAll(/\\(\+?)([A-Za-z][A-Za-z0-9]*)(\*|\s?)|([^\\]+)/g)) {
    if (m[4] !== undefined) { words(m[4]); continue; }
    const name = m[2]!.toLowerCase();
    expect = null;
    if (m[3] === '*') {
      if (note) { if (name === note) note = null; continue; }
      for (let i = chars.length - 1; i >= 0; i--) if (chars[i]!.name === name) { chars.splice(i); break; }
      continue;
    }
    if (note) { if (!PARA.test(name)) continue; note = null; }
    if (sidebar) { if (name === 'esbe') sidebar = false; continue; }
    if (name === 'esb') { sidebar = true; continue; }
    if (name === 'v') {
      // A verse with no paragraph opened since its chapter began is in one.
      if (!para || para === 'c' || para === 'cl' || para === 'cp') { para = 'p'; paraWords = null; }
      chars.length = 0;
      expect = 'v';
    } else if (PARA.test(name)) {
      endPara();
      para = name;
      paraWords = [];
      if (name === 'id') expect = 'id';
      else if (name === 'c') expect = 'c';
    } else if (NOTE.test(name)) note = name;
    else chars.push({ name, skip: SKIP_CHAR.test(name) });
  }
  endPara();
  if (!book || !chapters.size) return null;
  const doc: SourceBookDoc = {
    format: 'sourceBook@1', book,
    chapters: [...chapters].sort(([a], [b]) => a - b).map(([n, rows]) => ({
      chapter: n,
      verses: [...rows].sort(([a], [b]) => a - b)
        // A no-break space (USFM's ~) stays one: it is how the Bible is written.
        .map(([start, r]) => [start, r.end, r.words.join('').replace(/[^\S\u00a0]+/g, ' ').trim()] as [number, number, string])
        .filter(([, , w]) => w.length > 0)
    })).filter((c) => c.verses.length > 0),
    deps: []
  };
  if (!doc.chapters.length) return null;
  return { doc, name: names['h'] || names['toc2'] || names['toc1'] || names['mt1'] || names['mt'] || book };
}

/**
 * The `source@1` of one eBible Bible: its books in canon order, each with its
 * document, its licence and the credit its copyright page gives. It may be
 * kept offline: every licence it comes in under lets anyone share it. A
 * `twin` (another Bible of its language has its title) is named with its
 * short title too.
 */
export function ebibleSource(
  b: EbibleRow, licence: EbibleLicence, versification: string, books: readonly { book: string; name: string; doc: string }[], twin = false
): { itemId: string; name: string; description: string; doc: SourceDoc } {
  const title = (b.title || b.shortTitle || b.id).replace(/\s+/g, ' ').trim();
  const short = b.shortTitle.replace(/\s+/g, ' ').trim();
  // Two Bibles of a language with one title ("Biblia Takatifu") are told apart by eBible's short title.
  const name = twin && short && short !== title ? `${title} (${short})` : title;
  const other = short && short !== title && name === title ? ` (${short})` : '';
  const from = `${EBIBLE}/${b.id}/`;
  const doc = withDeps<SourceDoc>({
    format: 'source@1', name, abbreviation: b.id.slice(0, 12), language: b.language,
    description: `${name}${other}, from eBible.org (${from}): its text, which can be kept offline.`,
    versification, provider: { kind: 'library' }, offline: 'allowed',
    // A credit that is only the licence ("Public domain") is said once (LAN-2).
    copyright: { text: `${licence.credit && licence.credit !== licence.label ? `${licence.credit}. ` : ''}${licence.label}. Source: ${from}`.replace(/\.\. /g, '. ') },
    license: licence.label,
    books: [...books].sort((x, y) => BOOKS.indexOf(x.book) - BOOKS.indexOf(y.book)).map((x) => ({ book: x.book, name: x.name, doc: x.doc })),
    deps: []
  });
  // The item's description stays short (a run keeps every item's in its cursor); the credit is on the document.
  return { itemId: ebibleItemId(b), name, description: `${doc.description} ${licence.label}.`, doc };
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
