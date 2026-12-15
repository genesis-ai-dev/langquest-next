import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { LN_LOGIC } from '../src/pageLine';
import { IL_LOGIC } from '../src/pageIssueLine';
import { RSL_LOGIC } from '../src/pageLineResearch';
import { VL_LOGIC } from '../src/pageLineVideos';
import { UL_LOGIC } from '../src/pageLineUploads';
import { changeLine, changeMoments } from '../src/sources/videoLine';
import { page } from '../src/page';

type Seg = { s: number; e: number; st: string; text?: string; tip?: string };
type Life = { segs: Seg[]; start: number; end: number | null; endAs: string | null; now: string | null };
type Way = { tab: string; pill: [string, string] };

/** The timelines' pure parts, as the page runs them. */
const logic = new Function(`${LN_LOGIC}; ${IL_LOGIC}; ${RSL_LOGIC}; ${VL_LOGIC}; ${UL_LOGIC};
  return { lnParts, lnPack, lnSpanSaid, rslLife, rslWayState, vlLife, ulCells, ulState, ulUsual, ulShort };`)() as {
  lnParts: (m: { t: number; st: string }[], ends: string[], now: number) => Life;
  lnPack: (items: { id: string; start: number; end: number | null; row?: number }[], gap: number) => number;
  lnSpanSaid: (hours: number) => string;
  rslLife: (item: object, steps: object[] | null, fix: object | null, notes: object[] | null, way: Way | null, now: number) => Life;
  rslWayState: (way: Way | null, cur: string) => string;
  vlLife: (c: { moments: { at: string; st: string }[] }, now: number) => Life;
  ulCells: (counts: number[], lastDay: string, usual: number, label: string) => Seg[];
  ulState: (n: number, usual: number) => string;
  ulUsual: (l: { avg4?: number; recorded?: number[] }, mode: string) => number;
  ulShort: (n: number) => string;
};
const H = 3_600_000;
const T = Date.parse('2026-12-01T12:00:00Z');
const at = (h: number) => new Date(T + h * H).toISOString();
const NOW = T + 100 * H;
const states = (l: Life) => l.segs.map((g) => g.st);

describe('a bar from the moments its state changed', () => {
  it('joins moments in the same state and ends at an end', () => {
    const l = logic.lnParts([{ t: T, st: 'a' }, { t: T + H, st: 'a' }, { t: T + 2 * H, st: 'b' }, { t: T + 5 * H, st: 'done' }, { t: T + 9 * H, st: 'a' }], ['done'], NOW);
    expect(l.segs).toEqual([{ s: T, e: T + 2 * H, st: 'a' }, { s: T + 2 * H, e: T + 5 * H, st: 'b' }]);
    expect([l.start, l.end, l.endAs, l.now]).toEqual([T, T + 5 * H, 'done', 'done']);
  });

  it('goes on to now while no end came, and shows a thing answered as it was found as a mark', () => {
    expect(logic.lnParts([{ t: T, st: 'a' }], ['done'], NOW)).toMatchObject({ segs: [{ s: T, e: NOW, st: 'a' }], end: null, now: 'a' });
    expect(logic.lnParts([{ t: T, st: 'done' }], ['done'], NOW)).toMatchObject({ segs: [{ s: T, e: T }], end: T, endAs: 'done' });
    expect(logic.lnParts([], ['done'], NOW).segs).toEqual([]);
  });

  it('never makes a part that ends before it starts, and its parts follow each other with no gap', () => {
    fc.assert(fc.property(fc.array(fc.record({ t: fc.integer({ min: 0, max: 1000 }), st: fc.constantFrom('a', 'b', 'c', 'end') }), { maxLength: 20 }), (raw) => {
      const l = logic.lnParts(raw.map((m) => ({ t: T + m.t * H, st: m.st })), ['end'], T + 2000 * H);
      for (const g of l.segs) expect(g.e).toBeGreaterThanOrEqual(g.s);
      for (let i = 1; i < l.segs.length; i++) expect(l.segs[i]!.s).toBe(l.segs[i - 1]!.e);
    }));
  });

  it('puts a bar in a row only after the row\'s last bar ended, with the gap', () => {
    const items = [{ id: 'a', start: 0, end: 10 * H }, { id: 'b', start: 12 * H, end: null }, { id: 'c', start: 30 * H, end: 40 * H }];
    expect(logic.lnPack(items, 8 * H)).toBe(2);
    expect(items.map((x) => (x as { row?: number }).row)).toEqual([0, 1, 0]);
  });
});

describe('the Research page\'s timeline', () => {
  const item = (o: object) => ({ tag: 't1', title: 'A hole', decision: 'recommend', action: 'fix', issue: 'LAN-1', firstAt: at(0), at: at(0), ...o });
  const team: Way = { tab: 'team', pill: ['The fix team has it', ''] };

  it('goes from found to the fix team to a fix that merges, and ends Fixed', () => {
    const l = logic.rslLife(item({}), [{ at: at(0), k: 'filed' }, { at: at(1), k: 'handed' }, { at: at(5), k: 'fix', dec: 'merge', ver: 'fix', pr: 9 }], { decision: 'merge', at: at(5) }, null,
      { tab: 'fixed', pill: ['Fixed by Claude', 'done'] }, NOW);
    expect(states(l)).toEqual(['team', 'claude']);
    expect([l.end, l.endAs]).toEqual([T + 5 * H, 'fixed']);
  });

  it('waits on the developer for a choice until the answer, then Claude acts', () => {
    const l = logic.rslLife(item({ action: 'ask' }), [], null, [{ at: at(20), state: 'working' }], { tab: 'team', pill: ['Claude acts next', 'claude'] }, NOW);
    expect(states(l)).toEqual(['you', 'claude']);
    expect(l.end).toBeNull();
    expect(l.segs[1]!.e).toBe(NOW);
  });

  it('ends a rejected item where it was found, and keeps a watched item open', () => {
    expect(logic.rslLife(item({ decision: 'reject' }), null, null, null, { tab: 'reject', pill: ['Rejected', ''] }, NOW)).toMatchObject({ end: T, endAs: 'reject' });
    expect(logic.rslLife(item({ decision: 'watch' }), null, null, null, { tab: 'watch', pill: ['Claude watches it', ''] }, NOW)).toMatchObject({ end: null, now: 'watch' });
  });

  it('ends the open bar in the state the card\'s pill says now', () => {
    const l = logic.rslLife(item({}), [{ at: at(1), k: 'handed' }, { at: at(2), k: 'fix', dec: 'waits', ver: 'review', pr: 3 }], { decision: 'waits', pr: 3, at: at(2) }, null,
      { tab: 'you', pill: ['Fix waits on you', 'you'] }, NOW);
    expect(states(l)).toEqual(['team', 'claude', 'you']);
    expect(logic.rslWayState(team, 'proves')).toBe('proves');
    expect(logic.rslWayState({ tab: 'team', pill: ['Waits on the fix team', ''] }, 'claude')).toBe('team');
  });
});

describe('the Tutorial videos page\'s timeline', () => {
  type Sg = Parameters<typeof changeMoments>[0];
  const s = (o: object): Sg => ({ id: 's1', kind: 'screen', tutorial: 'record', title: 'A cut word', detail: 'd', madeAt: at(0), decision: null, decidedAt: null, issue: null, ...o }) as Sg;
  const film = (h: number) => ({ tutorial: 'record', language: 'en', madeAt: at(h) });

  it('waits on the admin until an answer, then Claude, the test film, the merge, and ends at the next film', () => {
    const m = changeMoments(s({ decision: 'accepted', decidedAt: at(2), fix: { state: 'merged', at: at(6) } }), [film(-5), film(30)], null, NOW);
    expect(m.map((x) => x.st)).toEqual(['you', 'claude', 'film', 'filmed']);
    const l = logic.vlLife({ moments: m }, NOW);
    expect(states(l)).toEqual(['you', 'claude', 'film']);
    expect([l.end, l.endAs]).toEqual([T + 30 * H, 'filmed']);
  });

  it('says Claude for a clear fix, a rejected suggestion ends, and an app issue goes to Linear', () => {
    expect(changeMoments(s({ clear: true, decision: 'accepted', decidedAt: at(0), fix: { state: 'open', at: at(1) } }), [], null, NOW).map((x) => x.st)).toEqual(['claude', 'claude', 'test']);
    expect(changeMoments(s({ decision: 'rejected', decidedAt: at(3) }), [], null, NOW).map((x) => x.st)).toEqual(['you', 'rejected']);
    expect(changeMoments(s({ kind: 'code', decision: 'accepted', decidedAt: at(3) }), [], null, NOW).map((x) => x.st)).toEqual(['you', 'linear']);
  });

  it('a failed change waits on the admin, unless Claude tries again, or a pull request of its own fixed it', () => {
    const failed = (o: object) => s({ decision: 'accepted', decidedAt: at(1), fix: { state: 'failed', at: at(2), tries: 1, note: 'why=checksFailed\nThe checks failed.\n', ...o } });
    expect(changeMoments(failed({}), [], null, T + 10 * H).at(-1)!.st).toBe('claude');
    expect(changeMoments(failed({ tries: 3 }), [], null, T + 10 * H).at(-1)!.st).toBe('you');
    expect(changeMoments({ ...failed({ tries: 3 }), fixedBy: { mergedAt: at(8), filmedAt: at(20) } }, [], null, NOW).map((x) => x.st)).toEqual(['you', 'claude', 'you', 'film', 'filmed']);
  });

  it('lists only changes that name a video, the newest first, in the film\'s language', () => {
    const line = changeLine([s({ id: 'a' }), s({ id: 'b', madeAt: at(5), language: 'fr' }), s({ id: 'c', tutorial: null })], [], null, (t) => 'Video ' + t, NOW);
    expect(line.map((c) => [c.id, c.language, c.video])).toEqual([['b', 'fr', 'Video record'], ['a', 'en', 'Video record']]);
  });
});

describe('the Uploads page\'s timeline', () => {
  it('colours a day against the usual day', () => {
    expect([0, 10, 50, 99, 100, 400].map((n) => logic.ulState(n, 100))).toEqual(['none', 'low', 'mid', 'mid', 'high', 'high']);
    expect(logic.ulState(3, 0)).toBe('high');
  });

  it('makes one box for each day, ending on the last day, in UTC', () => {
    const c = logic.ulCells([0, 5, 1200], '2026-12-15', 7, 'arrived');
    expect(c.map((x) => new Date(x.s).toISOString().slice(0, 10))).toEqual(['2026-12-13', '2026-12-14', '2026-12-15']);
    expect(c.map((x) => [x.st, x.text])).toEqual([['none', '0'], ['mid', '5'], ['high', '1.2k']]);
    expect(c[1]!.e - c[1]!.s).toBe(24 * H);
    expect(c[2]!.tip).toBe('Dec 15: 1200 arrived; a usual day is 7');
  });

  it('takes the usual day from the usual week, or from the made days before the newest 7', () => {
    expect(logic.ulUsual({ avg4: 70 }, 'arrived')).toBe(10);
    expect(logic.ulUsual({ recorded: [4, 4, 0, 0, 0, 0, 0, 0, 0] }, 'recorded')).toBe(4);
    expect(logic.ulShort(25300)).toBe('25k');
  });
});

describe('the page with the timelines', () => {
  it('holds each page\'s timeline and its switch', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    for (const f of ["key: 'research'", "key: 'videos'", "key: 'uploads'", 'function lnDraw(', 'function researchLine(', 'function videoLine(', 'data-lnview', 'ln-dlg']) expect(html).toContain(f);
  });
});
