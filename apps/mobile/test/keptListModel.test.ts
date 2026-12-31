import { keptRows, keptRowWords, keptSizes } from '../src/sync/keptListModel';

/**
 * Sync and offline's list of kept passages (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md, amended
 * 2026-12-26). Why these tests: a person short of room reads the sizes to decide what to stop keeping, so a file that
 * several passages use must not make the total larger than what is on the phone, and a row must not move or go under
 * the thumb that stops keeping it.
 */
describe('the sizes of kept passages', () => {
  const files: Record<string, string[]> = { a: ['a1', 'a2', 'book'], b: ['b1', 'book'], c: [] };
  const sizes: Record<string, number> = { a1: 100, a2: 50, b1: 10, book: 1000 };

  it('counts a shared file in each passage, and once in the total', () => {
    const got = keptSizes(['a', 'b', 'c'], (u) => files[u]!, (f) => sizes[f]!);
    expect([...got.byUnit]).toEqual([['a', 1150], ['b', 1010], ['c', 0]]);
    expect(got.total).toBe(1160);
    expect(got.shared).toBe(true);
  });

  it('says nothing is shared when each file is one passage\'s, however often that passage names it', () => {
    const got = keptSizes(['a'], () => ['a1', 'a1', 'a2'], (f) => sizes[f]!);
    expect(got).toEqual({ byUnit: new Map([['a', 150]]), total: 150, shared: false });
  });

  it('asks for each file\'s size once', () => {
    const asked: string[] = [];
    keptSizes(['a', 'b'], (u) => files[u]!, (f) => { asked.push(f); return sizes[f]!; });
    expect(asked.sort()).toEqual(['a1', 'a2', 'b1', 'book']);
  });
});

describe('the rows', () => {
  const order: Record<string, string> = { gen1: '01', gen2: '02', luke1: '42' };

  it('lists the kept passages in the language\'s order, and keeps one let go in its place', () => {
    expect(keptRows(['luke1', 'gen1'], [], (u) => order[u])).toEqual(['gen1', 'luke1']);
    expect(keptRows(['luke1', 'gen1'], ['gen1', 'gen2', 'luke1'], (u) => order[u])).toEqual(['gen1', 'gen2', 'luke1']);
  });

  it('leaves out a passage the language no longer has: it has no name to show', () => {
    expect(keptRows(['gone', 'gen1'], [], (u) => order[u])).toEqual(['gen1']);
  });
});

describe('what a row says', () => {
  const MB = 1024 * 1024;

  it('says how much is here, and how much audio is still to download', () => {
    expect(keptRowWords({ ready: true, bytesToFetch: 0 }, 14 * MB)).toMatch(/^14\S* MB on this device$/);
    expect(keptRowWords({ ready: false, bytesToFetch: 8 * MB }, 2 * MB)).toMatch(/^2\S* MB on this device · 8\S* MB of audio to download$/);
    expect(keptRowWords({ ready: false, bytesToFetch: 8 * MB }, 0)).toMatch(/^Not on this device yet · 8\S* MB of audio to download$/);
  });

  it('never says a size before it is added up, and says when a passage has no files or is no longer kept', () => {
    expect(keptRowWords({ ready: true, bytesToFetch: 0 }, undefined)).toBe('Checking this device…');
    expect(keptRowWords({ ready: true, bytesToFetch: 0 }, 0)).toBe('No files yet');
    expect(keptRowWords(null, 14 * MB)).toBe('No longer kept. Its audio may be removed to make room.');
  });
});
