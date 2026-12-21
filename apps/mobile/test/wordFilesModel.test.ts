import { describe, expect, it } from 'vitest';
import type { KeyWordDoc } from '@langquest-next/core';
import { mediaForTeam, wordFilesByChapter, wordFilesFor } from '../src/keyTerms/wordFilesModel';

// The key-word recordings a kept passage takes along (docs/offline-content-plan.md section 8).

const H = (c: string) => c.repeat(64);
const word = (id: string, audio: KeyWordDoc['audio'], refs: string[]): KeyWordDoc => ({ id, term: id, gloss: '', ...(audio ? { audio } : {}), links: refs.map((ref) => ({ ref })) });

describe('a list\'s recordings by chapter', () => {
  const words = [
    word('prophet', { hash: H('a'), format: 'mp3', url: 'https://fia.test/t1.mp3' }, ['LUK 1:70', 'LUK 3:4', 'MAT 2:5']),
    word('temple', { hash: H('b'), format: 'm4a' }, ['LUK 1:9-2:27']),
    word('god', { hash: H('c'), format: 'mp3' }, ['LUK']),
    word('silent', undefined, ['LUK 1:20']),
    word('byAddress', { url: 'https://fia.test/only.mp3' }, ['LUK 1:1']),
    word('elsewhere', { hash: H('d'), format: 'mp3' }, [])
  ];
  const index = wordFilesByChapter(words);

  it('gives a passage the recordings of the words linked to its chapters, each once', () => {
    expect(wordFilesFor(index, 'LUK', [1]).map((f) => f.hash).sort()).toEqual([H('a'), H('b'), H('c')]);
    expect(wordFilesFor(index, 'LUK', [2, 3]).map((f) => f.hash).sort()).toEqual([H('a'), H('b'), H('c')]);
    expect(wordFilesFor(index, 'LUK', [4]).map((f) => f.hash)).toEqual([H('c')]);
    expect(wordFilesFor(index, 'MAT', [2]).map((f) => f.hash)).toEqual([H('a')]);
    expect(wordFilesFor(index, 'MRK', [1])).toEqual([]);
  });

  it('keeps the address beside the hash, and leaves out a word with no recording or one named only by address', () => {
    expect(wordFilesFor(index, 'MAT', [2])).toEqual([{ hash: H('a'), format: 'mp3', url: 'https://fia.test/t1.mp3' }]);
    const all = [...index.values()].flat().map((f) => f.hash);
    expect(new Set(all)).toEqual(new Set([H('a'), H('b'), H('c')]));
  });

  it('reads a link it cannot place as no link, and a link over a whole book once', () => {
    const odd = wordFilesByChapter([word('x', { hash: H('e'), format: 'mp3' }, ['not a ref', 'GEN', 'GEN 1:1'])]);
    expect([...odd.keys()].sort()).toEqual(['GEN *', 'GEN 1']);
    expect(wordFilesFor(odd, 'GEN', [1, 50]).length).toBe(1);
  });
});

describe('a list\'s pictures by chapter (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md)', () => {
  const jar: KeyWordDoc = {
    id: 'jar', term: 'alabaster jar', gloss: '', links: [{ ref: 'MRK 14:3' }],
    media: [
      { kind: 'picture', title: 'An alabaster jar', hash: H('1'), lowHash: H('2'), format: 'jpg', url: 'https://pics.test/jar.jpg' },
      { kind: 'picture', title: 'A jar by address', url: 'https://pics.test/only.jpg' },
      { kind: 'picture', title: 'A jar of its own', hash: H('3'), format: 'png', url: 'https://pics.test/own.png' },
      { kind: 'video', title: 'A film', lowHash: H('4') }
    ]
  };
  const index = wordFilesByChapter([jar, word('press', { hash: H('5'), format: 'mp3' }, ['MRK 12:1'])]);

  it('takes the phone\'s copy of each picture of a word linked to the chapter, with no recording needed', () => {
    expect(wordFilesFor(index, 'MRK', [14])).toEqual([
      { hash: H('2'), format: 'jpg' },
      { hash: H('3'), format: 'png', url: 'https://pics.test/own.png' }
    ]);
  });

  it('leaves out a video, a picture named only by address, and the words of other chapters', () => {
    const all = new Set([...index.values()].flat().map((f) => f.hash));
    expect(all).toEqual(new Set([H('2'), H('3'), H('5')]));
    expect(wordFilesFor(index, 'MRK', [12]).map((f) => f.hash)).toEqual([H('5')]);
  });
});

// Caleb, 2026-12-21: a picture may be in a language (a map's names); a team sees, and its phones keep, only those in
// its languages, and every picture in none.
describe('a list word\'s pictures for a team\'s languages', () => {
  const media = [
    { kind: 'picture' as const, title: 'A jar', hash: H('1') },
    { kind: 'picture' as const, title: 'Map (English)', hash: H('2'), language: 'eng' },
    { kind: 'picture' as const, title: 'Map (French)', hash: H('3'), language: 'fra' },
    { kind: 'picture' as const, title: 'Map (Swahili)', hash: H('4'), language: 'swa' }
  ];

  it('keeps the pictures in no language and in the team\'s languages, by any code a reader takes for one', () => {
    expect(mediaForTeam(media, ['fra']).map((m) => m.title)).toEqual(['A jar', 'Map (French)']);
    expect(mediaForTeam(media, ['swh', 'eng']).map((m) => m.title)).toEqual(['A jar', 'Map (English)', 'Map (Swahili)']);
    expect(mediaForTeam(media, []).map((m) => m.title)).toEqual(['A jar']);
    expect(mediaForTeam(media).length).toBe(4);
    expect(mediaForTeam(undefined, ['fra'])).toEqual([]);
  });

  it('keeps on a phone only the pictures the team sees', () => {
    const map: KeyWordDoc = { id: 'map', term: 'Galilee', gloss: '', links: [{ ref: 'MRK 1:9' }], media };
    expect(wordFilesFor(wordFilesByChapter([map], ['fra']), 'MRK', [1]).map((f) => f.hash)).toEqual([H('1'), H('3')]);
    expect(wordFilesFor(wordFilesByChapter([map]), 'MRK', [1]).length).toBe(4);
  });
});
