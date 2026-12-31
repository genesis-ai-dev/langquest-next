import { describe, expect, it } from 'vitest';
import { PL_LOGIC } from '../src/pagePlanLine';
import { planLineDays } from '../src/sources/claudePlanLine';

/**
 * The Frontier Claude plan over time (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md):
 * the 5-hour windows and the weeks from the hourly readings, the times the plan was full (runs with no reading), the
 * hours each window takes to fill, the drawing and its words.
 */

interface Stop { kind: 'five' | 'week'; first: number; last: number; lastOk: number | null; full: number; until: number }
interface Win { start: number; reset: number; pts: [number, number][]; stop: Stop | null }
interface Model { wins: Win[]; weeks: Win[]; stops: Stop[]; now: number; latest: Record<string, unknown> | null; fullNow: Stop | null }
type Fmt = { tick: (ms: number) => string; day: (ms: number) => string; date: (ms: number) => string; when: (ms: number) => string };
const esc = `const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');`;
const logic = new Function(`${esc} ${PL_LOGIC}; return { plModel, plFillHours, plSvg, plSaid, plNow };`)() as {
  plModel: (readings: unknown, now: number) => Model;
  plFillHours: (w: Win) => number | null;
  plSvg: (m: Model, from: number, to: number, fmt: Fmt) => string;
  plSaid: (m: Model, from: number, to: number, fmt: Fmt) => string;
  plNow: (s: unknown) => { text: string; cls: string };
};
const FMT: Fmt = { tick: (ms) => new Date(ms).toISOString().slice(11, 13), day: (ms) => new Date(ms).toISOString().slice(5, 10),
  date: (ms) => new Date(ms).toISOString().slice(8, 10), when: (ms) => new Date(ms).toISOString().slice(5, 16).replace('T', ' ') };
const T = (s: string) => Date.parse(s);
const read = (at: string, five: number, fiveResets: string, week: number, weekResets = '2026-12-21T18:00:00Z', status = 'allowed') =>
  ({ run: T(at), at, five, fiveResets, week, weekResets, status, none: false });
const none = (at: string) => ({ run: T(at), at, five: null, fiveResets: null, week: null, weekResets: null, status: null, none: true });

/** 18 December as it went: a 5-hour window full at 90% after 3 hours, then the next window from 0. */
const FIVE_FULL = [
  read('2026-12-18T12:19:00Z', 0, '2026-12-18T17:10:00Z', 0.67),
  read('2026-12-18T14:14:00Z', 0.59, '2026-12-18T17:10:00Z', 0.70),
  read('2026-12-18T15:13:00Z', 0.90, '2026-12-18T17:10:00Z', 0.72, undefined, 'allowed_warning'),
  none('2026-12-18T16:15:00Z'),
  read('2026-12-18T17:13:00Z', 0.07, '2026-12-18T22:10:00Z', 0.73)
];
/** 20 and 21 December: the week at 99%, then no reading until the week starts again. */
const WEEK_FULL = [
  read('2026-12-20T13:15:00Z', 0.08, '2026-12-20T14:10:00Z', 0.98),
  read('2026-12-20T14:18:00Z', 0, '2026-12-20T19:10:00Z', 0.99),
  none('2026-12-20T15:13:00Z'), none('2026-12-20T16:21:00Z'), none('2026-12-20T17:17:00Z'), none('2026-12-21T16:15:00Z')
];

describe('the windows and the times the plan was full', () => {
  it('puts each reading in its 5-hour window and its week', () => {
    const m = logic.plModel(FIVE_FULL, T('2026-12-18T18:00:00Z'));
    expect(m.wins.map((w) => [new Date(w.start).toISOString(), w.pts.length])).toEqual([['2026-12-18T12:10:00.000Z', 3], ['2026-12-18T17:10:00.000Z', 1]]);
    expect(m.weeks).toHaveLength(1);
    expect(new Date(m.weeks[0]!.start).toISOString()).toBe('2026-12-14T18:00:00.000Z');
  });

  it('calls a run with no reading the 5-hour window when the week had room, full at the pace before it', () => {
    const m = logic.plModel(FIVE_FULL, T('2026-12-18T18:00:00Z'));
    expect(m.stops).toHaveLength(1);
    const s = m.stops[0]!;
    expect(s.kind).toBe('five');
    // 90% after 3 h 3 min: full at about 3 h 23 min, between the last reading and the run that could not read.
    expect(s.full).toBeGreaterThan(T('2026-12-18T15:13:00Z'));
    expect(s.full).toBeLessThan(T('2026-12-18T16:15:00Z'));
    expect(new Date(s.until).toISOString()).toBe('2026-12-18T17:10:00.000Z');
    expect(m.wins[0]!.stop).toBe(s);
    expect(logic.plFillHours(m.wins[0]!)).toBeCloseTo((s.full - T('2026-12-18T12:10:00Z')) / 3_600_000, 5);
    expect(m.fullNow).toBeNull();
  });

  it('calls runs with no reading after a 97% week the week, joins them, and says it is full now', () => {
    const now = T('2026-12-21T16:45:00Z');
    const m = logic.plModel(WEEK_FULL, now);
    expect(m.stops.map((s) => s.kind)).toEqual(['week', 'week']);
    // A gap of more than 2.5 hours between runs with no reading starts another stop; both end when the week starts again.
    expect(m.stops.every((s) => new Date(s.until).toISOString() === '2026-12-21T18:00:00.000Z')).toBe(true);
    expect(m.fullNow).toBe(m.stops[1]);
    expect(m.weeks[0]!.stop).not.toBeNull();
  });

  it('gives a window its hours to fill at its own pace, and none when it used under 5%', () => {
    const m = logic.plModel([read('2026-12-10T19:16:00Z', 0.31, '2026-12-10T19:20:00Z', 0.18), read('2026-12-10T21:17:00Z', 0.04, '2026-12-11T00:20:00Z', 0.18)], T('2026-12-11T01:00:00Z'));
    expect(logic.plFillHours(m.wins[0]!)).toBeCloseTo((4 + 56 / 60) / 0.31, 3);
    expect(logic.plFillHours(m.wins[1]!)).toBeNull();
  });

  it('takes nothing, or readings with missing numbers, without breaking', () => {
    expect(logic.plModel(null, 0)).toMatchObject({ wins: [], weeks: [], stops: [], latest: null, fullNow: null });
    expect(logic.plModel([none('2026-12-20T15:13:00Z')], T('2026-12-20T16:00:00Z')).stops).toHaveLength(1);
    expect(logic.plModel([{ at: 'not a time' }, { at: '2026-12-20T15:13:00Z', five: 'x' }], 0).wins).toEqual([]);
  });
});

describe('the drawing and its words', () => {
  it('draws the line, the clipped part in red, and the bars', () => {
    const now = T('2026-12-18T18:00:00Z');
    const m = logic.plModel(FIVE_FULL, now);
    const svg = logic.plSvg(m, now - 24 * 3_600_000, now + 3_600_000, FMT);
    expect(svg.startsWith('<svg class="pl-svg"')).toBe(true);
    expect(svg).toContain('class="pl-line"');
    expect(svg).toContain('class="pl-clip"');
    expect(svg).toContain('class="pl-stop"');
    expect(svg).toContain('class="pl-bar pl-full"');
    expect(svg).not.toMatch(/style=/);
    expect(svg).not.toContain('NaN');
  });

  it('says the plan is full now, and how long the week was full in the time', () => {
    const now = T('2026-12-21T16:45:00Z');
    const m = logic.plModel(WEEK_FULL, now);
    const said = logic.plSaid(m, now - 7 * 24 * 3_600_000, now, FMT);
    expect(said).toContain('The plan is full now.');
    expect(said).toContain('The week starts again 12-21 18:00.');
    expect(said).toMatch(/the week was full for \d+ hours/);
    expect(logic.plSvg(m, now - 7 * 24 * 3_600_000, now + 7 * 3_600_000, FMT)).toContain('Agents stopped');
  });

  it('says the numbers now when the plan has room', () => {
    const now = T('2026-12-18T18:00:00Z');
    const said = logic.plSaid(logic.plModel(FIVE_FULL, now), now - 24 * 3_600_000, now, FMT);
    expect(said).toContain('the week is 73% used');
    expect(said).toContain('the 5-hour window was full once');
  });

  it('gives the button the week\'s share, and marks a high or a full plan', () => {
    const ok = (week: number | null, five = 0.1) => ({ state: 'ok', data: { week: week === null ? null : { used: week, resetsAt: 'x' }, fiveHour: { used: five, resetsAt: 'x' } } });
    expect(logic.plNow(ok(0.62))).toEqual({ text: 'week 62%', cls: '' });
    expect(logic.plNow(ok(0.93))).toEqual({ text: 'week 93%', cls: 'pl-high' });
    expect(logic.plNow(ok(0.2, 0.95))).toEqual({ text: 'week 20%', cls: 'pl-high' });
    expect(logic.plNow({ state: 'ok', data: { week: null, fiveHour: null, said: 'Claude Code stopped' } })).toEqual({ text: 'full', cls: 'pl-full' });
    expect(logic.plNow({ state: 'error' })).toEqual({ text: '', cls: '' });
  });
});

describe('how far back the page may ask', () => {
  it('is a whole number of days from 1 to 35, or a week', () => {
    expect(planLineDays(null)).toBe(7);
    expect(planLineDays('28')).toBe(28);
    expect(planLineDays('900')).toBe(35);
    expect(planLineDays('0')).toBe(1);
    expect(planLineDays('2.5')).toBe(7);
    expect(planLineDays('x')).toBe(7);
  });
});
