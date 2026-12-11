/**
 * FIA's files, kept by LangQuest (`npm run library:seed -- --fia-files <dir>`,
 * docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
 *
 * FIA deletes a step's recording when it publishes a newer version of it, so a guide that names
 * only FIA's address stops playing (Luke, December 2026). The seed downloads every step
 * recording, picture, map and key-word recording FIA's guides and key words name, once, into a
 * folder of its own: each file under its SHA-256 (`<sha256>.<format>`), and `index.json` from
 * each address to its hash, so a second run downloads only what is new. The guides and key words
 * then name each file by hash beside FIA's address, and the seed uploads it through the Worker
 * to `langquest/_org/<sha256>.<format>`, where the Worker finds it for a person whose
 * organization may read a guide that names it (apps/web/worker/blobs.ts `whereKept`).
 *
 * Films are left at FIA's address, with LangQuest's phone copy beside each (scripts/fia-films.ts).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BlobFiles } from '@langquest-next/sync/server';

/** A file LangQuest keeps: its SHA-256, its size and the format it is stored under. */
export interface FiaFile { sha256: string; bytes: number; format: string }

/** A file by FIA's address, as a guide names it: by hash, in the format the store keeps it. */
export type FiaFileOf = (url: string) => { hash: string; format: string; bytes?: number } | undefined;

/** The organization whose copy the Worker reads (apps/web/worker/blobs.ts `LIBRARY_ORG`). */
export const FILES_ORG = 'langquest';

const INDEX = 'index.json';

/**
 * The formats R2 keeps (the Worker's key, apps/web/worker/blobs.ts; the app's
 * apps/mobile/src/storage/storedFormat.ts): a file in any other stays at FIA's address alone.
 */
const STORED = new Set(['wav', 'm4a', 'mp3', 'ogg', 'aac', 'jpg', 'png', 'webp', 'gif', 'mp4', 'webm']);

/** The format a file is stored under, from its address's extension (`jpeg` as `jpg`), or null for one R2 does not keep. */
export function fiaFileFormat(url: string): string | null {
  let path: string;
  try { path = new URL(url).pathname; } catch { return null; }
  const ext = /\.([a-z0-9]{2,5})$/i.exec(path)?.[1]?.toLowerCase().replace(/^jpeg$/, 'jpg');
  return ext && STORED.has(ext) ? ext : null;
}

/** Where a kept file lives in the folder. */
export const fiaFilePath = (dir: string, f: FiaFile) => join(dir, `${f.sha256}.${f.format}`);

/** Its key in R2: LangQuest's guide files. */
export const fiaFileKey = (f: FiaFile) => `${FILES_ORG}/_org/${f.sha256}.${f.format}`;

/** The folder's index, address to file; empty when there is none yet. Only files still in the folder count. */
export function readFiaFiles(dir: string): Map<string, FiaFile> {
  const path = join(dir, INDEX);
  if (!existsSync(path)) return new Map();
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, FiaFile>;
  return new Map(Object.entries(raw).filter(([, f]) => /^[0-9a-f]{64}$/.test(f.sha256) && existsSync(fiaFilePath(dir, f))));
}

function writeIndex(dir: string, index: ReadonlyMap<string, FiaFile>): void {
  const sorted = Object.fromEntries([...index].sort(([a], [b]) => (a < b ? -1 : 1)));
  const tmp = join(dir, `${INDEX}.part`);
  writeFileSync(tmp, JSON.stringify(sorted, null, 1) + '\n');
  renameSync(tmp, join(dir, INDEX));
}

/** How a guide reads the index: a file by its address, or nothing for one LangQuest does not keep. */
export function fiaFileOf(index: ReadonlyMap<string, FiaFile>): FiaFileOf {
  return (url) => {
    const f = index.get(url);
    // Its size too, so a download can say how large a guide's files are before it fetches them (core contentSizes.ts).
    return f ? { hash: f.sha256, format: f.format, bytes: f.bytes } : undefined;
  };
}

/** One address's bytes, or why not: its status, or what failed. Tries three times when the request itself fails. */
async function download(url: string, get: typeof fetch): Promise<Uint8Array | string> {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await get(url);
      if (!res.ok) { await res.body?.cancel(); return String(res.status); }
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  return last || 'no answer';
}

/**
 * Download every address not in the folder yet, `atOnce` at a time, and keep each under its hash.
 * Answers the index and the addresses that did not come (each with its status), which stay at
 * FIA's address alone; a later run tries them again.
 */
export async function fetchFiaFiles(
  urls: readonly string[], dir: string,
  opts: { get?: typeof fetch; atOnce?: number; log?: (line: string) => void } = {}
): Promise<{ index: Map<string, FiaFile>; fetched: number; failed: { url: string; answer: string }[] }> {
  const get = opts.get ?? fetch;
  mkdirSync(dir, { recursive: true });
  const index = readFiaFiles(dir);
  const todo = [...new Set(urls)].filter((u) => !index.has(u) && fiaFileFormat(u));
  opts.log?.(`fia files: ${index.size} kept in ${dir}, ${todo.length} to download`);
  const failed: { url: string; answer: string }[] = [];
  let fetched = 0;
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(opts.atOnce ?? 8, todo.length) }, async () => {
    while (next < todo.length) {
      const url = todo[next++]!;
      const got = await download(url, get);
      if (typeof got === 'string') { failed.push({ url, answer: got }); continue; }
      const f: FiaFile = { sha256: createHash('sha256').update(got).digest('hex'), bytes: got.byteLength, format: fiaFileFormat(url)! };
      const path = fiaFilePath(dir, f);
      if (!existsSync(path)) { writeFileSync(`${path}.part`, got); renameSync(`${path}.part`, path); }
      index.set(url, f);
      if (++fetched % 200 === 0) { writeIndex(dir, index); opts.log?.(`  ${fetched} of ${todo.length}`); }
    }
  }));
  writeIndex(dir, index);
  failed.sort((a, b) => (a.url < b.url ? -1 : 1));
  return { index, fetched, failed };
}

/**
 * Put every file the published guides name in R2 that is not there yet (`langquest/_org/…`), from
 * the folder, `atOnce` at a time. The Worker refuses bytes that do not hash to their name and
 * records each upload (`v1.BlobStored` in LangQuest's organization stream), as it does every
 * file's. Answers how many were there already and how many went up.
 */
export async function uploadFiaFiles(
  files: readonly FiaFile[], dir: string, blobs: BlobFiles,
  opts: { atOnce?: number; log?: (line: string) => void } = {}
): Promise<{ had: number; uploaded: number }> {
  const there = new Set((await blobs.list(`${FILES_ORG}/_org/`)).map((o) => o.key));
  const byKey = new Map(files.map((f) => [fiaFileKey(f), f]));
  const todo = [...byKey].filter(([key]) => !there.has(key)).map(([, f]) => f);
  opts.log?.(`fia files: ${byKey.size - todo.length} of ${byKey.size} in R2 already, ${todo.length} to upload`);
  let uploaded = 0;
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(opts.atOnce ?? 4, todo.length) }, async () => {
    while (next < todo.length) {
      const f = todo[next++]!;
      await blobs.put(fiaFileKey(f), readFileSync(fiaFilePath(dir, f)));
      if (++uploaded % 200 === 0) opts.log?.(`  ${uploaded} of ${todo.length}`);
    }
  }));
  return { had: byKey.size - todo.length, uploaded };
}
