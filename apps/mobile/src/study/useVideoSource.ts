// Where a film plays from (a dictionary's video, a guide's film): its copy on
// this phone when it is here (kept with a passage, `lowHash`), else a link to
// stream LangQuest's copy from the file store, else the film's own address.
// Its still picture comes the same way, small, so a list of films shows each
// before any plays (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
// amended 2026-12-08).
import { ORG_STREAM } from '@langquest-next/core';
import { useCallback } from 'react';
import { streamUrl } from '../server/blobTransport';
import { useStudyFileUri } from './useStudyFileUri';
import { filmFile, HASH, type FilmRef } from './filmRef';

export function useVideoSource(orgId: string | null | undefined, film: FilmRef, streamId: string = ORG_STREAM): {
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
  const kept = useStudyFileUri(orgId, file ?? undefined, undefined, { fetch: false, streamId });
  const start = useCallback(async () => {
    if (kept.uri) return kept.uri;
    if (file && orgId) {
      try {
        return await streamUrl(orgId, streamId, file);
      } catch (e) {
        if (!film.url) throw e;
      }
    }
    if (film.url) return film.url;
    throw new Error('This video has no file to play.'); // i18n-ignore: an internal error's message; the tile says it cannot play
  }, [kept.uri, file?.hash, file?.format, orgId, film.url, streamId]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by the file's hash
  return { poster: poster.uri, kept: kept.uri, start };
}
