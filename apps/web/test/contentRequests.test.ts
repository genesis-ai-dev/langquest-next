// The files an organization sends to the LangQuest team, their zip, the answers by email, and what staff may do
// (docs/own-content.md): worker/contentRequests.ts, contentZip.ts, contentEmails.ts and contentActions.ts.
import { UI_LANGUAGES } from '@langquest-next/core';
import { crc32, unpack } from '@langquest-next/own-content';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CONTENT_REQUEST_WORDS, contentRequestEmail } from '../../../server/contentRequestWords';
import { parseContentAction } from '../worker/contentActions';
import { sendContentEmails, type EmailedAnswer } from '../worker/contentEmails';
import { contentKey, expireContentFiles, handleContentRequests, zipLinks, type ContentDeps, type ZipContents } from '../worker/contentRequests';
import { zipBytes } from '../worker/contentZip';

const ID = '1a2b3c4d-0000-4000-8000-000000000001';
const text = (s: string) => new Uint8Array(new TextEncoder().encode(s));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const stream = (b: Uint8Array) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(b.slice(0, 3)); c.enqueue(b.slice(3)); c.close(); } });

function world(over: Partial<ContentDeps> = {}) {
  const store = new Map<string, Uint8Array>();
  const claims: unknown[] = [];
  const files: ZipContents['files'] = [];
  const deps: ContentDeps = {
    serviceKey: 'service', now: () => 1_000_000,
    profileOf: async (token) => (token === 'ana' ? 'ana' : token === 'coord' ? 'coord' : null),
    claim: async (f) => { claims.push(f); return f.by === 'ana' ? 'ok' : 'not_allowed'; },
    stored: async (_id, hash) => { claims.push(hash); },
    mayRead: async (orgId, _id, by) => orgId === 'org' && by === 'ana',
    zip: async (id) => (id === ID && files.length ? { orgId: 'org', at: '2026-12-29T00:00:00Z', files } : null),
    bucket: {
      get: async (key, range) => { const b = store.get(key); return b ? { size: b.length, body: stream(range ? b.slice(range.offset, range.offset + range.length) : b) } : null; },
      head: async (key) => { const b = store.get(key); return b ? { size: b.length } : null; },
      put: async (key, body) => { const b = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer()); store.set(key, b); return { size: b.length }; }
    },
    ...over
  };
  const put = (b: Uint8Array<ArrayBuffer>, token = 'ana', headers: Record<string, string> = {}) => handleContentRequests(new Request(`https://x/api/orgs/org/content-requests/${ID}/files/${sha(b)}`, {
    method: 'PUT', body: b, headers: { authorization: `Bearer ${token}`, 'content-length': String(b.length), 'x-crc32': String(crc32(b)), ...headers }
  }), deps);
  return { deps, store, claims, files, put };
}

describe('the originals of a request', () => {
  it('are kept under the organization and the request, for someone who manages reference material', async () => {
    const w = world(), b = text('Luke 15');
    expect((await w.put(b)).status).toBe(200);
    expect([...w.store.keys()]).toEqual([contentKey('org', ID, sha(b))]);
    expect(w.claims).toEqual([{ orgId: 'org', requestId: ID, by: 'ana', hash: sha(b), bytes: 7, crc32: crc32(b) }, sha(b)]);
    expect((await w.put(b, 'coord')).status).toBe(403);
    expect((await w.put(b, 'nobody')).status).toBe(401);
    expect((await w.put(b, 'ana', { 'x-crc32': 'x' })).status).toBe(400);
    expect((await w.put(b, 'ana', { 'content-length': String(51 * 1024 * 1024) })).status).toBe(413);
  });

  it('are not taken twice, nor once the request is sent or full', async () => {
    for (const [said, status] of [['stored', 200], ['sent', 409], ['full', 409]] as const) {
      const w = world({ claim: async () => said });
      expect((await w.put(text('a'))).status, said).toBe(status);
      expect(w.store.size).toBe(0);
    }
  });

  it('come back to their organization only, whole or a part, never as a page', async () => {
    const w = world(), b = text('Luke 15');
    await w.put(b);
    const ask = (org: string, headers = {}) => handleContentRequests(new Request(`https://x/api/orgs/${org}/content-requests/${ID}/files/${sha(b)}`, { headers: { authorization: 'Bearer ana', ...headers } }), w.deps);
    const whole = await ask('org');
    expect(await whole.text()).toBe('Luke 15');
    expect(whole.headers.get('content-disposition')).toBe('attachment');
    const part = await ask('org', { range: 'bytes=5-' });
    expect([part.status, await part.text(), part.headers.get('content-range')]).toEqual([206, '15', 'bytes 5-6/7']);
    expect((await ask('other')).status).toBe(404);
  });

  it('download as a zip by a link that ends, and give their own paths back to the app', async () => {
    const w = world(), a = text('Luke 15'), b = text('');
    for (const x of [a, b]) await w.put(x);
    w.files.push({ path: 'Guías/Lucas 15.docx', hash: sha(a), bytes: a.length, crc32: crc32(a) }, { path: 'empty.txt', hash: sha(b), bytes: 0, crc32: crc32(b) });
    const [link, ...more] = (await zipLinks(ID, w.deps))!;
    expect(more).toEqual([]);
    const res = await handleContentRequests(new Request(`https://x${link}`), w.deps);
    const name = /filename="(.+)"/.exec(res.headers.get('content-disposition')!)![1]!;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const got = await unpack([{ path: name, bytes: bytes.length, read: async () => bytes }]);
    expect(got.map((g) => g.path)).toEqual(['Guías/Lucas 15.docx', 'empty.txt']);
    expect(new TextDecoder().decode(await got[0]!.read())).toBe('Luke 15');
    expect((await handleContentRequests(new Request(`https://x${link!.replace('part=1', 'part=2')}`), w.deps)).status).toBe(403);
    expect((await handleContentRequests(new Request(`https://x${link}`), { ...w.deps, now: () => 1_000_000 + 7 * 3_600_000 })).status).toBe(403);
  });

  it('stop the zip when a file is not the size it was, and are in more than one zip past 900', async () => {
    await expect(async () => { for await (const _ of zipBytes([{ path: 'a', bytes: 9, crc32: 0, open: async () => stream(text('short')) }])); }).rejects.toThrow('zip');
    const w = world();
    for (let i = 0; i < 901; i++) w.files.push({ path: `${i}`, hash: 'a'.repeat(64), bytes: 1, crc32: 0 });
    expect(await zipLinks(ID, w.deps)).toHaveLength(2);
    expect(await zipLinks('1a2b3c4d-0000-4000-8000-000000000002', w.deps)).toBeNull();
  });

  it('go when their time is over, before the request forgets them', async () => {
    const done: string[] = [];
    const n = await expireContentFiles({ due: async () => [{ orgId: 'org', id: ID, hashes: ['a', 'b'] }], remove: async (k) => { done.push(...k); }, gone: async (id) => { done.push(id); } });
    expect([n, done]).toEqual([1, [contentKey('org', ID, 'a'), contentKey('org', ID, 'b'), ID]]);
  });
});

describe('LangQuest\'s answers by email', () => {
  it('have their words in every language of the app, with a place for the day', () => {
    expect(Object.keys(CONTENT_REQUEST_WORDS).sort()).toEqual(UI_LANGUAGES.map((l) => l.code).sort());
    for (const [code, w] of Object.entries(CONTENT_REQUEST_WORDS)) {
      expect(w.date, code).toContain('{date}');
      expect(w.subject, code).toContain('LangQuest');
    }
  });

  it('say the day as the language does, and what staff wrote', () => {
    expect(contentRequestEmail({ language: 'es', body: '¿Quieren los dos?', step: 'making', dueOn: '2027-01-07' }, 'https://app').text)
      .toBe('Tu contenido estará listo para revisar el jueves, 7 de enero de 2027.\n\n¿Quieren los dos?\n\nPara verlo y responder, abre LangQuest en una computadora:\nhttps://app');
    expect(contentRequestEmail({ language: 'xx', body: '', step: null, dueOn: null }, 'https://app').text).toMatch(/^The LangQuest team answered/);
  });

  it('are marked sent only when they went', async () => {
    const answers: EmailedAnswer[] = ['1', '2', '3'].map((id) => ({ id, to: `${id}@example.org`, language: 'en', body: 'x', step: null, dueOn: null }));
    const sent: string[][] = [];
    const r = await sendContentEmails({
      claim: async () => answers, sent: async (ids) => { sent.push(ids); },
      send: async (m) => { if (m.to.startsWith('3')) throw new Error('down'); return m.to.startsWith('2') ? { ok: false, code: 'E_X' } : { ok: true }; }
    });
    expect([r, sent]).toEqual([{ sent: 1, failed: 2 }, [['1']]]);
  });
});

describe('what staff send about a request', () => {
  const ok = { kind: 'content-request', id: ID };
  it('needs a day for a date, words to say something or to close, and rules to be ready', () => {
    expect(parseContentAction({ ...ok, do: 'making', due: '2027-01-07', text: ' Soon ' })).toMatchObject({ do: 'making', due: '2027-01-07', text: 'Soon', answers: [] });
    expect(parseContentAction({ ...ok, do: 'say', text: 'Both?', answers: ['Yes, both', 'Only  English'] })).toMatchObject({ answers: ['Yes, both', 'Only English'] });
    expect(parseContentAction({ ...ok, do: 'ready', rules: { format: 'contentRules@1' } })).toMatchObject({ rules: { format: 'contentRules@1' } });
    for (const bad of [{ do: 'making', due: 'soon' }, { do: 'say', text: ' ' }, { do: 'close' }, { do: 'ready', rules: { format: 'x' } }, { do: 'ready' }, { do: 'say', text: 'x', answers: ['1', '2', '3', '4', '5'] }, { do: 'erase' }]) {
      expect(parseContentAction({ ...ok, ...bad }), JSON.stringify(bad)).toBeNull();
    }
    expect(parseContentAction({ kind: 'content-files', id: 'x' })).toBeNull();
  });
});
