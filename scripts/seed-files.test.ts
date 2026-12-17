import type { LibraryDoc } from '@langquest-next/core';
import { askStore, checkFiles, filesReport, namedFiles } from './seed-files';

const S3 = 'https://s3.amazonaws.com/cbbt-er.public';
const guide = {
  format: 'study@1', title: 'Luke 2:1–7', pattern: 'FIA', about: '', source: 'fia.bible · English', language: 'eng', ref: 'LUK 2:1-7', versification: 'v'.repeat(64),
  steps: [
    { id: 'hear', title: 'Hear and Heart', text: '', audio: { url: `${S3}/pericopes/eng/luk/p2/s1/v1.1/vbr6.mp3`, seconds: 60 } },
    { id: 'stage', title: 'Setting the Stage', text: '', audio: { url: `${S3}/pericopes/eng/luk/p2/s2/v1.1/vbr6.mp3` } },
    { id: 'speak', title: 'Speaking the Word', text: '', audio: { seconds: 30 } }
  ],
  resources: [
    { ref: 'm387', kind: 'media', title: 'Manger', media: [{ id: 'a284', kind: 'photo', title: '', caption: '', url: `${S3}/media/photos/a284/500.jpg` }] },
    { ref: 'c47', kind: 'map', title: 'Bethlehem', media: [{ id: 'c47', kind: 'map', title: '', caption: '' }] }
  ],
  terms: [{ id: 't63', term: 'manger', body: '', audioUrl: `${S3}/terms/eng/t63/vbr4.mp3` }],
  deps: []
} as unknown as LibraryDoc;
const french = { ...(guide as object), language: 'fra', steps: [], terms: [] } as unknown as LibraryDoc;
const words = {
  format: 'material@1', kind: 'key_terms', title: 'FIA key words (English)', language: 'eng', pattern: 'FIA', deps: [],
  terms: [{ id: 't104', term: 'grace', gloss: '', body: '', audio: { url: `${S3}/terms/eng/t104/vbr4.mp3` } }]
} as unknown as LibraryDoc;
const collection = { format: 'collection@1', title: 'FIA study guides (English)', entries: [{ ref: 'LUK 2:1-7', doc: 'x', url: 'https://example.org/not-a-file' }], deps: [] } as unknown as LibraryDoc;

describe('the files the seed checks', () => {
  it('lists every address a guide or key-word list names, with where, and nothing else', () => {
    const named = namedFiles([{ body: guide }, { body: french }, { body: words }, { body: collection }]);
    expect(Object.fromEntries(named)).toEqual({
      [`${S3}/pericopes/eng/luk/p2/s1/v1.1/vbr6.mp3`]: ['eng LUK 2:1-7 steps.hear.audio'],
      [`${S3}/pericopes/eng/luk/p2/s2/v1.1/vbr6.mp3`]: ['eng LUK 2:1-7 steps.stage.audio'],
      [`${S3}/media/photos/a284/500.jpg`]: ['eng LUK 2:1-7 resources.m387.media.a284', 'fra LUK 2:1-7 resources.m387.media.a284'],
      [`${S3}/terms/eng/t63/vbr4.mp3`]: ['eng LUK 2:1-7 terms.t63.audio'],
      [`${S3}/terms/eng/t104/vbr4.mp3`]: ['eng FIA key words (English) terms.t104.audio']
    });
  });

  it('asks with HEAD, and for the first byte where a server refuses HEAD', async () => {
    const asked: string[] = [];
    const get = (async (_url: string, init?: RequestInit) => {
      asked.push(init?.method ?? `GET ${new Headers(init?.headers).get('Range')}`);
      return new Response(null, { status: init?.method === 'HEAD' ? 405 : 206 });
    }) as typeof fetch;
    expect(await askStore('https://example.org/a.mp3', get)).toBe(206);
    expect(asked).toEqual(['HEAD', 'GET bytes=0-0']);
  });

  it('tries a failed request three times, then says why', async () => {
    let tries = 0;
    const flaky = (async () => { tries++; if (tries < 3) throw new Error('socket hang up'); return new Response(null, { status: 403 }); }) as typeof fetch;
    expect(await askStore('https://example.org/a.mp3', flaky)).toBe(403);
    const down = (async () => { throw new Error('getaddrinfo ENOTFOUND'); }) as typeof fetch;
    expect(await askStore('https://example.org/a.mp3', down)).toBe('getaddrinfo ENOTFOUND');
  });

  it('asks every address once, a few at a time', async () => {
    let running = 0;
    let most = 0;
    const urls = Array.from({ length: 40 }, (_, i) => `https://example.org/${i}.mp3`);
    const answers = await checkFiles(urls, async (url) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      return url.endsWith('7.mp3') ? 403 : 200;
    }, 4);
    expect(answers.size).toBe(40);
    expect(most).toBe(4);
    expect([...answers].filter(([, a]) => a === 403).map(([u]) => u)).toEqual(['https://example.org/7.mp3', 'https://example.org/17.mp3', 'https://example.org/27.mp3', 'https://example.org/37.mp3']);
  });

  it('reports what did not load: by answer, kind and language, and every place in its list', () => {
    const named = namedFiles([{ body: guide }, { body: french }, { body: words }]);
    const answers = new Map<string, number | string>([...named.keys()].map((u) => [u, u.includes('/s2/') || u.includes('a284') ? 403 : 200]));
    const report = filesReport(named, answers);
    expect(report.total).toBe(5);
    expect(report.failed.map((f) => f.url)).toEqual([`${S3}/pericopes/eng/luk/p2/s2/v1.1/vbr6.mp3`, `${S3}/media/photos/a284/500.jpg`]);
    expect(report.text).toContain('files: 3 of 5 load');
    expect(report.text).toContain('did not load: 403 2');
    expect(report.text).toContain('by kind: step audio 1, pictures and maps 1');
    expect(report.text).toContain('by language: eng 2');
    expect(report.text).toContain('(eng LUK 2:1-7 resources.m387.media.a284 and 1 more)');
    expect(report.tsv).toBe(
      `403\t${S3}/pericopes/eng/luk/p2/s2/v1.1/vbr6.mp3\teng LUK 2:1-7 steps.stage.audio\n` +
      `403\t${S3}/media/photos/a284/500.jpg\teng LUK 2:1-7 resources.m387.media.a284; fra LUK 2:1-7 resources.m387.media.a284\n`
    );
    expect(filesReport(named, new Map([...named.keys()].map((u) => [u, 200])))).toMatchObject({ failed: [], text: 'files: 5 of 5 load', tsv: '' });
  });
});
