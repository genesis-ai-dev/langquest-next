import { describe, expect, it } from 'vitest';
import { partsInPlace, placeOf, recordPlaces, type Aim } from '../src/recording/recordPlaceModel';

/** Where the next part goes on the recording workspace, and what it means for the list and its rows (LAN-83). */
const end: Aim = { kind: 'end' };
const gapB: Aim = { kind: 'gap', before: 'b' };
const overB: Aim = { kind: 'over', hash: 'b', n: 2 };

describe('the parts, with those just said in their place', () => {
  const draft = { draftCards: ['a', 'b', 'c'], cleared: false };

  it('puts what was said at the end, in the gap, or over the part', () => {
    const said = { ...draft, pending: ['x', 'y'] };
    expect(partsInPlace(said, end)).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect(partsInPlace(said, gapB)).toEqual(['a', 'x', 'y', 'b', 'c']);
    expect(partsInPlace(said, overB)).toEqual(['a', 'x', 'y', 'c']);
  });

  it('keeps the part until something is said over it, and the end when the chosen part is gone', () => {
    expect(partsInPlace({ ...draft, pending: [] }, overB)).toEqual(['a', 'b', 'c']);
    expect(partsInPlace({ ...draft, pending: ['x'] }, { kind: 'over', hash: 'gone', n: 1 })).toEqual(['a', 'b', 'c', 'x']);
  });

  it('starts from the version when there is no draft, and from nothing once cleared', () => {
    expect(partsInPlace({ latestCards: ['a', 'b'], pending: ['x'], cleared: false }, gapB)).toEqual(['a', 'x', 'b']);
    expect(partsInPlace({ latestCards: ['a', 'b'], pending: ['x'], cleared: true }, gapB)).toEqual(['x']);
  });

  it('names the part a place is about', () => {
    expect([placeOf(end), placeOf(gapB), placeOf(overB)]).toEqual([null, 'b', 'b']);
  });
});

describe('the rows, and the number the next part takes', () => {
  const places = (aim: Aim, hole: { before: string } | null = null, list = ['a', 'b', 'c']) => recordPlaces({ list, marks: [], verses: 0, aim, hole });

  it('is the one after the last at the end, and the part\'s own number over it', () => {
    expect(places(end)).toMatchObject({ target: { kind: 'end' }, targetN: 4, targetLabel: null });
    expect(places(overB)).toMatchObject({ target: { kind: 'over', index: 1 }, targetN: 2 });
    expect(places(end).rows.map((r) => r.kind)).toEqual(['part', 'part', 'part']);
  });

  it('keeps a deleted part\'s place as a row of its own, which takes its number', () => {
    const p = places(gapB, { before: 'b' });
    expect(p.rows.map((r) => r.kind)).toEqual(['part', 'gap', 'part', 'part']);
    expect(p).toMatchObject({ target: { kind: 'gap', before: 1 }, targetN: 2 });
  });

  it('opens a row where a place was opened on the line between two parts', () => {
    expect(places({ ...gapB, insert: true }).rows.map((r) => r.kind)).toEqual(['part', 'gap', 'part', 'part']);
  });

  it('goes back to the end when the part it was about is gone', () => {
    expect(places(gapB, { before: 'b' }, ['a', 'c'])).toMatchObject({ target: { kind: 'end' }, targetN: 3 });
  });
});
