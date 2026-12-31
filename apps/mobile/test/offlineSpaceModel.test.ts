import { markLargest, materialToRemove, removalPlan, removalsOf, spaceRows, spaceShares, storageParts, worthRemoving, type Space, type SpaceLanguage } from '../src/offlineSpace/spaceModel';

/**
 * "Space used on this device" (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md). Why these tests:
 * a person decides from these lines and from what the sheet says goes, so sizes must count a shared file once, a
 * passage with work that is not uploaded must stay with all it uses, and the mark for a full device must lead to the
 * largest language and to nothing where LangQuest is not what fills it.
 */

const unit = (unitId: string) => ({ unitId, name: unitId.toUpperCase() });
const language = (orgId: string, languageId: string, more: Partial<SpaceLanguage> = {}): SpaceLanguage => ({
  orgId, languageId, name: languageId, groups: [], audio: new Map(), material: new Map(), audioRest: [], materialRest: [], waiting: new Set(), ...more
});

const sizes = new Map([['a1', 100], ['a2', 50], ['a3', 70], ['b1', 30], ['c1', 500], ['guide', 40], ['old', 5], ['x', 7]]);
const space = (): Space => ({
  orgs: [
    { orgId: 'o1', name: 'Team', languages: [
      language('o1', 'small', { groups: [{ key: 'book:mrk', name: 'Mark', units: [unit('b')] }], audio: new Map([['b', ['b1']]]), material: new Map([['b', ['guide']]]) }),
      language('o1', 'big', {
        groups: [{ key: 'book:luk', name: 'Luke', units: [unit('u1'), unit('u2')] }, { key: 'book:jhn', name: 'John', units: [unit('u3')] }],
        audio: new Map([['u1', ['a1']], ['u2', ['a2']], ['u3', ['a3']]]), material: new Map([['u1', ['guide']], ['u2', ['guide']]]), waiting: new Set(['u2'])
      })
    ] },
    { orgId: 'o2', name: 'Other team', languages: [language('o2', 'far', { groups: [{ key: 'folder:f', name: 'Water', units: [unit('w')] }], audio: new Map([['w', ['c1']]]) })] }
  ],
  spare: ['old'], other: ['x'], sizes, texts: 20, total: 822
});
const waiting = new Map([['o1/big', new Set(['u2'])]]);

describe('the lines', () => {
  it('put the largest organization and language first, and count a shared file once at each level', () => {
    const rows = spaceRows(space(), new Set(['org:o1', 'lang:o1/big', 'lang:o1/big/book:luk']));
    expect(rows.map((r) => [r.key, r.depth, r.bytes])).toEqual([
      ['org:o2', 0, 500],
      ['org:o1', 0, 290],
      ['lang:o1/big', 1, 260],
      ['lang:o1/big/book:luk', 2, 190],
      ['lang:o1/big/book:luk/u1', 3, 140],
      ['lang:o1/big/book:luk/u2', 3, 90],
      ['lang:o1/big/book:jhn', 2, 70],
      ['lang:o1/small', 1, 70],
      ['spare', 0, 5],
      ['other', 0, 7],
      ['texts', 0, 20]
    ]);
    expect(spaceShares(space())).toBe(true);
  });
  it('say how much work waits, and offer no removal of files nothing here names', () => {
    const rows = spaceRows(space(), new Set(['org:o1']));
    expect(rows.find((r) => r.key === 'lang:o1/big')?.waiting).toBe(1);
    expect(rows.find((r) => r.key === 'other')?.target).toBeNull();
  });
});

describe('the mark of a device almost out of room', () => {
  const marked = (open: string[]) => markLargest(spaceRows(space(), new Set(open))).filter((r) => r.largest).map((r) => r.key);
  it('is on the largest organization, then on the largest language and book in it once each is open', () => {
    expect(marked(['org:o1', 'lang:o1/big'])).toEqual(['org:o2']);
    expect(marked(['org:o1', 'org:o2'])).toEqual(['org:o2', 'lang:o2/far']);
    expect(marked(['org:o2', 'lang:o2/far'])).toEqual(['org:o2', 'lang:o2/far', 'lang:o2/far/folder:f']);
  });
  it('sends nobody to remove little: only where it is 100 MB, or enough to end the shortage', () => {
    const MB = 1024 * 1024;
    expect(worthRemoving(40 * MB, 200 * MB, 1000 * MB)).toBe(false);
    expect(worthRemoving(120 * MB, 200 * MB, 1000 * MB)).toBe(true);
    expect(worthRemoving(40 * MB, 980 * MB, 1000 * MB)).toBe(true);
  });
});

describe('the bar of the whole storage', () => {
  it('has LangQuest, everything else and free, which come to all of it', () => {
    expect(storageParts({ total: 1000, free: 300 }, 200)).toEqual([
      { part: 'langquest', bytes: 200, width: 20 }, { part: 'other', bytes: 500, width: 50 }, { part: 'free', bytes: 300, width: 30 }
    ]);
  });
  it('keeps a small part wide enough to see, and never runs over', () => {
    const parts = storageParts({ total: 64_000, free: 600 }, 130);
    expect(parts[0]!.width).toBeGreaterThan(1.9);
    expect(parts.reduce((n, p) => n + p.width, 0)).toBeCloseTo(100);
    expect(storageParts({ total: 100, free: 90 }, 30)[1]).toEqual({ part: 'other', bytes: 0, width: 0 });
  });
});

describe('a removal', () => {
  it('leaves the material that a passage staying here, or another language, still uses', () => {
    const s = space();
    const of = (target: Parameters<typeof removalsOf>[1], stay = waiting) => materialToRemove(s, removalsOf(s, target), stay, new Set());
    expect(of({ kind: 'language', orgId: 'o1', languageId: 'big' })).toEqual([]);
    expect(of({ kind: 'org', orgId: 'o1' })).toEqual([]);
    expect(of({ kind: 'org', orgId: 'o1' }, new Map())).toEqual(['guide']);
    expect(materialToRemove(s, removalsOf(s, { kind: 'org', orgId: 'o1' }), new Map(), new Set(['guide']))).toEqual([]);
  });
  it('is told first: what goes with its sizes, and by name what stays because it is not uploaded', () => {
    const plan = removalPlan(space(), { kind: 'group', orgId: 'o1', languageId: 'big', group: 'book:luk' }, 'Luke', ['a1'], waiting);
    expect(plan).toMatchObject({ passages: 1, bytes: 100, stay: ['U2'], parts: [{ name: 'U1', bytes: 140 }] });
  });
  it('of one passage that is not uploaded takes nothing', () => {
    const plan = removalPlan(space(), { kind: 'unit', orgId: 'o1', languageId: 'big', unitId: 'u2' }, 'U2', [], waiting);
    expect(plan).toMatchObject({ passages: 0, bytes: 0, stay: ['U2'], parts: [] });
  });
});
