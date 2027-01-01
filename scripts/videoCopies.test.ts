import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { films } from './video-copies';

// The weekly job reads every list of films, about 200, before it copies one
// film, so a list that the file server fails to give once must not end the
// run (LAN-690). A list that stays away still ends it, with its address: the
// run must not pass as if it had read every film.

const LIST = '/arb/json/002.content.json';
const film = (name: string) => `https://films.example/${name}.mp4`;

/** The catalog and two languages of two lists each; `first` is what one list answers before it is itself. */
function sources(...first: (number | 'lost')[]) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url.endsWith(LIST) && first.length) {
      const answer = first.shift()!;
      if (answer === 'lost') throw new TypeError('fetch failed');
      return new Response('', { status: answer });
    }
    if (url.endsWith('/api/catalog')) return Response.json({ editions: ['arb', 'eng'].map((language) => ({ resource_code: 'VideoBibleDictionary', language })) });
    if (url.endsWith('/metadata.json')) return Response.json({ scripture_burrito: { ingredients: { 'json/001.content.json': {}, 'json/002.content.json': {} } } });
    const [, lang, list] = /\/(\w+)\/json\/(\d+)\.content\.json$/.exec(url)!;
    return Response.json([{ content: `<a href='${film(`${lang}-${list}`)}'>link</a>` }]);
  });
  return () => asked.filter((u) => u.endsWith(LIST)).length;
}

/** `films()` with its waits passed at once: the films it names, or what it stopped on. */
async function read(): Promise<string[] | string> {
  const done = films().then((f) => [...f].sort(), (e: Error) => e.message);
  await vi.runAllTimersAsync();
  return done;
}

const ALL = ['arb-001', 'arb-002', 'eng-001', 'eng-002'].map(film);

describe('the lists of films', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('names every film when one list answers 503 once', async () => {
    const asks = sources(503);
    expect(await read()).toEqual(ALL);
    expect(asks()).toBe(2);
  });

  it('names every film when the connection is lost, then two 5xx', async () => {
    const asks = sources('lost', 502, 503);
    expect(await read()).toEqual(ALL);
    expect(asks()).toBe(4);
  });

  it('stops with the address after four tries', async () => {
    const asks = sources(503, 503, 503, 503);
    expect(await read()).toMatch(/\/arb\/json\/002\.content\.json: HTTP 503$/);
    expect(asks()).toBe(4);
  });

  it('stops at once for a list that is not there', async () => {
    const asks = sources(404);
    expect(await read()).toMatch(/HTTP 404$/);
    expect(asks()).toBe(1);
  });
});
