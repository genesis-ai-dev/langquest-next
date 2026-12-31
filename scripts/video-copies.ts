// LangQuest's small copies of the films it offers (.github/workflows/video-copies.yml,
// docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
// amended 2026-12-08). FIA's films are 26 MB a minute at 720p (13 MB at
// 480p); a phone that keeps a passage's films offline keeps these instead: 360
// lines, about 3 MB a minute, and a still picture from each. Each is named by
// its SHA-256 and kept in the repository's `video-copies` release, which is
// public, with `manifest.json` naming them by the film's address
// (`VideoCopies`, server/aquiferDict.ts). The importer copies them into
// LangQuest's file store from there (`aquifer-dict`), so the Worker, which
// cannot run ffmpeg, never makes one.
//
// Only films not in the manifest yet are made; the manifest is written last,
// so it never names a copy that is not in the release.
//
// FIA's guides show films too (scripts/fia-films.ts), by the same addresses; `--films a2635,a2661`
// adds films FIA has that the Video Bible Dictionary does not name yet, which the seed lists.
//
//   npx tsx scripts/video-copies.ts --manifest <the release's manifest.json, if any> --out <dir> [--max 200] [--only a186,a1269] [--films a2635,a2661]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { videoCopiesOf, videoSource, type VideoCopies } from '../server/aquiferDict';
import { contentFiles, type AquiferArticle, type AquiferMetadata } from '../server/fiaAquifer';
import { filmUrl } from './fia-films';
import { fetchRetrying } from './ui-flake-report.mjs';

/** The repository whose films are copied, and its languages (Aquifer's catalog, 2026-12-08). */
const REPO = 'https://raw.githubusercontent.com/BibleAquifer/VideoBibleDictionary/main';
const CATALOG = 'https://catalog.aquifer.bible/api/catalog';

/**
 * The copy: 360 lines, H.264 at about 380 kbit/s, mono AAC at 48 kbit/s, playable as it arrives (faststart).
 * 8-bit colour (`format=yuv420p`): FIA made film a2377 in 10-bit colour (High 10), which H.264's main
 * profile cannot hold, so its copy failed (2026-12-11); phones play only 8-bit H.264.
 */
export const COPY_ARGS = [
  '-vf', 'scale=-2:360,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'medium', '-crf', '30', '-maxrate', '380k', '-bufsize', '760k',
  '-c:a', 'aac', '-ac', '1', '-b:a', '48k', '-movflags', '+faststart'
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/**
 * One list. A run reads about 200, one after another, before it copies any film, so each is asked for up to
 * four times, a minute in all: one 503 from GitHub's file server ended the whole run of 2026-12-28 (LAN-690).
 */
async function json<T>(url: string): Promise<T> {
  const res = await fetchRetrying(url, { headers: { accept: 'application/json' } }, { tries: 4, waitMs: 10_000 });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Every film the video dictionary names, in every language Aquifer's catalog has it in. */
export async function films(): Promise<Set<string>> {
  const catalog = await json<{ editions?: { resource_code: string; language: string }[] }>(CATALOG);
  const languages = (catalog.editions ?? []).filter((e) => e.resource_code === 'VideoBibleDictionary').map((e) => e.language);
  const urls = new Set<string>();
  for (const lang of languages) {
    const meta = await json<AquiferMetadata>(`${REPO}/${lang}/metadata.json`);
    for (const file of contentFiles(meta)) {
      for (const a of await json<AquiferArticle[]>(`${REPO}/${lang}/${file}`)) {
        const src = videoSource(a);
        if (src) urls.add(src.url);
      }
    }
  }
  return urls;
}

async function main() {
  const out = arg('out');
  if (!out) throw new Error('usage: npx tsx scripts/video-copies.ts --manifest <file> --out <dir> [--max 200]');
  const max = Number(arg('max') ?? 200);
  const given = arg('manifest');
  const manifest: VideoCopies = (given && existsSync(given) ? videoCopiesOf(JSON.parse(readFileSync(given, 'utf8'))) : null) ?? { format: 'videoCopies@1', videos: {} };
  mkdirSync(out, { recursive: true });
  const work = path.join(out, '.work');
  mkdirSync(work, { recursive: true });
  // `--only a186,a1269`: those films alone (a film's folder in its address), to try a change on a few.
  const only = arg('only')?.split(',').map((x) => `/${x.trim()}/`);
  // Films named outright: by id ("a2635") or by address.
  const more = (arg('films') ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => (/^a\d+$/.test(x) ? filmUrl(x) : x)).filter((u) => /^https:\/\//.test(u));
  const wanted = [...new Set([...(await films()), ...more])].filter((u) => !manifest.videos[u] && (!only || only.some((o) => u.includes(o)))).sort();
  console.log(`${wanted.length} film${wanted.length === 1 ? '' : 's'} to copy; ${Object.keys(manifest.videos).length} copied before`);
  let made = 0;
  for (const url of wanted.slice(0, max)) {
    const source = path.join(work, 'source.mp4');
    const copy = path.join(work, 'copy.mp4');
    const still = path.join(work, 'still.jpg');
    try {
      execFileSync('curl', ['-fsSL', '--retry', '3', '-o', source, url], { stdio: 'inherit' });
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, ...COPY_ARGS, copy], { stdio: 'inherit' });
      const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', copy], { encoding: 'utf8' }).trim());
      // The still: a third of the way in, past any title, 480 wide.
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, seconds / 3)), '-i', copy, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', still], { stdio: 'inherit' });
      const mp4 = { hash: sha256(copy), bytes: statSync(copy).size };
      const jpg = { hash: sha256(still), bytes: statSync(still).size };
      writeFileSync(path.join(out, `${mp4.hash}.mp4`), readFileSync(copy));
      writeFileSync(path.join(out, `${jpg.hash}.jpg`), readFileSync(still));
      manifest.videos[url] = { mp4, jpg, ...(seconds > 0 ? { seconds: Math.round(seconds * 10) / 10 } : {}) };
      made++;
      console.log(`${url}: ${(mp4.bytes / 1e6).toFixed(1)} MB for ${Math.round(seconds)} s`);
    } catch (e) {
      // One film its source no longer has is left for the next run; the rest go on.
      console.warn(`::warning::${url}: ${(e as Error).message}`);
    } finally {
      for (const f of [source, copy, still]) rmSync(f, { force: true });
    }
  }
  rmSync(work, { recursive: true, force: true });
  if (made) writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${made} made; ${Object.keys(manifest.videos).length} in the manifest`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
