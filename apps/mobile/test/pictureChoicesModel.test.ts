import { describe, expect, it } from 'vitest';
import {
  filmChoicesOf, filmToPut, findChoices, isOnWord, mediaStream, ownToPut, pictureChoicesOf, pictureToPut
} from '../src/keyTerms/pictureChoicesModel';

// The pictures and videos someone can put on a key word (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md).

const H = (c: string) => c.repeat(64);
const row = (text: string, hash?: string, credit?: string, format = 'jpg') => ({
  id: text, ref: '1:1', text, picture: `https://ubs.test/${text.replace(/ /g, '_')}.jpg`,
  ...(hash ? { pictureFile: { hash, format } } : {}), ...(credit ? { pictureCredit: credit } : {})
});

const ubs = {
  itemId: 'ubs-images.eng', name: 'UBS Images', source: '© UBS, CC BY-SA 4.0',
  books: [
    { rows: [row('Alabaster jar', H('a'), '© H. Zell, CC BY-SA 3.0'), row('Olive press', H('b')), row('No copy'), row('Odd format', H('c'), undefined, 'tiff')] },
    // The same picture on verses far apart is one choice.
    { rows: [row('Alabaster jar', H('a'))] }
  ]
};
const films = {
  itemId: 'vbd.eng', name: 'Video Bible Dictionary',
  dict: { kind: 'videos' as const, source: 'FIA, CC BY-SA 4.0', words: [{ id: 'w1', w: 'Wine press', p: 0 }, { id: 'w2', w: 'Synagogue', p: 1 }, { id: 'w3', w: 'Lost', p: 9 }], parts: [{ doc: 'p0', entries: 1 }, { doc: 'p1', entries: 1 }] }
};

describe('choices from the reference material', () => {
  const pics = pictureChoicesOf([ubs]);

  it('gives each picture with a copy once, with its own credit or else the set\'s', () => {
    expect(pics.map((c) => c.title)).toEqual(['Alabaster jar', 'Olive press']);
    expect(pics[0]!.picture).toEqual({ hash: H('a'), format: 'jpg', url: 'https://ubs.test/Alabaster_jar.jpg', credit: '© H. Zell, CC BY-SA 3.0' });
    expect(pics[1]!.picture!.credit).toBe('© UBS, CC BY-SA 4.0');
  });

  it('gives each video of a dictionary of videos by its word, and none of another dictionary', () => {
    expect(filmChoicesOf([films]).map((c) => [c.key, c.film?.part])).toEqual([['vbd.eng:w1', 'p0'], ['vbd.eng:w2', 'p1']]);
    expect(filmChoicesOf([{ ...films, dict: { ...films.dict, kind: 'articles' as const } }])).toEqual([]);
  });

  it('finds by title: the title itself, then its start, then a word in it, then anywhere', () => {
    const all = [...pics, ...filmChoicesOf([films])];
    expect(findChoices(all, 'press').map((c) => c.title)).toEqual(['Olive press', 'Wine press']);
    expect(findChoices(all, 'ALABÁSTER').map((c) => c.title)).toEqual(['Alabaster jar']);
    expect(findChoices(all, 'agog').map((c) => c.title)).toEqual(['Synagogue']);
    expect(findChoices(all, 'ag')).toEqual([]);
    expect(findChoices(all, '  ')).toEqual([]);
  });
});

describe('what a word names', () => {
  it('names a picture by LangQuest\'s copy, its set, its address and its credit', () => {
    const c = pictureChoicesOf([ubs])[0]!;
    expect(pictureToPut(c)).toEqual({
      kind: 'picture', hash: H('a'), format: 'jpg', itemId: 'ubs-images.eng', url: 'https://ubs.test/Alabaster_jar.jpg', title: 'Alabaster jar', credit: '© H. Zell, CC BY-SA 3.0'
    });
  });

  it('names a video by its phone copy, and nothing when its article has none', () => {
    const c = filmChoicesOf([films])[0]!;
    const entry = { id: 'w1', headword: 'Wine press', body: '', video: { url: 'https://fia.test/a1.mp4', lowHash: H('e'), poster: H('f'), seconds: 61.6 } };
    expect(filmToPut(c, entry)).toEqual({
      kind: 'video', hash: H('e'), format: 'mp4', itemId: 'vbd.eng', url: 'https://fia.test/a1.mp4', poster: H('f'), seconds: 62, title: 'Wine press', credit: 'FIA, CC BY-SA 4.0'
    });
    expect(filmToPut(c, { ...entry, video: { url: 'https://fia.test/a1.mp4' } })).toBeNull();
    expect(filmToPut(c, null)).toBeNull();
  });

  it('names a file of the team\'s own by its name, less its ending', () => {
    expect(ownToPut('picture', { hash: H('a'), format: 'jpg' }, 'wine_press-2.jpeg')).toEqual({ kind: 'picture', hash: H('a'), format: 'jpg', title: 'wine press 2' });
  });

  it('knows what is on the word already, and which folder its file is in', () => {
    const on = [{ mediaId: 'm1', kind: 'picture' as const, hash: H('a'), format: 'jpg', title: 'Alabaster jar', actorId: 'p', hlc: '0' as never }];
    const [jar, press] = pictureChoicesOf([ubs]);
    expect(isOnWord(on, jar!)).toBe(true);
    expect(isOnWord(on, press!)).toBe(false);
    expect(mediaStream({ itemId: 'ubs-images.eng' }, 'lang-1', '_org')).toBe('_org');
    expect(mediaStream({}, 'lang-1', '_org')).toBe('lang-1');
  });
});
