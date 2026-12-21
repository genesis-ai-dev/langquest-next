import { mediaFileOf, parseRef, type KeyWordDoc, type KeyWordMedia } from '@langquest-next/core';
import { sameLanguage } from '../reference/languageCodesModel';

/**
 * The recordings and pictures of a key-word list's words that a kept passage takes along (docs/offline-content-plan.md
 * section 8): those of the words the list links to the passage's chapters. A picture is the phone's smaller copy
 * (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md); a video plays from the network when tapped,
 * and is kept only as the phone keeps every video (Videos on phones). By chapter and not by verse: a list's own numbering
 * seldom moves a verse to another chapter, a word in the chapter is one the person is likely to meet, and reading
 * every link of every word against every kept passage's verses was too slow for something that runs with the app.
 * Pure, so it is tested (test/wordFilesModel.test.ts).
 */

/** A word's recording or picture as the file store names it, with FIA's address beside it when the list names one. */
export interface WordFile { hash: string; format: string; url?: string }

/** A whole book's key in the index: a link that names no chapter. */
const WHOLE = '*';
/** Chapters one link may span: no book has more, and a link that says more is not read chapter by chapter. */
const CHAPTERS_MOST = 150;

/**
 * A list word's pictures and videos a team sees: those in no language (a photo of a jar), and those in one of the
 * team's languages (a map with French names, for a team that reads French), as material is (decision 84). No
 * languages given: all of them.
 */
export function mediaForTeam(media: readonly KeyWordMedia[] | undefined, languages?: readonly string[]): KeyWordMedia[] {
  return (media ?? []).filter((m) => !languages || !m.language || languages.some((l) => sameLanguage(l, m.language)));
}

/** A list's recordings and pictures by the chapters its words are linked to: "LUK 3", and "LUK *" for a word linked to a whole book. */
export function wordFilesByChapter(words: readonly KeyWordDoc[], languages?: readonly string[]): Map<string, WordFile[]> {
  const out = new Map<string, WordFile[]>();
  const add = (key: string, file: WordFile) => {
    const at = out.get(key);
    if (!at) out.set(key, [file]);
    else if (!at.some((f) => f.hash === file.hash)) at.push(file);
  };
  for (const w of words) {
    const files: WordFile[] = [];
    const stored = mediaFileOf(w.audio, 'audio', false);
    if (stored) files.push({ hash: stored.hash, format: stored.format, ...(w.audio?.url ? { url: w.audio.url } : {}) });
    for (const m of mediaForTeam(w.media, languages)) {
      if (m.kind !== 'picture') continue;
      const picture = mediaFileOf(m, 'image', true);
      // Its address is the whole picture's: beside the smaller copy it would fetch another file.
      if (picture) files.push({ hash: picture.hash, format: picture.format, ...(m.url && !m.lowHash ? { url: m.url } : {}) });
    }
    if (!files.length) continue;
    for (const l of w.links ?? []) {
      if (!('ref' in l)) continue;
      const r = parseRef(l.ref);
      if (!r) continue;
      const keys = r.end.chapter - r.start.chapter >= CHAPTERS_MOST ? [`${r.book} ${WHOLE}`]
        : Array.from({ length: r.end.chapter - r.start.chapter + 1 }, (_, i) => `${r.book} ${r.start.chapter + i}`);
      for (const key of keys) for (const file of files) add(key, file);
    }
  }
  return out;
}

/** The recordings and pictures a passage in these chapters of a book takes along, each once. */
export function wordFilesFor(index: ReadonlyMap<string, readonly WordFile[]>, book: string, chapters: readonly number[]): WordFile[] {
  const out = new Map<string, WordFile>();
  for (const key of [`${book} ${WHOLE}`, ...chapters.map((c) => `${book} ${c}`)]) {
    for (const f of index.get(key) ?? []) if (!out.has(f.hash)) out.set(f.hash, f);
  }
  return [...out.values()];
}
