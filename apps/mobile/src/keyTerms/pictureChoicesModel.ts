// The pictures and videos someone can put on a key word
// (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md): those
// the team's reference material has, found by their titles. A set of
// pictures (UBS's) gives each picture with LangQuest's copy of it; a
// dictionary of videos gives each video by its word, and its article (in a
// part of the dictionary) gives the film's copy. Nothing is chosen by the
// verses a word is in: a verse can have many pictures that have nothing to
// do with the word (Caleb, 2026-12-18). Pure, so it is tested
// (test/pictureChoicesModel.test.ts).
import {
  KEY_TERM_MEDIA_CREDIT_MAX, KEY_TERM_MEDIA_FORMATS, KEY_TERM_MEDIA_TITLE_MAX, searchForm,
  type DictionaryDoc, type DictionaryEntry, type HelpBookDoc, type KeyTermMedia, type KeyTermMediaWorkEvents
} from '@langquest-next/core';

/** What a word's media event says, less the word, its id and whether it is shown. */
export type MediaToPut = Omit<KeyTermMediaWorkEvents['v1.KeyTermMediaSet'], 'termId' | 'mediaId' | 'shown'>;

/** One picture or video to choose. */
export interface PictureChoice {
  /** A picture's file hash; a video's dictionary and word (`<item>:<word>`). */
  key: string;
  kind: 'picture' | 'video';
  title: string;
  /** The library item it comes from, and that item's name, shown under the title. */
  itemId: string;
  from: string;
  /** A picture: LangQuest's copy, its address and its credit. */
  picture?: { hash: string; format: string; url: string; credit: string };
  /** A video: its word in the dictionary and the part that holds its article. */
  film?: { wordId: string; part: string; credit: string };
}

const HASH = /^[0-9a-f]{64}$/;
const PICTURE_FORMATS: readonly string[] = KEY_TERM_MEDIA_FORMATS.picture;

const short = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);

/** A set of pictures as the sheet reads it: its item, its name, its credit and its books. */
export interface PictureSet { itemId: string; name: string; source: string; books: readonly Pick<HelpBookDoc, 'rows'>[] }

/** Every picture of these sets once (a picture on verses far apart has a row for each), by LangQuest's copy. */
export function pictureChoicesOf(sets: readonly PictureSet[]): PictureChoice[] {
  const out = new Map<string, PictureChoice>();
  for (const s of sets) {
    for (const b of s.books) {
      for (const r of b.rows) {
        const f = r.pictureFile;
        if (!r.picture || !f || !HASH.test(f.hash) || out.has(f.hash)) continue;
        const format = f.format === 'jpeg' ? 'jpg' : f.format;
        if (!PICTURE_FORMATS.includes(format) || !/^https:\/\/\S+$/.test(r.picture)) continue;
        out.set(f.hash, {
          key: f.hash, kind: 'picture', title: r.text.trim() || r.title || '', itemId: s.itemId, from: s.name,
          picture: { hash: f.hash, format, url: r.picture, credit: r.pictureCredit ?? s.source }
        });
      }
    }
  }
  return [...out.values()];
}

/** Every video of these dictionaries of videos, by its word. */
export function filmChoicesOf(dicts: readonly { itemId: string; name: string; dict: Pick<DictionaryDoc, 'kind' | 'words' | 'parts' | 'source'> }[]): PictureChoice[] {
  const out: PictureChoice[] = [];
  for (const d of dicts) {
    if (d.dict.kind !== 'videos') continue;
    for (const w of d.dict.words) {
      const part = d.dict.parts[w.p]?.doc;
      if (!part) continue;
      out.push({ key: `${d.itemId}:${w.id}`, kind: 'video', title: w.w, itemId: d.itemId, from: d.name, film: { wordId: w.id, part, credit: d.dict.source } });
    }
  }
  return out;
}

/**
 * The choices whose title has what was typed: a title that is it first, then one that starts with it, then one with
 * a word that starts with it, then (3 letters or more) one that has it anywhere; by title within each.
 */
export function findChoices(all: readonly PictureChoice[], typed: string, max = 40): PictureChoice[] {
  const q = searchForm(typed);
  if (!q) return [];
  const scored: [number, PictureChoice][] = [];
  for (const c of all) {
    const title = searchForm(c.title);
    if (title === q) scored.push([0, c]);
    else if (title.startsWith(q)) scored.push([1, c]);
    else if (` ${title.replace(/[^\p{L}\p{N}]+/gu, ' ')}`.includes(` ${q}`)) scored.push([2, c]);
    else if (q.length >= 3 && title.includes(q)) scored.push([3, c]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title)).slice(0, max).map(([, c]) => c);
}

/** What putting a picture of the reference material on a word says. */
export function pictureToPut(c: PictureChoice): MediaToPut | null {
  if (!c.picture) return null;
  const credit = c.picture.credit.trim();
  return {
    kind: 'picture', hash: c.picture.hash, format: c.picture.format, itemId: c.itemId, url: c.picture.url,
    title: short(c.title, KEY_TERM_MEDIA_TITLE_MAX), ...(credit ? { credit: short(credit, KEY_TERM_MEDIA_CREDIT_MAX) } : {})
  };
}

/** What putting a video of a dictionary on a word says, from its article; null when it has no phone copy to name. */
export function filmToPut(c: PictureChoice, entry: DictionaryEntry | null | undefined): MediaToPut | null {
  const v = entry?.video;
  if (!c.film || !v?.lowHash || !HASH.test(v.lowHash)) return null;
  const url = v.url && /^https:\/\/\S+$/.test(v.url) ? v.url : undefined;
  const poster = v.poster && (HASH.test(v.poster) || /^https:\/\/\S+$/.test(v.poster)) ? v.poster : undefined;
  const credit = c.film.credit.trim();
  return {
    kind: 'video', hash: v.lowHash, format: 'mp4', itemId: c.itemId, ...(url ? { url } : {}), ...(poster ? { poster } : {}),
    ...(v.seconds !== undefined && v.seconds >= 0 && v.seconds <= 86400 ? { seconds: Math.round(v.seconds) } : {}),
    title: short(entry?.headword || c.title, KEY_TERM_MEDIA_TITLE_MAX), ...(credit ? { credit: short(credit, KEY_TERM_MEDIA_CREDIT_MAX) } : {})
  };
}

/** A file of the team's own, as a word names it: its title is the file's name less its ending. */
export function ownToPut(kind: 'picture' | 'video', file: { hash: string; format: string }, name: string): MediaToPut {
  const title = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim();
  return { kind, hash: file.hash, format: file.format, title: short(title, KEY_TERM_MEDIA_TITLE_MAX) };
}

/** Whether a choice is on the word already: a picture by its file, a video by its dictionary and title. */
export function isOnWord(media: readonly KeyTermMedia[], c: PictureChoice): boolean {
  if (c.picture) return media.some((m) => m.hash === c.picture!.hash);
  return media.some((m) => m.kind === 'video' && m.itemId === c.itemId && searchForm(m.title) === searchForm(c.title));
}

/** Which folder a word's picture is in: the team's own in the language's files, the reference material's in the organization's. */
export const mediaStream = (m: Pick<KeyTermMedia, 'itemId'>, languageId: string, orgStream: string): string => (m.itemId ? orgStream : languageId);
