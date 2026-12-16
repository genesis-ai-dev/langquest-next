// What is still to fetch of a document this phone holds, as the download's
// list counts it (docs/offline-content-plan.md sections 2 and 8): of a
// key-word list or a book, only the files the passages take, and a file the
// document gives no size at the server's average. Apart from
// contentListModel.ts so it loads when a list first counts such a document
// (study/contentList.ts), not with the web app's first visit. The key-word and
// picture models it reads are the download's own, so a row counts what the
// download takes; shared with the download's chunks, they load with the
// first visit's common chunk (about 1.6 KB, apps/mobile/webBudget.json).
import { documentSizeOf, type ContentFile, type DocumentSize, type LibraryDoc } from '@langquest-next/core';
import { picturesByChapter, picturesFor } from '../helps/helpPicturesModel';
import { wordFilesByChapter, wordFilesFor } from '../keyTerms/wordFilesModel';
import { isStoredFormat } from '../storage/storedFormat';
import type { PassagePlace } from './contentListModel';

/**
 * The files of a document that the passages take (`passages`, their books and chapters), as a download takes them: of
 * a key-word list, LangQuest's copies of the recordings of the words linked to their chapters; of a book of notes or
 * pictures, LangQuest's copies of the pictures on them (keyTerms/wordFilesModel.ts, helps/helpPicturesModel.ts). By
 * hash. Null for another document, whose files all count.
 */
export function passageFiles(doc: LibraryDoc, passages: readonly PassagePlace[]): Set<string> | null {
  let files: { hash: string; format: string }[];
  if (doc.format === 'material@1') {
    const index = wordFilesByChapter(doc.terms ?? []);
    files = passages.flatMap((p) => wordFilesFor(index, p.book, p.chapters));
  } else if (doc.format === 'helpBook@1') {
    const index = picturesByChapter(doc);
    files = passages.flatMap((p) => picturesFor(index, p.book, p.chapters));
  } else return null;
  return new Set(files.filter((f) => isStoredFormat(f.format)).map((f) => f.hash));
}

/** A part of a document's size: its type, and its chapter where it has one. */
const partKey = (p: { type: string; chapter?: number | undefined }) => `${p.type}:${p.chapter ?? ''}`;

/**
 * What is still to fetch of a document this phone holds: none of its text, and of its files those the passages take
 * (`only`, from `passageFiles`; null: every one) that the phone lacks (`have`), each as large as the document says.
 * Where it says no size, a copy LangQuest keeps (a file with a hash) is as large as the average of what the server
 * sized of the same part of the document (`server`, from `library_sizes`), and that part's type is in `about`; a
 * file named only by its address keeps no size. Where this phone counts every file of a part the server counted (none
 * is here and none left out), the server's size of the part is taken as it is.
 */
export function heldDocSize(
  doc: LibraryDoc, have: (file: ContentFile) => boolean, only: ReadonlySet<string> | null, server?: DocumentSize | null
): { size: DocumentSize; about: Set<string> } {
  const average = new Map<string, number>();
  const theirs = new Map<string, DocumentSize['files'][number]>();
  for (const p of server?.files ?? []) {
    theirs.set(partKey(p), p);
    const sized = p.files - p.unsized;
    if (sized > 0 && p.bytes > 0) average.set(partKey(p), Math.max(1, Math.round(p.bytes / sized)));
  }
  const estimated = new Set<string>();
  const sizeOf = (f: ContentFile) => {
    const a = f.hash ? average.get(partKey(f)) : undefined;
    if (a !== undefined) estimated.add(partKey(f));
    return a;
  };
  const skip = (f: ContentFile) => have(f) || (only !== null && !(f.hash !== undefined && only.has(f.hash)));
  const size = documentSizeOf(doc, 0, sizeOf, skip);
  const files = size.files.map((p) => {
    const s = theirs.get(partKey(p));
    if (only !== null || !s || s.files !== p.files) return p;
    estimated.delete(partKey(p));
    return { ...p, bytes: s.bytes, unsized: s.unsized };
  });
  return { size: { ...size, files }, about: new Set(files.filter((p) => estimated.has(partKey(p))).map((p) => p.type)) };
}
