/**
 * What was built (build.ts), as the library documents the app reads
 * (packages/core libraryDocs.ts, helpDocs.ts). `media` gives each picture,
 * recording and video its stored file; one it does not know is left out, and
 * the count says so. The caller hashes and keeps the documents.
 */
import {
  bookOrder, parseRef, withDeps, type SourceBookDoc, type SourceDoc, type CollectionDoc, type HelpBookDoc, type HelpRow, type HelpsDoc, type KeyWordDoc, type KeyWordMedia, type LibraryDoc, type MaterialDoc,
  type MediaRef, type StudyDoc2
} from '@langquest-next/core';
import type { Built, BuiltGuide, BuiltNote } from './build';
import { kindOfFile } from './source';

export interface DocOptions {
  language: string;
  /** What readers see a guide is from: the organization's name. */
  source: string;
  license?: string;
  credit?: string;
  /** What joins the guides, notes and key words of one upload, and tells them from another's. */
  pattern: string;
  /** Hash of the numbering the passages are in. */
  versification: string;
  media(path: string): MediaRef | undefined;
}

export interface ContentDocs {
  bible: { name: string; doc: SourceBookDoc }[];
  guides: { ref: string; title: string; doc: StudyDoc2 }[];
  notes: HelpBookDoc[];
  questions: HelpBookDoc[];
  words: KeyWordDoc[];
}

const isVideo = (path: string) => kindOfFile(path.replace(/[?#].*$/, '')) === 'video';

function guideDoc(g: BuiltGuide, built: Built, o: DocOptions): StudyDoc2 {
  const terms = g.terms.flatMap((id) => { const w = built.words.find((x) => x.id === id); return w ? [w] : []; });
  return withDeps<StudyDoc2>({
    format: 'study@2', title: g.title, pattern: o.pattern, about: '', source: o.source, language: o.language, ref: g.ref, versification: o.versification,
    ...(o.license ? { license: o.license } : {}), ...(o.credit ? { credit: o.credit } : {}),
    steps: g.steps.map((s) => {
      const audio = s.recording ? o.media(s.recording) : undefined;
      return { id: s.id, title: s.title, text: joinBlocks(s.blocks.map((b) => b.md)), ...(audio ? { audio } : {}) };
    }),
    resources: [
      ...g.media.flatMap((m) => { const file = o.media(m.file); return file ? [{ ref: m.ref, kind: 'media' as const, title: m.title, media: [{ id: `${m.ref}-1`, kind: isVideo(m.file) ? 'video' as const : 'photo' as const, title: m.title, caption: '', file }] }] : []; }),
      ...terms.map((w) => ({ ref: w.id, kind: 'term' as const, title: w.term, ...(w.gloss ? { description: w.gloss } : {}) }))
    ],
    terms: terms.map((w) => { const audio = w.recording ? o.media(w.recording) : undefined; return { id: w.id, term: w.term, ...(w.gloss && w.body ? { hint: w.gloss } : {}), body: w.body ?? w.gloss, ...(audio ? { audio } : {}) }; }),
    deps: []
  });
}

/** Items of one list stay together; everything else has a blank line between. */
export function joinBlocks(blocks: readonly string[]): string {
  const item = (s: string | undefined) => !!s && /^(- |\d+\. )/.test(s);
  return blocks.map((b, i) => (i === 0 ? b : `${item(b) && item(blocks[i - 1]) ? '\n' : '\n\n'}${b}`)).join('');
}

function helpBooks(rows: readonly BuiltNote[]): HelpBookDoc[] {
  const books = new Map<string, HelpRow[]>();
  for (const n of rows) {
    books.set(n.book, [...(books.get(n.book) ?? []), { id: n.id, ref: n.ref, ...(n.title ? { title: n.title } : {}), ...(n.quote ? { quote: n.quote } : {}), text: n.text, ...(n.answer ? { answer: n.answer } : {}) }]);
  }
  return [...books].sort(([a], [b]) => bookOrder(a) - bookOrder(b)).map(([book, list]) => ({ format: 'helpBook@1', book, rows: list, deps: [] }));
}

export function contentDocs(built: Built, o: DocOptions): ContentDocs {
  return {
    bible: built.bible.map((b) => ({ name: b.name, doc: { format: 'sourceBook@1', book: b.book, chapters: b.chapters, deps: [] } })),
    guides: [...built.guides].sort((a, b) => order(a.ref) - order(b.ref)).map((g) => ({ ref: g.ref, title: g.title, doc: guideDoc(g, built, o) })),
    notes: helpBooks(built.notes),
    questions: helpBooks(built.questions),
    words: built.words.map((w) => {
      const audio = w.recording ? o.media(w.recording) : undefined;
      const media = w.media.flatMap((m): KeyWordMedia[] => { const file = o.media(m.file); return file ? [{ ...file, kind: isVideo(m.file) ? 'video' : 'picture', title: m.title }] : []; });
      return {
        id: w.id, term: w.term, gloss: w.gloss, ...(w.match.length ? { match: w.match } : {}), ...(w.body ? { body: w.body } : {}), ...(audio ? { audio } : {}),
        ...(w.refs.length ? { links: w.refs.map((ref) => ({ ref })) } : {}), ...(media.length ? { media } : {})
      };
    })
  };
}

const order = (ref: string): number => { const r = parseRef(ref); return r ? bookOrder(r.book) * 1e6 + r.start.chapter * 1000 + r.start.verse : 0; };

/**
 * The documents that hold the others, joined with what an earlier upload
 * published: a new guide, note book or word takes the place of the one it
 * has the same passage, book or id as, and the rest stay.
 */
export function collectionDoc(o: DocOptions & { title: string }, entries: readonly { ref: string; title: string; doc: string }[], was?: CollectionDoc | null): CollectionDoc {
  const now = new Set(entries.map((e) => e.ref));
  return withDeps<CollectionDoc>({
    format: 'collection@1', title: o.title, description: '', language: o.language, pattern: o.pattern, versification: o.versification,
    entries: [...(was?.versification === o.versification ? was.entries.filter((e) => !now.has(e.ref)) : []), ...entries].sort((a, b) => order(a.ref) - order(b.ref)), deps: []
  });
}

/** The Bible itself: its books, with the ones published before that this upload does not have. */
export function bibleDoc(
  o: Pick<DocOptions, 'language' | 'versification'> & { title: string; short: string; copyright: string }, books: readonly { book: string; name: string; doc: string }[], was?: SourceDoc | null
): SourceDoc {
  const now = new Set(books.map((b) => b.book));
  return withDeps<SourceDoc>({
    format: 'source@1', name: o.title, abbreviation: o.short, language: o.language, versification: o.versification, provider: { kind: 'library' }, offline: 'allowed',
    copyright: o.copyright ? { text: o.copyright } : {},
    books: [...(was?.versification === o.versification ? was.books.filter((b) => !now.has(b.book)) : []), ...books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book)), deps: []
  });
}

/** A book's rows with the ones published before that this upload does not have. */
export function joinedBook(book: HelpBookDoc, was?: HelpBookDoc | null): HelpBookDoc {
  const now = new Set(book.rows.map((r) => r.id));
  return was ? { ...book, rows: [...was.rows.filter((r) => !now.has(r.id)), ...book.rows] } : book;
}

export function helpsDoc(o: DocOptions & { title: string; kind: 'notes' | 'questions' }, books: readonly { book: string; doc: string; rows: number }[], was?: HelpsDoc | null): HelpsDoc {
  const now = new Set(books.map((b) => b.book));
  return withDeps<HelpsDoc>({
    format: 'helps@1', kind: o.kind, title: o.title, language: o.language, pattern: o.pattern, source: sourceLine(o), versification: o.versification,
    books: [...(was?.versification === o.versification ? was.books.filter((b) => !now.has(b.book)) : []), ...books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book)), deps: []
  });
}

export function wordsDoc(o: DocOptions & { title: string }, words: readonly KeyWordDoc[], was?: MaterialDoc | null): MaterialDoc {
  const now = new Set(words.map((w) => w.id));
  return withDeps<MaterialDoc>({
    format: 'material@1', kind: 'key_terms', title: o.title, language: o.language, pattern: o.pattern, source: sourceLine(o), versification: o.versification,
    terms: [...(was?.versification === o.versification ? (was.terms ?? []).filter((w) => !now.has(w.id)) : []), ...words], deps: []
  });
}

const sourceLine = (o: DocOptions) => [o.source, o.credit, o.license].filter(Boolean).join(' · ');

/** Every word and file name an app page can show of these documents: what the count looks a part up in. */
export function shownIn(doc: LibraryDoc | KeyWordDoc | HelpRow): string[] {
  const out: string[] = [];
  const skip = new Set(['format', 'pattern', 'versification', 'language', 'deps', 'id', 'kind', 'hash', 'lowHash', 'license', 'links']);
  const walk = (v: unknown, k: string) => {
    if (typeof v === 'string') { if (!skip.has(k)) out.push(v); }
    else if (Array.isArray(v)) for (const x of v) walk(x, k);
    else if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) if (!skip.has(kk)) walk(x, kk);
  };
  walk(doc, '');
  return out;
}
