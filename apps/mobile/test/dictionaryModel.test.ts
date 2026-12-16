// What a dictionary shows on a passage, an article, the search and a key word's articles (src/reference/dictionaryModel.ts).
import { parseRef, withDeps, type DictionaryBookDoc, type DictionaryDoc, type DictionaryPartDoc, type LibraryDoc } from '@langquest-next/core';
import {
  articleIn, articleOfTerm, articleRefs, articleTermId, articlesForTerm, articlesHere, dictionariesOf, dictionaryBooks, firstSentence, partFor, searchAll, wordLabel
} from '../src/reference/dictionaryModel';
import { refKindOf } from '../src/reference/model';
import { helpPreview } from '../src/reference/passagesModel';

const H = (c: string) => c.repeat(64);

const part: DictionaryPartDoc = {
  format: 'dictionaryPart@1', deps: [],
  entries: [
    { id: '3263', headword: 'Sabbath', body: 'The **seventh** day of the week. It was a day of rest.\n\n## Origins\n\nGod rested.', refs: ['LUK 13:10-17', 'not a ref'] },
    { id: '8680', headword: 'Synagogue', body: 'A building where Jewish people gather.', refs: ['LUK 13:10'] }
  ]
};
const luke: DictionaryBookDoc = {
  format: 'dictionaryBook@1', book: 'LUK', deps: [],
  rows: [{ ref: '13:10', ids: ['8680'] }, { ref: '13:14', ids: ['8680'] }, { ref: '13:10-17', ids: ['3263'] }, { ref: '14:1', ids: ['9'] }]
};
const aobd: DictionaryDoc = withDeps<DictionaryDoc>({
  format: 'dictionary@1', kind: 'articles', title: 'Aquifer Open Bible Dictionary (English)', language: 'eng', pattern: 'AOBD',
  source: 'Mission Mutual, CC BY-SA 4.0', versification: H('a'),
  words: [{ id: '3263', w: 'Sabbath', p: 0 }, { id: '8680', w: 'Synagogue', p: 0 }, { id: '9', w: 'Sapphira', p: 0 }],
  parts: [{ doc: H('b'), entries: 3 }], books: [{ book: 'LUK', doc: H('d'), entries: 3 }], deps: []
});
const themes: DictionaryDoc = withDeps<DictionaryDoc>({ ...aobd, title: 'Dictionary of Bible Themes', pattern: 'DBT', words: [{ id: '7456', w: 'Synagogues', p: 0 }], deps: [] });
const docs = new Map<string, LibraryDoc>([[H('b'), part], [H('d'), luke]]);
const get = (h: string | null | undefined) => (h ? docs.get(h) ?? null : null);
const dicts = dictionariesOf([
  { it: { itemId: 'aobd.eng', name: 'Aquifer Open Bible Dictionary (English)' }, doc: aobd },
  { it: { itemId: 'bible', name: 'BSB' }, doc: null },
  { it: { itemId: 'dbt.eng', name: 'Dictionary of Bible Themes (English)' }, doc: themes }
]);

describe('a dictionary on a passage', () => {
  it('is reference material of its own kind', () => {
    expect(refKindOf(aobd)).toBe('dictionary');
    expect(dicts.map((d) => d.itemId)).toEqual(['aobd.eng', 'dbt.eng']);
  });

  it("reads the passage's book index alone, and lists the articles that name more of its verses first", () => {
    const range = parseRef('LUK 13:10-17');
    const books = dictionaryBooks(dicts, range, null, get);
    expect([...books]).toEqual([['aobd.eng', H('d')], ['dbt.eng', H('d')]]);
    expect(articlesHere(dicts[0]!, books.get('aobd.eng'), range, null, get)!.map((w) => w.w)).toEqual(['Synagogue', 'Sabbath']);
    expect(articlesHere(dicts[0]!, books.get('aobd.eng'), parseRef('JHN 1:1'), null, get)).toEqual([]);
    expect(articlesHere(dicts[0]!, undefined, range, null, get)).toEqual([]);
    expect(articlesHere(dicts[0]!, H('e'), range, null, get)).toBeNull();
  });

  it("lists a lexicon's words rarest first, each with its short meaning", () => {
    const lexicon: DictionaryDoc = withDeps<DictionaryDoc>({
      ...aobd, kind: 'lexicon', title: 'UBS Dictionary of the Greek New Testament (English)', pattern: 'UBSDGNT',
      words: [{ id: '8680', w: 'συναγωγή', p: 0, g: 'synagogue', n: 56 }, { id: '3263', w: 'σάββατον', p: 0, g: 'Sabbath', n: 12 }, { id: '9', w: 'καί', p: 0, n: 8000 }], deps: []
    });
    const here = { itemId: 'ubsdgnt.eng', name: 'UBS', dict: lexicon };
    // An article's list puts συναγωγή first (it names more of the verses), but σάββατον is the rarer word here.
    expect(articlesHere(here, H('d'), parseRef('LUK 13:10-17'), null, get)!.map(wordLabel)).toEqual(['σάββατον · Sabbath', 'συναγωγή · synagogue']);
    expect(wordLabel({ w: 'Synagogue' })).toBe('Synagogue');
    // A word that is exactly what was typed comes before another dictionary's best.
    const other = { itemId: 'asl.eng', name: 'Abbott-Smith', dict: withDeps<DictionaryDoc>({ ...lexicon, words: [{ id: '1', w: 'βάρ', p: 0, g: 'son of Jonah' }], deps: [] }) };
    const sons = withDeps<DictionaryDoc>({ ...lexicon, words: [{ id: '2', w: 'υἱός', p: 0, g: 'son' }], deps: [] });
    expect(searchAll([other, { ...here, dict: sons }], 'son').map((f) => f.word.w)).toEqual(['υἱός', 'βάρ']);
  });

  it('says so on its card when no article speaks of the verses, and nothing while the index loads', () => {
    const c = { doc: aobd, study: null, range: null, verseText: '', get, detail: () => null };
    expect(helpPreview({ ...c, articles: [] })?.text).toBeTruthy();
    expect(helpPreview({ ...c, articles: null })).toBeNull();
    expect(helpPreview({ ...c, articles: [{ id: '8680', w: 'Synagogue', p: 0 }] })).toBeNull();
  });
});

describe('an article', () => {
  it('comes from the part that holds it', () => {
    expect(partFor(aobd, '8680')).toBe(H('b'));
    expect(partFor(aobd, 'nope')).toBeNull();
    expect(articleIn(part, '8680')?.headword).toBe('Synagogue');
    expect(articleIn(null, '8680')).toBeNull();
    expect(articleIn(luke, '8680')).toBeNull();
  });

  it('lists only the verses the app can read, and gives its first sentence as a meaning', () => {
    expect(articleRefs(part.entries[0]!)).toEqual(['LUK 13:10-17']);
    expect(firstSentence(part.entries[0]!.body)).toBe('The seventh day of the week.');
    expect(firstSentence('## Heading\n\nNo stop here')).toBe('No stop here');
    expect(firstSentence('x'.repeat(300)).length).toBe(200);
  });
});

describe('looking a word up', () => {
  it('finds it in every dictionary, the best of each first', () => {
    expect(searchAll(dicts, 'syn').map((f) => `${f.itemId}:${f.word.w}`)).toEqual(['aobd.eng:Synagogue', 'dbt.eng:Synagogues']);
    expect(searchAll(dicts, '  ')).toEqual([]);
  });

  it("finds a key word's articles: the one it was taken from first, then by spelling", () => {
    const termId = articleTermId(aobd, '8680', 'aobd.eng');
    expect(termId).toBe('aobd-dict:8680');
    expect(articleOfTerm(termId)).toEqual({ pattern: 'aobd', entry: '8680' });
    expect(articleOfTerm('fia:t104')).toBeNull();
    // The team says it "meeting house": the article it came from is still its own.
    expect(articlesForTerm(dicts, { termId, term: 'meeting house' }).map((f) => f.word.id)).toEqual(['8680']);
    expect(articlesForTerm(dicts, { termId: 'kt-1', term: 'synagogues' }).map((f) => `${f.itemId}:${f.word.id}`)).toEqual(['dbt.eng:7456']);
    expect(articlesForTerm(dicts, { termId: 'kt-1', term: 'Sabbath' }).map((f) => f.word.id)).toEqual(['3263']);
  });
});
