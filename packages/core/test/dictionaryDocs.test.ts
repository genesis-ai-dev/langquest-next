import {
  bookIndexes, dictionaryBookFor, entriesOnPassage, findWords, lookUp, partsOf, searchForm,
  type DictionaryBookDoc, type DictionaryDoc, type DictionaryPartDoc
} from '../src/dictionaryDocs';
import { guideSetOf, referencedDocs, validateDoc, withDeps } from '../src/libraryDocs';
import { formatMayGoInStartingCopy } from '../src/libraryInUse';
import { parseRef } from '../src/versification';

const H = (c: string) => c.repeat(64);

const part0: DictionaryPartDoc = {
  format: 'dictionaryPart@1', deps: [],
  entries: [
    { id: '3263', headword: 'Sabbath', body: 'The seventh day.', refs: ['LUK 13:10-17', 'EXO 20:8-11'] },
    { id: '4120', headword: 'Synagogue', forms: ['synagogues'], body: 'A building where Jewish people gather.', refs: ['LUK 13:10', 'MAT 4:23'],
      video: { url: 'https://example.org/a186.mp4', seconds: 88, poster: 'https://example.org/a186.jpg' } }
  ]
};
const part1: DictionaryPartDoc = {
  format: 'dictionaryPart@1', deps: [],
  entries: [{ id: 'G4864', headword: 'συναγωγή', strong: 'G4864', gloss: 'synagogue', body: 'a gathering', refs: ['LUK 13:10'] }]
};
const luke: DictionaryBookDoc = {
  format: 'dictionaryBook@1', book: 'LUK', deps: [],
  rows: [{ ref: '4:16', ids: ['4120'] }, { ref: '13:10', ids: ['4120', 'G4864'] }, { ref: '13:10-17', ids: ['3263'] }, { ref: '13:22-30', ids: ['x'] }]
};
const dict: DictionaryDoc = withDeps<DictionaryDoc>({
  format: 'dictionary@1', kind: 'articles', title: 'Aquifer Open Bible Dictionary (English)', language: 'eng', pattern: 'AOBD',
  source: 'Mission Mutual, CC BY-SA 4.0', versification: H('a'),
  words: [
    { id: '3263', w: 'Sabbath', p: 0 },
    { id: '4120', w: 'Synagogue', p: 0, f: ['synagogues'] },
    { id: 'G4864', w: 'συναγωγή', p: 1, s: 'G4864' }
  ],
  parts: [{ doc: H('b'), entries: 2 }, { doc: H('c'), entries: 1 }],
  books: [{ book: 'LUK', doc: H('d'), entries: 3 }],
  deps: []
});

describe('dictionaries: documents', () => {
  it('a dictionary, its parts and its index are valid; broken ones say why', () => {
    expect(validateDoc(dict)).toBeNull();
    expect(validateDoc(part0)).toBeNull();
    expect(validateDoc(part1)).toBeNull();
    expect(validateDoc(luke)).toBeNull();
    expect(validateDoc({ ...dict, kind: 'glossary' })).toMatch(/kind/);
    expect(validateDoc({ ...dict, words: [{ id: '1', w: 'A', p: 2 }] })).toMatch(/part/);
    expect(validateDoc({ ...dict, words: [{ id: '1', w: 'A', p: 0 }, { id: '1', w: 'B', p: 0 }] })).toMatch(/repeated/);
    // A lexicon's word carries its short meaning and its count of verses.
    expect(validateDoc({ ...dict, words: [{ id: '1', w: 'A', p: 0, g: 'to comb wool', n: 1 }] })).toBeNull();
    expect(validateDoc({ ...dict, words: [{ id: '1', w: 'A', p: 0, g: 3 }] })).toMatch(/short meaning/);
    expect(validateDoc({ ...dict, words: [{ id: '1', w: 'A', p: 0, n: 1.5 }] })).toMatch(/count of verses/);
    expect(validateDoc({ ...luke, rows: [{ ref: '13', ids: ['a'] }] })).toMatch(/does not read/);
    expect(validateDoc({ ...part0, entries: [{ id: 'v', headword: 'V', body: '', video: { url: 'http://x.org/v.mp4' } }] })).toMatch(/https/);
    expect(validateDoc({ ...part0, entries: [{ id: 'v', headword: 'V', body: '', video: { seconds: 3 } }] })).toMatch(/address or a hash/);
  });

  it('names its versification, parts and indexes, goes in a starting copy, and is chosen with its language', () => {
    expect(referencedDocs(dict)).toEqual([H('a'), H('b'), H('c'), H('d')]);
    expect(formatMayGoInStartingCopy('dictionary@1')).toBe(true);
    expect(formatMayGoInStartingCopy('dictionaryPart@1')).toBe(true);
    expect(formatMayGoInStartingCopy('dictionaryBook@1')).toBe(true);
    expect(guideSetOf(dict)).toBe('AOBD|dictionary');
    const { pattern: _pattern, ...noPattern } = dict;
    expect(guideSetOf(noPattern)).toBeNull();
  });
});

describe('dictionaries: search', () => {
  it('drops case and marks in every script', () => {
    expect(searchForm('  Συναγωγή ')).toBe('συναγωγη');
    expect(searchForm('Élie')).toBe('elie');
    expect(searchForm('בְּרֵאשִׁית')).toBe('בראשית');
  });

  it('finds a word by its start, its other spellings or its Strong\'s number, exact ones first', () => {
    expect(findWords(dict, 'syn').map((w) => w.id)).toEqual(['4120']);
    expect(findWords(dict, 'synagogues').map((w) => w.id)).toEqual(['4120']);
    expect(findWords(dict, 'συναγωγη').map((w) => w.id)).toEqual(['G4864']);
    expect(findWords(dict, 'g04864').map((w) => w.id)).toEqual(['G4864']);
    expect(findWords(dict, 'bat').map((w) => w.id)).toEqual(['3263']);
    expect(findWords(dict, '')).toEqual([]);
  });

  it('fetches only the parts that hold the articles asked for', () => {
    expect(partsOf(dict, ['4120', '3263'])).toEqual([H('b')]);
    expect(partsOf(dict, ['G4864', 'nope'])).toEqual([H('c')]);
  });
});

describe('dictionaries: a key word looks itself up', () => {
  it('by the article it came from first, then spelling and Strong\'s number', () => {
    expect(lookUp(dict, { term: 'synagogue' }).map((w) => w.id)).toEqual(['4120']);
    expect(lookUp(dict, { term: 'meeting house', match: ['Synagogues'] }).map((w) => w.id)).toEqual(['4120']);
    expect(lookUp(dict, { term: 'gathering', strong: 'G4864' }).map((w) => w.id)).toEqual(['G4864']);
    expect(lookUp(dict, { term: 'synagogue', entry: '3263' }).map((w) => w.id)).toEqual(['3263', '4120']);
    expect(lookUp(dict, { term: 'rest' })).toEqual([]);
  });
});

describe('dictionaries: a passage\'s articles', () => {
  it('reads the passage\'s book index and the articles whose verses meet it, each once', () => {
    const r = parseRef('LUK 13:10-17')!;
    expect(dictionaryBookFor(dict, r, null, null)).toBe(H('d'));
    expect(dictionaryBookFor(dict, parseRef('JHN 1:1')!, null, null)).toBeNull();
    expect(entriesOnPassage(luke, r, null, null)).toEqual(['4120', 'G4864', '3263']);
    expect(entriesOnPassage(luke, parseRef('LUK 13:1-9')!, null, null)).toEqual([]);
    // 2 of x's 9 verses are in the passage, and 1 of the Sabbath's 8: x speaks more of it.
    expect(entriesOnPassage(luke, parseRef('LUK 13:17-23')!, null, null)).toEqual(['x', '3263']);
    // A verse inside the passage counts whole; all of Luke counts by its share.
    const broad: DictionaryBookDoc = { ...luke, rows: [{ ref: '1:1-24:53', ids: ['gospel'] }, { ref: '13:15', ids: ['ox'] }] };
    expect(entriesOnPassage(broad, r, null, null)).toEqual(['ox', 'gospel']);
  });

  it('an importer builds each book\'s index from the articles\' verses', () => {
    const idx = bookIndexes([...part0.entries, ...part1.entries, { id: 'bad', refs: ['nowhere'] }]);
    expect([...idx.keys()].sort()).toEqual(['EXO', 'LUK', 'MAT']);
    expect(idx.get('LUK')).toEqual([{ ref: '13:10', ids: ['4120', 'G4864'] }, { ref: '13:10-17', ids: ['3263'] }]);
    const doc: DictionaryBookDoc = { format: 'dictionaryBook@1', book: 'LUK', rows: idx.get('LUK')!, deps: [] };
    expect(validateDoc(doc)).toBeNull();
  });
});
