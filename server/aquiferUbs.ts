/**
 * The United Bible Societies' three thematic lexicons and their pictures as
 * Bible Aquifer publishes them, into library documents
 * (docs/publisher-imports.md, importer `aquifer-ubs`): "Animals in the Bible"
 * (`UBSFaunaLexicon`), "Plants and Trees in the Bible" (`UBSFloraLexicon`)
 * and "Human-made Things in the Bible" (`UBSRealiaLexicon`), in English and in
 * Chinese, and "UBS Images" (`UBSImages`) in 18 languages. Each repository
 * has a folder a language, its articles in JSON files listed by the folder's
 * `metadata.json`; a lexicon's entry ("Cattle, cow, ox, bull") gives the
 * Hebrew, Aramaic and Greek words with their verses, then what the thing is
 * and how to translate it; a picture's article is one picture on Aquifer's
 * server, its title and its verses.
 *
 * Each lexicon becomes a key-word list a language (decision 172,
 * docs/decisions/2026-12-03-ubs-lexicons-are-key-word-lists.md), as
 * Aquifer's profiles of people do: an entry a word, found by each of its
 * names, linked to its verses. The pictures become a set of pictures on
 * verses a language (`helps@1` of kind `pictures`,
 * docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md). Pure: JSON
 * in, documents out.
 */
import { bookOrder, withDeps, type HelpBookDoc, type HelpRow, type HelpsDoc, type KeyWordDoc, type MaterialDoc } from '@langquest-next/core';
import { byPlace, firstSentence, linkOf } from './aquiferNotes';
import { joinedLinks } from './aquiferUw';
import { htmlToMarkdown, parseHtml, type AquiferArticle } from './fiaAquifer';

type HtmlNode = ReturnType<typeof parseHtml>[number];

/** The lexicons: each one key-word list a language, a set of its own (its own pattern, which the app shows as the list's short name: "UBS Animals key word"), with its credit as its licence asks. */
export const UBS_LEXICONS = {
  fauna: {
    repo: 'UBSFaunaLexicon', pattern: 'UBS Animals', prefix: 'ubs-fauna', title: 'Animals in the Bible',
    credit: 'Animals in the Bible © 2025 United Bible Societies, CC BY-SA 4.0, adapted from All Creatures Great and Small: Living Things in the Bible by Edward R. Hope © 2005 United Bible Societies'
  },
  flora: {
    repo: 'UBSFloraLexicon', pattern: 'UBS Plants and Trees', prefix: 'ubs-flora', title: 'Plants and Trees in the Bible',
    credit: 'Plants and Trees in the Bible © 2025 United Bible Societies, CC BY-SA 4.0, adapted from Each According to its Kind: Plants and Trees in the Bible by Robert Koops © 2012 United Bible Societies'
  },
  realia: {
    repo: 'UBSRealiaLexicon', pattern: 'UBS Human-made Things', prefix: 'ubs-realia', title: 'Human-made Things in the Bible',
    credit: 'Human-made Things in the Bible © 2025 United Bible Societies, CC BY-SA 4.0, adapted from The Works of Their Hands: Man-made Things in the Bible by Ray Pritz © 2009 United Bible Societies'
  }
} as const;
export type UbsLexicon = keyof typeof UBS_LEXICONS;

/**
 * The languages Aquifer has the lexicons or the pictures in (its catalog,
 * 2026-12-03), by Aquifer's codes, with their names in English: the lexicons
 * are in English and Chinese, the pictures in all of them.
 */
export const UBS_LANGUAGES: Readonly<Record<string, string>> = {
  apd: 'Sudanese Arabic', arb: 'Arabic', bis: 'Bislama', eng: 'English', fra: 'French', hau: 'Hausa', hin: 'Hindi', ibo: 'Igbo',
  ind: 'Indonesian', por: 'Portuguese', rus: 'Russian', spa: 'Spanish', swh: 'Swahili', tpi: 'Tok Pisin', vie: 'Vietnamese',
  zhs: 'Chinese (Simplified)', zht: 'Chinese (Traditional)', zlm: 'Malay'
};

const languageNameOf = (lang: string) => UBS_LANGUAGES[lang] ?? lang;
const classOf = (n: HtmlNode) => (typeof n === 'string' ? '' : n.attrs['class'] ?? '');
const textOf = (n: HtmlNode): string => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const el = (tag: string, kids: HtmlNode[], attrs: Record<string, string> = {}): HtmlNode => ({ tag, attrs, kids });

/** "Hebrew דֹּב (dov): 1SA 17:34, …", the language in bold: one of an entry's words and its verses, as one line. */
function languageSet(n: Exclude<HtmlNode, string>): HtmlNode {
  const part = (cls: string) => n.kids.find((k) => classOf(k) === cls);
  const word = [part('thlex-lemma'), part('thlex-translit')].map((k) => (k ? textOf(k).replace(/\s+/g, ' ').trim() : '')).filter(Boolean).join(' ');
  const refs = part('thlex-refs');
  const language = part('thlex-language');
  return el('p', [...(language ? [el('b', [textOf(language).trim()]), ' '] : []), word, ...(refs ? [': ', textOf(refs).replace(/\s+/g, ' ').trim()] : [])]);
}

/**
 * An article's HTML as the key-word list keeps it: without its style sheet,
 * its title (the word itself), its pictures and its index; each of its words
 * in the original languages a line with its verses; a table a line a row;
 * and a link to another entry of the same lexicon a link to that word.
 */
function ubsNodes(nodes: readonly HtmlNode[], lexicon: string): HtmlNode[] {
  return nodes.flatMap((n, i): HtmlNode[] => {
    if (typeof n === 'string') return [n];
    // Versions named one after another ("RSV", "NEB") come with nothing between them.
    const prev = nodes[i - 1];
    if (n.tag === 'abbr' && typeof prev !== 'string' && prev?.tag === 'abbr') return [', ', ...ubsNodes([n], lexicon)];
    const cls = classOf(n);
    if (n.tag === 'style' || n.tag === 'h1' || n.tag === 'figure' || n.tag === 'nav' || n.tag === 'img') return [];
    if (cls === 'thlex-language-set') return [languageSet(n)];
    if (n.tag === 'tr') return [el('p', [n.kids.filter((k) => typeof k !== 'string').map((td) => textOf(td).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ')])];
    if (n.tag === 'a' && cls === 'thlex-xref') {
      // "4.10 Viper" reads "Viper". Human-made things name the entry only in the words: "1.1.8.3 Winnowing fork<REALIA:1.1.8.3>".
      const text = textOf(n).replace(/\s+/g, ' ').trim();
      const named = /\s*<([A-Z]+:[\d.]+)>$/.exec(text);
      const words = (named ? text.slice(0, named.index) : text).replace(/^\d+(\.\d+)*\s+(?=\S)/, '');
      const key = n.attrs['data-key'] || named?.[1];
      const same = n.attrs['data-collection'] ? n.attrs['data-collection'] === lexicon : !!named;
      return [same && key ? el('data', [words], { class: 'resource-ref', 'data-resource-code': lexicon, 'data-content-id': key }) : el('span', [words])];
    }
    return [{ ...n, kids: ubsNodes(n.kids, lexicon) }];
  });
}

/** An entry's names: "Cattle, cow, ox, bull"; a Chinese title without its "标题：" and the English in brackets after it. */
export function ubsTitle(title: string): string {
  return title.replace(/^\s*(标题|標題)\s*[:：]\s*/, '').replace(/\s*（[^（）]*[A-Za-z][^（）]*）\s*$/, '').trim();
}

/** The names to find an entry by: each of its names, without a note in brackets ("Clean animals (Deut 14:4–6)" is found by "Clean animals"). */
const namesOf = (term: string) => term.replace(/\s*[(（][^)）]*[)）]/g, '').split(/\s*[,，、;；]\s*/).map((s) => s.trim()).filter(Boolean);

/**
 * One entry as a key word; null for an article that is not an entry (the
 * introduction, a section's index, the glossary): an entry gives its words
 * in the original languages. It is linked to its verses in the 66 books; an
 * entry only in the deuterocanonical books ("Glue", Sirach 22:9) is found by
 * its name alone.
 */
export function ubsTerm(a: AquiferArticle, lexicon: string): KeyWordDoc | null {
  const term = ubsTitle(a.title ?? '');
  if (a.media_type !== 'Text' || !term) return null;
  const parsed = parseHtml(a.content ?? '');
  const hasWords = (ns: readonly HtmlNode[]): boolean => ns.some((n) => typeof n !== 'string' && (classOf(n) === 'thlex-language-sets' || hasWords(n.kids)));
  if (!hasWords(parsed)) return null;
  const nodes = ubsNodes(parsed, lexicon);
  const links = joinedLinks((a.associations?.passage ?? []).map(linkOf).filter((l): l is { ref: string } => !!l));
  // Every link to the same lexicon for now; the list makes a link to an article that is not an entry its words.
  const body = htmlToMarkdown(nodes, (code, id) => (code === lexicon ? id : null), { headings: true, emphasis: true }).replace(/^(#+ .*?)[ \t]*:[ \t]*$/gm, '$1');
  // The short meaning: the first sentence of what the article says, after its words and verses.
  const said = (ns: readonly HtmlNode[]): HtmlNode | undefined => {
    for (const n of ns) {
      if (typeof n === 'string') continue;
      if (classOf(n) === 'thlex-paragraphs' && textOf(n).trim()) return n;
      const inner = said(n.kids);
      if (inner) return inner;
    }
    return undefined;
  };
  const first = said(nodes);
  const gloss = firstSentence(first ? htmlToMarkdown([first], () => null, { emphasis: true }) : body);
  const names = namesOf(term);
  return { id: String(a.content_id), term, gloss, body, ...(names.length > 1 ? { match: names } : {}), ...(links.length ? { links } : {}) };
}

/** A file of a lexicon's articles as its entries: the importer reads a lexicon a file at a time, so it never holds all its HTML. */
export const ubsTerms = (key: UbsLexicon, articles: readonly AquiferArticle[]): KeyWordDoc[] =>
  articles.flatMap((a) => ubsTerm(a, UBS_LEXICONS[key].repo) ?? []);

/**
 * One language's lexicon as a key-word list ("Animals in the Bible
 * (English)"), its entries (`ubsTerms`) in the lexicon's order. Null when
 * the language has none.
 */
export function ubsLexiconList(key: UbsLexicon, lang: string, versification: string, terms: readonly KeyWordDoc[]) {
  const lexicon = UBS_LEXICONS[key];
  // A link to an article that is not an entry reads as its words.
  const kept = new Set(terms.map((t) => t.id));
  const linked = terms.map((t) => ({ ...t, body: t.body!.replace(/\[([^\]]+)\]\(#([^)]+)\)/g, (m, words: string, id: string) => (kept.has(id) ? m : words)) }));
  if (!linked.length) return null;
  const languageName = languageNameOf(lang);
  const name = `${lexicon.title} (${languageName})`;
  const description = `The ${{ fauna: 'animals', flora: 'plants and trees', realia: 'things people made' }[key]} of the Bible, each with its Hebrew, Aramaic or Greek words, the verses they are in and how to translate them, in ${languageName}. ${lexicon.credit}.`;
  const doc = withDeps<MaterialDoc>({
    format: 'material@1', kind: 'key_terms', title: name, language: lang, pattern: lexicon.pattern,
    source: `${lexicon.title} · ${languageName} · ${lexicon.credit}`, versification, terms: linked, deps: []
  });
  return { itemId: `${lexicon.prefix}.${lang}`, name, description, doc };
}

// ---- pictures ------------------------------------------------------------------------

/** UBS's pictures: one set of pictures on verses a language, a set of its own, with its credit as Aquifer's notice gives it. */
export const UBS_PICTURES = {
  repo: 'UBSImages', pattern: 'UBS Images', prefix: 'ubs-images', title: 'UBS Images',
  credit: 'UBS Images © United Bible Societies, Public Domain CC0 or CC BY-SA 4.0, adapted by Mission Mutual, CC BY-SA 4.0'
} as const;

/** UBS's repositories, in the order a language builds them: the lexicons, then the pictures. */
export const UBS_REPOS: readonly string[] = [...(Object.keys(UBS_LEXICONS) as UbsLexicon[]).map((k) => UBS_LEXICONS[k].repo), UBS_PICTURES.repo];

/** One picture: Aquifer's number for it, the same in every language (`reference_id`); its address; its English title; the verses it shows. */
export interface UbsPicture { id: string; url: string; title: string; links: { ref: string }[] }

/**
 * One English article of UBS's pictures as a picture; null for an article
 * with no picture or no verse to show it on. Its verses that follow on in a
 * chapter are one run ("1SA 17:34-36").
 */
export function ubsPicture(a: AquiferArticle): UbsPicture | null {
  const url = /<img\b[^>]*\bsrc=['"](https:\/\/[^'"\s]+)['"]/i.exec(a.content ?? '')?.[1];
  const title = (a.title ?? '').replace(/\s+/g, ' ').trim();
  const links = joinedLinks((a.associations?.passage ?? []).map(linkOf).filter((l): l is { ref: string } => !!l));
  if (a.media_type !== 'Image' || !url || !title || !links.length) return null;
  return { id: String(a.reference_id ?? a.content_id), url, title, links };
}

/**
 * UBS's own list of its pictures, each with its credit and licence (LAN-2,
 * 2026-12-15): Aquifer gives one credit for the whole set, but UBS gathered
 * many of the pictures from the web, each under its own licence ("© H. Zell,
 * CC BY-SA 3.0, via Wikimedia Commons"), and each must keep it.
 */
export const UBS_PICTURE_CREDITS = 'https://raw.githubusercontent.com/ubsicap/ubs-open-license/main/images/ubs-release.xml';

const XML_ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unXml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, name: string, dec?: string, hex?: string) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : XML_ENTITY[name.toLowerCase()] ?? m);

/** A picture's file name without its folder, its kind or its case ("WEB-0064_bear"): how UBS's list and Aquifer's addresses name the same picture. */
export const pictureFileKey = (urlOrName: string): string => (urlOrName.split(/[?#]/)[0]!.split('/').filter(Boolean).pop() ?? urlOrName).replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase();

/** Each picture's credit in UBS's list (`ubs-release.xml`), by `pictureFileKey`; a picture whose credit is empty is left out. */
export function ubsPictureCredits(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of xml.matchAll(/<BibleImage\b[\s\S]*?<\/BibleImage>/g)) {
    const file = /<FileName>([^<]+)<\/FileName>/.exec(m[0])?.[1]?.trim();
    const credit = /<Copyright>([^<]*)<\/Copyright>/.exec(m[0])?.[1];
    const text = credit ? unXml(credit).replace(/\s+/g, ' ').trim() : '';
    if (file && text) out.set(pictureFileKey(file), text);
  }
  return out;
}

/** The books with each picture's own credit on its rows, where UBS's list has one. */
export function withPictureCredits(books: readonly HelpBookDoc[], credits: ReadonlyMap<string, string>): HelpBookDoc[] {
  if (!credits.size) return [...books];
  return books.map((b) => ({
    ...b,
    rows: b.rows.map((r) => {
      const credit = r.picture ? credits.get(pictureFileKey(r.picture)) : undefined;
      return credit ? { ...r, pictureCredit: credit } : r;
    })
  }));
}

/** A row's picture, from its id: `"<picture>@<place>"`. */
export const pictureOfRow = (row: Pick<HelpRow, 'id'>): string => row.id.slice(0, row.id.indexOf('@'));

/**
 * The pictures as `helpBook@1`s, a book each, in Bible order: a row for each
 * run of verses a picture shows (its id `"<picture>@<place>"`), its title the
 * row's text, in the book's order.
 */
export function ubsPictureBooks(pictures: readonly UbsPicture[]): HelpBookDoc[] {
  const books = new Map<string, HelpRow[]>();
  for (const p of pictures) {
    for (const l of p.links) {
      const m = /^([1-4A-Z]{3}) (\d+:\d+(?:-\d+(?::\d+)?)?)$/.exec(l.ref);
      if (!m) continue;
      const rows = books.get(m[1]!) ?? [];
      const id = `${p.id}@${m[2]!}`;
      if (!rows.some((r) => r.id === id)) rows.push({ id, ref: m[2]!, text: p.title, picture: p.url });
      books.set(m[1]!, rows);
    }
  }
  return [...books].sort(([a], [b]) => bookOrder(a) - bookOrder(b)).map(([book, rows]) => ({ format: 'helpBook@1', book, rows: byPlace(rows), deps: [] }));
}

/**
 * The English pictures in another language: each row with the language's
 * title for its picture (`titles`, by picture), a picture the language has no
 * title for left out. A book left with no row is left out.
 */
export function ubsPictureBooksIn(english: readonly HelpBookDoc[], titles: ReadonlyMap<string, string>): HelpBookDoc[] {
  return english.flatMap((b) => {
    const rows = b.rows.flatMap((r) => {
      const title = titles.get(pictureOfRow(r));
      return title ? [{ ...r, text: title }] : [];
    });
    return rows.length ? [{ ...b, rows }] : [];
  });
}

/** A picture's copy in LangQuest's files, as a run's cursor keeps it: its hash, its format and its size; `['', '', 0]` for one that could not be copied. */
export type KeptPicture = [hash: string, format: string, bytes: number];

/** The format a picture is kept under, from its address ("…/baboon.JPEG" is `jpg`); null for one the file store does not keep. */
export function pictureFormat(url: string): string | null {
  let path: string;
  try { path = new URL(url).pathname; } catch { return null; }
  const ext = /\.([a-z0-9]{2,5})$/i.exec(path)?.[1]?.toLowerCase().replace(/^jpeg$/, 'jpg');
  return ext && ['jpg', 'png', 'webp', 'gif'].includes(ext) ? ext : null;
}

/** Each picture of the books with its address, once: what a run copies into LangQuest's files. */
export function picturesOfBooks(books: readonly HelpBookDoc[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of books) for (const r of b.rows) if (r.picture && !out.has(pictureOfRow(r))) out.set(pictureOfRow(r), r.picture);
  return out;
}

/**
 * The books with LangQuest's copy named on each row whose picture has one (`pictureFile`, by picture,
 * docs/offline-content-plan.md section 8): a phone keeps the copy with the passages the picture is on and passes
 * it to a teammate's phone. A picture that could not be copied keeps its address alone.
 */
export function withPictureFiles(books: readonly HelpBookDoc[], files: Readonly<Record<string, KeptPicture>>): HelpBookDoc[] {
  return books.map((b) => ({
    ...b,
    rows: b.rows.map((r) => {
      const f = r.picture ? files[pictureOfRow(r)] : undefined;
      return f && f[0] ? { ...r, pictureFile: { hash: f[0], format: f[1], ...(f[2] > 0 ? { bytes: f[2] } : {}) } } : r;
    })
  }));
}

/**
 * Each picture's title in one language, by picture, from the English
 * folder's `metadata.json` (its `article_metadata`, each English article with
 * its title in every language it is in).
 */
export function ubsPictureTitles(meta: unknown, lang: string): Map<string, string> {
  const out = new Map<string, string>();
  const articles = (meta as { article_metadata?: Record<string, { reference_id?: number | string; localizations?: Record<string, { title?: string }> }> })?.article_metadata ?? {};
  for (const a of Object.values(articles)) {
    const title = a?.localizations?.[lang]?.title?.replace(/\s+/g, ' ').trim();
    if (a?.reference_id !== undefined && title) out.set(String(a.reference_id), title);
  }
  return out;
}

/** One language's pictures as the item the library offers ("UBS Images (French)"): its books, and how many pictures they show. */
export function ubsPicturesSet(lang: string, versification: string, books: readonly { book: string; doc: string; rows: number }[], pictures: number) {
  const languageName = languageNameOf(lang);
  const name = `${UBS_PICTURES.title} (${languageName})`;
  const description = `Pictures of the animals, plants, places and things of the Bible, each on the verses it shows, titled in ${languageName}. ${UBS_PICTURES.credit}.`;
  const doc = withDeps<HelpsDoc>({
    format: 'helps@1', kind: 'pictures', title: name, description, language: lang, pattern: UBS_PICTURES.pattern,
    source: `${UBS_PICTURES.title} · ${languageName} · ${UBS_PICTURES.credit}`, versification,
    books: [...books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book)).map((b) => ({ book: b.book, doc: b.doc, rows: b.rows })),
    pictures, deps: []
  });
  return { itemId: `${UBS_PICTURES.prefix}.${lang}`, name, description, doc };
}
