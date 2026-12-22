#!/usr/bin/env node
// A still of a published tutorial film: the picture before on the card of an issue about a video that shows an old
// screen (docs/card-words.md "Pictures before and after"; Caleb Koster, 2026-12-21, on LAN-295: "This is what users see
// in the videos now... this is what they should see since the UI was changed on ___").
// Plain Node, no packages: the picture job of .github/workflows/user-issues.yml runs it before `npm ci`.
//
//   node scripts/film-still.mjs <film-still.json> <out.jpg>
//       Reads { language, tutorial, seconds } that the issue manager wrote, downloads the film that people watch now
//       (https://next.langquest.org/v/<language>/<tutorial>.mp4), and saves the frame at that second as a JPEG with
//       ffmpeg. Exits 1, with the reason, when the file is not of that shape or the film cannot be read.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The manager's file, beside fix.json. */
export const FILM_STILL = 'film-still.json';
/** Where people watch the films: the site serves the newest film of a video in a language. */
export const FILM_SITE = 'https://next.langquest.org/v';
/** The longest film, in seconds, and the largest download. */
const LIMITS = { seconds: 1800, bytes: 200_000_000 };

/**
 * The still a manager asked for, checked: an app language's code, a video's name of lowercase words, and a second
 * inside a film. Null when the value is not of that shape, so nothing else reaches the URL or ffmpeg.
 */
export function filmStillOf(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const language = String(raw.language ?? '');
  const tutorial = String(raw.tutorial ?? '');
  const seconds = Number(raw.seconds);
  if (!/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?$/.test(language)) return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tutorial) || tutorial.length > 80) return null;
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > LIMITS.seconds) return null;
  return { language, tutorial, seconds: Math.round(seconds * 10) / 10 };
}

/** The address of the film that people watch now. */
export const filmUrl = (still) => `${FILM_SITE}/${still.language}/${still.tutorial}.mp4`;

/** The ffmpeg arguments that save one frame of the film as a JPEG, 1280 pixels wide at most. */
export const stillArgs = (film, seconds, out) => ['-v', 'error', '-y', '-ss', String(seconds), '-i', film, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', out];

async function main([file, out]) {
  if (!file || !out) throw new Error('usage: node scripts/film-still.mjs <film-still.json> <out.jpg>');
  let raw = null;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { /* not JSON: refused below */ }
  const still = filmStillOf(raw);
  if (!still) throw new Error(`${file} is not { language, tutorial, seconds }`);
  const res = await fetch(filmUrl(still), { redirect: 'follow' });
  if (!res.ok) throw new Error(`the film ${still.language}/${still.tutorial} answered ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > LIMITS.bytes) throw new Error(`the film ${still.language}/${still.tutorial} is larger than ${LIMITS.bytes} bytes`);
  const dir = mkdtempSync(join(tmpdir(), 'film-still-'));
  try {
    const film = join(dir, 'film.mp4');
    writeFileSync(film, body);
    execFileSync('ffmpeg', stillArgs(film, still.seconds, resolve(out)), { stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`the still of ${still.language}/${still.tutorial} at ${still.seconds} s → ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
