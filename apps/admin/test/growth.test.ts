import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GROWTH_LOGIC } from '../src/pageGrowth';
import type { Growth, GrowthStart, GrowthWeek } from '../src/sources/growth';

type Cell = { n: number; of: number; pct: number | null; sofar: boolean };
type Use = { week: string; active: number; fresh: number; kept: number; back: number; stopped: number };
const names = 'grAdd, grPct, grWeeks, grStarts, grUse, grKeep, grShade, grSteps, grFacts';
const logic = new Function(`${GROWTH_LOGIC}; return { ${names} };`)() as {
  grAdd: (iso: string, days: number) => string;
  grPct: (n: number, of: number) => number | null;
  grWeeks: (d: Growth) => string[];
  grStarts: (d: Growth) => { week: string; fresh: number; v2: number }[];
  grUse: (d: Growth, who: string) => Use[];
  grKeep: (d: Growth, who: string) => { rows: { week: string; people: number; cells: Cell[] }[]; all: Cell[]; people: number };
  grShade: (pct: number | null) => number;
  grSteps: (d: Growth) => { before: string; steps: { k: string; fresh: Cell; v2: Cell }[] };
  grFacts: (d: Growth) => { v: number | string; label: string }[];
};

const start = (week: string, v2: boolean, people: number, again = 0): GrowthStart => ({ week, v2, people, joined: people, opened: people, worked: 0, again });
const use = (week: string, from: string, v2: boolean, active: number, kept = 0, stopped = 0): GrowthWeek => ({ week, start: from, v2, active, kept, stopped });
const growth = (starts: GrowthStart[], weeks: GrowthWeek[]): Growth => ({
  countedAt: '2026-12-26T20:21:00Z', thisWeek: '2026-12-21', people: starts.reduce((s, r) => s + r.people, 0), accounts: 20, ours: 3,
  v2Here: starts.filter((r) => r.v2).reduce((s, r) => s + r.people, 0), v2Waiting: 10, starts, weeks
});
// Ten new people and four from v2 start on 30 November; two new people last week.
const d = growth(
  [start('2026-11-30', false, 10, 6), start('2026-11-30', true, 4, 3), start('2026-12-14', false, 2, 1)],
  [use('2026-11-30', '2026-11-30', false, 10), use('2026-11-30', '2026-11-30', true, 4),
    use('2026-12-07', '2026-11-30', false, 5, 5, 5), use('2026-12-07', '2026-11-30', true, 1, 1, 3),
    use('2026-12-14', '2026-11-30', false, 3, 2, 3), use('2026-12-14', '2026-11-30', true, 2, 1, 0), use('2026-12-14', '2026-12-14', false, 2),
    use('2026-12-21', '2026-11-30', false, 1, 1, 2), use('2026-12-21', '2026-12-14', false, 1, 1, 1)]
);

describe('new people and who stays (docs/admin.md)', () => {
  it('has every week from the first to this one, with those from old LangQuest apart', () => {
    expect(logic.grStarts(d)).toEqual([
      { week: '2026-11-30', fresh: 10, v2: 4 }, { week: '2026-12-07', fresh: 0, v2: 0 }, { week: '2026-12-14', fresh: 2, v2: 0 }, { week: '2026-12-21', fresh: 0, v2: 0 }
    ]);
    expect(logic.grWeeks(growth([], []))).toEqual([]);
  });

  it('keeps apart who started, who stayed, who came back and who stopped, and nobody stops in a week that is not over', () => {
    const [w1, w2, w3, w4] = logic.grUse(d, 'all');
    expect(w1).toMatchObject({ active: 14, fresh: 14, kept: 0, back: 0 });
    expect(w2).toMatchObject({ active: 6, fresh: 0, kept: 6, back: 0, stopped: 8 });
    expect(w3).toMatchObject({ active: 7, fresh: 2, kept: 3, back: 2, stopped: 3 });
    expect(w4).toMatchObject({ active: 2, kept: 2, stopped: 0 });
    expect(logic.grUse(d, 'v2')[2]).toMatchObject({ active: 2, kept: 1, back: 1 });
  });

  it('counts retention of all weeks together from weeks that are over only', () => {
    const k = logic.grKeep(d, 'new');
    expect(k.rows.map((r) => [r.week, r.people, r.cells.map((c) => c.n)])).toEqual([['2026-11-30', 10, [5, 3, 1]], ['2026-12-14', 2, [1]]]);
    expect(k.rows[0]!.cells.map((c) => c.sofar)).toEqual([false, false, true]);
    // One week later: the ten people's only. The two of last week are not through theirs.
    expect(k.all).toEqual([{ n: 5, of: 10, pct: 50, sofar: false }, { n: 3, of: 10, pct: 30, sofar: false }]);
  });

  it('shows the first steps of people who have had a whole week after the one they started in', () => {
    const s = logic.grSteps(d);
    expect(s.before).toBe('2026-12-14');
    expect(s.steps.find((x) => x.k === 'again')).toMatchObject({ fresh: { n: 6, of: 10, pct: 60 }, v2: { n: 3, of: 4, pct: 75 } });
  });

  it('leads with the totals, last week and the week after people start', () => {
    expect(logic.grFacts(d).map((f) => f.v)).toEqual([16, 12, 4, 2, 7, '43%']);
    expect(logic.grFacts(growth([], [])).map((f) => f.v)).toEqual([0, 0, 0, 0, 0, '–']);
  });

  it('never shows a share over 100 or of nobody, and shades a bigger share no lighter', () => {
    fc.assert(fc.property(fc.nat(500), fc.nat(500), fc.nat(100), fc.nat(100), (n, of, a, b) => {
      const p = logic.grPct(n, of);
      expect(of === 0 ? p === null : p! >= 0 && p! <= 100).toBe(true);
      expect(logic.grShade(Math.max(a, b))).toBeGreaterThanOrEqual(logic.grShade(Math.min(a, b)));
    }));
  });

  it('adds up whatever the count holds: active is started, stayed and came back', () => {
    const row = fc.record({ week: fc.nat(8), back: fc.nat(8), v2: fc.boolean(), active: fc.nat(30), kept: fc.nat(30), stopped: fc.nat(30) });
    fc.assert(fc.property(fc.array(row, { maxLength: 30 }), (rows) => {
      const at = (n: number) => logic.grAdd('2026-12-21', -7 * n);
      const weeks = rows.map((r) => ({ week: at(r.week), start: at(r.week + r.back), v2: r.v2, active: r.active, kept: r.back ? Math.min(r.kept, r.active) : 0, stopped: r.stopped }));
      const g = growth([start(at(16), false, 1)], weeks);
      for (const u of logic.grUse(g, 'all')) expect(u.fresh + u.kept + u.back).toBe(u.active);
      const [all, fresh, v2] = ['all', 'new', 'v2'].map((who) => logic.grUse(g, who).reduce((s, u) => s + u.active, 0));
      expect(fresh! + v2!).toBe(all);
    }));
  });

});
