// Reference v1 reader for a mirror or publisher. getObject never sends a
// credential, follows a redirect, or uses an address from a manifest.
import {
  closeSync, constants, existsSync, ftruncateSync, mkdirSync, openSync,
  readFileSync, readSync, renameSync, writeFileSync, writeSync
} from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pieceSize, read, sha, verify } from './release.mjs';

export const origin = 'https://api.bibletranslation.org';
const limit = 25 * 1024 * 1024;

export function safeName(ref) {
  if (!/^[a-f0-9]{64}$/.test(ref?.sha256) || !Number.isSafeInteger(ref.bytes) ||
      ref.bytes < 1 || ref.bytes > limit ||
      !['json', 'webp', 'zip', 'bin'].some(ext => ref.path === '/objects/' + ref.sha256 + '.' + ext)) {
    throw Error('Invalid v1 object reference');
  }
  return ref.path.slice(9);
}

export async function bounded(res, max) {
  if (res.status !== 200 || !res.body) throw Error('Media HTTP ' + res.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > max) throw Error('Oversized media response');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function atomic(path, bytes) {
  const tmp = path + '.' + randomUUID();
  writeFileSync(tmp, bytes, { flag: 'wx' });
  renameSync(tmp, path);
}

export function reader(dir, request = fetch, { offline = false } = {}) {
  const objects = join(dir, 'objects');
  mkdirSync(objects, { recursive: true });
  async function download(ref) {
    safeName(ref);
    const res = await request(origin + ref.path, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(90000) });
    return verify(ref, await bounded(res, ref.bytes));
  }
  async function object(ref) {
    const path = join(objects, safeName(ref));
    if (existsSync(path)) {
      const bytes = readFileSync(path);
      try { return verify(ref, bytes); } catch { /* Replace damaged cache entries only after verification. */ }
    }
    if (offline) throw new MissingObject();
    const bytes = await download(ref);
    atomic(path, bytes);
    return bytes;
  }
  const json = async ref => JSON.parse(await object(ref));
  // A single revalidation suffices for an unchanged release. A caller
  // adopting a release pins the expected root independently of this check.
  async function current(file) {
    const path = join(dir, file);
    const prior = existsSync(path) ? read(path) : null;
    if (offline) {
      if (!prior) throw new MissingObject();
      return prior.pointer;
    }
    const res = await request(origin + '/v1/' + file, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: prior?.etag ? { 'If-None-Match': prior.etag } : {}
    });
    if (res.status === 304 && prior) return prior.pointer;
    const pointer = JSON.parse(await bounded(res, 4096));
    if (pointer.version !== 1) throw Error('Unsupported media version');
    safeName(pointer.root);
    atomic(path, JSON.stringify({ pointer, etag: res.headers.get('etag') }));
    return pointer;
  }
  const latest = () => current('latest.json');
  const remembered = new WeakSet();
  async function languages() {
    const pointer = await current('languages.json');
    if (offline) remembered.add(pointer);
    return pointer;
  }
  async function editions(pointer, preferences, name, kind = 'transcript') {
    const selection = sha(JSON.stringify([preferences, name, kind]));
    const path = join(dir, selection + '.edition.json');
    // Only the offline discovery pointer may resolve to a previous release.
    // An explicit pin always names exactly the requested release.
    if (remembered.has(pointer) && existsSync(path)) pointer = read(path);
    const result = await select(pointer, preferences, name, kind);
    if (!offline && (!existsSync(path) || read(path).root.sha256 !== pointer.root.sha256)) {
      atomic(path, JSON.stringify(pointer));
    }
    return result;
  }
  async function select(pointer, preferences, name, kind) {
    if (pointer.version !== 1) throw Error('Unsupported media version');
    const index = await json(pointer.root);
    if (index.version !== 1 || !['transcript', 'audio', 'pictures'].includes(kind)) {
      throw Error('Unsupported edition');
    }
    const pictures = kind === 'pictures';
    const field = pictures ? 'labels' : kind === 'audio' ? 'recordings' : 'transcripts';
    const order = editionOrder(index, preferences);
    const items = new Map();
    // A missing preferred part offline is a gap, never an excuse to
    // download another language or to accept damaged bytes.
    const cached = async read => {
      try { return await read(); }
      catch (error) { if (!(error instanceof MissingObject)) throw error; }
    };
    let images;
    if (pictures) {
      const base = await json(index.languages.eng.manifest);
      if (!Object.hasOwn(base.images, name)) return [];
      images = (await json(base.images[name])).items;
    }
    for (const language of order) {
      const meta = index.languages[language];
      if (!meta[field]) continue;
      const manifest = await cached(() => json(meta.manifest));
      if (!manifest || manifest.version !== 1) continue;
      if (language !== 'eng' && manifest.language !== language) throw Error('Wrong edition');
      if (pictures && language === 'eng') {
        for (const i of images) if (!items.has(i.subject)) items.set(i.subject, {
          language, title: i.title, captions: Object.fromEntries(i.views.map(v => [v.number, v.caption]))
        });
        break;
      }
      const groups = pictures ? manifest.labels : manifest.groups;
      if (!groups || !Object.hasOwn(groups, name)) continue;
      const group = await cached(() => json(groups[name]));
      if (!group) continue;
      if (group.language !== language) throw Error('Wrong group');
      if (pictures) {
        for (const [id, label] of Object.entries(group.labels)) {
          if (!items.has(id)) items.set(id, { ...label, language });
        }
        if (items.size === images.length) break;
        continue;
      }
      for (const episode of group.items) {
        if (!['topics', 'overviews', 'passages'].includes(episode.kind) || items.has(episode.id)) continue;
        if (kind === 'audio') {
          if (!episode.variants?.some(v => v.type === 'audio/mp4' && v.role === 'original')) continue;
        } else if (!episode.transcript || !await cached(() => object(episode.transcript))) continue;
        items.set(episode.id, { ...episode, language });
      }
    }
    if (!pictures) return [...items.values()].sort(comparePassages);
    return images.map(({ title, views, ...subject }) => {
      const label = items.get(subject.subject);
      return { ...subject, ...label, views: views.map(({ caption, ...view }) => ({
        ...view, caption: label?.captions?.[view.number] ?? label?.title
      })) };
    });
  }
  async function syncGroup(pointer, name) {
    if (pointer.version !== 1) throw Error('Unsupported media version');
    const root = await json(pointer.root);
    if (root.version !== 1 || !Object.hasOwn(root.groups, name)) throw Error('No such v1 group');
    const group = await json(root.groups[name]);
    for (const entry of group.items) await object(entry.transcript);
    // A previous local selection remains usable after any failed request.
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(name)) throw Error('Invalid group name');
    atomic(join(dir, name + '.active.json'), JSON.stringify(root.groups[name]));
    return group;
  }
  // One writer per cache. One incomplete file, no second copy of the
  // complete ZIP. Check bytes already on disk after a restart or power loss.
  async function savePocket(pack) {
    const path = join(objects, safeName(pack));
    if (!path.endsWith('.zip')) throw Error('Expected ZIP');
    if (!pack.parts) { await object(pack); return path; }
    if (existsSync(path) && sha(readFileSync(path)) === pack.sha256) return path;
    if (offline) throw new MissingObject();
    if (!safeName(pack.parts).endsWith('.json') || pack.parts.bytes > 65536) throw Error('Bad piece index');
    const { chunks } = await json(pack.parts);
    if (!Array.isArray(chunks) || chunks.length !== Math.ceil(pack.bytes / pieceSize)
        || chunks.some((p, i) => !safeName(p).endsWith('.bin')
          || p.bytes !== Math.min(pieceSize, pack.bytes - i * pieceSize))) throw Error('Bad pieces');
    const tmp = path + '.part';
    const fd = openSync(tmp, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
    try {
      const digest = createHash('sha256');
      let offset = 0;
      for (const p of chunks) {
        let data = Buffer.alloc(p.bytes);
        if (readSync(fd, data, 0, p.bytes, offset) !== p.bytes || sha(data) !== p.sha256) {
          data = await download(p);
          if (writeSync(fd, data, 0, p.bytes, offset) !== p.bytes) throw Error('Incomplete write');
        }
        digest.update(data);
        offset += p.bytes;
      }
      if (digest.digest('hex') !== pack.sha256) throw Error('Invalid ZIP');
      ftruncateSync(fd, offset);
    } finally { closeSync(fd); }
    renameSync(tmp, path);
    return path;
  }
  return { latest, languages, editions, json, object, syncGroup, savePocket };
}

class MissingObject extends Error {
  constructor() { super('Media unavailable offline'); }
}

function comparePassages(a, b) {
  const start = e => (e.ref?.match(/^([0-9]+):([0-9]+)/) ?? []).slice(1).map(Number);
  const [ac = 0, av = 0] = start(a), [bc = 0, bv = 0] = start(b);
  return ac - bc || av - bv || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Resolve only explicitly requested codes or tags. Do not turn one script
// into another, or a language family into an arbitrary dialect.
export function editionOrder(index, preferences) {
  const tags = new Map();
  for (const [id, meta] of Object.entries(index.languages)) {
    if (typeof meta?.tag === 'string') tags.set(meta.tag.toLowerCase(), id);
  }
  const result = new Set();
  for (const preference of preferences) {
    // A regional request can fall back to the base language. Never infer
    // a sibling script or region from one that happens to be available.
    const parts = preference.toLowerCase().split('-');
    while (parts.length) {
      const key = parts.join('-');
      const id = Object.hasOwn(index.languages, key) ? key : tags.get(key);
      if (id) result.add(id);
      parts.pop();
    }
  }
  return [...result];

}
