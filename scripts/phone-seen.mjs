// Whether a simulated phone showed a fix (docs/decisions/2026-12-31-a-simulated-phone-shows-a-phone-fix-first.md).
// The phone helper (scripts/agent-phones.mjs) keeps, as root, what each check of the fix job ran and gave (checks.json);
// the manager reads it and cannot change it. The step that saves the fix asks here whether one of those checks showed
// the app's code as it is now, and which picture the manager chose; the gate (scripts/agent-team.mjs) holds a fix that
// only a phone shows until one did. Plain Node with no packages, as every file the watch copies before Claude runs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { changeFiles, needsPhone, phoneDigest } from './phone-change.mjs';

/** The names the fix's own artifact gives them: what the phones showed, the picture with the fix, and the one without it. */
export const PHONE_SAID = { json: 'phone.json', picture: 'phone.jpg', before: 'phone-before.jpg' };

/** The checks of this fix job as the helper kept them, the oldest first; none when there is no file. */
export function checksIn(folder) {
  try {
    const list = JSON.parse(readFileSync(join(folder, 'checks.json'), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const passed = (c) => c.state === 'done' && Array.isArray(c.phones) && c.phones.length > 0 && c.phones.every((p) => p.passed > 0 && !p.failed && !p.broke);

/**
 * What the simulated phones showed of a change: `seen`, the newest check that passed with this very code (which phones,
 * and its run), or `why` nothing counts, in words for the card. `folder` holds the checks and a folder of pictures each.
 */
export function phonesSaw(patch, checks) {
  const digest = phoneDigest(patch);
  const mine = digest ? checks.filter((c) => c.digest === digest) : [];
  const seen = mine.findLast(passed) ?? null;
  if (seen) return { seen: { id: seen.id, phones: seen.phones.map((p) => p.phone), run: seen.url ?? null }, why: null };
  const last = mine.at(-1);
  return {
    seen: null,
    why: last?.state === 'running' ? 'The try on a simulated phone did not end before Claude ended its work.'
      : last ? 'The try on a simulated phone failed.'
        : checks.length ? 'Claude changed the app after its last try on a simulated phone.'
          : 'Claude did not try the fix on a simulated phone.'
  };
}

/** What the manager's change needs now, for `phone.mjs ready`: whether the gate wants a phone, and whether one showed this code. */
export function readyOf(patch, checks) {
  const needs = needsPhone(changeFiles(patch).files);
  const { seen, why } = phonesSaw(patch, checks);
  return {
    needsPhone: needs, seen: seen ? `check ${seen.id}` : null,
    say: seen ? `Check ${seen.id} showed the app's code as it is now. Name in fix.json its best picture (\`phonePicture\`) and the picture of the same screen without the fix (\`phoneBefore\`, from a check with --before).`
      : needs ? `${why} The gate sends this fix back until a check passes with the code as it is now, or \`noPhone\` in fix.json says why no simulated phone can show it.`
        : 'This change needs no phone, unless only a phone shows the problem: then write "onPhone": true in fix.json, and run a check.'
  };
}

/** The checks that a picture may come from: with the fix, the one that counts; without it, any that ran main's app. */
export const pictureChecks = (checks, seen) => ({ picture: seen ? [seen.id] : [], before: checks.filter((c) => c.before === true && c.state === 'done').map((c) => c.id) });

/**
 * The picture the manager chose ("2/android/...png", in the folder of a check), as a JPEG for the card of at most
 * `max` bytes, or null. Only a picture of the checks `ids`, and only a file inside such a check's folder.
 */
export function phonePicture(folder, chosen, ids, max, convert = toJpeg) {
  const name = String(chosen ?? '').replace(/^\/srv\/agent\/phones\//, '');
  const id = Number(name.split('/')[0]);
  if (!ids.includes(id) || !/^\d+\/[^\0]{1,300}\.png$/i.test(name) || name.split('/').includes('..')) return null;
  const path = join(folder, name);
  try {
    if (!existsSync(path) || !realpathSync(path).startsWith(realpathSync(join(folder, String(id))) + sep) || !statSync(path).isFile()) return null;
    for (const quality of [4, 8, 14, 22]) {
      const bytes = convert(path, quality);
      if (bytes.length > 0 && bytes.length <= max) return bytes;
    }
  } catch { /* no picture, as when there is no ffmpeg */ }
  return null;
}

/** A picture of a phone's screen at a card's width, by ffmpeg, which the step puts on the machine. */
const toJpeg = (path, quality) => execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'scale=min(430\\,iw):-2', '-frames:v', '1', '-q:v', String(quality), '-f', 'mjpeg', 'pipe:1'], { maxBuffer: 8 * 1024 * 1024 });
