// Each edition is sparse. A second language never rewrites English,
// copies pictures or claims its neighbour's recording.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { safeName } from './client.mjs';
import { directory, encode, headers, inventory, pocket, read, store, verify } from './release.mjs';

const text = s => typeof s === 'string' && !!s.trim();
const code = /^[a-z]{3}(?:-[a-z0-9]{2,8})*$/;
const identifier = /^[a-zA-Z0-9_-]{1,120}$/;
const ordered = rows => rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function placement(item, scopes, books) {
  assert(text(item.id) && identifier.test(item.id) && text(item.title), 'Missing episode id or title');
  const prior = scopes.get(item.id);
  const { kind, book, ref, subject } = { ...prior, ...item };
  const topic = kind === 'topics';
  if (topic) assert(text(subject) && /^[a-z]+:[^:]+$/.test(subject) && !book && !ref);
  else {
    assert(books.has(book) && !subject);
    assert(kind === 'overviews' ? ref === 'front:intro' :
      kind === 'passages' && /^\d+:\d+(?:-(?:\d+:)?\d+)?$/.test(ref), 'Unknown placement');
  }
  const scope = topic ? { kind, subject } : { kind, book, ref };
  if (prior) assert.deepEqual(scope, prior, 'An episode id cannot move');
  scopes.set(item.id, scope);
  return scope;
}

function translation(item, scope, save) {
  const { id, title, lines, turns, mentions, seconds, variants = [] } = item;
  const row = { id, ...scope, title, variants };
  assert(Array.isArray(variants) && variants.every(v => {
    if (!text(v.role) || !text(v.type) || !text(v.url)) return false;
    const url = new URL(v.url);
    return url.protocol === 'https:' && !url.username && !url.password;
  }), 'Invalid variant');
  if (lines !== undefined) {
    assert(Array.isArray(lines) && lines.length && lines.every(pair =>
      Array.isArray(pair) && pair.length === 2 && text(pair[0]) && text(pair[1])), 'Invalid transcript');
    row.transcript = save.json({ lines, turns, mentions });
  }
  assert(row.transcript || variants.length, 'Empty translation');
  if (variants.some(v => v.type.startsWith('audio/'))) {
    assert(Number.isSafeInteger(seconds) && seconds > 0, 'Missing duration');
    row.seconds = seconds;
  }
  return row;
}

function localizedLabels(profile, subjects, save) {
  const categories = new Map();
  for (const [key, label] of Object.entries(profile.labels ?? {})) {
    const subject = subjects.get(key);
    assert(subject && text(label.title), 'Invalid subject ' + key);
    const { title, description, captions } = label;
    if (description !== undefined) assert(text(description));
    if (captions !== undefined) {
      for (const [n, value] of Object.entries(captions)) {
        assert(subject.views.some(v => String(v.number) === n) && text(value), 'Unknown view');
      }
    }
    const group = categories.get(subject.category) ?? new Map();
    group.set(key, { title, description, captions });
    categories.set(subject.category, group);
  }
  return Object.fromEntries([...categories].map(([category, group]) =>
    [category, save.json({ language: profile.language, labels: Object.fromEntries(group) })]));
}

export function buildEditions(dir, profiles) {
  const save = store(dir);
  const v1 = join(dir, 'v1');
  const json = ref => JSON.parse(verify(ref, readFileSync(join(dir, 'objects', safeName(ref)))));
  const base = read(join(v1, 'latest.json'));
  const root = json(base.root);
  assert(base.version === 1 && root.version === 1);
  const books = new Set(root.books.map(b => b.code));
  const scopes = new Map();
  const subjects = new Map();
  for (const [category, ref] of Object.entries(root.images)) {
    for (const s of json(ref).items) subjects.set(s.subject, { ...s, category });
  }
  for (const group of Object.values(root.groups)) {
    for (const { id, kind, book, ref, subject } of json(group).items) {
      scopes.set(id, subject ? { kind, subject } : { kind, book, ref });
    }
  }
  const languages = new Map([['eng', {
    name: 'English', tag: 'en', manifest: base.root,
    labels: subjects.size, transcripts: scopes.size, recordings: scopes.size
  }]]);
  const tags = new Set(['en']);
  for (const profile of profiles) {
    const { language, name, credit, episodes = [] } = profile;
    assert(text(language) && code.test(language) && language !== 'zxx' && !languages.has(language) &&
      text(name) && text(credit) && text(profile.tag), 'Invalid or repeated language');
    const [tag] = Intl.getCanonicalLocales(profile.tag);
    assert(tag && !tags.has(tag), 'Duplicate language tag ' + tag);
    tags.add(tag);
    const labels = localizedLabels(profile, subjects, save);
    const buckets = new Map();
    const seen = new Set();
    let transcripts = 0, recordings = 0;
    for (const item of episodes) {
      assert(!seen.has(item.id), 'Duplicate episode ' + item.id);
      seen.add(item.id);
      const scope = placement(item, scopes, books);
      const key = scope.book ?? 'topics-' + scope.subject.split(':')[0];
      const bucket = buckets.get(key) ?? [];
      const row = translation(item, scope, save);
      if (row.transcript) transcripts++;
      if (row.seconds) recordings++;
      bucket.push(row);
      buckets.set(key, bucket);
    }
    const groups = Object.fromEntries([...buckets].map(([key, rows]) =>
      [key, save.json({ language, items: ordered(rows) })]));
    const count = Object.keys(profile.labels ?? {}).length;
    assert(count || seen.size, 'Empty edition ' + language);
    const index = { version: 1, language, tag, name, credit, groups, labels };
    const manifest = save.json({ ...index, packs: { pocket: pocket(dir, index, save) } });
    languages.set(language, { name, tag, manifest, labels: count, transcripts, recordings });
  }
  // One cover per subject, independent of translations. Reuse it for
  // every edition, including a language with no translated labels yet.
  const art = pocket(dir, { images: root.images, credit: root.credit, groups: {} }, save);
  const pointer = { version: 1, root: save.json({
    version: 1, languages: Object.fromEntries(languages), art
  }) };
  const aliases = join(v1, 'languages');
  mkdirSync(aliases, { recursive: true });
  for (const [language, entry] of languages) {
    writeFileSync(join(aliases, language + '.json'), encode({ version: 1, root: entry.manifest, base: base.root }));
  }
  writeFileSync(join(dir, '_headers'), headers);
  writeFileSync(join(v1, 'inventory.json'), encode(inventory(dir)));
  writeFileSync(join(v1, 'languages.tmp'), encode(pointer));
  renameSync(join(v1, 'languages.tmp'), join(v1, 'languages.json'));
  return pointer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2];
  const profiles = readdirSync(input).sort().filter(n => n.endsWith('.json')).map(n => read(join(input, n)));
  console.log(buildEditions(directory, profiles));
}
