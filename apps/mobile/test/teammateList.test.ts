import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_CHOICE, type ContentFile, type LibraryDoc } from '@langquest-next/core';
import { nearbyLibraryKeyOf } from '@langquest-next/sync/nearby';
import type { AskedItem } from '../src/study/contentListModel';

// A download's list from a teammate's phone (docs/reference-material.md, "From a teammate's phone"). Carl, 2026-12-16:
// after a join, the list from the phone that let a newcomer in said "Not on Carl Sauder's phone" for Study guides and
// Notes and dictionaries, though that phone held the whole book. FIA's guides and key words name no sizes, a key-word
// list counted every word's recording and not only the book's, and the join's list of what that phone holds named only
// the newcomer's work.

const H = (c: string) => c.repeat(64);
const docs = new Map<string, LibraryDoc>();
const here = new Set<string>();
const lists = new Map<string, ReadonlySet<string>>();
const sizes = new Map<string, ReadonlyMap<string, number>>();
let items: AskedItem[] = [];

vi.mock('../src/library/docStore', () => ({ cachedDoc: (h: string) => docs.get(h) ?? null, heldDoc: async (h: string) => docs.get(h) ?? null }));
vi.mock('../src/study/contentList', () => ({ readAskedItems: async () => items }));
vi.mock('../src/nearby/nearbySave.native', () => ({ nearbySaveState: () => ({ libLists: lists, libSizes: sizes }) }));
vi.mock('../src/nearby/nearbySizes.native', () => ({
  holdsContentFile: (f: ContentFile) => here.has(f.hash ?? f.url ?? ''),
  teammateOffers: async () => new Map()
}));
vi.mock('../src/nearby/nearbyLibraryNeeds.native', () => ({ linkKeyOf: async (url: string) => H(url.length.toString(16).slice(-1)) }));

const { bestTeammateVia, teammateListParts } = await import('../src/nearby/teammateList.native');
const { listRows, listTotal, rowSizeWords } = await import('../src/study/contentListModel');

// FIA's key words for the Bible, each word's recording with no size: Genesis 1 to 3 take two of them.
const rec = (c: string) => ({ hash: H(c), format: 'mp3' });
const words = { format: 'material@1', kind: 'key_terms', title: 'FIA key words', deps: [], terms: [
  { id: 'create', term: 'create', gloss: '', audio: rec('c'), links: [{ ref: 'GEN 1:1' }] },
  { id: 'rest', term: 'rest', gloss: '', audio: rec('d'), links: [{ ref: 'GEN 2:2-3' }] },
  { id: 'joseph', term: 'Joseph', gloss: '', audio: rec('e'), links: [{ ref: 'GEN 40:1' }] },
  { id: 'moses', term: 'Moses', gloss: '', audio: rec('f'), links: [{ ref: 'EXO 2:10' }] }
] } as unknown as LibraryDoc;
// A guide of the passage, its step's recording with no size.
const guide = { format: 'study@2', title: 'Creation', links: [], deps: [], steps: [{ id: 's1', title: 'Listen', text: '', audio: rec('a') }], resources: [], terms: [] } as unknown as LibraryDoc;
const CARL = 'carl-install';
const carlHolds = (...files: string[]) => lists.set(CARL, new Set(files.map((c) => nearbyLibraryKeyOf(H(c)))));

async function rows() {
  const parts = await teammateListParts({} as never, { orgId: 'o', languageId: 'l', key: CARL });
  const out = listRows(parts, NO_CHOICE, () => true);
  return { out, words: Object.fromEntries(out.map((r) => [r.key, rowSizeWords(r, 'Carl Sauder')])) };
}

describe("the list from a teammate's phone, for a book that phone downloaded whole", () => {
  beforeEach(() => {
    docs.clear(); here.clear(); lists.clear(); sizes.clear();
    docs.set(H('w'), words);
    docs.set(H('g'), guide);
    items = [
      { itemId: 'fia', name: 'FIA guides', kind: 'guide', docs: [{ hash: H('g') }] },
      { itemId: 'words', name: 'FIA key words', kind: 'helps', docs: [{ hash: H('w'), passages: [{ book: 'GEN', chapters: [1, 2, 3] }] }] }
    ];
    // The join brought one of the book's key words' recordings.
    here.add(H('c'));
  });

  it('keeps the switch on files that phone holds whose size nothing here says, and counts only the passages\' key words', async () => {
    // Carl's phone holds the book's guide and both of its key words, not Joseph's or Moses'.
    carlHolds('a', 'c', 'd');
    const { out, words: said } = await rows();
    expect(said).toEqual({ guides: 'Size not known yet', helps: 'Size not known yet' });
    expect(out.filter((r) => r.fixed)).toEqual([]);
    expect(out.every((r) => r.on)).toBe(true);
    // What comes is of no known size: the total says it is at least what is known.
    expect(listTotal(out)).toEqual({ bytes: 0, atLeast: true });
  });

  // Carl, 2026-12-16: after a join and a session with the phone that let them in, a newcomer's list still had no size for
  // Study guides or Notes and dictionaries. FIA names their files without one, and a newcomer let in offline never
  // asked the server. That phone now says each file's size beside it.
  it('sizes what that phone holds by the sizes it said, and what nobody could size stays unknown', async () => {
    carlHolds('a', 'c', 'd');
    sizes.set(CARL, new Map([[nearbyLibraryKeyOf(H('a')), 2_000_000], [nearbyLibraryKeyOf(H('d')), 300_000]]));
    const { out, words: said } = await rows();
    // That phone holds all of each: the row says the size alone.
    expect(said).toEqual({ guides: '1.9 MB', helps: '293 KB' });
    expect(out.map((r) => r.there)).toEqual([2_000_000, 300_000]);
    expect(listTotal(out)).toEqual({ bytes: 2_300_000, atLeast: false });
    // A recording that phone holds and said no size of: its row's size is not known, and the total is at least the rest.
    sizes.set(CARL, new Map([[nearbyLibraryKeyOf(H('a')), 2_000_000]]));
    const after = await rows();
    expect(after.words).toEqual({ guides: '1.9 MB', helps: 'Size not known yet' });
    expect(listTotal(after.out)).toEqual({ bytes: 2_000_000, atLeast: true });
  });

  it('says what that phone has none of, as before', async () => {
    carlHolds('e', 'f');
    const { out, words: said } = await rows();
    expect(said).toEqual({ guides: "Not on Carl Sauder's phone", helps: "Not on Carl Sauder's phone" });
    expect(out.map((r) => r.fixed)).toEqual(['notThere', 'notThere']);
  });

  it('counts a key word the join brought as here, and the rest of the book\'s as still to fetch', async () => {
    here.add(H('d'));
    carlHolds('a', 'c', 'd');
    const { words: said } = await rows();
    expect(said.helps).toBe('On this device');
  });

  // Carl, 2026-12-16: a type whose files have all come keeps its row, as on this device, as the online list does.
  it('keeps a row for the guide\'s film once it is on this phone', async () => {
    docs.set(H('g'), { ...guide, resources: [{ media: [{ kind: 'video', file: { lowHash: H('9'), lowBytes: 9_000_000 } }] }] } as unknown as LibraryDoc);
    here.add(H('9'));
    carlHolds('a', 'c', 'd', '9');
    const { words: said } = await rows();
    expect(said.videos).toBe('On this device');
  });

  it('keeps every switch where this phone keeps no list of what that phone holds (none met since the join)', async () => {
    const { out, words: said } = await rows();
    expect(said).toEqual({ guides: 'Size not known yet', helps: 'Size not known yet' });
    expect(out.filter((r) => r.fixed)).toEqual([]);
    expect(out.every((r) => r.there === undefined)).toBe(true);
  });

  // Carl, 2026-12-22: in a kept book's list, a Bible Brain Bible this phone has whole read "Needs a connection".
  it('a Bible from Bible Brain says it is on this device once all its chapters are, and else needs a connection', async () => {
    const chapter = (fileset: string, n: number) => ({ fileset, book: 'GEN', chapter: n });
    items = [{ itemId: 'web', name: 'World English Bible', kind: 'source', docs: [], unsized: true, chapters: { 'bible-text': [chapter('T', 1), chapter('T', 2)], 'bible-audio': [chapter('A', 1), chapter('A', 2)] } }];
    carlHolds('a');
    const kept = (type: string, c: { chapter: number }) => type === 'bible-text' || c.chapter === 1;
    const parts = await teammateListParts({} as never, { orgId: 'o', languageId: 'l', key: CARL }, kept);
    const out = listRows(parts, NO_CHOICE, () => true, NO_CHOICE);
    expect(out.map((r) => [r.key, r.on, r.fixed, rowSizeWords(r, 'Carl Sauder')])).toEqual([
      ['bible-text', true, undefined, 'On this device'], ['bible-audio', true, undefined, 'Needs a connection']
    ]);
    // A download's list, or without knowing what is here: no switch, as before.
    expect(listRows(parts, NO_CHOICE, () => true).map((r) => r.fixed)).toEqual([undefined, 'onlineOnly']);
    expect((await rows()).words).toEqual({ 'bible-text': 'Needs a connection', 'bible-audio': 'Needs a connection' });
  });
});

// Carl's test of three phones, 2026-12-23: an iPhone that had not downloaded Exodus got its recordings as backups. From then
// on it offered no download of Exodus from two phones that held the whole book, and nobody saw that its guides were not
// there. Why: whether a teammate can bring a book is asked of the book's own guides, not of the recordings alone.
describe('whose phone brings a book this phone has not downloaded', () => {
  const ANA = 'ana-install';
  const holds = (who: string, ...files: string[]) => {
    lists.set(who, new Set(files.map((c) => nearbyLibraryKeyOf(H(c)))));
    sizes.set(who, new Map(files.map((c) => [nearbyLibraryKeyOf(H(c)), 1_000_000])));
  };
  const from = async (...keys: string[]) => (await bestTeammateVia({ orgId: 'o', languageId: 'l', keys }).parts({} as never, () => false))[0]?.from;

  beforeEach(() => {
    docs.clear(); here.clear(); lists.clear(); sizes.clear();
    docs.set(H('w'), words);
    docs.set(H('g'), { ...guide, steps: [{ id: 's1', title: 'Listen', text: '', audio: rec('a') }, { id: 's2', title: 'Map', text: '', audio: rec('b') }] } as unknown as LibraryDoc);
    items = [
      { itemId: 'fia', name: 'FIA guides', kind: 'guide', docs: [{ hash: H('g') }] },
      { itemId: 'words', name: 'FIA key words', kind: 'helps', docs: [{ hash: H('w'), passages: [{ book: 'GEN', chapters: [1, 2, 3] }] }] }
    ];
  });

  it('the one with most of its guides\' files, whoever holds more of the rest of the library', async () => {
    holds(CARL, 'a', 'c', 'd', 'e', 'f');
    holds(ANA, 'a', 'b');
    expect(await from(CARL, ANA)).toBe(ANA);
    expect(await from(CARL)).toBe(CARL);
  });

  it('nobody, where a teammate holds only the key words every book shares, or none of the book', async () => {
    holds(CARL, 'c', 'd');
    expect(await from(CARL)).toBeUndefined();
    expect(await from()).toBeUndefined();
  });

  it('nobody, once the guides\' files are all here', async () => {
    here.add(H('a')); here.add(H('b'));
    holds(CARL, 'a', 'b', 'c');
    expect(await from(CARL)).toBeUndefined();
  });

  it('a file that phone holds and said no size of counts as one it brings', async () => {
    holds(CARL, 'a');
    sizes.clear();
    expect(await from(CARL)).toBe(CARL);
  });
});
