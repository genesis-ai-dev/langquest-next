// The public v1 contract is the bytes at /v1/latest.json and the immutable
// objects reachable from it. There are no per-request functions or keys.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { episodeId, sourceUrl } from './speech.mjs';
import { pictures, readPreview } from './pictures.mjs';

export const sha = b => createHash('sha256').update(b).digest('hex');
export const encode = obj => Buffer.from(JSON.stringify(obj, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));
export const read = path => JSON.parse(readFileSync(path));
export const directory = fileURLToPath(new URL('./generated/public/', import.meta.url));
const objectName = /^[0-9a-f]{64}\.(json|webp|zip|bin)$/;
export const credit = {
  original: 'Open Bible Media Library · Frontier R&D · CC0 audio and illustrations · AI-assisted drafts',
  links: 'Adapted entity links · ACAI Biblical Entity Data © 2024 BiblioNexus · CC BY-SA 4.0',
  license: 'https://creativecommons.org/licenses/by-sa/4.0/',
  entities: 'https://github.com/BibleAquifer/ACAI',
  sources: 'https://bibletranslation.org/en/sources/'
};

export function verify(ref, data) {
  if (!ref || !objectName.test(ref.path?.slice(9)) ||
      ref.path !== '/objects/' + ref.sha256 + '.' + ref.path.split('.').at(-1) ||
      ref.bytes !== data.length || ref.sha256 !== sha(data)) throw Error('Invalid media object');
  return data;
}

export function store(dir) {
  const objects = join(dir, 'objects');
  mkdirSync(objects, { recursive: true });
  const put = (bytes, ext) => {
    const hash = sha(bytes);
    const name = hash + '.' + ext;
    if (!objectName.test(name) || bytes.length > 25 * 1024 * 1024) throw Error('Bad object');
    const path = join(objects, name);
    const ref = { path: '/objects/' + name, bytes: bytes.length, sha256: hash };
    if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx' });
    verify(ref, readFileSync(path));
    return ref;
  };
  return { put, json: value => put(encode(value), 'json') };
}

// A small read for one correction, and a single compressed pack for a new
// reader. A timing correction never invalidates an illustration or recording.
export function buildGroups(audio, scripts, save) {
  const groups = new Map();
  const ids = new Set();
  for (const kind of ['passages', 'overviews', 'topics']) {
    for (const [key, label, heading, seconds] of audio[kind]) {
      const id = episodeId(key);
      const script = scripts[id];
      if (ids.has(id) || !script?.lines?.length || !Number.isInteger(seconds) ||
          !script.lines.every(l => Array.isArray(l) && l.length === 2 && l.every(x => typeof x === 'string'))) {
        throw Error('Invalid episode: ' + id);
      }
      ids.add(id);
      const topic = kind === 'topics';
      const passage = kind === 'passages';
      const book = passage ? id.split('-')[1].toUpperCase() : key.slice(5);
      const group = topic ? 'topics-' + key.split(':')[0] : book;
      const items = groups.get(group) ?? [];
      const scope = topic ? { subject: key } : { book, ref: passage ? label.replaceAll('–', '-') : 'front:intro' };
      items.push({
        id, kind, ...scope, title: passage ? heading : label, seconds,
        transcript: save.json({ lines: script.lines, turns: script.turns, mentions: script.mentions }),
        variants: [{ role: 'original', type: 'audio/mp4', url: sourceUrl(id) }]
      });
      groups.set(group, items);
    }
  }
  if (Object.keys(scripts).length !== ids.size) throw Error('Unlisted scripts');
  return Object.fromEntries([...groups].map(([k, items]) => [k, save.json({ language: 'eng', items })]));
}

export function buildPictures(catalog, details, cache, save) {
  const groups = new Map();
  for (const { image: i, shot, url, name } of pictures(catalog, details)) {
    const subjects = groups.get(i.category) ?? new Map();
    const row = subjects.get(i.id) ?? {
      id: i.id, subject: i.acai, title: i.title, examples: i.refs,
      direct: details[i.id].direct, cover: i.cover, views: []
    };
    row.views.push({
      number: shot.number, caption: shot.caption,
      preview: save.put(readPreview(join(cache, name)), 'webp'),
      variants: [{ role: 'detail', type: 'image/webp', url: url + '.thumb.webp' },
        { role: 'original', type: 'image/jpeg', url: url + '.jpg' }]
    });
    subjects.set(i.id, row);
    groups.set(i.category, subjects);
  }
  return Object.fromEntries([...groups].map(([k, items]) => [k, save.json({ items: [...items.values()] })]));
}

export const headers = `/*
  Access-Control-Allow-Origin: *
  Access-Control-Expose-Headers: ETag
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'
/objects/*
  Cache-Control: public, max-age=31536000, immutable
/v1/*
  Cache-Control: public, max-age=300, must-revalidate
`;

// Never replace a previous deployment with just the newest objects. The
// inventory covers old releases too and is checked before each deployment.
export function inventory(dir) {
  const names = readdirSync(join(dir, 'objects')).sort();
  for (const name of names) {
    if (!objectName.test(name) || sha(readFileSync(join(dir, 'objects', name))) !== name.split('.')[0]) {
      throw Error('Unexpected or damaged file ' + name);
    }
  }
  return names;
}

// Static assets can return 200 for a Range request. Keep the ordinary
// single-fetch ZIP, with an optional index for interrupted transfers.
export const pieceSize = 256 * 1024;
export function buildPocket(zip, save) {
  const chunks = [];
  for (let i = 0; i < zip.length; i += pieceSize) {
    chunks.push(save.put(zip.subarray(i, i + pieceSize), 'bin'));
  }
  return { ...save.put(zip, 'zip'), parts: save.json({ chunks }) };
}

export function pocket(dir, index, save) {
  const zip = execFileSync('python3', [fileURLToPath(new URL('./pocket.py', import.meta.url)), dir],
    { input: encode(index), maxBuffer: 25 * 1024 * 1024 });
  return buildPocket(zip, save);
}

export function release(cache, site, dir = directory) {
  const catalog = read(join(cache, 'catalog.json'));
  const details = read(join(site, 'details.json'));
  const scripts = JSON.parse(gunzipSync(readFileSync(join(site, 'transcripts.json.gz'))));
  if (catalog.images.length !== Object.keys(details).length ||
      catalog.audio.books.length !== 66 || catalog.audio.overviews.length !== 66) throw Error('Incomplete source');
  const save = store(dir);
  const groups = buildGroups(catalog.audio, scripts, save);
  const images = buildPictures(catalog, details, join(cache, 'pictures'), save);
  const index = { version: 1, credit, books: catalog.audio.books, groups, images };
  const pack = pocket(dir, index, save);
  const root = save.json({ ...index, packs: { pocket: pack } });
  const v1 = join(dir, 'v1');
  mkdirSync(v1, { recursive: true });
  writeFileSync(join(dir, '_headers'), headers);
  writeFileSync(join(v1, 'inventory.json'), encode(inventory(dir)));
  writeFileSync(join(v1, 'latest.tmp'), encode({ version: 1, root }));
  renameSync(join(v1, 'latest.tmp'), join(v1, 'latest.json'));
  return { root, bytes: pack.bytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(release(process.argv[2], process.argv[3]));
}
