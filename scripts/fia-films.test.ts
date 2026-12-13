import { copiesNamed, fiaFilmOf, filmId, filmUrl, guideFilms, readVideoCopies } from './fia-films';
import type { LibraryDoc } from '@langquest-next/core';

const H = (c: string) => c.repeat(64);
const A183 = 'https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4';
const copies = { format: 'videoCopies@1' as const, videos: { [A183]: { mp4: { hash: H('a'), bytes: 3_200_000 }, jpg: { hash: H('b'), bytes: 20_000 }, seconds: 67 } } };

describe('FIA films in the guides', () => {
  it('finds a film\'s copy by its address, or by the film for another size of it', () => {
    const of = fiaFilmOf(copies);
    expect(of(A183)?.mp4.hash).toBe(H('a'));
    expect(of(A183.replace('720p', '480p'))?.mp4.hash).toBe(H('a'));
    expect(of(filmUrl('a2635'))).toBeUndefined();
    expect(fiaFilmOf(null)(A183)).toBeUndefined();
    expect(filmId(A183)).toBe('a183');
    expect(filmUrl('a183')).toBe(A183);
  });

  it('names the copy and still picture of each film that has one, by its address in the release', () => {
    const named = copiesNamed([A183, filmUrl('a2635')], fiaFilmOf(copies), 'https://example.org/rel/');
    expect([...named]).toEqual([[`https://example.org/rel/${H('a')}.mp4`, H('a')], [`https://example.org/rel/${H('b')}.jpg`, H('b')]]);
  });

  it('lists the films guides show, each once, in either format', () => {
    const one = { format: 'study@1', resources: [{ ref: 'm1', kind: 'media', title: 'T', media: [{ id: '1', kind: 'video', title: '', caption: '', url: A183 }, { id: '2', kind: 'photo', title: '', caption: '', url: 'https://x/p.jpg' }] }] };
    const two = { format: 'study@2', resources: [{ ref: 'm1', kind: 'media', title: 'T', media: [{ id: '1', kind: 'video', title: '', caption: '', file: { url: A183 } }, { id: '3', kind: 'video', title: '', caption: '', file: { hash: H('c') } }] }] };
    expect([...guideFilms([{ body: one as unknown as LibraryDoc }, { body: two as unknown as LibraryDoc }])]).toEqual([A183]);
  });

  it('reads the release\'s manifest, and none when it has none yet', async () => {
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await readVideoCopies('https://example.org/rel', answer(200, copies)))?.videos[A183]?.mp4.hash).toBe(H('a'));
    expect(await readVideoCopies('https://example.org/rel', answer(404, {}))).toBeNull();
    await expect(readVideoCopies('https://example.org/rel', answer(500, {}))).rejects.toThrow('HTTP 500');
  });
});
