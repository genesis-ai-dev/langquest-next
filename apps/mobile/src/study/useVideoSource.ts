// Where a film plays from (a dictionary's video, a guide's film): its copy on
// this phone when it is here (kept with a passage, `lowHash`), else a link to
// stream LangQuest's copy from the file store, else the film's own address.
// Its still picture comes the same way, small, so a list of films shows each
// before any plays (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
// amended 2026-12-08).
import { ORG_STREAM } from '@langquest-next/core';
import { useCallback } from 'react';
import { streamUrl } from '../server/blobTransport';
import { isStoredFormat, type StoredFile } from '../storage/storedFormat';
import { useStudyFileUri } from './useStudyFileUri';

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

const HASH = /^[0-9a-f]{64}$/;

/** The film's file a phone keeps or streams: its phone copy, else the film when it is kept by hash. */
export function filmFile(film: FilmRef): StoredFile | null {
  if (film.lowHash) return { hash: film.lowHash, format: 'mp4' };
  const format = film.format ?? 'mp4';
  return film.hash && isStoredFormat(format) ? { hash: film.hash, format } : null;
}

export function useVideoSource(orgId: string | null | undefined, film: FilmRef): {
  poster: string | undefined;
  /** The copy on this phone, when it is here. */
  kept: string | undefined;
  /** A link to play it from, asked at the tap: the copy here, else a stream, else its own address. */
  start: () => Promise<string>;
} {
  const file = filmFile(film);
  const posterHash = film.poster && HASH.test(film.poster) ? film.poster : undefined;
  const poster = useStudyFileUri(orgId, posterHash ? { hash: posterHash, format: 'jpg' } : undefined, posterHash ? undefined : film.poster);
  // Only what is here already: a film is never downloaded whole just to be shown.
  const kept = useStudyFileUri(orgId, file ?? undefined, undefined, { fetch: false });
  const start = useCallback(async () => {
    if (kept.uri) return kept.uri;
    if (file && orgId) {
      try {
        return await streamUrl(orgId, ORG_STREAM, file);
      } catch (e) {
        if (!film.url) throw e;
      }
    }
    if (film.url) return film.url;
    throw new Error('This video has no file to play.'); // i18n-ignore: an internal error's message; the tile says it cannot play
  }, [kept.uri, file?.hash, file?.format, orgId, film.url]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by the file's hash
  return { poster: poster.uri, kept: kept.uri, start };
}
