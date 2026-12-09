/**
 * FIA's films in LangQuest's FIA guides (`npm run library:seed -- --fia-files <dir>`,
 * docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md, amended 2026-12-08).
 *
 * FIA's API names a film's sizes (`VideoAttachment`: 720p, 480p and the original) where it names a
 * picture's. A phone keeps neither: it keeps LangQuest's 360-line copy, which the `video-copies`
 * workflow makes once for each film (scripts/video-copies.ts) and keeps in the repository's
 * `video-copies` release, named by SHA-256, with `manifest.json` naming each copy by the film's
 * address. The Video Bible Dictionary names the same films by the same addresses, so a film a
 * guide and a dictionary both show is one copy on a phone.
 *
 * The seed reads that manifest, names each guide film's copy beside its address (`filmOf`), and
 * puts the copies the guides name into LangQuest's file store with FIA's other files.
 */
import type { LibraryDoc } from '@langquest-next/core';
import { videoCopiesOf, VIDEO_COPIES_RELEASE, type VideoCopies, type VideoCopy } from '../server/aquiferDict';

/** A film's copy by the film's address, as a guide names it; nothing for a film with no copy yet. */
export type FiaFilmOf = (url: string) => VideoCopy | undefined;

/** "https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4" is film "a183". */
export const filmId = (url: string): string | null => /\/media\/videos\/(a\d+)\//.exec(url)?.[1] ?? null;

/** A film by its id ("a183"), at the address its copy is named by: its 720-line file on FIA's store. */
export const filmUrl = (id: string): string => `https://s3.amazonaws.com/cbbt-er.public/media/videos/${id}/720p.mp4`;

/**
 * How a guide finds a film's copy: by the film's address, else by the film's id, so a guide that
 * names the film's 480-line file finds the copy made from its 720-line one.
 */
export function fiaFilmOf(copies: VideoCopies | null): FiaFilmOf {
  const byId = new Map<string, VideoCopy>();
  for (const [url, c] of Object.entries(copies?.videos ?? {})) {
    const id = filmId(url);
    if (id && !byId.has(id)) byId.set(id, c);
  }
  return (url) => {
    const c = copies?.videos[url];
    if (c) return c;
    const id = filmId(url);
    return id ? byId.get(id) : undefined;
  };
}

/** Where the release keeps a copy or its still picture. */
export const copyAddress = (release: string, f: { hash: string }, format: 'mp4' | 'jpg') => `${release.replace(/\/$/, '')}/${f.hash}.${format}`;

/** The copies and still pictures these guide films name, by their address in the release, with the hash each must have. */
export function copiesNamed(films: Iterable<string>, filmOf: FiaFilmOf, release: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const url of films) {
    const c = filmOf(url);
    if (!c) continue;
    out.set(copyAddress(release, c.mp4, 'mp4'), c.mp4.hash);
    if (c.jpg) out.set(copyAddress(release, c.jpg, 'jpg'), c.jpg.hash);
  }
  return out;
}

/** The release the copies are read from: VIDEO_COPIES_URL (a local folder served for a test), else the repository's. */
export const copiesRelease = (env: Record<string, string | undefined> = process.env) => env['VIDEO_COPIES_URL'] || VIDEO_COPIES_RELEASE;

/** The release's manifest, or null when it has none yet (no film has a copy). */
export async function readVideoCopies(release: string, get: typeof fetch = fetch): Promise<VideoCopies | null> {
  const res = await get(`${release.replace(/\/$/, '')}/manifest.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${release}/manifest.json: HTTP ${res.status}`);
  return videoCopiesOf(await res.json());
}

/** The addresses of the films guides show (`study@1` by `url`, `study@2` by its file's `url`), each once. */
export function guideFilms(documents: readonly { body: LibraryDoc }[]): Set<string> {
  const out = new Set<string>();
  for (const { body } of documents) {
    if (body.format === 'study@1') {
      for (const r of body.resources) for (const m of r.media ?? []) if (m.kind === 'video' && m.url) out.add(m.url);
    } else if (body.format === 'study@2') {
      for (const r of body.resources) for (const m of r.media ?? []) if (m.kind === 'video' && m.file.url) out.add(m.file.url);
    }
  }
  return out;
}
