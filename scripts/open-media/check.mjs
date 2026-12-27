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
assert.deepEqual(readdirSync(v1).sort(), ['inventory.json', 'languages', 'languages.json', 'latest.json']);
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
function checkPack(pack) {
  const zip = object(pack);
  const { chunks } = json(pack.parts);
  assert(Buffer.concat(chunks.map(object)).equals(zip));
}
checkPack(root.packs.pocket);
const catalog = read(join(v1, 'languages.json'));
assert.equal(catalog.version, 1);
assert.equal(catalog.root.sha256, approved.languages);
const index = json(catalog.root);
assert.equal(index.version, 1);
assert.deepEqual(index.languages.eng.manifest, pointer.root);
assert.deepEqual(readdirSync(join(v1, 'languages')).sort(),
  Object.keys(index.languages).map(code => code + '.json').sort());
checkPack(index.art);
for (const [code, meta] of Object.entries(index.languages)) {
  assert.deepEqual(read(join(v1, 'languages', code + '.json')),
    { version: 1, root: meta.manifest, base: pointer.root });
  if (code === 'eng') continue;
  const edition = json(meta.manifest);
  assert.equal(edition.language, code);
  assert.equal(edition.version, 1);
  const translated = Object.values(edition.groups).flatMap(ref => {
    const group = json(ref);
    assert.equal(group.language, code);
    return group.items;
  });
  const labels = Object.values(edition.labels).flatMap(ref => {
    const group = json(ref);
    assert.equal(group.language, code);
    return Object.keys(group.labels);
  });
  assert.equal(new Set(labels).size, meta.labels);
  assert.equal(translated.filter(e => e.transcript).length, meta.transcripts);
  assert.equal(translated.filter(e => e.seconds).length, meta.recordings);
  for (const e of translated) if (e.transcript) assert(json(e.transcript).lines.length);
  checkPack(edition.packs.pocket);
}
if (process.argv.includes('--upgrade')) {
  const res = await fetch(origin + '/v1/inventory.json', { redirect: 'error' });
  const old = JSON.parse(await bounded(res, 5000000));
  const have = new Set(list);
  const previous = await fetch(origin + '/v1/languages.json', { redirect: 'error' });
  // Only an English-only site can lack the language catalog. Once an
  // edition ships its direct alias and language tag are part of v1.
  if (previous.status !== 404) {
    const prior = JSON.parse(await bounded(previous, 4096));
    assert.equal(prior.version, 1);
    const before = json(prior.root);
    assert.equal(before.version, 1);
    for (const [code, meta] of Object.entries(before.languages)) {
      assert.equal(index.languages[code]?.tag, meta.tag, 'Would break language ' + code);
    }
  }
  for (const file of old) {
    assert(have.has(file), 'Would break an old release: ' + file);
    reached.add(file);
  }
}
assert.equal(reached.size, list.length, 'Unlisted objects or previous release: check --upgrade');
console.log(approved, 'verified', reached.size, 'immutable files');
