// Publishing an organization's own content (docs/own-content.md): each file
// the content names goes to the organization's guide files, then the
// documents to its library, then one version of each item, as the
// organization's own events. All of it runs again safely: a file and a
// document are named by what they hold, so what is there is not sent twice.
import {
  bibleDoc, buildContent, collectionDoc, contentDocs, fileName, helpsDoc, joinedBook, kindOfFile, wordsDoc,
  type BookNames, type ContentRules, type DocOptions, type GivenFile, type SourceFile
} from '@langquest-next/own-content';
import type { CollectionDoc, HelpBookDoc, HelpsDoc, LibraryDoc, MaterialDoc, MediaRef, SourceDoc } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { keepPicked, uploadGuideFile, type PickKind } from '../guides/files';
import { loadDocs, prepareDoc } from '../library/docStore';
import { newItemId } from '../library/model';
import type { useLibrary } from '../library/useLibrary';
import { putDocuments } from '../server/library';
import { isStoredFormat, type StoredFile } from '../storage/storedFile';
import { getBlobStore } from '../sync/blobs';
import { takenGuides } from './ownContentModel';

export type Holds = 'bible' | 'guides' | 'notes' | 'questions' | 'words';

export interface PublishAsk {
  files: readonly SourceFile[];
  media: ReadonlyMap<string, GivenFile>;
  rules: ContentRules;
  names: BookNames;
  /** Everything a document needs but its files. */
  options: Omit<DocOptions, 'media'>;
  /** The Bible's short name, its copyright line, and the hash of its numbering. */
  bible?: { short: string; copyright: string; versification: string };
  /** Each item's name, by what it holds: only these are published. */
  titles: Partial<Record<Holds, string>>;
  /** The items these rules published before. */
  items: Record<string, string>;
  /** Keep what an earlier upload published and this one does not have. */
  keep: boolean;
  share: boolean;
  onProgress: (done: number, total: number) => void;
}

/** The most text in one request: the documents of a long guide are 100 KB each. */
const BATCH_BYTES = 3_000_000;
const PICK: Partial<Record<string, PickKind>> = { picture: 'image', recording: 'audio', video: 'video' };

const storedOf = (ref: MediaRef): StoredFile[] => {
  const format = isStoredFormat(ref.format) ? ref.format : 'jpg';
  return [...(ref.hash ? [{ hash: ref.hash, format }] : []), ...(ref.lowHash && ref.lowHash !== ref.hash ? [{ hash: ref.lowHash, format: 'jpg' as const }] : [])];
};

/** One file to the organization's guide files, and how a document names it. */
async function sendFile(orgId: string, g: GivenFile): Promise<MediaRef> {
  const kind = PICK[kindOfFile(g.path)]!;
  const ref = await keepPicked(new File([await g.read()], fileName(g.path)), kind);
  const store = await getBlobStore();
  const stored = storedOf(ref);
  for (const f of stored) await uploadGuideFile(orgId, f, store);
  // The server has it: a thousand recordings do not stay in the browser.
  store.remove(stored);
  return ref;
}

async function eachOf<T>(list: readonly T[], at: number, run: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: at }, async () => { while (next < list.length) await run(list[next++]!); }));
}

/** The documents, many in a request; what each depends on is there already. */
async function sendDocs(orgId: string, docs: readonly LibraryDoc[], sent: (n: number) => void): Promise<string[]> {
  const ready = await Promise.all(docs.map((d) => prepareDoc(d)));
  for (let i = 0; i < ready.length;) {
    let bytes = 0, n = i;
    while (n < ready.length && n - i < 200 && (n === i || bytes + ready[n]!.text.length < BATCH_BYTES)) bytes += ready[n++]!.text.length;
    const { error } = await putDocuments(orgId, ready.slice(i, n).map((r) => r.text));
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    sent(n - i);
    i = n;
  }
  return ready.map((r) => r.hash);
}

/** Publishes, and answers the items by what they hold. */
export async function publishContent(lib: ReturnType<typeof useLibrary>, a: PublishAsk): Promise<Record<string, string>> {
  const built = buildContent(a.files, a.rules, a.names);
  // Only the files a document names are sent.
  const named = new Set<string>();
  const wanted = (d: ReturnType<typeof contentDocs>) => [...(a.titles.guides ? d.guides : []), ...(a.titles.words ? d.words : [])];
  wanted(contentDocs(built, { ...a.options, media: (path) => { if (a.media.has(path)) named.add(path); return undefined; } }));
  const refs = new Map<string, MediaRef>();
  const plain = contentDocs(built, { ...a.options, media: () => undefined });
  const total = named.size + (a.titles.guides ? plain.guides.length : 0) + (a.titles.bible ? plain.bible.length : 0) + 1;
  let done = 0;
  const step = (n = 1) => { done += n; a.onProgress(done, total); };
  a.onProgress(0, total);
  await eachOf([...named], 4, async (path) => { refs.set(path, await sendFile(lib.orgId, a.media.get(path)!)); step(); });

  const { docs } = takenGuides(contentDocs(built, { ...a.options, media: (path) => refs.get(path) ?? (/^https:\/\//.test(path) ? { url: path } : undefined) }));
  const items: Record<string, string> = { ...a.items };
  const itemId = (holds: Holds) => (items[holds] ??= newItemId(a.titles[holds]!, Crypto.randomUUID()));
  const before = async <T extends LibraryDoc>(holds: Holds): Promise<T | null> => {
    const hash = a.keep && items[holds] ? lib.item(items[holds])?.current : null;
    return hash ? ((await loadDocs(lib.orgId, [hash], { deps: false })).get(hash) as T | undefined) ?? null : null;
  };
  const made: { holds: Holds; doc: LibraryDoc }[] = [];
  if (a.titles.bible && a.bible && docs.bible.length) {
    const hashes = await sendDocs(lib.orgId, docs.bible.map((b) => b.doc), step);
    made.push({ holds: 'bible', doc: bibleDoc({ ...a.bible, language: a.options.language, title: a.titles.bible }, docs.bible.map((b, i) => ({ book: b.doc.book, name: b.name, doc: hashes[i]! })), await before<SourceDoc>('bible')) });
  }
  if (a.titles.guides && docs.guides.length) {
    const hashes = await sendDocs(lib.orgId, docs.guides.map((g) => g.doc), step);
    made.push({ holds: 'guides', doc: collectionDoc({ ...a.options, media: () => undefined, title: a.titles.guides }, docs.guides.map((g, i) => ({ ref: g.ref, title: g.title, doc: hashes[i]! })), await before<CollectionDoc>('guides')) });
  }
  for (const kind of ['notes', 'questions'] as const) {
    const title = a.titles[kind];
    if (!title || !docs[kind].length) continue;
    const was = await before<HelpsDoc>(kind);
    const had = await loadDocs(lib.orgId, (was?.books ?? []).filter((b) => docs[kind].some((d) => d.book === b.book)).map((b) => b.doc), { deps: false });
    const books = docs[kind].map((b) => joinedBook(b, had.get(was?.books.find((x) => x.book === b.book)?.doc ?? '') as HelpBookDoc | undefined));
    const hashes = await sendDocs(lib.orgId, books, () => undefined);
    made.push({ holds: kind, doc: helpsDoc({ ...a.options, media: () => undefined, title, kind }, books.map((b, i) => ({ book: b.book, doc: hashes[i]!, rows: b.rows.length })), was) });
  }
  if (a.titles.words && docs.words.length) {
    made.push({ holds: 'words', doc: wordsDoc({ ...a.options, media: () => undefined, title: a.titles.words }, docs.words, await before<MaterialDoc>('words')) });
  }
  const hashes = await sendDocs(lib.orgId, made.map((m) => m.doc), () => undefined);
  await lib.publishHeld(made.map((m, i) => ({ itemId: itemId(m.holds), kind: 'material' as const, name: a.titles[m.holds]!, description: '', docHash: hashes[i]! })), a.share);
  step();
  return items;
}
