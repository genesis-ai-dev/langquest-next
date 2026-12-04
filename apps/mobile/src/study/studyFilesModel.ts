// Which study files a phone may clear (study/studyFiles.ts). Pure.
import type { FailureClass } from '@langquest-next/sync';

/** A study file on this phone: its name (a hash of its address), how big it is, and when it was written. */
export interface StudyFileHere {
  name: string;
  bytes: number;
  at: number;
}

/**
 * The study files to delete: only files no kept passage needs (`needed`, by
 * name, in any language on this phone) and written since `since`, oldest
 * first, while those come to more than `spareBytes` or the device is
 * `shortBytes` short of the room it keeps for recording. A file a kept
 * passage needs is never deleted, however short the device is, as recordings
 * and reference audio are kept. Nor is one written before `since` (the first
 * run of the build that keeps each language's list): a language not opened
 * since may need it, and nothing on the phone says (decision
 * 2026-11-23-study-files-are-cleared-when-no-kept-passage-needs-them.md).
 */
export function studyEvictions(
  files: readonly StudyFileHere[], needed: ReadonlySet<string>, o: { spareBytes: number; shortBytes: number; since: number }
): string[] {
  const spare = files.filter((f) => !needed.has(f.name) && f.at >= o.since).sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
  let left = spare.reduce((n, f) => n + f.bytes, 0);
  let freed = 0;
  const out: string[] = [];
  for (const f of spare) {
    if (left <= o.spareBytes && freed >= o.shortBytes) break;
    out.push(f.name);
    left -= f.bytes;
    freed += f.bytes;
  }
  return out;
}

/** Where an open guide's audio plays from: the address a step names, and the phone's copy or the web. */
export interface StudySource {
  address: string | undefined;
  url: string | undefined;
}

/**
 * The source an open guide's player uses now (2026-11-24 review, item 25). Another address starts
 * over at once. The phone's copy of the same one arriving while the guide is open is taken up, but
 * not while it plays: a clip playing from the web is not cut off by its own download.
 */
export function studySourceNow(src: StudySource, address: string | undefined, latest: string | undefined, playing: boolean): StudySource {
  if (src.address !== address) return { address, url: latest };
  if (src.url !== latest && !playing) return { address, url: latest };
  return src;
}

/** A picture that could not load is shown as failed only for the source it failed on: a copy that arrived since is tried. */
export function failedNow(failedFor: string | undefined, shown: string | undefined): boolean {
  return failedFor !== undefined && failedFor === shown;
}

/** A file a guide names by hash, and the address it gives beside it (FIA's), when it gives one. */
export interface GuideFile { hash: string; format: string; url?: string }

/**
 * The files a team's own guide names by hash (`study@2`, the guide editor's): each step's audio,
 * each picture and map (never a film, which phones show from its address), and each glossary
 * entry's audio, once each. What a kept passage's guide needs on the phone, besides its addresses
 * (2026-11-24 review, item 20). FIA's guides name their files by hash too, with FIA's address
 * beside each: a file this phone kept by that address moves under the hash
 * (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
 */
export function guideFilesOf(guide: {
  steps: readonly { audio: { url?: string; file?: { hash: string; format: string } } }[];
  resources: readonly { media?: readonly { kind: string; url?: string; file?: { hash: string; format: string } }[] }[];
  glossary?: Record<string, { audioUrl?: string; audioFile?: { hash: string; format: string } }>;
}): GuideFile[] {
  const out = new Map<string, GuideFile>();
  const add = (f: { hash: string; format: string } | undefined, url: string | undefined) => {
    if (!f) return;
    const had = out.get(f.hash);
    if (!had) out.set(f.hash, { hash: f.hash, format: f.format, ...(url ? { url } : {}) });
    else if (!had.url && url) had.url = url;
  };
  for (const s of guide.steps) add(s.audio.file, s.audio.url);
  for (const r of guide.resources) for (const m of r.media ?? []) if (m.kind !== 'video') add(m.file, m.url);
  for (const g of Object.values(guide.glossary ?? {})) add(g.audioFile, g.audioUrl);
  return [...out.values()];
}

/**
 * A download failure every file would meet now: no connection, or no sign-in the server takes (none on
 * this phone, or one it refuses). It is about the phone, not the file, so the guide files' download
 * ahead stops at it and goes on after `offlineRetryMs`, and the file is not held back as one that
 * failed for a reason of its own (`guideFileWaiting`). On 2026-12-04 a phone whose app was locked asked
 * for all 900 guide files it still lacked, each refused at once for want of a session.
 */
export function failsEveryFile(failure: FailureClass): boolean {
  return failure === 'offline' || failure === 'auth';
}

/**
 * How long the study and guide file downloads wait after one fails for want of a connection, by how
 * many times in a row they have stopped so: half a minute, two, then ten, as recordings back off
 * (transferWorker's `backoffMs`). A file that comes starts the waits over. A download stops at that
 * failure rather than going on: on 2026-12-03 a new phone's 108 study files all failed so within a
 * second while the home connection was full, and then waited the five minutes a failed file waits.
 */
export function offlineRetryMs(stopsInARow: number): number {
  const waits = [30_000, 2 * 60_000, 10 * 60_000];
  return waits[Math.min(Math.max(stopsInARow, 0), waits.length - 1)]!;
}
