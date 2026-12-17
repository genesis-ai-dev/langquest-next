import { describe, expect, it } from 'vitest';
import type { DocumentSize } from '@langquest-next/core';
import { parseDocSizes } from '@langquest-next/sync/nearby';
import { offersTextAfter, readOffers as read, readSizesIndex, sizesIndexAfter, sizesWantedOf, SIZES_FRESH_MS, SIZES_TEAMMATES_KEPT } from '../src/nearby/nearbySizesModel';
import type { DocOffer } from '../src/nearby/nearbySizesModel';

// What teammates' phones said of the documents this phone lacks (docs/offline-content-plan.md section 6).

const readOffers = (raw: string | null | undefined) => read(raw, parseDocSizes);
const H = (c: string) => c.repeat(64);
const size = (bytes: number): DocumentSize => ({ v: 1, type: 'guides', text: 1_000, files: [{ type: 'guides', bytes, files: 2, unsized: 0 }] });
const offer = (c: string, bytes: number, here: number): DocOffer => ({ hash: H(c), size: size(bytes), here: here ? [{ type: 'guides', bytes: here, files: 1, unsized: 0 }] : [] });

describe('which heads a teammate is asked about', () => {
  it('asks for a head never answered, and again once the answer is old', () => {
    const { index } = sizesIndexAfter({}, 'sam', H('a'), 1_000);
    expect(sizesWantedOf(index, 'sam', [H('a'), H('b')], 2_000)).toEqual([H('b')]);
    expect(sizesWantedOf(index, 'sam', [H('a')], 1_000 + SIZES_FRESH_MS)).toEqual([H('a')]);
    expect(sizesWantedOf(index, 'ana', [H('a')], 2_000)).toEqual([H('a')]);
    // A clock set back does not keep an answer for ever.
    expect(sizesWantedOf(index, 'sam', [H('a')], 500)).toEqual([H('a')]);
  });

  it('keeps the latest teammates and says whose answers go', () => {
    let index = {};
    for (let i = 0; i < SIZES_TEAMMATES_KEPT; i++) index = sizesIndexAfter(index, `t${i}`, H('a'), 100 + i).index;
    const after = sizesIndexAfter(index, 'new', H('a'), 500);
    expect(after.dropped).toEqual(['t0']);
    expect(Object.keys(after.index).sort()).toEqual(['new', 't1', 't2', 't3']);
  });

  it('reads a saved index held to its shape', () => {
    expect(readSizesIndex(undefined)).toEqual({});
    expect(readSizesIndex('not json')).toEqual({});
    expect(readSizesIndex('[1]')).toEqual({});
    expect(readSizesIndex(JSON.stringify({ sam: { at: 5, heads: { [H('a')]: 5, bad: 'x' } }, odd: { at: 'no' }, none: null }))).toEqual({ sam: { at: 5, heads: { [H('a')]: 5 } } });
  });
});

describe("a teammate's kept answers", () => {
  it('replaces one head and keeps the others, read back by document', () => {
    const heads = { [H('1')]: 10, [H('2')]: 20 };
    let text = offersTextAfter(undefined, H('1'), [offer('a', 5_000, 5_000), offer('b', 9_000, 0)], heads);
    text = offersTextAfter(text, H('2'), [offer('c', 700, 300)], heads);
    text = offersTextAfter(text, H('1'), [offer('a', 5_000, 2_000)], heads);
    const got = readOffers(text);
    expect([...got.keys()].sort()).toEqual([H('a'), H('c')]);
    expect(got.get(H('a'))).toEqual(offer('a', 5_000, 2_000));
    expect(got.get(H('c'))!.here[0]!.bytes).toBe(300);
  });

  it('drops a head the index no longer names, and starts again from a text that does not read', () => {
    const text = offersTextAfter(offersTextAfter(undefined, H('1'), [offer('a', 1, 1)], { [H('1')]: 1 }), H('2'), [offer('b', 2, 2)], { [H('2')]: 2 });
    expect([...readOffers(text).keys()]).toEqual([H('b')]);
    expect([...readOffers(offersTextAfter('{{', H('2'), [offer('b', 2, 2)], { [H('2')]: 2 })).keys()]).toEqual([H('b')]);
    expect(readOffers('nonsense').size).toBe(0);
    // A head whose rows do not read is left out; the rest stays.
    expect([...readOffers(JSON.stringify({ [H('1')]: 'bad', [H('2')]: JSON.parse(text)[H('2')] })).keys()]).toEqual([H('b')]);
  });
});
