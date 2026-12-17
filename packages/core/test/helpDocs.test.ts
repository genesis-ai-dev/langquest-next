import fs from 'node:fs';
import path from 'node:path';
import { helpBooksFor, helpDocError, helpPlace, helpRowCount, rowsByVerse, rowsOnPassage, type HelpBookDoc, type HelpsDoc } from '../src/helpDocs';
import { guideSetOf, kindOfDoc, referencedDocs, validateDoc, withDeps } from '../src/libraryDocs';
import { formatMayGoInStartingCopy } from '../src/libraryInUse';
import { parseRef, type VerseRange, type VersificationDoc } from '../src/versification';

const H = (c: string) => c.repeat(64);

function load(code: string): VersificationDoc {
  const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../library/versifications', `${code}.json`), 'utf8'));
  return {
    format: 'versification@1', code, name: code,
    maxVerses: Object.fromEntries(Object.entries(raw.maxVerses as Record<string, string[]>).map(([b, vs]) => [b, vs.map(Number)])),
    mappedVerses: raw.mappedVerses ?? {}, excludedVerses: raw.excludedVerses ?? [], partialVerses: raw.partialVerses ?? {}
  };
}
const eng = load('eng');
const org = load('org');
const range = (ref: string): VerseRange => parseRef(ref)!;

const john: HelpBookDoc = {
  format: 'helpBook@1', book: 'JHN', deps: [],
  rows: [
    { id: 'intro', ref: 'front:intro', title: 'John', text: 'John wrote his gospel to inspire faith.' },
    { id: '18784', ref: '1:1-18', title: 'John 1:1–18', text: 'The start of this introduction might be a poem.' },
    { id: '18794', ref: '1:1', title: 'John 1:1', text: '**In the beginning**: the same phrase as Genesis 1:1.' },
    { id: '18805', ref: '1:3', title: 'John 1:3', text: 'The Word is God.' },
    { id: 'c3', ref: '3', text: 'All of chapter 3.' },
    { id: 'c3i', ref: '3:intro', text: 'Chapter 3 begins.' },
    { id: '3.16', ref: '3:16–17', text: 'God loved the world.' },
    { id: 'cross', ref: '3:36-4:2', text: 'Across a chapter break.' }
  ]
};

describe('helps: places in a book', () => {
  it('reads verses, ranges, chapters and introductions', () => {
    expect(helpPlace('3:16')).toEqual({ kind: 'verses', chapter: 3, verse: 16, endChapter: 3, endVerse: 16 });
    expect(helpPlace('3:16-18')).toEqual({ kind: 'verses', chapter: 3, verse: 16, endChapter: 3, endVerse: 18 });
    expect(helpPlace('3:16–18')).toEqual({ kind: 'verses', chapter: 3, verse: 16, endChapter: 3, endVerse: 18 });
    expect(helpPlace('3:1-4:2')).toEqual({ kind: 'verses', chapter: 3, verse: 1, endChapter: 4, endVerse: 2 });
    expect(helpPlace('3')).toEqual({ kind: 'chapter', chapter: 3 });
    expect(helpPlace('3:intro')).toEqual({ kind: 'intro', chapter: 3 });
    expect(helpPlace('front:intro')).toEqual({ kind: 'intro', chapter: 'front' });
  });

  it('refuses places that do not read or run backwards', () => {
    for (const bad of ['', 'JHN 3:16', '3:18-16', '4:1-3:2', '0', '0:1', '3:0', 'intro', '3:16a']) expect(helpPlace(bad)).toBeNull();
  });
});

describe('helps: the rows on a passage', () => {
  it('takes the rows whose verses meet the passage, and the book\'s introduction where the book starts', () => {
    const rows = rowsOnPassage(john, range('JHN 1:1-5'), eng, eng);
    expect(rows.map((r) => r.row.id)).toEqual(['intro', '18784', '18794', '18805']);
    expect(rows.find((r) => r.row.id === 'intro')).toMatchObject({ intro: true });
    // A note that starts before the passage sits on the passage's first verse.
    expect(rowsOnPassage(john, range('JHN 1:14-18'), eng, eng).map((r) => [r.row.id, r.at])).toEqual([['18784', '1:14']]);
  });

  it('gives a chapter\'s introduction only to a passage that starts the chapter, and a whole chapter\'s note to any passage in it', () => {
    expect(rowsOnPassage(john, range('JHN 3:1-15'), eng, eng).map((r) => r.row.id)).toEqual(['c3', 'c3i']);
    expect(rowsOnPassage(john, range('JHN 3:16-21'), eng, eng).map((r) => r.row.id)).toEqual(['c3', '3.16']);
    expect(rowsOnPassage(john, range('JHN 4:1-6'), eng, eng).map((r) => [r.row.id, r.at])).toEqual([['cross', '4:1']]);
  });

  it('meets nothing in another book', () => {
    expect(rowsOnPassage(john, range('LUK 1:1-4'), eng, eng)).toEqual([]);
  });

  it('reads a passage numbered another way through the versification engine', () => {
    // Malachi 4:1 in English numbering is Malachi 3:19 in the original numbering.
    const mal: HelpBookDoc = { format: 'helpBook@1', book: 'MAL', deps: [], rows: [{ id: 'n', ref: '3:19-20', text: 'The day is coming.' }] };
    expect(rowsOnPassage(mal, range('MAL 4:1-2'), eng, org).map((r) => r.row.id)).toEqual(['n']);
    expect(rowsOnPassage(mal, range('MAL 4:1-2'), eng, eng)).toEqual([]);
  });

  it('groups rows by the verse they start on, introductions first', () => {
    const grouped = rowsByVerse(rowsOnPassage(john, range('JHN 1:1-5'), eng, eng));
    expect(grouped.map(([at, rows]) => [at, rows.map((r) => r.id)])).toEqual([['', ['intro']], ['1:1', ['18784', '18794']], ['1:3', ['18805']]]);
  });
});

describe('helps: a set of books', () => {
  const set: HelpsDoc = withDeps({
    format: 'helps@1', kind: 'notes', title: 'Aquifer Open Study Notes (English)', language: 'eng', pattern: 'AOSN',
    source: 'Aquifer Open Study Notes © 2026 Mission Mutual, CC BY-SA 4.0', versification: H('e'),
    books: [
      { book: 'JHN', doc: H('1'), rows: 8 },
      { book: 'PSA', doc: H('2'), rows: 40, chapters: [1, 72] },
      { book: 'PSA', doc: H('3'), rows: 35, chapters: [73, 150] }
    ],
    deps: []
  });

  it('is valid, is reference material, and depends on its numbering and every book', () => {
    expect(validateDoc(set)).toBeNull();
    expect(validateDoc(john)).toBeNull();
    expect(kindOfDoc(set)).toBe('material');
    expect(kindOfDoc(john)).toBe('material');
    expect(referencedDocs(set)).toEqual([H('1'), H('2'), H('3'), H('e')]);
    expect(helpRowCount(set)).toBe(83);
  });

  it('is one language of a work, chosen apart from its guides and words', () => {
    expect(guideSetOf(set)).toBe('AOSN|notes');
    expect(guideSetOf({ ...set, kind: 'questions' })).toBe('AOSN|questions');
    const { pattern: _, ...noPattern } = set;
    expect(guideSetOf(noPattern)).toBeNull();
  });

  it('names only the part of a big book a passage needs', () => {
    expect(helpBooksFor(set, range('PSA 23:1-6'), eng, eng)).toEqual([H('2')]);
    expect(helpBooksFor(set, range('PSA 72:18-73:3'), eng, eng)).toEqual([H('2'), H('3')]);
    expect(helpBooksFor(set, range('JHN 3:16'), eng, eng)).toEqual([H('1')]);
    expect(helpBooksFor(set, range('GEN 1:1'), eng, eng)).toEqual([]);
  });

  it('may go in a starting copy', () => {
    expect(formatMayGoInStartingCopy('helps@1')).toBe(true);
    expect(formatMayGoInStartingCopy('helpBook@1')).toBe(true);
  });

  it('refuses a set or book that is not well formed', () => {
    expect(validateDoc({ ...set, kind: 'words' })).toMatch(/kind/);
    expect(validateDoc({ ...set, source: '' })).toMatch(/who it is from/);
    expect(validateDoc({ ...set, books: [{ book: 'JHN', doc: H('1') }] })).toMatch(/how many rows/);
    expect(validateDoc({ ...set, books: [{ book: 'PSA', doc: H('2'), rows: 1, chapters: [72, 1] }] })).toMatch(/first and last chapter/);
    expect(validateDoc({ ...john, book: 'John' })).toMatch(/USFM/);
    expect(validateDoc({ ...john, rows: [{ id: 'a', ref: 'JHN 1:1', text: '' }] })).toMatch(/does not read/);
    expect(validateDoc({ ...john, rows: [{ id: 'a', ref: '1:1', text: 'x' }, { id: 'a', ref: '1:2', text: 'y' }] })).toMatch(/repeated/);
    expect(validateDoc({ ...john, rows: [{ id: 'a', ref: '1:1' }] })).toMatch(/its text/);
  });
});

// docs/offline-content-plan.md section 8: LangQuest's copy of a picture on verses, named by hash beside its address.
describe('a row\'s copy of its picture', () => {
  const H = 'c'.repeat(64);
  const book = (row: Record<string, unknown>) => ({ format: 'helpBook@1', book: 'JHN', deps: [], rows: [{ id: 'a', ref: '1:1', text: 'A lamp', ...row }] });
  it('is a hash and a format beside the address, with or without its size', () => {
    expect(helpDocError(book({ picture: 'https://ubs.example/lamp.jpg', pictureFile: { hash: H, format: 'jpg', bytes: 120_000 } }))).toBeNull();
    expect(helpDocError(book({ picture: 'https://ubs.example/lamp.jpg', pictureFile: { hash: H, format: 'png' } }))).toBeNull();
    expect(helpDocError(book({ picture: 'https://ubs.example/lamp.jpg' }))).toBeNull();
  });
  it('is refused with a name that is not a hash, no format, a size that is not a count, or no address', () => {
    for (const file of [{ hash: 'lamp', format: 'jpg' }, { hash: H }, { hash: H, format: 'jpg', bytes: -1 }, 'lamp.jpg']) {
      expect(helpDocError(book({ picture: 'https://ubs.example/lamp.jpg', pictureFile: file }))).toMatch(/copy/);
    }
    expect(helpDocError(book({ pictureFile: { hash: H, format: 'jpg' } }))).toMatch(/does not name/);
  });
});
