import { describe, expect, it } from 'vitest';
import { articlesByChapter, picturesByChapter, picturesFor } from '../src/helps/helpPicturesModel';

// The pictures on verses a kept passage takes along (docs/offline-content-plan.md section 8).

const H = (c: string) => c.repeat(64);
const row = (id: string, ref: string, hash?: string, format = 'jpg') => ({ id, ref, text: id, picture: `https://ubs.test/${id}.jpg`, ...(hash ? { pictureFile: { hash, format } } : {}) });

describe('pictures by chapter', () => {
  const book = { book: 'JHN', rows: [
    row('lamp@1:4', '1:4', H('a')), row('lamp@8:12', '8:12', H('a')), row('vine@15:1-5', '15:1-5', H('b'), 'jpeg'),
    row('boat@6:16-7:1', '6:16-7:1', H('c')), row('plain@2:1', '2:1'), { id: 'note', ref: '3:16', text: 'A note' }, row('odd', 'nowhere', H('d'))
  ] };
  const index = picturesByChapter(book);

  it('takes only the chosen chapters’ discussions, once per hash', () => {
    const audio = { hash: H('d'), format: 'm4a' as const, bytes: 300, seconds: 2 };
    const files = picturesByChapter({ book: 'JHN', rows: [
      { id: 'intro', ref: 'front:intro', text: 'Introduction', audio },
      { id: 'part', ref: '2:21-3:4', text: 'Listen', audio: { ...audio, hash: H('e') } }
    ] });
    articlesByChapter({ format: 'dictionaryPart@1', deps: [], entries: [
      { id: 'a', headword: 'Temple', body: 'Read', refs: ['JHN 3:3', 'MRK 2:7'], audio },
      { id: 'b', headword: 'Unplaced', body: 'Search', audio: { ...audio, hash: H('f') } }
    ] }, files);
    expect(picturesFor(files, 'JHN', [1])).toEqual([{ hash: H('d'), format: 'm4a' }]);
    expect(picturesFor(files, 'JHN', [2, 3]).map(f => f.hash)).toEqual([H('e'), H('d')]);
    expect(picturesFor(files, 'MRK', [2]).map(f => f.hash)).toEqual([H('d')]);
    expect(picturesFor(files, 'MRK', [1])).toEqual([]);
  });

  it('gives a passage LangQuest\'s copies of the pictures on its chapters, each once, with the address beside', () => {
    expect(picturesFor(index, 'JHN', [1])).toEqual([{ hash: H('a'), format: 'jpg', url: 'https://ubs.test/lamp@1:4.jpg' }]);
    expect(picturesFor(index, 'JHN', [6, 7, 8]).map((f) => f.hash)).toEqual([H('c'), H('a')]);
    expect(picturesFor(index, 'JHN', [15])).toEqual([{ hash: H('b'), format: 'jpg', url: 'https://ubs.test/vine@15:1-5.jpg' }]);
  });

  it('leaves out a picture with no copy, a row that is not a picture, a place that does not read, and other books', () => {
    expect(picturesFor(index, 'JHN', [2, 3])).toEqual([]);
    expect([...index.values()].flat().some((f) => f.hash === H('d'))).toBe(false);
    expect(picturesFor(index, 'MRK', [1])).toEqual([]);
  });

  it('adds a second book to the same index', () => {
    const both = picturesByChapter({ book: 'MRK', rows: [row('boat@4:36', '4:36', H('c'))] }, picturesByChapter(book));
    expect(picturesFor(both, 'MRK', [4]).map((f) => f.hash)).toEqual([H('c')]);
    expect(picturesFor(both, 'JHN', [1]).length).toBe(1);
  });
});
