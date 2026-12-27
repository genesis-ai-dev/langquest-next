// Prepare a private cache of the publisher's 200 px WebP renditions.
// Cache keys include the source version and view. Never request withheld views.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
const run = promisify(execFile);

export function pictures(catalog, details) {
  const views = [];
  for (const image of catalog.images) {
    const { id, version, cover, flagged, count } = image;
    const detail = details[id];
    if (!/^[a-z0-9-]+$/.test(id) || !Number.isSafeInteger(version) ||
        !detail || detail.shots.length !== count || !Number.isSafeInteger(cover) ||
        JSON.stringify(detail.verses) !== JSON.stringify(image.refs) ||
        detail.shots.find((s) => s.number === cover)?.flagged !== flagged) {
      throw Error('Mismatched catalog and details for ' + id);
    }
    for (const shot of detail.shots) {
      if (flagged !== false || shot.flagged !== false) continue;
      if (!Number.isSafeInteger(shot.number)) throw Error('Bad view');
      const path = id + '/v' + version + '/shot_' + shot.number;
      const url = 'https://visual-bible-encyclopedia.blue-darkness-7674.workers.dev/api/media/entries/' + path;
      views.push({ image, shot, url, name: path.replaceAll('/', '-') + '.micro.webp' });
    }
  }
  if (new Set(views.map((v) => v.name)).size !== views.length) throw Error('Duplicate view');
  return views;
}

export function readPreview(file) {
  const b = readFileSync(file);
  if (b.length > 100000 || b.length < 32 || b.toString('ascii', 0, 4) !== 'RIFF' ||
      b.toString('ascii', 8, 12) !== 'WEBP' || b.readUInt32LE(4) + 8 !== b.length) {
    throw Error('Bad preview: ' + file);
  }
  return b;
}

async function prepare(catalog, details, dir) {
  const views = pictures(JSON.parse(readFileSync(catalog)), JSON.parse(readFileSync(details)));
  mkdirSync(dir, { recursive: true });
  let n = 0, stop = false;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (n < views.length && !stop) {
      const { url, name } = views[n++];
      const file = join(dir, name);
      try {
        if (existsSync(file)) readPreview(file);
        else {
          await run('curl', ['-q', '-sSf', '--max-time', '30', '--max-filesize', '100000',
            url + '.micro.webp', '-o', file + '.part']);
          readPreview(file + '.part');
          renameSync(file + '.part', file);
        }
      } catch (e) { stop = true; throw e; }
    }
  }));
  console.log(n, 'verified WebP previews');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepare(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
