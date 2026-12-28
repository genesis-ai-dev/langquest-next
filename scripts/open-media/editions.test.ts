import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildEditions } from './editions.mjs';
import { fixture } from './fixture';
import { editionOrder, reader } from './client.mjs';

const french = {
  language: 'fra', tag: 'fr', name: 'Français', credit: 'Test',
  labels: { 'flora:Barley': { title: 'Orge' } },
  episodes: [{ id: 'f-rut-1-1', title: 'Premier', lines: [['A', 'Bonjour']] }]
};
const swahili = {
  language: 'swh', tag: 'sw', name: 'Kiswahili', credit: 'Test',
  episodes: [{ id: 'f-rut-1-2', title: 'Pili', seconds: 15, variants: [
    { role: 'original', type: 'audio/mp4', url: 'https://example.org/second.m4a' }
  ] }]
};
let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });
function setup() {
  dir = mkdtempSync(join(tmpdir(), 'obml-editions-'));
  const { root } = fixture(dir);
  const pointer = buildEditions(dir, [french, swahili]);
  const paths: string[] = [];
  const at = join(dir, 'phone');
  const request = async (url: string, opts: RequestInit) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (new Headers(opts.headers).get('If-None-Match') === 'same') return new Response(null, { status: 304 });
    return new Response(readFileSync(join(dir, path)), { headers: { ETag: 'same' } });
  };
  return { root, pointer, paths, at, client: reader(at, request), request };
}

it('preserves English and selects by id independently for recordings, labels and transcripts', async () => {
  const { root, pointer, paths, at, client, request } = setup();
  expect((await client.latest()).root).toEqual(root);
  expect((await client.syncGroup(await client.latest(), 'RUT')).items).toHaveLength(2);
  expect(await client.languages()).toEqual(pointer);
  const order = ['missing', 'fr', 'fra', 'sw', 'eng'];
  const rows = await client.editions(pointer, order, 'RUT');
  expect(rows).toMatchObject([{ title: 'Premier', language: 'fra' }, { title: 'Second', language: 'eng' }]);
  expect(await client.editions(pointer, ['fra'], 'RUT')).toHaveLength(1);
  expect(await client.editions(pointer, order, 'RUT', 'audio')).toMatchObject([
    { title: 'First', language: 'eng' }, { title: 'Pili', language: 'swh' }
  ]);
  const pictures = await client.editions(pointer, ['fra'], 'flora', 'pictures');
  expect(pictures).toMatchObject([{ title: 'Orge', language: 'fra', views: [{ caption: 'Orge' }] }]);
  const neutral = await client.editions(pointer, ['hin'], 'flora', 'pictures');
  expect(neutral[0].title).toBeUndefined();
  expect(neutral[0].views[0].preview).toEqual(pictures[0].views[0].preview);
  expect(paths.some(p => p.endsWith('.webp'))).toBe(false);
  paths.length = 0;
  expect(await client.editions(await client.languages(), order, 'RUT')).toEqual(rows);
  expect(paths).toEqual(['/v1/languages.json']);
  paths.length = 0;
  const disconnected = reader(at, request, { offline: true });
  expect(await disconnected.editions(await disconnected.languages(), order, 'RUT')).toEqual(rows);
  expect(paths).toEqual([]);
});

it('reuses unrelated editions and art, fetches no losing transcript and keeps an offline alternative', async () => {
  const { pointer, paths, client, at, request } = setup();
  const get = (ref: { path: string }) => JSON.parse(readFileSync(join(dir, ref.path), 'utf8'));
  const before = get(pointer.root);
  const base = get(before.languages.eng.manifest);
  const english = get(base.groups.RUT).items;
  await client.editions(pointer, ['fra', 'eng'], 'RUT');
  expect(paths).not.toContain(english[0].transcript.path);
  expect(paths).toContain(english[1].transcript.path);
  const changed = { ...french, labels: { 'flora:Barley': { title: 'Orge commune' } } };
  const next = buildEditions(dir, [swahili, changed]);
  const after = get(next.root);
  expect(next).not.toEqual(pointer);
  expect(after.art).toEqual(before.art);
  expect(after.languages.swh).toEqual(before.languages.swh);
  expect(get(after.languages.fra.manifest).groups).toEqual(get(before.languages.fra.manifest).groups);
  expect(buildEditions(dir, [changed, swahili])).toEqual(next);
  const offline = reader(at, request, { offline: true });
  expect(await offline.editions(pointer, ['eng', 'fra'], 'RUT')).toMatchObject([
    { language: 'fra', title: 'Premier' }, { language: 'eng', title: 'Second' }
  ]);
});

it('uses parent tags without guessing a region or a different script', () => {
  const index = { languages: {
    fra: { tag: 'fr' }, 'fra-ca': { tag: 'fr-CA' }, zht: { tag: 'zh-Hant' }, future: {}
  } };
  expect(editionOrder(index, ['fr-CA', 'fr', 'zh-Hans'])).toEqual(['fra-ca', 'fra']);
  expect(editionOrder(index, ['zh-Hant-TW', 'fr-BE'])).toEqual(['zht', 'fra']);
});

it('keeps the last verified selection after a damaged update, without changing explicit pins', async () => {
  const { at, client, request, paths } = setup();
  const order = ['fr-CA', 'eng'];
  const good = await client.editions(await client.languages(), order, 'RUT');
  const next = buildEditions(dir, [{ ...french, episodes: [
    { ...french.episodes[0], lines: [['A', 'Bonsoir']] }
  ] }]);
  const update = reader(at, async (url: string) => {
    if (url.endsWith(next.root.path)) return new Response('bad data');
    return request(url, {});
  });
  await expect(update.editions(await update.languages(), order, 'RUT')).rejects.toThrow();
  paths.length = 0;
  const phone = reader(at, request, { offline: true });
  expect(await phone.editions(await phone.languages(), order, 'RUT')).toEqual(good);
  await expect(phone.editions(next, order, 'RUT')).rejects.toThrow(/offline/);
  expect(paths).toEqual([]);
});

it('rejects malformed translations, moved ids and unknown subjects', () => {
  setup();
  const episode = french.episodes[0]!;
  for (const invalid of [
    { language: '../eng' }, { language: 'zxx' }, { episodes: [{ ...episode, id: undefined }] },
    { episodes: [{ ...episode, lines: [['', 'Bad']] }] }, { episodes: [episode, episode] },
    { episodes: [{ ...episode, ref: '1:3' }] },
    { episodes: [{ ...episode, lines: [] }] },
    { labels: { 'flora:missing': { title: '???' } } },
    { episodes: [{ ...episode, variants: [{ type: 'audio/mp4', role: 'original', url: 'file:///x' }] }] }
  ]) expect(() => buildEditions(dir, [{ ...french, ...invalid }])).toThrow();
  expect(() => buildEditions(dir, [french, french])).toThrow();
});
