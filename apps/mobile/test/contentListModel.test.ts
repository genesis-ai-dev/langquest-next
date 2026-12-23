import { describe, expect, it, vi } from 'vitest';
import { emptyLanguageState, unitsByChoice, withChoice, NO_CHOICE, type DocumentSize, type LibraryDoc, type OrgState } from '@langquest-next/core';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));

import {
  askedDocs, askedItems, bibleBrainBooks, bibleBrainSizes, fromTeammate, listAdds, listAllOff, listBrings, listParts, listRows, listTotal, rowSizeWords, type AskedItem,
  type ListPart
} from '../src/study/contentListModel';
import { heldDocSize, passageFiles } from '../src/study/heldSizeModel';
import { keysToFree } from '../src/sources/offlineModel';

// A download's list (docs/offline-content-plan.md section 2): the items the passages have, under the
// five types, each with what is still to fetch.

const H = (c: string) => c.repeat(64);
const reg = <T>(value: T) => ({ value, hlc: '1:0:a' });
const item = (kind: string, name: string, docHash: string) => ({
  kind: reg(kind), name: reg(name), description: reg(''), copiedFrom: reg(null), subscription: reg(null), pinned: reg(null),
  sharing: reg({ shared: false, subscribable: false }), archived: reg(false), versions: { v1: { eventId: 'v1', hlc: '1:0:a', docHash } }
});
const org = {
  library: { notes: item('material', 'Study Notes', H('1')), dict: item('material', 'Bible Dictionary', H('2')), words: item('material', 'Key words', H('3')), bsb: item('material', 'BSB', H('4')) },
  recommendations: { notes: reg(true), dict: reg(true), words: reg(true), bsb: reg(true) }
} as unknown as Pick<OrgState, 'library' | 'recommendations'>;

const docs = new Map<string, unknown>([
  [H('1'), { format: 'helps@1', kind: 'notes', title: 'Notes', language: 'eng', source: '', versification: H('v'), deps: [], books: [
    { book: 'GEN', doc: H('a'), rows: 10, chapters: [1, 25] }, { book: 'GEN', doc: H('b'), rows: 10, chapters: [26, 50] }, { book: 'EXO', doc: H('c'), rows: 5 }
  ] }],
  [H('2'), { format: 'dictionary@1', kind: 'dictionary', title: 'Dictionary', language: 'eng', source: '', versification: H('v'), deps: [],
    words: [{ id: 'ark', w: 'Ark', p: 0 }, { id: 'zion', w: 'Zion', p: 1 }], parts: [{ doc: H('p'), entries: 1 }, { doc: H('q'), entries: 1 }], books: [{ book: 'GEN', doc: H('i'), entries: 1 }] }],
  [H('i'), { format: 'dictionaryBook@1', book: 'GEN', rows: [{ ref: '1:1-5', ids: ['ark'] }, { ref: '40:1', ids: ['zion'] }], deps: [] }],
  [H('3'), { format: 'material@1', kind: 'terms', title: 'Key words', terms: [{ id: 't', term: 'grace' }], deps: [] }],
  [H('4'), { format: 'source@1', name: 'Berean Standard Bible', abbreviation: 'BSB', language: 'eng', versification: H('v'), provider: { kind: 'library' }, offline: 'allowed', copyright: {},
    books: [{ book: 'GEN', name: 'Genesis', doc: H('g') }], deps: [] }],
  [H('5'), { format: 'source@1', name: 'Stream only', abbreviation: 'SO', language: 'eng', versification: H('v'), provider: { kind: 'library' }, offline: 'stream', copyright: {}, books: [], deps: [] }],
  // LangQuest's editions from Bible Brain: no content of theirs is stored, and the seed wrote whether FCBH lets phones keep them.
  // The World English Bible's recordings are of the New Testament only, as on Bible Brain.
  [H('6'), { format: 'source@1', name: 'World English Bible', abbreviation: 'WEB', language: 'eng', versification: H('v'),
    provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET', NT: 'ENGWEBN_ET' }, audio: { NT: 'ENGWEBN2DA' } }, offline: 'allowed', copyright: {},
    books: [{ book: 'GEN', name: 'Genesis' }, { book: 'MAT', name: 'Matthew' }], deps: [] }],
  [H('7'), { format: 'source@1', name: 'English Standard Version', abbreviation: 'ESV', language: 'eng', versification: H('v'),
    provider: { kind: 'biblebrain', bibleId: 'ENGESV', text: { OT: 'ENGESVO_ET', NT: 'ENGESVN_ET' }, audio: { NT: 'ENGESVN2DA' } }, offline: 'stream', copyright: {},
    books: [{ book: 'GEN', name: 'Genesis' }], deps: [] }],
  // Bible Brain has no Bible of this one in the Old Testament.
  [H('8'), { format: 'source@1', name: 'A New Testament', abbreviation: 'NT', language: 'eng', versification: H('v'),
    provider: { kind: 'biblebrain', bibleId: 'ENGNT', text: { NT: 'ENGNTN_ET' }, audio: { NT: 'ENGNTN2DA' } }, offline: 'allowed', copyright: {},
    books: [{ book: 'MAT', name: 'Matthew' }], deps: [] }]
]);
/** Chapters 1 to 3 of Genesis in a Bible Brain fileset: what the two passages below are in. */
const genesis = (fileset: string) => [1, 2, 3].map((chapter) => ({ fileset, book: 'GEN', chapter }));
const get = (h: string | null | undefined) => (h ? (docs.get(h) as LibraryDoc | undefined) ?? null : null);
const ONE = 'item/GEN.1.1-1.5';
const TWO = 'item/GEN.2.1-3.4';
const ask = (over: Partial<Parameters<typeof askedItems>[0]> = {}) => askedItems({
  org, state: emptyLanguageState(), unitIds: [ONE, TWO], bibles: [{ itemId: 'bsb', name: 'BSB', hash: H('4') }], guides: new Map(), get, ...over
});

describe('the items a request has', () => {
  it('names each Bible book once, with the chapters the passages are in', () => {
    const bsb = ask().items.find((i) => i.itemId === 'bsb')!;
    expect(bsb).toEqual({ itemId: 'bsb', name: 'Berean Standard Bible', kind: 'source', docs: [{ hash: H('g'), chapters: [1, 2, 3] }] });
  });

  it('gives a Bible a licence keeps online no documents and no switch', () => {
    const found = ask({ bibles: [{ itemId: 'so', name: 'SO', hash: H('5') }, { itemId: 'bb', name: 'A Bible Brain Bible', biblebrain: true, keep: false }, { itemId: 'bb2', name: 'Kept', biblebrain: true, keep: true }] });
    expect(found.items.filter((i) => i.kind === 'source')).toEqual([
      { itemId: 'so', name: 'Stream only', kind: 'source', docs: [], fixed: 'onlineOnly' },
      { itemId: 'bb', name: 'A Bible Brain Bible', kind: 'source', docs: [], fixed: 'onlineOnly' },
      // FCBH lets phones keep it, and its size is not known before it comes.
      { itemId: 'bb2', name: 'Kept', kind: 'source', docs: [], unsized: true }
    ]);
  });

  it("takes a library Bible from Bible Brain along as its document allows, like a person's own pick, only of what it has for the passages", () => {
    const found = ask({ bibles: [{ itemId: 'web', name: 'WEB', hash: H('6') }, { itemId: 'esv', name: 'ESV', hash: H('7') }, { itemId: 'nt', name: 'NT', hash: H('8') }] });
    expect(found.items.filter((i) => i.kind === 'source')).toEqual([
      // FCBH's /download allowed its text and audio when the seed asked: they come, their size not known before. Its
      // recordings are of the New Testament only, so Genesis takes its text alone.
      { itemId: 'web', name: 'World English Bible', kind: 'source', docs: [], chapters: { 'bible-text': genesis('ENGWEBO_ET') }, unsized: true },
      { itemId: 'esv', name: 'English Standard Version', kind: 'source', docs: [], chapters: { 'bible-text': genesis('ENGESVO_ET') }, fixed: 'onlineOnly' }
      // A New Testament has nothing of Genesis: it is not in the list.
    ]);
    const rows = listRows(listParts(found.items, new Map()), NO_CHOICE, () => true);
    expect(rows.filter((r) => r.itemId !== undefined && r.type.startsWith('bible')).map((r) => [r.key, r.on, r.fixed ?? null, r.unknown]))
      .toEqual([['bible-text/web', true, null, true], ['bible-text/esv', false, 'onlineOnly', true]]);
    expect(rows.some((r) => r.type === 'bible-audio')).toBe(false);
  });

  it("lists a person's Bible Brain pick by what it has for the passages' testament and books, when this phone has seen them", () => {
    const found = ask({ bibles: [
      { itemId: 'pick', name: 'Pick', biblebrain: true, keep: true, text: { NT: 'P_N_ET' }, audio: { OT: 'P_O2DA', NT: 'P_N2DA' }, books: ['GEN', 'MAT'] },
      { itemId: 'gospels', name: 'Gospels', biblebrain: true, keep: true, text: { OT: 'G_O_ET' }, audio: { OT: 'G_O2DA' }, books: ['MAT'] },
      { itemId: 'unseen', name: 'Unseen', biblebrain: true, keep: true }
    ] });
    expect(found.items.filter((i) => i.kind === 'source')).toEqual([
      { itemId: 'pick', name: 'Pick', kind: 'source', docs: [], chapters: { 'bible-audio': genesis('P_O2DA') }, unsized: true },
      // Its filesets are not known on this phone yet: both types, as before.
      { itemId: 'unseen', name: 'Unseen', kind: 'source', docs: [], unsized: true }
    ]);
  });

  it("keeps a Bible Brain Bible in the list, with no chapters, when the passages' verses cannot be placed", () => {
    const found = ask({ unitIds: ['unit-without-coordinates'], bibles: [{ itemId: 'web', name: 'WEB', hash: H('6') }, { itemId: 'pick', name: 'Pick', biblebrain: true, keep: true, text: { NT: 'P' }, books: ['MAT'] }] });
    expect(found.items.filter((i) => i.kind === 'source')).toEqual([
      { itemId: 'web', name: 'World English Bible', kind: 'source', docs: [], unsized: true },
      { itemId: 'pick', name: 'Pick', kind: 'source', docs: [], unsized: true }
    ]);
  });

  it("gives each Bible Brain chapter its verses where the template's numbering is read, for its text's size", () => {
    const state = { ...emptyLanguageState(), template: reg({ docHash: H('t') }) } as unknown as ReturnType<typeof emptyLanguageState>;
    const more = new Map<string, unknown>([
      [H('t'), { format: 'template@2', structure: 'bible', bible: { versification: H('n') } }],
      [H('n'), { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { GEN: [31, 25, 24] }, mappedVerses: {} }]
    ]);
    const found = ask({ state, get: (h) => (h && more.has(h) ? (more.get(h) as LibraryDoc) : get(h)), bibles: [{ itemId: 'web', name: 'WEB', hash: H('6') }] });
    expect(found.items.find((i) => i.itemId === 'web')!.chapters).toEqual({
      'bible-text': [{ fileset: 'ENGWEBO_ET', book: 'GEN', chapter: 1, verses: 31 }, { fileset: 'ENGWEBO_ET', book: 'GEN', chapter: 2, verses: 25 }, { fileset: 'ENGWEBO_ET', book: 'GEN', chapter: 3, verses: 24 }]
    });
  });

  it("takes the part of a book of notes the passages are in, a dictionary's index and the articles on their verses, and a list of key words whole", () => {
    const { items, toRead } = ask();
    const by = (id: string) => items.find((i) => i.itemId === id)!.docs.map((d) => d.hash);
    expect(by('notes')).toEqual([H('a')]);
    // "Ark" is on Genesis 1:1-5; "Zion" is on chapter 40, which nobody asked for.
    expect(by('dict')).toEqual([H('i'), H('p')]);
    expect(by('words')).toEqual([H('3')]);
    // Only the numbering could not be read, which changes nothing here: the passages name their own verses.
    expect(toRead).toEqual([H('v')]);
    expect(askedDocs(items)).toHaveLength(5);
  });

  it('says which documents it must read before it knows more, and leaves out an item it cannot read', () => {
    const none = ask({ get: () => null });
    expect(none.items).toEqual([]);
    expect(none.toRead.sort()).toEqual([H('1'), H('2'), H('3'), H('4')].sort());
    // The dictionary is read, its index of Genesis not yet.
    const some = ask({ get: (h) => (h === H('i') ? null : get(h)) });
    expect(some.items.find((i) => i.itemId === 'dict')!.docs).toEqual([{ hash: H('i') }]);
    expect(some.toRead).toContain(H('i'));
  });

  it('groups the passages\' guides by the item they are from', () => {
    const guides = new Map([[ONE, { hash: H('x'), item: 'fia', name: 'FIA' }], [TWO, { hash: H('y'), item: 'fia', name: 'FIA' }]]);
    expect(ask({ guides }).items.find((i) => i.kind === 'guide')).toEqual({ itemId: 'fia', name: 'FIA', kind: 'guide', docs: [{ hash: H('x') }, { hash: H('y') }] });
  });

  it('leaves out what the language is not recommended', () => {
    const fewer = { ...org, recommendations: { notes: reg(true) } } as unknown as typeof org;
    expect(ask({ org: fewer, bibles: [] }).items.map((i) => i.itemId)).toEqual(['notes']);
  });
});

const size = (type: DocumentSize['type'], text: number, files: DocumentSize['files'] = []): DocumentSize => ({ v: 1, type, text, files });

describe('what is still to fetch of each', () => {
  const items: AskedItem[] = [
    { itemId: 'bsb', name: 'BSB', kind: 'source', docs: [{ hash: H('g'), chapters: [1, 2] }] },
    { itemId: 'fia', name: 'FIA', kind: 'guide', docs: [{ hash: H('x') }, { hash: H('y') }] },
    { itemId: 'notes', name: 'Notes', kind: 'helps', docs: [{ hash: H('a') }] }
  ];
  const sizes = new Map<string, DocumentSize | null>([
    [H('g'), size('bible-text', 300_000, [{ type: 'bible-audio', chapter: 1, bytes: 4_000_000, files: 1, unsized: 0 }, { type: 'bible-audio', chapter: 2, bytes: 3_000_000, files: 1, unsized: 0 },
      { type: 'bible-audio', chapter: 3, bytes: 9_000_000, files: 1, unsized: 0 }])],
    [H('x'), size('guides', 20_000, [{ type: 'guides', bytes: 500_000, files: 6, unsized: 0 }, { type: 'videos', bytes: 9_000_000, files: 2, unsized: 0 }])],
    [H('y'), size('guides', 10_000, [{ type: 'guides', bytes: 100_000, files: 3, unsized: 1 }])],
    [H('a'), size('helps', 40_000)]
  ]);

  it('sums an item by type, a Bible\'s recordings only for the chapters asked', () => {
    expect(listParts(items, sizes)).toEqual([
      { type: 'bible-text', itemId: 'bsb', name: 'BSB', size: { bytes: 300_000, files: 0, unsized: 0 } },
      { type: 'bible-audio', itemId: 'bsb', name: 'BSB', size: { bytes: 7_000_000, files: 2, unsized: 0 } },
      { type: 'guides', itemId: 'fia', name: 'FIA', size: { bytes: 630_000, files: 9, unsized: 1 } },
      { type: 'videos', itemId: 'fia', name: 'FIA', size: { bytes: 9_000_000, files: 2, unsized: 0 } },
      { type: 'helps', itemId: 'notes', name: 'Notes', size: { bytes: 40_000, files: 0, unsized: 0 } }
    ]);
  });

  // Carl, 2026-12-16: once a kept book's download had brought everything, its "What it includes" had no Bible audio or
  // Videos row, so it listed less than the download had, and neither could be turned off.
  it('keeps a type whose files have all come, as on this device', () => {
    const here = new Map<string, DocumentSize | null>([[H('g'), size('bible-text', 0)], [H('x'), size('guides', 0)], [H('y'), size('guides', 0)], [H('a'), size('helps', 0)]]);
    const named = new Map<string, DocumentSize>([[H('g'), sizes.get(H('g'))!], [H('x'), sizes.get(H('x'))!], [H('y'), sizes.get(H('y'))!], [H('a'), sizes.get(H('a'))!]]);
    const nothing = { bytes: 0, files: 0, unsized: 0 };
    expect(listParts(items, here, {}, new Map(), named).map((p) => [p.type, p.itemId, p.size])).toEqual([
      ['bible-text', 'bsb', nothing], ['bible-audio', 'bsb', nothing], ['guides', 'fia', nothing], ['videos', 'fia', nothing], ['helps', 'notes', nothing]
    ]);
    const rows = listRows(listParts(items, here, {}, new Map(), named), NO_CHOICE, () => true);
    expect(rows.map((r) => [r.key, rowSizeWords(r)])).toEqual([
      ['bible-text', 'On this device'], ['bible-audio', 'On this device'], ['guides', 'On this device'], ['helps', 'On this device'], ['videos', 'On this device']
    ]);
    // A Bible's recordings of chapters the passages are not in are not the item's here, as before.
    expect(listParts([{ ...items[0]!, docs: [{ hash: H('g'), chapters: [7] }] }], here, {}, new Map(), named).map((p) => p.type)).toEqual(['bible-text']);
  });

  it('says no size where a document\'s could not be had, and at least where only some could', () => {
    const parts = listParts(items, new Map([...sizes, [H('y'), null], [H('a'), null]]));
    expect(parts.find((p) => p.type === 'helps')!.size).toBeNull();
    expect(parts.find((p) => p.type === 'guides')!.size).toEqual({ bytes: 520_000, files: 6, unsized: 1 });
  });

  it('gives a Bible that only plays online a row in both its types, with no size', () => {
    expect(listParts([{ itemId: 'bb', name: 'BB', kind: 'source', docs: [], fixed: 'onlineOnly' }], new Map())).toEqual([
      { type: 'bible-text', itemId: 'bb', name: 'BB', size: null, fixed: 'onlineOnly' }, { type: 'bible-audio', itemId: 'bb', name: 'BB', size: null, fixed: 'onlineOnly' }
    ]);
  });

  it("says a Bible Brain Bible's text or recordings are on this device once every chapter the passages are in is kept", () => {
    const item: AskedItem = {
      itemId: 'web', name: 'WEB', kind: 'source', docs: [], unsized: true,
      chapters: { 'bible-text': genesis('T').slice(0, 2), 'bible-audio': genesis('A').slice(0, 2) }
    };
    // All its text is here, and one of its two recordings.
    const kept = (type: 'bible-text' | 'bible-audio', c: { chapter: number }) => type === 'bible-text' || c.chapter === 1;
    const parts = listParts([item], new Map(), { kept });
    expect(parts).toEqual([
      { type: 'bible-text', itemId: 'web', name: 'WEB', size: { bytes: 0, files: 0, unsized: 0 } },
      { type: 'bible-audio', itemId: 'web', name: 'WEB', size: null }
    ]);
    expect(listRows(parts, NO_CHOICE, () => true).map((r) => [r.key, rowSizeWords(r)])).toEqual([['bible-text', 'On this device'], ['bible-audio', 'Size not known yet']]);
    // Asked of no phone, nothing is known to be here.
    expect(listParts([item], new Map()).map((p) => p.size)).toEqual([null, null]);
  });

  describe("a Bible Brain Bible's size before it comes", () => {
    const web: AskedItem = {
      itemId: 'web', name: 'WEB', kind: 'source', docs: [], unsized: true,
      chapters: {
        'bible-text': [{ fileset: 'T', book: 'GEN', chapter: 1, verses: 30 }, { fileset: 'T', book: 'GEN', chapter: 2 }, { fileset: 'T', book: 'EXO', chapter: 1 }],
        'bible-audio': [{ fileset: 'A', book: 'GEN', chapter: 1 }, { fileset: 'A', book: 'GEN', chapter: 2 }, { fileset: 'A', book: 'GEN', chapter: 3 }]
      }
    };

    it('asks each book once, and none whose chapters are all here', () => {
      const kept = (type: 'bible-text' | 'bible-audio', c: { book: string }) => type === 'bible-text' && c.book === 'EXO';
      expect(bibleBrainBooks([web, web], kept)).toEqual([{ type: 'bible-text', fileset: 'T', book: 'GEN' }, { type: 'bible-audio', fileset: 'A', book: 'GEN' }]);
      expect(bibleBrainBooks([{ ...web, unsized: false, fixed: 'onlineOnly' }])).toEqual([]);
    });

    it('sums the recordings FCBH lists exactly, and says about how large the text is from its verses', () => {
      const size = bibleBrainSizes([
        { type: 'bible-audio', fileset: 'A', book: 'GEN', chapters: [{ chapter: 1, bytes: 2_000_000 }, { chapter: 2, bytes: 1_000_000 }, { chapter: 3, bytes: 1_500_000 }] },
        // A chapter of 20 verses measured 10 KB: half a KB a verse.
        { type: 'bible-text', fileset: 'T', book: 'GEN', sample: { chapter: 1, verses: 20, bytes: 10_240 } },
        { type: 'bible-text', fileset: 'T', book: 'EXO', sample: { chapter: 1, verses: 22, bytes: 11_000 } }
      ]);
      const parts = listParts([web], new Map(), { kept: (type, c) => type === 'bible-audio' && c.chapter === 3, size });
      expect(parts).toEqual([
        // 30 verses at half a KB, a chapter with no verse count as large as the one measured, and Exodus's measured chapter.
        { type: 'bible-text', itemId: 'web', name: 'WEB', size: { bytes: 15_360 + 10_240 + 11_000, files: 3, unsized: 0 }, about: true },
        // Chapter 3 is here: 3 MB still to fetch.
        { type: 'bible-audio', itemId: 'web', name: 'WEB', size: { bytes: 3_000_000, files: 2, unsized: 0 } }
      ]);
      const rows = listRows(parts, NO_CHOICE, () => true);
      expect(rows.map((r) => rowSizeWords(r))).toEqual(['About 36 KB', '2.9 MB']);
    });

    it('says the part it knows alone where FCBH lists no size for a chapter, and no size where it was not asked', () => {
      const size = bibleBrainSizes([{ type: 'bible-audio', fileset: 'A', book: 'GEN', chapters: [{ chapter: 1, bytes: 2_097_152 }] }]);
      const parts = listParts([web], new Map(), { size });
      expect(parts.map((p) => [p.type, p.size, p.about ?? false])).toEqual([
        ['bible-text', null, false],
        ['bible-audio', { bytes: 2_097_152, files: 1, unsized: 2 }, false]
      ]);
      expect(listRows(parts, NO_CHOICE, () => true).map((r) => rowSizeWords(r))).toEqual(['Size not known yet', '2 MB']);
    });
  });
});

// A key-word list's recordings and a book's pictures, as a download takes them (docs/offline-content-plan.md section 8):
// only LangQuest's copies, of the words and rows on the passages' chapters.
describe("a key-word list's recordings and a book's pictures", () => {
  const rec = (c: string, bytes?: number) => ({ hash: H(c), format: 'mp3', url: `https://fia.test/${c}.mp3`, ...(bytes ? { bytes } : {}) });
  const list = { format: 'material@1', kind: 'key_terms', title: 'FIA key words (English)', deps: [], terms: [
    { id: 'create', term: 'create', gloss: '', audio: rec('c'), links: [{ ref: 'GEN 1:1' }] },
    { id: 'rest', term: 'rest', gloss: '', audio: rec('d'), links: [{ ref: 'GEN 2:2-3' }, { ref: 'EXO 20:11' }] },
    { id: 'joseph', term: 'Joseph', gloss: '', audio: rec('e'), links: [{ ref: 'GEN 40:1' }] },
    { id: 'byAddress', term: 'byAddress', gloss: '', audio: { url: 'https://fia.test/only.mp3' }, links: [{ ref: 'GEN 1:2' }] }
  ] } as unknown as LibraryDoc;
  const picture = (id: string, ref: string, c?: string) => ({ id, ref, text: id, picture: `https://ubs.test/${id}.jpg`, ...(c ? { pictureFile: { hash: H(c), format: 'jpeg' } } : {}) });
  const book = { format: 'helpBook@1', book: 'GEN', deps: [], rows: [picture('garden', '2:8', 'm'), picture('ark', '6:14', 'n'), picture('plain', '1:1')] } as unknown as LibraryDoc;
  const pictures = { format: 'helps@1', kind: 'pictures', title: 'UBS Images', language: 'swh', source: '', versification: H('v'), deps: [], books: [{ book: 'GEN', doc: H('k'), rows: 3 }] };
  const genesis13 = [{ book: 'GEN', chapters: [1, 2, 3] }];

  it('gives a key-word list and each book of a set the books and chapters the passages are in, and reads a set of pictures\' book', () => {
    const own = {
      library: { words: item('material', 'FIA key words (English)', H('w')), pics: item('material', 'UBS Images', H('s')) },
      recommendations: { words: reg(true), pics: reg(true) }
    } as unknown as Pick<OrgState, 'library' | 'recommendations'>;
    const at = new Map<string, unknown>([[H('w'), list], [H('s'), pictures]]);
    const { items, toRead } = ask({ org: own, bibles: [], get: (h) => (h ? (at.get(h) as LibraryDoc | undefined) ?? null : null) });
    expect(items.map((i) => [i.itemId, i.docs])).toEqual([
      ['words', [{ hash: H('w'), passages: genesis13 }]],
      ['pics', [{ hash: H('k'), passages: genesis13 }]]
    ]);
    // A book of pictures is small, and the list counts its pictures by chapter from it; a book of notes is read only
    // when a passage reads it (the notes test above).
    expect(toRead).toContain(H('k'));
  });

  it("names the copies the download takes: recordings of the words on the passages' chapters, pictures on them", () => {
    expect([...passageFiles(list, genesis13)!].sort()).toEqual([H('c'), H('d')]);
    expect([...passageFiles(list, [{ book: 'EXO', chapters: [20] }])!]).toEqual([H('d')]);
    expect([...passageFiles(book, genesis13)!]).toEqual([H('m')]);
    expect([...passageFiles(book, [{ book: 'GEN', chapters: [2, 6] }])!].sort()).toEqual([H('m'), H('n')]);
    expect(passageFiles({ format: 'dictionaryBook@1', book: 'GEN', rows: [], deps: [] } as unknown as LibraryDoc, genesis13)).toBeNull();
  });

  describe('what is still to fetch of one this phone holds', () => {
    const none = () => false;
    const only = passageFiles(list, genesis13);
    // The server looked up LangQuest's copies of the three recordings, 3 MB; the one named only by address it cannot size.
    const server = size('helps', 9_000, [{ type: 'helps', bytes: 3_000_000, files: 4, unsized: 1 }]);

    it('counts none of its text, and of its recordings only those the passages take, with no size the list does not name', () => {
      // The recording named only by address is not one the download takes, so it is not counted either.
      expect(heldDocSize(list, none, only)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 0, files: 2, unsized: 2 }]), about: new Set() });
    });

    it("gives a recording the list does not size the server's average, and says the size is about", () => {
      expect(heldDocSize(list, none, only, server)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 2_000_000, files: 2, unsized: 0 }]), about: new Set(['helps']) });
      // One of the two is on this phone already.
      const have = (f: { hash?: string }) => f.hash === H('c');
      expect(heldDocSize(list, have, only, server).size.files).toEqual([{ type: 'helps', bytes: 1_000_000, files: 1, unsized: 0 }]);
      // Both are: nothing is left, and nothing is estimated.
      expect(heldDocSize(list, () => true, only, server)).toEqual({ size: size('helps', 0), about: new Set() });
    });

    it("takes the server's size as it is where this phone counts every file the server did, and a size the list names", () => {
      // Every file counts and none is here: what the server says, exactly.
      expect(heldDocSize(list, none, null, server)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 3_000_000, files: 4, unsized: 1 }]), about: new Set() });
      const sized = { ...list, terms: (list as unknown as { terms: { audio: object }[] }).terms.map((w, i) => (i < 2 ? { ...w, audio: { ...w.audio, bytes: 700_000 } } : w)) } as unknown as LibraryDoc;
      expect(heldDocSize(sized, none, only, server)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 1_400_000, files: 2, unsized: 0 }]), about: new Set() });
    });

    it('leaves a file named only by address with no size, and one of a part the server sized nothing of', () => {
      const have = (f: { hash?: string }) => f.hash === H('c');
      // Every file counts, one is here: the two copies at the average, the address with no size.
      expect(heldDocSize(list, have, null, server)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 2_000_000, files: 3, unsized: 1 }]), about: new Set(['helps']) });
      const nothing = size('helps', 9_000, [{ type: 'helps', bytes: 0, files: 4, unsized: 4 }]);
      expect(heldDocSize(list, none, only, nothing)).toEqual({ size: size('helps', 0, [{ type: 'helps', bytes: 0, files: 2, unsized: 2 }]), about: new Set() });
    });

    it('says "About" on the type a size was estimated in, in the list', () => {
      const words: AskedItem = { itemId: 'words', name: 'FIA key words (English)', kind: 'helps', docs: [{ hash: H('w'), passages: genesis13 }] };
      const { size: held, about } = heldDocSize(list, none, only, server);
      const parts = listParts([words], new Map([[H('w'), held]]), {}, new Map([[H('w'), about]]));
      expect(parts).toEqual([{ type: 'helps', itemId: 'words', name: 'FIA key words (English)', size: { bytes: 2_000_000, files: 2, unsized: 0 }, about: true }]);
      expect(listRows(parts, NO_CHOICE, () => true).map((r) => rowSizeWords(r))).toEqual(['About 1.9 MB']);
      // Without the server's size, as offline: no size can be said.
      const offline = listParts([words], new Map([[H('w'), heldDocSize(list, none, only).size]]));
      expect(listRows(offline, NO_CHOICE, () => true).map((r) => rowSizeWords(r))).toEqual(['Size not known yet']);
    });
  });
});

describe('the rows of the list', () => {
  const part = (type: ListPart['type'], itemId: string, bytes: number, more: Partial<ListPart> = {}): ListPart => ({ type, itemId, name: itemId.toUpperCase(), size: { bytes, files: 1, unsized: 0 }, ...more });
  const parts = [part('bible-text', 'bsb', 300_000), part('bible-text', 'ulb', 400_000), part('bible-audio', 'bsb', 127_000_000), part('bible-audio', 'bb', 0, { size: null, fixed: 'onlineOnly' }),
    part('guides', 'fia', 35_000_000), part('videos', 'fia', 300_000_000), part('videos', 'dict', 10_000_000)];
  const all = () => true;

  it('gives a type with one item one row, a type with several a row each, and videos one row whatever shows them', () => {
    const rows = listRows(parts, NO_CHOICE, all);
    expect(rows.map((r) => [r.key, r.on, r.bytes])).toEqual([
      ['bible-text', true, 700_000], ['bible-text/bsb', true, 300_000], ['bible-text/ulb', true, 400_000],
      ['bible-audio', true, 127_000_000], ['bible-audio/bsb', true, 127_000_000], ['bible-audio/bb', false, 0],
      ['guides', true, 35_000_000], ['videos', false, 310_000_000]
    ]);
    expect(rows.find((r) => r.key === 'guides')!.sub).toBe('FIA');
    expect(rows.find((r) => r.key === 'bible-audio/bb')!.fixed).toBe('onlineOnly');
    // The first list: everything but videos.
    expect(listTotal(rows)).toEqual({ bytes: 700_000 + 127_000_000 + 35_000_000, atLeast: false });
  });

  it('counts what is switched on, one Bible left out and videos added', () => {
    const choice = withChoice(withChoice(NO_CHOICE, 'bible-text', 'ulb', false), 'videos', undefined, true);
    const rows = listRows(parts, choice, all);
    expect(rows.find((r) => r.key === 'bible-text')).toMatchObject({ on: true, bytes: 300_000 });
    expect(rows.find((r) => r.key === 'bible-text/ulb')!.on).toBe(false);
    expect(listTotal(rows).bytes).toBe(300_000 + 127_000_000 + 35_000_000 + 310_000_000);
  });

  it("gives a type's own row, with each item off, what turning it on adds: its items fold under it", () => {
    const choice = withChoice(withChoice(NO_CHOICE, 'bible-text', 'ulb', false), 'bible-text', 'bsb', false);
    expect(listRows(parts, choice, all).find((r) => r.key === 'bible-text')).toMatchObject({ on: false, bytes: 700_000, unknown: false });
  });

  // Carl, 2026-12-15: a download remembers its list's choice, so with every switch off the sheet says what that carries on to.
  it('says when every switch is off, and never of a list with no switch to turn', () => {
    const off = withChoice(withChoice(withChoice(NO_CHOICE, 'bible-text', undefined, false), 'bible-audio', undefined, false), 'guides', undefined, false);
    expect(listAllOff(listRows(parts, off, all))).toBe(true);
    expect(listAllOff(listRows(parts, NO_CHOICE, all))).toBe(false);
    expect(listAllOff(listRows(parts, withChoice(off, 'bible-text', 'ulb', true), all))).toBe(false);
    expect(listAllOff(listRows(parts, withChoice(off, 'videos', undefined, true), all))).toBe(false);
    // A Bible that plays online only has no switch: a list of it alone has nothing to turn off.
    expect(listAllOff(listRows([part('bible-audio', 'bb', 0, { size: null, fixed: 'onlineOnly' })], off, all))).toBe(false);
    expect(listAllOff([])).toBe(false);
  });

  it('shows only the types the admins offer', () => {
    expect(listRows(parts, NO_CHOICE, (t) => t !== 'bible-audio' && t !== 'videos').map((r) => r.type)).toEqual(['bible-text', 'bible-text', 'bible-text', 'guides']);
    expect(listRows(parts, NO_CHOICE, () => false)).toEqual([]);
  });

  it('says what a row cannot say a size for, and that what is here is here', () => {
    const row = (p: ListPart) => listRows([p], NO_CHOICE, all)[0]!;
    expect(rowSizeWords(row(part('helps', 'n', 2.5 * 1024 * 1024)))).toBe('2.5 MB');
    expect(rowSizeWords(row(part('helps', 'n', 0, { size: { bytes: 0, files: 0, unsized: 0 } })))).toBe('On this device');
    expect(rowSizeWords(row(part('helps', 'n', 0, { size: null })))).toBe('Size not known yet');
    // A file whose size is not known: the size that is, alone (Carl, 2026-12-14); none known, that it is not known.
    expect(rowSizeWords(row(part('helps', 'n', 0, { size: { bytes: 1024 * 1024, files: 3, unsized: 1 } })))).toBe('1 MB');
    expect(rowSizeWords(row(part('helps', 'n', 0, { size: { bytes: 0, files: 2, unsized: 2 } })))).toBe('Size not known yet');
    // A short key-word list is 1 KB, not "0 KB".
    expect(rowSizeWords(row(part('helps', 'n', 0, { size: { bytes: 204, files: 1, unsized: 1 } })))).toBe('1 KB');
    expect(rowSizeWords(row(part('bible-audio', 'bb', 0, { size: null, fixed: 'onlineOnly' })))).toBe('Plays online only');
    // An unknown size makes the total "at least".
    expect(listTotal(listRows([part('helps', 'n', 0, { size: null })], NO_CHOICE, all))).toEqual({ bytes: 0, atLeast: true });
  });
});

describe("the list from a teammate's phone", () => {
  const MB = 1024 * 1024;
  const part = (type: ListPart['type'], itemId: string, bytes: number, more: Partial<ListPart> = {}): ListPart => ({ type, itemId, name: itemId.toUpperCase(), size: { bytes, files: 1, unsized: 0 }, ...more });
  const all = () => true;
  const need = [part('bible-text', 'bsb', 2 * MB), part('bible-audio', 'bsb', 85 * MB), part('bible-audio', 'bb', 0, { size: null, fixed: 'onlineOnly' }),
    part('guides', 'fia', 35 * MB), part('helps', 'notes', 0, { size: { bytes: 0, files: 0, unsized: 0 } }), part('videos', 'fia', 300 * MB)];
  const theirs = [part('bible-text', 'bsb', 2 * MB), part('bible-audio', 'bsb', 60 * MB), part('guides', 'fia', 0), part('videos', 'fia', 0)];

  it('says what the phone has of each part, never more than this phone lacks', () => {
    const parts = fromTeammate(need, theirs);
    expect(parts.map((p) => [p.type, p.itemId, p.there])).toEqual([
      ['bible-text', 'bsb', 2 * MB], ['bible-audio', 'bsb', 60 * MB], ['bible-audio', 'bb', null], ['guides', 'fia', 0], ['helps', 'notes', 0], ['videos', 'fia', 0]
    ]);
    expect(fromTeammate([part('guides', 'fia', MB)], [part('guides', 'fia', 5 * MB)])[0]!.there).toBe(MB);
  });

  it('gives a switch only to what that phone can bring, and says why the others have none', () => {
    const rows = listRows(fromTeammate(need, theirs), withChoice(NO_CHOICE, 'videos', undefined, true), all);
    const words = Object.fromEntries(rows.map((r) => [r.key, rowSizeWords(r, 'Sam')]));
    expect(words).toEqual({
      'bible-text': '2 MB',
      'bible-audio': "Sam's phone has 60 MB of 85 MB", 'bible-audio/bsb': "Sam's phone has 60 MB of 85 MB", 'bible-audio/bb': 'Needs a connection',
      guides: "Not on Sam's phone", helps: 'On this device', videos: "Not on Sam's phone"
    });
    expect(rows.filter((r) => r.fixed).map((r) => [r.key, r.fixed, r.on])).toEqual([['bible-audio/bb', 'onlineOnly', false], ['guides', 'notThere', false], ['videos', 'notThere', false]]);
    // The download is what that phone holds of what is switched on.
    expect(listTotal(rows)).toEqual({ bytes: 62 * MB, atLeast: false });
  });

  it('counts videos the phone has some of, and a type none of whose items it has says so', () => {
    const rows = listRows(fromTeammate([part('videos', 'fia', 300 * MB), part('videos', 'dict', 10 * MB), part('helps', 'a', MB), part('helps', 'b', MB)], [part('videos', 'dict', 10 * MB)]),
      withChoice(NO_CHOICE, 'videos', undefined, true), all);
    expect(rows.find((r) => r.key === 'videos')).toMatchObject({ on: true, bytes: 10 * MB, there: 10 * MB });
    expect(rows.find((r) => r.key === 'helps')).toMatchObject({ on: false, fixed: 'notThere' });
    expect(listTotal(rows).bytes).toBe(10 * MB);
  });

  it('keeps the switch on a part nothing here can size, and says the total is at least what is known', () => {
    const rows = listRows(fromTeammate([part('guides', 'fia', 0, { size: null }), part('helps', 'n', MB)], [part('guides', 'fia', 0, { size: null }), part('helps', 'n', MB)]), NO_CHOICE, all);
    expect(rows.find((r) => r.key === 'guides')).toMatchObject({ on: true, unknown: true });
    expect(rows.find((r) => r.key === 'guides')!.fixed).toBeUndefined();
    expect(rowSizeWords(rows.find((r) => r.key === 'guides')!, 'Sam')).toBe('Size not known yet');
    expect(listTotal(rows)).toEqual({ bytes: MB, atLeast: true });
  });

  // Carl, 2026-12-16: FIA's guides and key words name no sizes, and a part of them the phone held read as one it has none of.
  it('reads files that phone holds of no known size as some of it, never none', () => {
    const unsized = (files: number, bytes = 0, more = 0): Partial<ListPart> => ({ size: { bytes, files: files + more, unsized: files } });
    const parts = fromTeammate([part('guides', 'fia', 0, unsized(3)), part('helps', 'n', 0, unsized(2, MB, 1))], [part('guides', 'fia', 0, unsized(3)), part('helps', 'n', 0, unsized(2))]);
    expect(parts.map((p) => [p.itemId, p.there, p.thereAtLeast])).toEqual([['fia', 0, true], ['n', 0, true]]);
    const rows = listRows(parts, NO_CHOICE, all);
    expect(rows.filter((r) => r.fixed)).toEqual([]);
    expect(rows.map((r) => rowSizeWords(r, 'Sam'))).toEqual(['Size not known yet', 'Size not known yet']);
    expect(listTotal(rows)).toEqual({ bytes: 0, atLeast: true });
    // Some of known size: that size, and the total says it is at least that.
    const some = listRows(fromTeammate([part('helps', 'n', 0, unsized(2, MB, 1))], [part('helps', 'n', 0, unsized(1, MB, 1))]), NO_CHOICE, all);
    expect(rowSizeWords(some[0]!, 'Sam')).toBe('1 MB');
    expect(listTotal(some)).toEqual({ bytes: MB, atLeast: true });
  });

  it('says what is still to fetch of a part whose holdings that phone never said, with its switch', () => {
    const rows = listRows(fromTeammate([part('guides', 'fia', 35 * MB)], [part('guides', 'fia', 0, { size: null })]), NO_CHOICE, all);
    expect(rows[0]).toMatchObject({ on: true, bytes: 35 * MB });
    expect(rows[0]!.there).toBeUndefined();
    expect(rowSizeWords(rows[0]!, 'Sam')).toBe('35 MB');
    expect(listTotal(rows)).toEqual({ bytes: 35 * MB, atLeast: false });
  });

  // Carl, 2026-12-22: a kept book's "What it includes", opened offline with Sam's phone near.
  describe("a kept book's list, added to from that phone", () => {
    const none = { bytes: 0, files: 0, unsized: 0 };
    const words = (rows: ReturnType<typeof listRows>) => Object.fromEntries(rows.map((r) => [r.key, r.fixed ? `(${rowSizeWords(r, 'Sam')})` : `${r.on ? 'on' : 'off'}: ${rowSizeWords(r, 'Sam')}`]));

    it('keeps the switch on what the book already takes, though that phone has none of it, so it can be turned off', () => {
      const before = withChoice(withChoice(NO_CHOICE, 'videos', undefined, true), 'guides', undefined, false);
      const parts = fromTeammate(need, theirs);
      expect(words(listRows(parts, before, all, before))).toMatchObject({ videos: "on: Not on Sam's phone", guides: "(Not on Sam's phone)" });
      // Turned off in the list, its switch stays, to turn it on again.
      expect(words(listRows(parts, withChoice(before, 'videos', undefined, false), all, before))).toMatchObject({ videos: "off: Not on Sam's phone" });
      // A download's list, which no book has yet, offers no switch for it, as before.
      expect(words(listRows(parts, before, all))).toMatchObject({ videos: "(Not on Sam's phone)" });
    });

    it('a Bible that comes only from Bible Brain keeps its switch where the book takes it, and says it needs a connection', () => {
      const web = part('bible-audio', 'web', 0, { size: null, fixed: 'onlineOnly', later: true });
      const licence = part('bible-audio', 'esv', 0, { size: null, fixed: 'onlineOnly' });
      const bsb = part('bible-audio', 'bsb', 85 * MB);
      const parts = fromTeammate([bsb, web, licence], [part('bible-audio', 'bsb', 60 * MB)]);
      const rows = listRows(parts, NO_CHOICE, all, NO_CHOICE);
      expect(words(rows)).toEqual({
        'bible-audio': "on: Sam's phone has 60 MB of 85 MB", 'bible-audio/bsb': "on: Sam's phone has 60 MB of 85 MB", 'bible-audio/web': 'on: Needs a connection', 'bible-audio/esv': '(Needs a connection)'
      });
      expect(listTotal(rows)).toEqual({ bytes: 60 * MB, atLeast: false });
      // Alone, the type's row says so too.
      expect(words(listRows(fromTeammate([web], []), NO_CHOICE, all, NO_CHOICE))).toEqual({ 'bible-audio': 'on: Needs a connection' });
      expect(words(listRows(fromTeammate([web], []), NO_CHOICE, all))).toEqual({ 'bible-audio': '(Needs a connection)' });
    });

    it('that phone brings something only where a part that is on is not here and it has some of it', () => {
      const off = (type: 'guides' | 'bible-audio') => withChoice(NO_CHOICE, type, undefined, false);
      const brings = (parts: ListPart[], choice = NO_CHOICE, before = NO_CHOICE) => listBrings(listRows(parts, choice, all, before));
      const audio = fromTeammate([part('bible-audio', 'bsb', MB)], [part('bible-audio', 'bsb', MB)]);
      expect(brings(audio)).toBe(true);
      expect(brings(audio, off('bible-audio'))).toBe(false);
      // Kept by the book and not on that phone, or from Bible Brain alone; and all here.
      expect(brings(fromTeammate([part('guides', 'fia', MB)], []))).toBe(false);
      expect(brings(fromTeammate([part('bible-audio', 'web', 0, { size: null, fixed: 'onlineOnly', later: true })], []))).toBe(false);
      expect(brings(fromTeammate([part('guides', 'fia', 0, { size: none })], []))).toBe(false);
      // Nothing here knows how much it is, or whether that phone has it: the session finds out.
      expect(brings(fromTeammate([part('guides', 'fia', 0, { size: null })], []))).toBe(true);
      // One item of two: the type's own row is not counted for it.
      expect(brings(fromTeammate([part('guides', 'a', MB), part('guides', 'b', MB)], [part('guides', 'b', MB)]), withChoice(NO_CHOICE, 'guides', 'b', false))).toBe(false);
    });

    it('tells what was added from what the book took already, and from what is here', () => {
      const before = withChoice(NO_CHOICE, 'guides', undefined, false);
      const parts = [part('guides', 'fia', MB), part('bible-text', 'bsb', MB), part('helps', 'n', 0, { size: none })];
      const adds = (choice: typeof before) => listAdds(listRows(parts, choice, all), before);
      expect(adds(before)).toBe(false);
      expect(adds(NO_CHOICE)).toBe(true);
      expect(listAdds(listRows([part('guides', 'fia', 0, { size: none })], NO_CHOICE, all), before)).toBe(false);
      expect(adds(withChoice(before, 'bible-text', undefined, false))).toBe(false);
    });
  });

  it('leaves a list from the server as it was', () => {
    const rows = listRows(need, NO_CHOICE, all);
    expect(rows.every((r) => r.there === undefined)).toBe(true);
    expect(rowSizeWords(rows.find((r) => r.key === 'bible-audio/bb')!)).toBe('Plays online only');
  });
});

describe('what follows a choice', () => {
  it('groups kept passages by the choice they download with', () => {
    const off = withChoice(NO_CHOICE, 'helps', undefined, false);
    const groups = unitsByChoice(['a', 'b', 'c'], (u) => (u === 'b' ? off : NO_CHOICE));
    expect(groups).toEqual([{ choice: NO_CHOICE, unitIds: ['a', 'c'] }, { choice: off, unitIds: ['b'] }]);
  });

  it('frees only what this language wanted before and nobody wants now', () => {
    expect(keysToFree(['a', 'b', 'c', 'a'], new Set(['b']), new Set(['c']))).toEqual(['a']);
    expect(keysToFree([], new Set(), new Set())).toEqual([]);
  });
});
