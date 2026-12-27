// Reference v1 reader for a mirror or publisher. getObject never sends a
// credential, follows a redirect, or uses an address from a manifest.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { read, verify } from './release.mjs';

export const origin = 'https://api.bibletranslation.org';
const limit = 25 * 1024 * 1024;

export function safeName(ref) {
  if (!/^[a-f0-9]{64}$/.test(ref?.sha256) || !Number.isSafeInteger(ref.bytes) ||
      ref.bytes < 1 || ref.bytes > limit ||
      !['json', 'webp', 'zip'].some(ext => ref.path === '/objects/' + ref.sha256 + '.' + ext)) {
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

export function reader(dir, request = fetch) {
  const objects = join(dir, 'objects');
  mkdirSync(objects, { recursive: true });
  async function object(ref) {
    const path = join(objects, safeName(ref));
    if (existsSync(path)) {
      const bytes = readFileSync(path);
      try { return verify(ref, bytes); } catch { /* Replace damaged cache entries only after verification. */ }
    }
    const res = await request(origin + ref.path, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(90000) });
    const bytes = verify(ref, await bounded(res, ref.bytes));
    atomic(path, bytes);
    return bytes;
  }
  const json = async ref => JSON.parse(await object(ref));
  // A single revalidation suffices for an unchanged release. A caller
  // adopting a release pins the expected root independently of this check.
  async function latest() {
    const path = join(dir, 'latest.json');
    const prior = existsSync(path) ? read(path) : null;
    const res = await request(origin + '/v1/latest.json', {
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
  return { latest, json, object, syncGroup };
}
