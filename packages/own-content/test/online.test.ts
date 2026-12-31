import { addressOf, bookNames, buildContent, fingerprint, gather, guessRules, look, readGiven, SourceError, type Fetched, type Get, type SourceFile, type SourceList } from '../src/index';

interface Page { status?: number; type?: string; body: string; total?: number; next?: string }
/** A site as a map from address to answer; what it has not is a 404. */
const site = (pages: Record<string, string | object | Page>): Get & { asked: string[] } => {
  const asked: string[] = [];
  const get = async (url: string): Promise<Fetched> => {
    asked.push(url);
    const x = pages[url];
    const p: Page = x === undefined ? { status: 404, body: 'no' } : typeof x === 'string' ? { body: x } : 'body' in x && typeof x.body === 'string' ? (x as Page) : { body: JSON.stringify(x), type: 'application/json' };
    return { url, status: p.status ?? 200, type: p.type ?? (p.body.startsWith('<?xml') ? 'application/xml' : 'text/html'), bytes: new Uint8Array(new TextEncoder().encode(p.body)), ...(p.total !== undefined ? { total: p.total } : {}), ...(p.next ? { next: p.next } : {}) };
  };
  return Object.assign(get, { asked });
};
const H = 'https://hope.example';
const long = 'A man went down from Jerusalem to Jericho, and robbers met him on the road. '.repeat(5);
const found = async (get: Get, url: string): Promise<SourceList[]> => { const r = await look(get, url); if (!('found' in r)) throw new Error(JSON.stringify(r)); return r.found; };
const whole = (get: Get, lists: SourceList[]) => gather(get, lists, () => undefined);
const textOf = async (g: { read(): Promise<Uint8Array> }) => new TextDecoder().decode(await g.read());
const records = async (g: { read(): Promise<Uint8Array> }) => JSON.parse(await textOf(g)) as Record<string, unknown>[];

describe('what is at an address', () => {
  it('is what a person types', () => {
    expect([' hope.example/studies ', 'http://a.org', 'not an address', 'hope', 'ftp://a.org'].map(addressOf)).toEqual(['https://hope.example/studies', 'http://a.org/', null, null, null]);
  });

  it('needs a key when it says so, and another address when nothing is there', async () => {
    expect(await look(site({ [H]: { status: 401, body: '' } }), H)).toEqual({ needs: 'key', address: H });
    expect(await look(site({}), H)).toEqual({ needs: 'address' });
  });

  it('is a list of records, with how many there are and where they stand', async () => {
    expect(await found(site({ [`${H}/api/study-guides`]: { meta: { total: 120 }, data: [{ id: 1, title: 'Luke 10', text: long }] } }), `${H}/api/study-guides`))
      .toEqual([{ kind: 'records', url: `${H}/api/study-guides`, name: 'Study guides', at: 'data', count: 120 }]);
  });

  it('is each list an index names, and the record of each when a list is short', async () => {
    const lists = await found(site({
      [`${H}/api`]: { guides: `${H}/api/guides`, words: '/api/words', other: 'https://other.example/x' },
      [`${H}/api/guides`]: [{ id: 1, title: 'Luke 10', url: `${H}/api/guides/1` }], [`${H}/api/words`]: [{ id: 'grace', term: 'Grace', meaning: long }]
    }), `${H}/api`);
    expect(lists).toEqual([{ kind: 'records', url: `${H}/api/guides`, name: 'Guides', detail: '{url}', count: 1 }, { kind: 'records', url: `${H}/api/words`, name: 'Words', count: 1 }]);
  });

  it('is what an API says of itself', async () => {
    const lists = await found(site({
      [`${H}/openapi.json`]: { openapi: '3.0.0', servers: [{ url: '/v1' }], paths: { '/guides': { get: {} }, '/guides/{id}': { get: {} }, '/search': { get: { parameters: [{ name: 'q', required: true }] } }, '/login': { post: {} } } },
      [`${H}/v1/guides`]: [{ id: 1, title: 'Luke 10' }]
    }), `${H}/openapi.json`);
    expect(lists).toEqual([{ kind: 'records', url: `${H}/v1/guides`, name: 'Guides', detail: `${H}/v1/guides/{id}`, count: 1 }]);
  });

  it('is the kinds of content of a WordPress site', async () => {
    const lists = await found(site({
      [`${H}/`]: `<html><head><link rel="https://api.w.org/" href="${H}/wp-json/" /></head></html>`,
      [`${H}/wp-json/wp/v2/types`]: { post: { name: 'Posts', rest_base: 'posts' }, study: { name: 'Studies', rest_base: 'studies' }, wp_block: { name: 'Patterns', rest_base: 'blocks' } },
      [`${H}/wp-json/wp/v2/posts?per_page=50`]: { body: '[]', type: 'application/json', total: 0 },
      [`${H}/wp-json/wp/v2/studies?per_page=50`]: { body: JSON.stringify([{ id: 1, title: { rendered: 'Luke 10' }, content: { rendered: long } }]), type: 'application/json', total: 84 }
    }), `${H}/`);
    expect(lists).toEqual([{ kind: 'records', url: `${H}/wp-json/wp/v2/studies?per_page=50`, name: 'Studies', count: 84 }]);
  });

  const MAP = `<?xml version="1.0"?><urlset>${['/', '/studies/luke-10', '/studies/luke-15', '/news/a'].map((p) => `<url><loc>${H}${p}</loc><lastmod>2026-01-01</lastmod></url>`).join('')}</urlset>`;
  it('is a website\'s pages, by the part of the site they stand in', async () => {
    const lists = await found(site({ [`${H}/`]: '<html><a href="/studies/luke-10">x</a></html>', [`${H}/sitemap.xml`]: `<?xml version="1.0"?><sitemapindex><sitemap><loc>${H}/a.xml</loc></sitemap></sitemapindex>`, [`${H}/a.xml`]: MAP }), `${H}/`);
    expect(lists.map((l) => [l.name, l.under, l.count])).toEqual([['Studies', '/studies/', 2], ['hope.example', '/', 1], ['News', '/news/', 1]]);
  });

  it('is the links and the files on a page of a site with no list of its pages', async () => {
    const lists = await found(site({ [`${H}/guides/`]: '<html><title>Guides | Hope</title><a href="luke-10.html">1</a><a href="luke-15.html#top">2</a><a href="/files/Luke%2001.docx">3</a><a href="https://other.example/">4</a></html>' }), `${H}/guides/`);
    expect(lists.map((l) => [l.kind, l.name, l.count])).toEqual([['files', 'Guides', 1], ['pages', 'Guides', 2]]);
  });
});

describe('a list read whole', () => {
  it('is every page of it, in each way an API says the next one', async () => {
    const one = (id: number) => ({ id, title: `T${id}`, text: long });
    const ways: Record<string, object | Page>[] = [
      { [`${H}/g`]: { data: [one(1)], links: { next: `${H}/g?page=2` } }, [`${H}/g?page=2`]: { data: [one(2)], links: { next: null } } },
      { [`${H}/g`]: { data: [one(1)], meta: { page: 1, totalPages: 2 } }, [`${H}/g?page=2`]: { data: [one(2)], meta: { page: 2, totalPages: 2 } } },
      { [`${H}/g`]: { data: [one(1)], offset: 0, limit: 1, total: 2 }, [`${H}/g?offset=1`]: { data: [one(2)], offset: 1, limit: 1, total: 2 } },
      { [`${H}/g`]: { type: 'application/json', body: JSON.stringify({ data: [one(1)] }), next: `${H}/g?after=1` }, [`${H}/g?after=1`]: { data: [one(2)] } },
      // A server that does not know "page" gives the first page for ever.
      { [`${H}/g`]: { data: [one(1), one(2)], page: 1, totalPages: 9 }, [`${H}/g?page=2`]: { data: [one(1), one(2)], page: 1, totalPages: 9 } }
    ];
    for (const w of ways) { const get = site(w); expect((await records((await whole(get, await found(get, `${H}/g`)))[0]!)).map((r) => r['id'])).toEqual([1, 2]); }
  });

  it('has each record\'s own words when the list says only its name', async () => {
    const get = site({ [`${H}/g`]: [{ id: 1, title: 'Luke 10', self: '/g/1' }], [`${H}/g/1`]: { data: { id: 1, body: long } } });
    expect(await records((await whole(get, await found(get, `${H}/g`)))[0]!)).toEqual([{ id: 1, title: 'Luke 10', self: '/g/1', body: long }]);
  });

  it('has a page that did not come as a file that does not open, and never half of a list', async () => {
    const get = site({ [`${H}/s/`]: '<html><a href="/s/luke-10">1</a><a href="/s/luke-11">2</a></html>', [`${H}/s/luke-10`]: `<html><p>${long}</p></html>`, [`${H}/g`]: { data: [{ id: 1, title: 'A', text: long }], next: `${H}/g?page=2` } });
    const given = await whole(get, await found(get, `${H}/s/`));
    expect((await Promise.all(given.map(async (g) => (await readGiven(g)).files[0]!.problem)))).toEqual([undefined, 'broken']);
    await expect(whole(get, await found(get, `${H}/g`))).rejects.toEqual(new SourceError(404));
  });

  it('says that a key is needed', async () => {
    await expect(whole(site({ [`${H}/g`]: { status: 403, body: '' } }), [{ kind: 'records', url: `${H}/g`, name: 'G', count: 1 }])).rejects.toEqual(new SourceError(403));
  });

  it('becomes guides, with the pictures of an API and of a page, two of them with one name', async () => {
    const html = (n: string) => `<html><head><title>Luke ${n} | Hope</title></head><body><nav><a href="/">Home</a></nav><main><h2>Listen</h2><p>${long}</p><img src="data:x" data-src="../img/${n}/road.jpg" alt="Road ${n}"><h2>Talk</h2><p>Who was it?</p><audio src="https://cdn.example/a%20b.mp3"></audio></main><footer>Hope 2026</footer></body></html>`;
    const get = site({
      [`${H}/g`]: [{ title: 'Luke 15:1-7 The lost sheep', html: `<h2>Listen</h2><p>${long}</p><img src="/img/road.jpg"><h2>Talk</h2><p>Why?</p>` }],
      [`${H}/s/`]: '<html><a href="/s/luke-10">1</a><a href="/s/luke-11">2</a></html>', [`${H}/s/luke-10`]: html('10'), [`${H}/s/luke-11`]: html('11'),
      [`${H}/img/road.jpg`]: 'A', [`${H}/img/10/road.jpg`]: 'B', [`${H}/img/11/road.jpg`]: 'C', 'https://cdn.example/a%20b.mp3': 'D'
    });
    const given = await whole(get, [...await found(get, `${H}/g`), ...await found(get, `${H}/s/`)]);
    expect(given.map((g) => g.path)).toEqual(['hope.example/g.json', 'hope.example/s/luke-10.html', 'hope.example/s/luke-11.html', 'hope.example/img/road.jpg', 'hope.example/img/10/road.jpg', 'cdn.example/a b.mp3', 'hope.example/img/11/road.jpg']);
    expect(await textOf(given[4]!)).toBe('B');
    const files: SourceFile[] = [];
    for (const g of given) files.push(...(await readGiven(g)).files);
    expect(files.filter((f) => f.problem)).toEqual([]);
    const names = bookNames();
    const built = buildContent(files, guessRules(files, names, 'eng'), names);
    expect(built.guides.map((g) => [g.title, g.steps.map((s) => s.title).filter((t) => t === 'Listen' || t === 'Talk'), g.media.map((m) => m.file)])).toEqual([
      ['Luke 15:1-7 The lost sheep', ['Listen', 'Talk'], ['hope.example/img/road.jpg']], ['Luke 10', ['Listen', 'Talk'], ['hope.example/img/10/road.jpg']], ['Luke 11', ['Listen', 'Talk'], ['hope.example/img/11/road.jpg']]
    ]);
    expect(JSON.stringify(files)).not.toContain('Home');
    expect(built.guides[1]!.steps.at(-1)!.recording).toBe('cdn.example/a b.mp3');
  });
});

describe('what a source says now, in short', () => {
  const lists: SourceList[] = [{ kind: 'records', url: `${H}/g`, name: 'G', count: 1 }];
  const print = (r: object) => fingerprint(site({ [`${H}/g`]: [r] }), lists);
  it('changes when a record does, and not when somebody only read it', async () => {
    const a = await print({ id: 1, title: 'Luke 10', modified: '2026-01-01', views: 1 });
    expect(await print({ id: 1, title: 'Luke 10', modified: '2026-01-01', views: 2 })).toBe(a);
    expect(await print({ id: 1, title: 'Luke 10', modified: '2026-01-02', views: 1 })).not.toBe(a);
  });
  it('is not worked out from an address that fails', async () => { await expect(fingerprint(site({}), lists)).rejects.toEqual(new SourceError(404)); });
});
