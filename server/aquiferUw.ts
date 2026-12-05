/**
 * unfoldingWord's Translation Notes, Words and Questions as Bible Aquifer
 * publishes them, into library documents (docs/publisher-imports.md,
 * importer `aquifer-uw`). The repositories are under Aquifer's GitHub owner,
 * one folder per language:
 *
 * - `UWTranslationNotes`: one JSON file a book (`json/65.content.json` is
 *   Jude); each note is on the words of a verse, headed by the words it is
 *   about, in the original language and then in a translation; the book's and
 *   each chapter's introduction are notes too ("65000000", "65001000");
 * - `UWTranslationWords`: an article a word ("aaron"), by run of the
 *   alphabet (`json/001.content.json`), each linked to the verses it is in;
 * - `UWTranslationQuestions`: one JSON file a book; each question is on a
 *   verse, in bold, with its answer after it.
 *
 * The notes become one set of notes a language (`helps@1`, decision
 * 2026-12-02-notes-on-verses-are-a-set-of-books), a big book in parts by
 * chapter, and the questions a set of questions; the words become a
 * key-word list (decision 172). Pure: JSON in, documents out.
 */
import { bookOrder, withDeps, type HelpBookDoc, type HelpRow, type HelpsDoc, type MaterialDoc } from '@langquest-next/core';
import { byPlace, keyWordTerms, notePlace } from './aquiferNotes';
import { htmlToMarkdown, parseHtml, type AquiferArticle } from './fiaAquifer';

/** The repositories, by what each holds. */
export const UW_REPOS = { notes: 'UWTranslationNotes', words: 'UWTranslationWords', questions: 'UWTranslationQuestions' } as const;

/** The work, the same in every language: its notes, its words and its questions are each one set chosen with a language (decision 84). */
export const UW_PATTERN = 'UW';

/**
 * The languages Aquifer publishes the notes, the words or the questions in
 * (its catalog, 2026-12-03), by Aquifer's own codes, with their names in
 * English. Persian has 1,816 of English's 91,778 notes; Swahili has the
 * words only, Nepali the questions only.
 */
export const UW_LANGUAGES: Readonly<Record<string, string>> = {
  eng: 'English', arb: 'Arabic', fas: 'Persian', fra: 'French', guj: 'Gujarati', hin: 'Hindi', ind: 'Indonesian', nep: 'Nepali',
  por: 'Portuguese', spa: 'Spanish', swh: 'Swahili', zht: 'Chinese (Traditional)'
};

/** A book part's size at most, in bytes of JSON: English Psalms is 8,212 notes, about 4 MB, so it comes in parts a phone fetches as a passage needs them. */
export const PART_BYTES = 600_000;

const languageNameOf = (lang: string) => UW_LANGUAGES[lang] ?? lang;

/**
 * Who a language's notes or words are from and their licence, as the
 * licence asks: unfoldingWord's English, adapted into other languages by
 * Mission Mutual, or by the publisher Aquifer's catalog names (Persian:
 * Transform Iran).
 */
export function uwCredit(work: 'Translation Notes' | 'Translation Words' | 'Translation Questions', lang: string, publisher: string | null | undefined): string {
  const original = `unfoldingWord® ${work} © 2022 unfoldingWord, CC BY-SA 4.0`;
  if (lang === 'eng') return original;
  const by = !publisher || publisher === 'unfoldingWord' ? 'Mission Mutual' : publisher;
  return `${original}, adapted into ${languageNameOf(lang)} by ${by}`;
}

// ---- notes ---------------------------------------------------------------------------

type HtmlNode = ReturnType<typeof parseHtml>[number];

/** A paragraph whose words are all bold: how a note quotes the words it is about. */
function boldParagraph(n: HtmlNode): boolean {
  if (typeof n === 'string' || n.tag !== 'p') return false;
  const plainOnly = (kids: HtmlNode[]): boolean => kids.every((k) =>
    typeof k === 'string' ? !k.trim() : k.tag === 'strong' || k.tag === 'b' || (k.tag === 'span' && plainOnly(k.kids)));
  return plainOnly(n.kids) && words(n).trim() !== '';
}

const words = (n: HtmlNode): string => (typeof n === 'string' ? n : n.kids.map(words).join(''));

/** "“a servant of Jesus Christ”" -> "a servant of Jesus Christ". */
const unquote = (s: string) => s.replace(/\s+/g, ' ').replace(/^["'“”‘’«»„\s]+|["'“”‘’«»„\s]+$/g, '').trim();

/**
 * A note as a row's quote and text. A note on a verse starts with the words
 * it is about in bold, the original language's and then a translation's; the
 * translation's (else the original's) are its quote. The rest is its text,
 * as markdown; its pointers to Translation Academy keep their words.
 */
export function uwNote(html: string): { quote?: string; text: string } | null {
  const nodes = parseHtml(html).filter((n) => typeof n !== 'string' || n.trim() !== '');
  const lead: string[] = [];
  while (lead.length < 2 && nodes.length && boldParagraph(nodes[0]!)) lead.push(unquote(words(nodes.shift()!)));
  const text = htmlToMarkdown(nodes, () => null, { headings: true, emphasis: true });
  if (!text) return null;
  const quote = lead[1] || lead[0];
  return { ...(quote ? { quote } : {}), text };
}

/**
 * A question as a row's text and answer: the question is its first
 * paragraph, in bold; the rest is its answer, as markdown. Null without a
 * question.
 */
export function uwQuestion(html: string): { text: string; answer?: string } | null {
  const nodes = parseHtml(html).filter((n) => typeof n !== 'string' || n.trim() !== '');
  if (!nodes.length || !boldParagraph(nodes[0]!)) return null;
  const text = words(nodes.shift()!).replace(/\s+/g, ' ').trim();
  const answer = htmlToMarkdown(nodes, () => null, { headings: true, emphasis: true });
  return { text, ...(answer ? { answer } : {}) };
}

const bytesOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

interface Found { row: HelpRow; number?: number; nth?: number }

/**
 * The notes on the same words in unfoldingWord's order, which follows the
 * verse's words: by unfoldingWord's own note number when each has one (it is
 * the English note's, so the same in every language), else by the "(#3)" each
 * title ends with, else as Aquifer's file has them (not in that order: English
 * Jude 1:1 starts with its third note).
 */
function inVerseOrder(found: readonly Found[]): HelpRow[] {
  const groups = new Map<string, Found[]>();
  for (const f of found) groups.set(f.row.ref, [...(groups.get(f.row.ref) ?? []), f]);
  return [...groups.values()].flatMap((g) => {
    const by = g.every((f) => f.number !== undefined) ? (f: Found) => f.number! : g.every((f) => f.nth !== undefined) ? (f: Found) => f.nth! : null;
    return (by ? [...g].sort((x, y) => by(x) - by(y)) : g).map((f) => f.row);
  });
}

/** The chapter a row's place is in, the book's introduction with chapter 1. */
const chapterOf = (ref: string) => (ref.startsWith('front:') ? 1 : Number(/^(\d+)/.exec(ref)?.[1] ?? 1));

/**
 * One book's notes as `helpBook@1`s: its introduction and each chapter's
 * first, then each note where it starts. A book over `PART_BYTES` comes in
 * parts by runs of whole chapters (the book's introduction in the first),
 * each with the chapters it holds. Empty when the book has no note with words.
 */
export const uwNotesBook = (book: string, articles: readonly AquiferArticle[], partBytes = PART_BYTES) => uwBook(book, articles, uwNote, partBytes);

/** One book's questions as `helpBook@1`s, as its notes are (`uwNotesBook`): each question where it is asked, with its answer. */
export const uwQuestionsBook = (book: string, articles: readonly AquiferArticle[], partBytes = PART_BYTES) => uwBook(book, articles, uwQuestion, partBytes);

function uwBook(book: string, articles: readonly AquiferArticle[], rowOf: (html: string) => Omit<HelpRow, 'id' | 'ref'> | null, partBytes: number): { doc: HelpBookDoc; chapters?: [number, number] }[] {
  const found: Found[] = [];
  const seen = new Set<string>();
  for (const a of articles) {
    const id = String(a.content_id);
    if (a.media_type !== 'Text' || seen.has(id)) continue;
    const place = notePlace(a);
    const note = place?.book === book ? rowOf(a.content) : null;
    if (!place || !note) continue;
    seen.add(id);
    const nth = /\(#(\d+)\)\s*$/.exec(a.title ?? '')?.[1];
    found.push({
      row: { id, ref: place.ref, ...note },
      ...(typeof a.reference_id === 'number' ? { number: a.reference_id } : {}),
      ...(nth ? { nth: Number(nth) } : {})
    });
  }
  const sorted = byPlace(inVerseOrder(found));
  if (!sorted.length) return [];
  if (bytesOf(sorted) <= partBytes) return [{ doc: { format: 'helpBook@1', book, rows: sorted, deps: [] } }];
  const chapters = new Map<number, HelpRow[]>();
  for (const r of sorted) chapters.set(chapterOf(r.ref), [...(chapters.get(chapterOf(r.ref)) ?? []), r]);
  const parts: { rows: HelpRow[]; first: number; last: number; bytes: number }[] = [];
  for (const [chapter, list] of [...chapters].sort(([a], [b]) => a - b)) {
    const bytes = bytesOf(list);
    const open = parts[parts.length - 1];
    if (open && open.bytes + bytes <= partBytes) {
      open.rows.push(...list);
      open.last = chapter;
      open.bytes += bytes;
    } else {
      parts.push({ rows: [...list], first: chapter, last: chapter, bytes });
    }
  }
  return parts.map((p) => ({ doc: { format: 'helpBook@1', book, rows: p.rows, deps: [] }, chapters: [p.first, p.last] }));
}

type SetBook = { book: string; doc: string; rows: number; chapters?: [number, number] };

/** One language's notes as the item the library offers ("unfoldingWord® Translation Notes (English)"), its books in Bible order. */
export function uwNotesSet(lang: string, versification: string, credit: string, books: readonly SetBook[]) {
  const languageName = languageNameOf(lang);
  return uwSet('uwtn', 'notes', 'Translation Notes', lang, versification, credit, books,
    `Notes for translators on the words of each verse: what they mean and ways to translate them, with each book's and chapter's introduction, in ${languageName}. ${credit}.`);
}

/** One language's questions as the item the library offers ("unfoldingWord® Translation Questions (English)"), its books in Bible order. */
export function uwQuestionsSet(lang: string, versification: string, credit: string, books: readonly SetBook[]) {
  const languageName = languageNameOf(lang);
  return uwSet('uwtq', 'questions', 'Translation Questions', lang, versification, credit, books,
    `Questions on each passage, with their answers, to check that a translation says what the Bible says, in ${languageName}. ${credit}.`);
}

function uwSet(prefix: string, kind: HelpsDoc['kind'], work: string, lang: string, versification: string, credit: string, books: readonly SetBook[], description: string) {
  const languageName = languageNameOf(lang);
  const name = `unfoldingWord® ${work} (${languageName})`;
  const doc = withDeps<HelpsDoc>({
    format: 'helps@1', kind, title: name, description, language: lang, pattern: UW_PATTERN,
    source: `unfoldingWord® ${work} · ${languageName} · ${credit}`, versification,
    books: [...books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book) || (a.chapters?.[0] ?? 0) - (b.chapters?.[0] ?? 0))
      .map((b) => ({ book: b.book, doc: b.doc, rows: b.rows, ...(b.chapters ? { chapters: b.chapters } : {}) })),
    deps: []
  });
  return { itemId: `${prefix}.${lang}`, name, description, doc };
}

// ---- words ---------------------------------------------------------------------------

/**
 * Each article's id in the list: its index name as a slug ("priest priesthood"
 * -> "priest-priesthood"), else its content id; a second article with the same
 * name ("generation" is a key term and another word) adds its content id.
 * Index names are each language's own, so ids are only the list's.
 */
export function wordIds(articles: readonly AquiferArticle[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const a of articles) {
    const contentId = String(a.content_id);
    if (out.has(contentId)) continue;
    const slug = (a.index_reference ?? '').trim().toLowerCase().replace(/\s+/g, '-');
    let id = /^[a-z0-9][a-z0-9-]{0,80}$/.test(slug) ? slug : contentId;
    if (used.has(id)) id = `${id}-${contentId}`;
    used.add(id);
    out.set(contentId, id);
  }
  return out;
}

/**
 * A word's article with only what the list takes from it. Most of Aquifer's
 * JSON for the words is what each is linked to (14 of English's 17 MB), so a
 * step keeps only each verse's first and last, not the rest, while it reads
 * the other files.
 */
export function wordArticle(a: AquiferArticle): AquiferArticle {
  const passage = (a.associations?.passage ?? []).flatMap((p) => (p.start_ref ? [{ start_ref: p.start_ref, ...(p.end_ref ? { end_ref: p.end_ref } : {}) }] : []));
  return {
    content_id: String(a.content_id), title: a.title, media_type: a.media_type, content: a.content,
    ...(a.index_reference !== undefined ? { index_reference: a.index_reference } : {}), associations: { passage }
  };
}

/** A list whose every item starts with a bold "9:15": the Bible stories' frames a word is in, which a Bible's translators do not have. */
const storyFrames = (n: HtmlNode | undefined) => typeof n !== 'string' && n?.tag === 'ul' && n.kids.some((k) => typeof k !== 'string') &&
  n.kids.every((li) => typeof li === 'string' ? !li.trim() : /^\s*\d+:\d+\s*$/.test(words(li.kids.find((k) => typeof k !== 'string' || k.trim()) ?? '')));

/**
 * An article without its title (the list shows the word above it, and
 * Gujarati's list is over the server's 4 MB with it) and without its section
 * on the Bible stories (its heading and its list of frames).
 */
function withoutStories(html: string): HtmlNode[] {
  const nodes = parseHtml(html).filter((n) => typeof n !== 'string' || n.trim() !== '');
  const first = nodes[0];
  if (first && typeof first !== 'string' && first.tag === 'h1') nodes.shift();
  return nodes.filter((n, i) => !storyFrames(n) && !(typeof n !== 'string' && /^h[1-4]$/.test(n.tag) && storyFrames(nodes[i + 1])));
}

/** "LEV 16:1", "LEV 16:2", "LEV 16:3" -> "LEV 16:1-3": a word's verses in Bible order, verses that follow on in a chapter as one link. */
export function joinedLinks(links: readonly { ref: string }[]): { ref: string }[] {
  const read = links.flatMap((l) => {
    const m = /^([1-4A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/.exec(l.ref);
    return m ? [{ book: m[1]!, chapter: Number(m[2]), verse: Number(m[3]), end: Number(m[4] ?? m[3]) }] : [];
  });
  const other = links.filter((l) => !/^([1-4A-Z]{3}) (\d+):(\d+)(?:-(\d+))?$/.test(l.ref));
  read.sort((a, b) => bookOrder(a.book) - bookOrder(b.book) || a.chapter - b.chapter || a.verse - b.verse);
  const out: { book: string; chapter: number; verse: number; end: number }[] = [];
  for (const r of read) {
    const last = out[out.length - 1];
    if (last && last.book === r.book && last.chapter === r.chapter && r.verse <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return [...out.map((r) => ({ ref: `${r.book} ${r.chapter}:${r.verse}${r.end > r.verse ? `-${r.end}` : ''}` })), ...other];
}

/**
 * One language's Translation Words as a key-word list ("unfoldingWord®
 * Translation Words (English)"): each article a word ("priest, priesthood",
 * found by either form), its first sentence the short meaning, the article
 * its meaning (a word it names links to that word; the Bible stories' frames
 * left out), and the verses it is in its links. Null when the language has
 * none.
 */
export function uwWordsList(lang: string, versification: string, credit: string, articles: readonly AquiferArticle[]) {
  const languageName = languageNameOf(lang);
  const ids = wordIds(articles);
  // French titles carry a heading's "# " ("# Compagnon").
  const named = articles.map((a) => ({ ...a, title: (a.title ?? '').replace(/^#+\s*/, '').trim() }));
  const body = (a: AquiferArticle) => htmlToMarkdown(withoutStories(a.content), (code, contentId) => (code === UW_REPOS.words ? ids.get(contentId) ?? null : null), { headings: true, emphasis: true });
  const terms = keyWordTerms(named, (a) => ids.get(String(a.content_id))!, body).map((t) => {
    const forms = t.term.split(/\s*[,،、，]\s*/).filter(Boolean);
    return { ...t, ...(forms.length > 1 ? { match: forms } : {}), ...(t.links ? { links: joinedLinks(t.links.flatMap((l) => ('ref' in l ? [l] : []))) } : {}) };
  });
  if (!terms.length) return null;
  const name = `unfoldingWord® Translation Words (${languageName})`;
  const description = `The key words of the Bible, each with what it means, ways to translate it and the verses it is in, in ${languageName}. ${credit}.`;
  const doc = withDeps<MaterialDoc>({
    format: 'material@1', kind: 'key_terms', title: name, language: lang, pattern: UW_PATTERN,
    source: `unfoldingWord® Translation Words · ${languageName} · ${credit}`, versification, terms, deps: []
  });
  return { itemId: `uwtw.${lang}`, name, description, doc };
}
