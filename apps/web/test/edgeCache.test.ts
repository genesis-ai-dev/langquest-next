import { edgeCached, type Edge } from '../worker/edgeCache';

/** Answers that are the same for everyone, kept where they were asked (worker/edgeCache.ts). */
function edge() {
  const kept = new Map<string, Response>();
  const waiting: Promise<unknown>[] = [];
  const e: Edge = {
    cache: {
      async match(key) { return kept.get(key.url)?.clone(); },
      async put(key, response) { kept.set(key.url, new Response(await response.text(), response)); }
    },
    waitUntil: (p) => { waiting.push(p); }
  };
  return { e, kept, done: () => Promise.all(waiting) };
}

const answer = (text: string, cacheControl = 'public, max-age=300', status = 200) => {
  const make = vi.fn(async () => new Response(text, { status, headers: { 'cache-control': cacheControl } }));
  return make;
};

describe('edgeCached', () => {
  it('makes a public answer once, and gives the kept one after that, with headers that may be added to', async () => {
    const { e, done } = edge();
    const make = answer('hello');
    expect(await (await edgeCached('a/en', e, make)).text()).toBe('hello');
    await done();
    const again = await edgeCached('a/en', e, make);
    again.headers.set('x-content-type-options', 'nosniff');
    expect(await again.text()).toBe('hello');
    expect(again.headers.get('cache-control')).toBe('public, max-age=300');
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('keeps each name apart, so one language never gets another\'s answer', async () => {
    const { e, done } = edge();
    await edgeCached('a/en', e, answer('hello'));
    await done();
    expect(await (await edgeCached('a/fr', e, answer('bonjour'))).text()).toBe('bonjour');
  });

  it.each([
    ['a failure', answer('down', 'public, max-age=300', 503)],
    ['an answer for one person', answer('yours', 'private, max-age=300')],
    ['a page that could not read its list', answer('no list', 'no-store')]
  ])('keeps nothing of %s', async (_what, make) => {
    const { e, kept, done } = edge();
    await edgeCached('a/en', e, make);
    await done();
    expect(kept.size).toBe(0);
  });

  it('answers without a cache, or with one that fails', async () => {
    expect(await (await edgeCached('a/en', null, answer('hello'))).text()).toBe('hello');
    const broken: Edge = { cache: { match: async () => { throw new Error('down'); }, put: async () => { throw new Error('down'); } }, waitUntil: () => undefined };
    expect(await (await edgeCached('a/en', broken, answer('hello'))).text()).toBe('hello');
  });
});
