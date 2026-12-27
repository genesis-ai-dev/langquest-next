import { helpPlace, type DictionaryPartDoc, type HelpBookDoc } from '@langquest-next/core';

/**
 * The pictures on verses a kept passage takes along (docs/offline-content-plan.md section 8): of each set of pictures
 * its download includes, LangQuest's copies of the pictures on its chapters. By chapter and not by verse, as a
 * key-word list's recordings are (keyTerms/wordFilesModel.ts): the set's own numbering seldom moves a verse to
 * another chapter, and a picture in the chapter is one the person is likely to open. Pure, so it is tested
 * (test/helpPicturesModel.test.ts).
 */

/** Files on verse helps. Only pictures have a public fallback address. */
export interface PictureFile { hash: string; format: string; url?: string }

/** A recorded article can sit in several books. Keep its file only where its references meet a kept chapter. */
export function articlesByChapter(part: DictionaryPartDoc, into: Map<string, PictureFile[]>): void {
  for (const e of part.entries) {
    if (!e.audio) continue;
    for (const ref of e.refs ?? []) {
      const [book, place] = ref.split(' ');
      if (book && place) picturesByChapter({ book, rows: [{ id: e.id, ref: place, text: '', audio: e.audio }] }, into);
    }
  }
}

/** The copies a book of rows names, by the chapters its rows are on: "JHN 3". A row with no copy is left out. */
export function picturesByChapter(book: Pick<HelpBookDoc, 'book' | 'rows'>, into: Map<string, PictureFile[]> = new Map()): Map<string, PictureFile[]> {
  for (const r of book.rows) {
    const source = r.audio ?? (r.picture && r.pictureFile ? r.pictureFile : null);
    if (!source) continue;
    const p = helpPlace(r.ref);
    if (!p || (p.chapter === 'front' && !r.audio)) continue;
    const format = source.format === 'jpeg' ? 'jpg' : source.format;
    const file: PictureFile = { hash: source.hash, format, ...(r.picture ? { url: r.picture } : {}) };
    const first = p.chapter === 'front' ? 1 : p.chapter;
    const last = p.kind === 'verses' ? Math.min(p.endChapter, first + 150) : first;
    for (let c = first; c <= last; c++) {
      const key = `${book.book} ${c}`;
      const at = into.get(key);
      if (!at) into.set(key, [file]);
      else if (!at.some((f) => f.hash === file.hash)) at.push(file);
    }
  }
  return into;
}

/** The copies a passage in these chapters of a book takes along, each once. */
export function picturesFor(index: ReadonlyMap<string, readonly PictureFile[]>, book: string, chapters: readonly number[]): PictureFile[] {
  const out = new Map<string, PictureFile>();
  for (const c of chapters) for (const f of index.get(`${book} ${c}`) ?? []) if (!out.has(f.hash)) out.set(f.hash, f);
  return [...out.values()];
}
