import { helpPlace, type HelpBookDoc } from '@langquest-next/core';

/**
 * The pictures on verses a kept passage takes along (docs/offline-content-plan.md section 8): of each set of pictures
 * its download includes, LangQuest's copies of the pictures on its chapters. By chapter and not by verse, as a
 * key-word list's recordings are (keyTerms/wordFilesModel.ts): the set's own numbering seldom moves a verse to
 * another chapter, and a picture in the chapter is one the person is likely to open. Pure, so it is tested
 * (test/helpPicturesModel.test.ts).
 */

/** A picture's copy as the file store names it, with its address beside it. */
export interface PictureFile { hash: string; format: string; url: string }

/** The copies a book of rows names, by the chapters its rows are on: "JHN 3". A row with no copy is left out. */
export function picturesByChapter(book: Pick<HelpBookDoc, 'book' | 'rows'>, into: Map<string, PictureFile[]> = new Map()): Map<string, PictureFile[]> {
  for (const r of book.rows) {
    if (!r.picture || !r.pictureFile) continue;
    const p = helpPlace(r.ref);
    if (!p || p.chapter === 'front') continue;
    const format = r.pictureFile.format === 'jpeg' ? 'jpg' : r.pictureFile.format;
    const file: PictureFile = { hash: r.pictureFile.hash, format, url: r.picture };
    const last = p.kind === 'verses' ? Math.min(p.endChapter, p.chapter + 150) : p.chapter;
    for (let c = p.chapter; c <= last; c++) {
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
