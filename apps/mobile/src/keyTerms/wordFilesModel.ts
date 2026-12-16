import { mediaFileOf, parseRef, type KeyWordDoc } from '@langquest-next/core';

/**
 * The recordings of a key-word list's words that a kept passage takes along (docs/offline-content-plan.md section 8):
 * those of the words the list links to the passage's chapters. By chapter and not by verse: a list's own numbering
 * seldom moves a verse to another chapter, a word in the chapter is one the person is likely to meet, and reading
 * every link of every word against every kept passage's verses was too slow for something that runs with the app.
 * Pure, so it is tested (test/wordFilesModel.test.ts).
 */

/** A word's recording as the file store names it, with FIA's address beside it when the list names one. */
export interface WordFile { hash: string; format: string; url?: string }

/** A whole book's key in the index: a link that names no chapter. */
const WHOLE = '*';
/** Chapters one link may span: no book has more, and a link that says more is not read chapter by chapter. */
const CHAPTERS_MOST = 150;

/** A list's recordings by the chapters its words are linked to: "LUK 3", and "LUK *" for a word linked to a whole book. */
export function wordFilesByChapter(words: readonly KeyWordDoc[]): Map<string, WordFile[]> {
  const out = new Map<string, WordFile[]>();
  const add = (key: string, file: WordFile) => {
    const at = out.get(key);
    if (!at) out.set(key, [file]);
    else if (!at.some((f) => f.hash === file.hash)) at.push(file);
  };
  for (const w of words) {
    const stored = mediaFileOf(w.audio, 'audio', false);
    if (!stored) continue;
    const file: WordFile = { hash: stored.hash, format: stored.format, ...(w.audio?.url ? { url: w.audio.url } : {}) };
    for (const l of w.links ?? []) {
      if (!('ref' in l)) continue;
      const r = parseRef(l.ref);
      if (!r) continue;
      if (r.end.chapter - r.start.chapter >= CHAPTERS_MOST) { add(`${r.book} ${WHOLE}`, file); continue; }
      for (let c = r.start.chapter; c <= r.end.chapter; c++) add(`${r.book} ${c}`, file);
    }
  }
  return out;
}

/** The recordings a passage in these chapters of a book takes along, each once. */
export function wordFilesFor(index: ReadonlyMap<string, readonly WordFile[]>, book: string, chapters: readonly number[]): WordFile[] {
  const out = new Map<string, WordFile>();
  for (const key of [`${book} ${WHOLE}`, ...chapters.map((c) => `${book} ${c}`)]) {
    for (const f of index.get(key) ?? []) if (!out.has(f.hash)) out.set(f.hash, f);
  }
  return [...out.values()];
}
