// The files a passage's videos are, and what a set of them comes to
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md).
// Pure, so it is tested (test/keptVideosModel.test.ts).
import type { DictionaryEntry, VideoDownloads } from '@langquest-next/core';

/** A video's phone copy as the blob store names it, with its size and length, and its still picture's hash. */
export interface VideoFile { hash: string; format: 'mp4'; bytes: number; seconds: number; poster?: string }

/** A set of passages' videos by passage, and whether every one has been looked up. */
export interface KeptVideos { byUnit: Map<string, VideoFile[]>; ready: boolean }

const HASH = /^[0-9a-f]{64}$/;

/** The phone copies these articles name, each once (the same film in two languages of a dictionary is one). */
export function videoFilesOf(entries: readonly (DictionaryEntry | null | undefined)[]): VideoFile[] {
  const out = new Map<string, VideoFile>();
  for (const e of entries) {
    const v = e?.video;
    if (!v?.lowHash || out.has(v.lowHash)) continue;
    out.set(v.lowHash, { hash: v.lowHash, format: 'mp4', bytes: v.lowBytes ?? 0, seconds: v.seconds ?? 0, ...(v.poster && HASH.test(v.poster) ? { poster: v.poster } : {}) });
  }
  return [...out.values()];
}

/**
 * The phone copies a passage's study guides' films name (FIA's films, and a team's own with a
 * phone copy), each once. A film with no phone copy is left out: a phone never keeps a film whole.
 */
export function guideFilmsOf(guides: readonly { resources: readonly { media?: readonly { kind: string; file?: { hash: string; format: string }; noPhoneCopy?: boolean; poster?: string; seconds?: number; bytes?: number }[] }[] }[]): VideoFile[] {
  const out = new Map<string, VideoFile>();
  for (const g of guides) {
    for (const r of g.resources) {
      for (const m of r.media ?? []) {
        if (m.kind !== 'video' || m.noPhoneCopy || !m.file || m.file.format !== 'mp4' || !HASH.test(m.file.hash) || out.has(m.file.hash)) continue;
        out.set(m.file.hash, { hash: m.file.hash, format: 'mp4', bytes: m.bytes ?? 0, seconds: m.seconds ?? 0, ...(m.poster && HASH.test(m.poster) ? { poster: m.poster } : {}) });
      }
    }
  }
  return [...out.values()];
}

/** One passage's films from its dictionaries and its guides, each once (a film both show is one file). */
export function sameFilmsOnce(...lists: readonly (readonly VideoFile[])[]): VideoFile[] {
  const out = new Map<string, VideoFile>();
  for (const list of lists) for (const f of list) if (!out.has(f.hash)) out.set(f.hash, f);
  return [...out.values()];
}

/** How many videos, how long and how big, those already here left out of the size: what a download sheet says. */
export interface VideoCost { count: number; seconds: number; bytes: number }
export function videoCost(byUnit: ReadonlyMap<string, readonly VideoFile[]>, here: (hash: string) => boolean): VideoCost {
  const all = new Map<string, VideoFile>();
  for (const files of byUnit.values()) for (const f of files) all.set(f.hash, f);
  let seconds = 0;
  let bytes = 0;
  for (const f of all.values()) {
    seconds += f.seconds;
    if (!here(f.hash)) bytes += f.bytes;
  }
  return { count: all.size, seconds, bytes };
}

/**
 * Whether this phone downloads videos: as the admin chose for the language,
 * and where each person chooses (the first choice, until an admin chooses),
 * as this person chose on this phone, on until they turn it off (Caleb,
 * 2026-12-07).
 */
export function videosDownload(admin: VideoDownloads | undefined, mine: boolean | null): boolean {
  if (admin === 'always') return true;
  if (admin === 'never') return false;
  return mine ?? true;
}

/** The part of the room a download takes, as a whole percent: at least 1 when it takes any; null when the room is not known. */
export function shareOfRoom(bytes: number, room: number | null): number | null {
  if (room === null || room <= 0) return null;
  if (bytes <= 0) return 0;
  return Math.min(100, Math.max(1, Math.round((bytes / room) * 100)));
}
