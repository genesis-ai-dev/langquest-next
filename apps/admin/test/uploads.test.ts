import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { UPLOADS_LOGIC } from '../src/pageUploads';
import { UPLOADS_USUAL_WEEK, type UploadLanguage } from '../src/sources/ops';

const logic = new Function(`const bytes = (n) => n + ' B'; ${UPLOADS_LOGIC}; return { uploadChange, uploadSeries, uploadLagWords, uploadFacts, uploadDropped, uploadFrom, uploadSplits, uploadWeekSums, uploadLangWeeks, uploadTrendOrder, uploadTrendWords };`)() as {
  uploadChange: (w0: number, avg: number) => number | null;
  uploadSeries: (days: unknown[], mode: string, size: string, src?: string) => { day: string; n: number; app: number; days?: number }[];
  uploadLagWords: (lag: Record<string, number>) => string | null;
  uploadFacts: (d: unknown) => { n: number; label: string; warn?: boolean }[];
  uploadDropped: (l: unknown) => boolean;
  uploadFrom: (l: unknown) => string;
  uploadSplits: (days: unknown[], mode: string) => boolean;
  uploadWeekSums: (v: number[], n: number) => number[];
  uploadLangWeeks: (l: unknown) => { all: number[]; app: number[]; v2: number[] };
  uploadTrendOrder: (langs: unknown[], sort: string) => { l: UploadLanguage; t: { pct: number | null; small: boolean } }[];
  uploadTrendWords: (t: { pct: number | null; w0: number }) => { text: string; tone: string };
};

const lang = (w0: number, avg4: number, i = 0): UploadLanguage => ({
  orgId: 'o', org: 'Org', languageId: 'l' + i, name: 'Lang ' + i, app: false, v2: true, w0, avg4,
  lastArrivedAt: null, lastMadeAt: null, people: 1, weeks: [], recorded: [], hours: []
});
describe('Uploads (docs/admin.md, Uploads)', () => {
  it('marks a language under half its usual week, only for a usual week of 100 or more', () => {
    expect(logic.uploadDropped(lang(75, 534))).toBe(true);
    expect(logic.uploadDropped(lang(300, 306))).toBe(false);
    expect(logic.uploadDropped(lang(0, UPLOADS_USUAL_WEEK - 1))).toBe(false);
  });

  it('shows the app and v2 apart, and every recording is in one of the two', () => {
    fc.assert(fc.property(fc.array(fc.record({ arrived: fc.nat(9999), app: fc.nat(50), recorded: fc.nat(9999), recordedApp: fc.nat(50) }), { maxLength: 60 }), fc.constantFrom('day', 'week'), (raw, size) => {
      const days = raw.map((d, i) => ({ day: 'd' + i, ...d, app: Math.min(d.app, d.arrived), recordedApp: Math.min(d.recordedApp, d.recorded) }));
      for (const mode of ['arrived', 'recorded']) {
        const sum = (src?: string) => logic.uploadSeries(days, mode, size, src).reduce((s, r) => s + r.n, 0);
        expect(sum('app') + sum('v2')).toBe(sum());
        expect(logic.uploadSeries(days, mode, size, 'app').every((r) => r.app === 0)).toBe(true);
      }
    }));
    expect(logic.uploadSplits([{ day: 'd' }], 'recorded')).toBe(false);
    expect(logic.uploadSplits([{ day: 'd', recordedApp: 0 }], 'recorded')).toBe(true);
    expect(logic.uploadSplits([{ day: 'd' }], 'arrived')).toBe(true);
  });

  it("splits a language's 8 weeks by where they came from, the last week ending today", () => {
    const days = Array.from({ length: 56 }, (_, i) => i + 1);
    const appDays = days.map((n) => (n % 3 === 0 ? 1 : 0));
    const w = logic.uploadLangWeeks({ ...lang(0, 0), app: true, v2: true, arrivedDays: days, appDays });
    expect(w.all).toHaveLength(8);
    expect(w.all[7]).toBe(50 + 51 + 52 + 53 + 54 + 55 + 56);
    w.all.forEach((x, i) => expect(w.app[i]! + w.v2[i]!).toBe(x));
    expect(logic.uploadWeekSums([1, 2, 3], 8)).toEqual([6]);
    // Before the migration: a language only the app sent to is all app.
    expect(logic.uploadLangWeeks({ ...lang(0, 0), app: true, v2: false, weeks: [1, 2] }).app).toEqual([1, 2]);
  });

  it('sorts by the steepest fall or rise against the usual week, small languages last', () => {
    const ls = [lang(94, 5071, 1), lang(0, 8238, 2), lang(807, 783, 3), lang(0, 1, 4), lang(2402, 0, 5), lang(5074, 1422, 6)];
    const order = (sort: string) => logic.uploadTrendOrder(ls, sort).map((r) => r.l.languageId);
    expect(order('down')).toEqual(['l2', 'l1', 'l3', 'l6', 'l5', 'l4']);
    expect(order('up')).toEqual(['l5', 'l6', 'l3', 'l1', 'l2', 'l4']);
    expect(logic.uploadTrendWords({ pct: -98, w0: 94 })).toEqual({ text: 'Down 98%', tone: 'bad' });
    expect(logic.uploadTrendWords({ pct: 12, w0: 9 })).toEqual({ text: 'Up 12%', tone: '' });
    expect(logic.uploadTrendWords({ pct: null, w0: 5 })).toEqual({ text: 'New this week', tone: 'good' });
  });

  it('adds days into weeks that end on the newest day, and keeps every recording', () => {
    fc.assert(fc.property(fc.array(fc.record({ arrived: fc.nat(9999), app: fc.nat(50), recorded: fc.nat(9999) }), { maxLength: 60 }), (raw) => {
      const days = raw.map((d, i) => ({ day: 'd' + i, ...d }));
      for (const mode of ['arrived', 'recorded']) {
        const w = logic.uploadSeries(days, mode, 'week');
        const total = days.reduce((s, d) => s + (mode === 'recorded' ? d.recorded : d.arrived), 0);
        expect(w.reduce((s, r) => s + r.n, 0)).toBe(total);
        if (days.length) expect(w[w.length - 1]!.days).toBe(Math.min(7, days.length));
      }
    }));
  });

  it('says the change against a usual week and how late work arrives', () => {
    expect(logic.uploadChange(150, 100)).toBe(50);
    expect(logic.uploadChange(5, 0)).toBeNull();
    expect(logic.uploadLagWords({})).toBeNull();
    expect(logic.uploadLagWords({ 0: 50, 1: 10, 3: 20, 7: 10, 14: 10 })).toBe('Of the recordings that arrived in the last 4 weeks, 50% arrived on the day they were recorded, 40% 3 or more days later, and 20% 7 or more days later.');
    const f = logic.uploadFacts({ week: { arrived: 40, prior4: 400, files: 1, bytes: 2, people: 3, peopleApp: 1, languages: 2, orgs: 1, languagesAll: 9, orgsAll: 4, app: 0 } });
    expect(f[0]).toEqual({ n: 40, label: 'recordings arrived, 60% fewer than a usual week (100)', warn: true });
    expect(logic.uploadFrom({ app: true, v2: false })).toBe('LangQuest Next');
  });
});
