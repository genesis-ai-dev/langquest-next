// Before publishing: verify the closure of the release, all file names,
// counts and the digest pinned for the staff import. Preserve old objects.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { bounded, origin, safeName } from './client.mjs';
import { directory, inventory, read, verify } from './release.mjs';

const approved = JSON.parse(readFileSync(new URL('./approved.json', import.meta.url)));
const v1 = join(directory, 'v1');
assert.deepEqual(readdirSync(directory).sort(), ['_headers', 'objects', 'v1']);
assert.deepEqual(readdirSync(v1).sort(), ['inventory.json', 'latest.json']);
for (const file of readdirSync(directory, { recursive: true })) {
  assert(!lstatSync(join(directory, file)).isSymbolicLink());
}
const list = inventory(directory);
assert.deepEqual(list, read(join(v1, 'inventory.json')));
const pointer = read(join(v1, 'latest.json'));
assert.equal(pointer.version, 1);
assert.equal(pointer.root.sha256, approved.root);
const reached = new Set();
function object(ref) {
  const name = safeName(ref);
  reached.add(name);
  return verify(ref, readFileSync(join(directory, 'objects', name)));
}
const json = ref => JSON.parse(object(ref));
const root = json(pointer.root);
assert.equal(root.version, 1);
const episodes = Object.values(root.groups).flatMap(ref => json(ref).items);
const subjects = Object.values(root.images).flatMap(ref => json(ref).items);
assert.equal(new Set(episodes.map(e => e.id)).size, approved.episodes);
assert.equal(new Set(subjects.map(i => i.subject)).size, approved.subjects);
assert.equal(subjects.flatMap(i => i.views).length, approved.views);
for (const e of episodes) assert(json(e.transcript).lines.length > 0);
for (const s of subjects) for (const v of s.views) object(v.preview);
const zip = object(root.packs.pocket);
const { chunks } = json(root.packs.pocket.parts);
assert(Buffer.concat(chunks.map(object)).equals(zip));
if (process.argv.includes('--upgrade')) {
  const res = await fetch(origin + '/v1/inventory.json', { redirect: 'error' });
  const old = JSON.parse(await bounded(res, 5000000));
  const have = new Set(list);
  for (const file of old) {
    assert(have.has(file), 'Would break an old release: ' + file);
    reached.add(file);
  }
}
assert.equal(reached.size, list.length, 'Unlisted objects or previous release: check --upgrade');
console.log(approved, 'verified', reached.size, 'immutable files');
