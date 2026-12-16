// A film as a document names it, and the file a phone keeps or streams for it (useVideoSource.ts).
import { isStoredFormat, type StoredFile } from '../storage/storedFormat';

/** A film as a document names it: its address, its file or phone copy by hash, its still picture (address or hash). */
export interface FilmRef {
  url?: string;
  /** The film itself, kept by hash (a guide the team wrote). */
  hash?: string;
  /** The phone's copy (a dictionary's video): what a phone keeps and plays. */
  lowHash?: string;
  format?: string;
  poster?: string;
  seconds?: number;
}

export const HASH = /^[0-9a-f]{64}$/;

/** The film's file a phone keeps or streams: its phone copy, else the film when it is kept by hash. */
export function filmFile(film: FilmRef): StoredFile | null {
  if (film.lowHash) return { hash: film.lowHash, format: 'mp4' };
  const format = film.format ?? 'mp4';
  return film.hash && isStoredFormat(format) ? { hash: film.hash, format } : null;
}
