import { describe, expect, it, vi } from 'vitest';
import type { DocumentSize, LibraryDoc } from '@langquest-next/core';

// A download's list asks the server for sizes (docs/offline-content-plan.md section 2): of a document this phone does
// not hold, and of one it holds whose files the document gives no size, as FIA's key words seeded on 2026-12-03 do.

const H = (c: string) => c.repeat(64);
const rec = (c: string) => ({ hash: H(c), format: 'mp3', url: `https://fia.test/${c}.mp3` });
const list = { format: 'material@1', kind: 'key_terms', title: 'FIA key words (English)', deps: [], terms: [
  { id: 'create', term: 'create', gloss: '', audio: rec('c'), links: [{ ref: 'GEN 1:1' }] },
  { id: 'rest', term: 'rest', gloss: '', audio: rec('d'), links: [{ ref: 'GEN 2:2-3' }] },
  { id: 'joseph', term: 'Joseph', gloss: '', audio: rec('e'), links: [{ ref: 'GEN 40:1' }] }
] } as unknown as LibraryDoc;
const onPhone = new Map<string, LibraryDoc>([[H('w'), list]]);

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/sources/bibleBrain', () => ({ BibleError: class extends Error {} }));
vi.mock('../src/library/docStore', () => ({
  cachedDoc: (h: string) => onPhone.get(h) ?? null,
  heldDoc: async (h: string) => onPhone.get(h) ?? null,
  loadDocs: async () => new Map()
}));

const { sizesToFetch } = await import('../src/study/contentList');

const size = (type: DocumentSize['type'], text: number, files: DocumentSize['files'] = []): DocumentSize => ({ v: 1, type, text, files });
const serverRows: Record<string, DocumentSize> = {
  // The server found LangQuest's copy of each of the list's three recordings: 3 MB.
  [H('w')]: size('helps', 90_000, [{ type: 'helps', bytes: 3_000_000, files: 3, unsized: 0 }]),
  [H('n')]: size('helps', 40_000)
};
const deps = (online: boolean) => {
  const asked: string[][] = [];
  return {
    asked,
    deps: {
      orgId: 'org', online, have: () => false,
      sizes: async (_org: string, hashes: string[]) => { asked.push(hashes); return { data: hashes.flatMap((hash) => (serverRows[hash] ? [{ hash, v: 1, sizes: serverRows[hash] }] : [])), error: null }; }
    }
  };
};
const genesis13 = [{ book: 'GEN', chapters: [1, 2, 3] }];

describe('the sizes a download\'s list asks for', () => {
  it("asks the server about a document on this phone that gives its files no size, and takes its average for those the passages take", async () => {
    const { asked, deps: d } = deps(true);
    const { sizes, about } = await sizesToFetch([{ hash: H('w'), passages: genesis13 }, { hash: H('n') }], d);
    expect(asked).toEqual([[H('w'), H('n')]]);
    // Two of the three words are on Genesis 1 to 3; the list itself is here.
    expect(sizes.get(H('w'))).toEqual(size('helps', 0, [{ type: 'helps', bytes: 2_000_000, files: 2, unsized: 0 }]));
    expect([...(about.get(H('w')) ?? [])]).toEqual(['helps']);
    // A document not on this phone: the server's size as it is.
    expect(sizes.get(H('n'))).toEqual(serverRows[H('n')]);
    expect(about.has(H('n'))).toBe(false);
  });

  it('counts every recording when one ask of the list is for all of it', async () => {
    const { deps: d } = deps(true);
    const { sizes, about } = await sizesToFetch([{ hash: H('w'), passages: genesis13 }, { hash: H('w') }], d);
    expect(sizes.get(H('w'))).toEqual(size('helps', 0, [{ type: 'helps', bytes: 3_000_000, files: 3, unsized: 0 }]));
    expect(about.has(H('w'))).toBe(false);
  });

  it('offline, asks nothing and leaves the recordings with no size', async () => {
    const { asked, deps: d } = deps(false);
    const { sizes, about } = await sizesToFetch([{ hash: H('w'), passages: genesis13 }], d);
    expect(asked).toEqual([]);
    expect(sizes.get(H('w'))).toEqual(size('helps', 0, [{ type: 'helps', bytes: 0, files: 2, unsized: 2 }]));
    expect(about.size).toBe(0);
  });
});
