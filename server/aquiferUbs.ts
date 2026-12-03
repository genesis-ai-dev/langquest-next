/**
 * The United Bible Societies' three thematic lexicons as Bible Aquifer
 * publishes them, into library documents (docs/publisher-imports.md,
 * importer `aquifer-ubs`): "Animals in the Bible" (`UBSFaunaLexicon`),
 * "Plants and Trees in the Bible" (`UBSFloraLexicon`) and "Human-made Things
 * in the Bible" (`UBSRealiaLexicon`), in English and in Chinese. Each
 * repository has a folder a language, its articles in JSON files listed by
 * the folder's `metadata.json`; an entry ("Cattle, cow, ox, bull") gives the
 * Hebrew, Aramaic and Greek words with their verses, then what the thing is
 * and how to translate it.
 *
 * Each lexicon becomes a key-word list a language (decision 172,
 * docs/decisions/2026-12-03-ubs-lexicons-are-key-word-lists.md), as
 * Aquifer's profiles of people do: an entry a word, found by each of its
 * names, linked to its verses. Pure: JSON in, documents out.
 */
import { withDeps, type KeyWordDoc, type MaterialDoc } from '@langquest-next/core';
import { firstSentence, linkOf } from './aquiferNotes';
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

/** The languages Aquifer has the lexicons in (its catalog, 2026-12-03), by Aquifer's codes, with their names in English. */
export const UBS_LANGUAGES: Readonly<Record<string, string>> = { eng: 'English', zhs: 'Chinese (Simplified)', zht: 'Chinese (Traditional)' };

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
