// An organization's own website or API read for its admin, its key, the page where another person enters the key, and
// the look each day (docs/own-content.md): worker/contentSources.ts and contentKeyPage.ts.
import { describe, expect, it } from 'vitest';
import { handleKeyPage } from '../worker/contentKeyPage';
import { handleContentSources, linkHash, lookAtSources, publicUrl, tryKey, type OpenSource, type SourceDeps } from '../worker/contentSources';

const ID = '1a2b3c4d-0000-4000-8000-000000000001', H = 'https://hope.example';
interface Asked { url: string; headers: Record<string, string> }

function world(answer: (a: Asked) => Response, over: Partial<SourceDeps> = {}, source: OpenSource = { address: `${H}/api`, how: null, key: null }) {
  const asked: Asked[] = [], kept: unknown[] = [];
  const links = new Map<string, string>();
  const deps: SourceDeps = {
    profileOf: async (t) => (t === 'ana' || t === 'coord' ? t : null),
    open: async (org, id, by) => (org === 'org' && id === ID && by === 'ana' ? source : null),
    link: async (_o, id, _b, hash) => { links.set(hash, id); return '2027-01-04T00:00:00Z'; },
    byLink: async (hash) => (links.has(hash) ? { address: source.address, orgName: 'Hope <b>' } : null),
    putKey: async (k) => { if (k.hash && !links.delete(k.hash)) return false; kept.push(k); return true; },
    allowed: async () => true,
    fetch: (async (url: string, init: RequestInit) => { const a = { url, headers: init.headers as Record<string, string> }; asked.push(a); return answer(a); }) as unknown as typeof fetch,
    ...over
  };
  const ask = (what: string, body?: unknown, token = 'ana') => handleContentSources(new Request(`https://x/api/orgs/org/content-sources/${ID}/${what}`, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), deps);
  return { deps, asked, kept, ask };
}
const said = (r: Response) => JSON.parse(decodeURIComponent(r.headers.get('x-source') ?? 'null')) as Record<string, unknown>;
const getOf = (url: string) => `get?url=${encodeURIComponent(url)}`;

describe('an address read for an admin', () => {
  it('comes back as bytes, with what the answer said of itself', async () => {
    const w = world(() => new Response('[1]', { headers: { 'content-type': 'application/json', 'x-wp-total': '84', link: `<${H}/api?page=2>; rel="next"` } }));
    const r = await w.ask(getOf(`${H}/api`));
    expect([await r.text(), r.headers.get('content-type'), r.headers.get('content-disposition')]).toEqual(['[1]', 'application/octet-stream', 'attachment']);
    expect(said(r)).toEqual({ url: `${H}/api`, status: 200, type: 'application/json', total: 84, next: `${H}/api?page=2` });
  });

  it('is only for someone who manages reference material, at a pace', async () => {
    const w = world(() => new Response('x'));
    expect([(await w.ask(getOf(H), undefined, 'coord')).status, (await w.ask(getOf(H), undefined, 'nobody')).status]).toEqual([403, 401]);
    expect((await world(() => new Response('x'), { allowed: async () => false }).ask(getOf(H))).status).toBe(429);
    expect(w.asked).toEqual([]);
  });

  it('is a public website, never a machine, this network or our own', async () => {
    const no = ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://localhost:8787/', 'https://db.internal/', 'https://app.langquest.org/api', 'https://a:b@hope.example/', 'ftp://hope.example/', 'https://hope.example:22/', 'https://hope/', 'http://169.254.169.254/'];
    expect(no.filter((u) => publicUrl(u))).toEqual([]);
    expect(publicUrl('https://www.hope.example:8443/a?b=1')?.href).toBe('https://www.hope.example:8443/a?b=1');
    // The same after the site sends us on.
    const w = world(() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }));
    const r = await w.ask(getOf(`${H}/a`));
    expect([r.status, await r.json(), w.asked.length]).toEqual([400, { error: 'not_public' }, 1]);
  });

  it('gets the key at its own site and nowhere else, also when it sends us on', async () => {
    const w = world((a) => (a.url.startsWith(`${H}/file`) ? new Response(null, { status: 302, headers: { location: 'https://cdn.example/f?api_key=K' } }) : new Response('x')), {}, { address: `${H}/api`, how: 'query:api_key', key: 'K' });
    const r = await w.ask(getOf(`${H}/api/1`));
    expect([w.asked[0]!.url, said(r)['url']]).toEqual([`${H}/api/1?api_key=K`, `${H}/api/1`]);
    await w.ask(getOf(`${H}/file`));
    await w.ask(getOf('https://hope.example.evil.example/'));
    expect(w.asked.slice(1).map((a) => a.url)).toEqual([`${H}/file?api_key=K`, 'https://cdn.example/f', 'https://hope.example.evil.example/']);
  });

  it('is at most 50 MB', async () => {
    const r = await world(() => new Response('x', { headers: { 'content-length': String(51 * 1024 * 1024) } })).ask(getOf(H));
    expect(await r.text()).toBe('');
  });
});

describe('a key', () => {
  const opens = (test: (a: Asked) => boolean) => world((a) => new Response(null, { status: test(a) ? 200 : 401 }));
  it('is sent the way the address takes it', async () => {
    const of = async (test: (a: Asked) => boolean, key: string) => tryKey(opens(test).deps, `${H}/api`, key);
    expect(await of((a) => a.headers['authorization'] === 'Bearer 12ab', ' 12ab ')).toEqual({ how: 'bearer', key: '12ab' });
    expect(await of((a) => a.headers['x-api-key'] === '12ab', '12ab')).toEqual({ how: 'header:x-api-key', key: '12ab' });
    expect(await of((a) => a.headers['authorization'] === `Basic ${btoa('ana:pass')}`, 'ana:pass')).toEqual({ how: 'basic', key: 'ana:pass' });
    expect(await of((a) => a.url === `${H}/api?key=12ab`, '12ab')).toEqual({ how: 'query:key', key: '12ab' });
    expect(await of((a) => a.headers['x-hope'] === '12ab', 'X-Hope: 12ab')).toEqual({ how: 'header:x-hope', key: '12ab' });
    expect(await of((a) => a.headers['authorization'] === 'Token 12ab', 'Token 12ab')).toEqual({ how: 'header:authorization', key: 'Token 12ab' });
    expect(await of(() => false, '12ab')).toBe('refused');
    expect(await of(() => true, 'a\nb')).toBe('bad');
    expect(await tryKey(world(() => { throw new Error('down'); }).deps, `${H}/api`, '12ab')).toBe('unreachable');
  });

  it('is kept once it opens the address, and is in no answer', async () => {
    const w = opens((a) => a.headers['x-api-key'] === 'secret-1');
    const no = await w.ask('key', { key: 'wrong' });
    expect([no.status, await no.json(), w.kept]).toEqual([400, { error: 'refused' }, []]);
    const yes = await w.ask('key', { key: 'secret-1' });
    expect(await yes.json()).toEqual({ saved: true });
    expect(w.kept).toEqual([{ orgId: 'org', id: ID, by: 'ana', how: 'header:x-api-key', key: 'secret-1' }]);
  });
});

describe('the page for the person who has the key', () => {
  const page = (w: ReturnType<typeof world>, path: string, form?: Record<string, string>) => handleKeyPage(new Request(`https://x${path}`, form ? { method: 'POST', body: new URLSearchParams(form) } : {}), w.deps);
  it('opens by a link that works once, says a wrong key there, and never shows a key', async () => {
    const w = world((a) => new Response(null, { status: a.headers['authorization'] === 'Bearer good' ? 200 : 401 }));
    const { path } = await (await w.ask('link', {})).json() as { path: string };
    expect(path).toMatch(/^\/content-key\/[0-9a-f]{32}$/);
    // Looked at twice, by an email program and by the person.
    await page(w, path);
    const first = await page(w, path);
    const html = await first.text();
    expect(first.status).toBe(200);
    expect(html).toContain('Hope &lt;b&gt;');
    expect(html).not.toContain('<script');
    expect(first.headers.get('content-security-policy')).toContain("default-src 'none'");
    const wrong = await page(w, path, { address: `${H}/api`, key: 'wrong-key' });
    const words = await wrong.text();
    expect([wrong.status, words.includes('did not accept the key'), words.includes('wrong-key')]).toEqual([400, true, false]);
    expect((await page(w, path, { address: 'http://127.0.0.1/', key: 'good' })).status).toBe(400);
    expect((await page(w, path, { address: `${H}/api/v2`, key: 'good' })).status).toBe(200);
    expect(w.kept).toEqual([{ hash: await linkHash(path.slice('/content-key/'.length)), address: `${H}/api/v2`, how: 'bearer', key: 'good' }]);
    expect((await page(w, path)).status).toBe(404);
  });

  it('is in the reader\'s language', async () => {
    expect(await (await page(world(() => new Response('x')), '/content-key/none?lang=ar')).text()).toContain('dir="rtl"');
  });
});

describe('the look each day', () => {
  it('keeps what each source says, and one that does not answer stops no other', async () => {
    const seen: [string, string][] = [];
    const lists = (url: string) => [{ kind: 'records' as const, url, name: 'G', count: 1 }];
    const r = await lookAtSources({
      due: async () => [{ id: 'a', address: 'https://down.example/', how: null, key: null, lists: lists('https://down.example/g') }, { id: 'b', address: `${H}/`, how: 'bearer', key: 'K', lists: lists(`${H}/g`) }],
      seen: async (id, print) => { seen.push([id, print]); return true; },
      fetch: (async (url: string, init: RequestInit) => { if (url.includes('down')) throw new Error('down'); expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer K'); return Response.json([{ id: 1, title: 'Luke' }]); }) as unknown as typeof fetch
    });
    expect(r).toEqual({ looked: 1, changed: 1, missed: 1 });
    expect(seen).toEqual([['b', expect.stringMatching(/^[0-9a-f]{64}$/)]]);
  });
});
