import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { UPLOADS_LOGIC } from '../src/pageUploads';
import { UPLOADS_BEHIND, UPLOADS_USUAL_WEEK, uploadAlerts, uploadDrops, type UploadLanguage, type Uploads } from '../src/sources/ops';

const logic = new Function(`const bytes = (n) => n + ' B'; ${UPLOADS_LOGIC}; return { uploadChange, uploadSeries, uploadLagWords, uploadFacts, uploadDropped, uploadFrom };`)() as {
  uploadChange: (w0: number, avg: number) => number | null;
  uploadSeries: (days: unknown[], mode: string, size: string) => { day: string; n: number; app: number; days?: number }[];
  uploadLagWords: (lag: Record<string, number>) => string | null;
  uploadFacts: (d: unknown) => { n: number; label: string; warn?: boolean }[];
  uploadDropped: (l: unknown) => boolean;
  uploadFrom: (l: unknown) => string;
};

const lang = (w0: number, avg4: number, i = 0): UploadLanguage => ({
  orgId: 'o', org: 'Org', languageId: 'l' + i, name: 'Lang ' + i, app: false, v2: true, w0, avg4,
  lastArrivedAt: null, lastMadeAt: null, people: 1, weeks: [], recorded: [], hours: []
});
const uploads = (langs: UploadLanguage[], behind = 0): Uploads => ({
  countedAt: null, behind, days: [], lag: {}, langs,
  week: { arrived: 0, prior4: 0, app: 0, files: 0, bytes: 0, people: 0, peopleApp: 0, languages: 0, orgs: 0, languagesAll: 0, orgsAll: 0 }
});

describe('Uploads (docs/admin.md, Uploads)', () => {
  it('raises a line for a language under half its usual week, and a quiet one for none', () => {
    const a = uploadAlerts(uploads([lang(75, 534, 1), lang(0, 211, 2), lang(300, 306, 3), lang(0, 99, 4)]));
    expect(a.map((x) => [x.key, x.subject])).toEqual([['uploads-language-dropped', 'o/l1'], ['uploads-language-quiet', 'o/l2']]);
    expect(a.every((x) => x.level === 'watch' && /Ask the organization/.test(x.text))).toBe(true);
  });

  it('says nothing while the count has not reached the whole log', () => {
    expect(uploadAlerts(uploads([lang(0, 500)], UPLOADS_BEHIND + 1))).toEqual([]);
    expect(uploadAlerts(uploads([lang(0, 500)], UPLOADS_BEHIND))).toHaveLength(1);
  });

  it('marks the same languages on the page as the lines', () => {
    fc.assert(fc.property(fc.nat(5000), fc.nat(5000), (w0, avg4) => {
      expect(logic.uploadDropped(lang(w0, avg4))).toBe(uploadDrops({ langs: [lang(w0, avg4)] }).length === 1);
    }));
    expect(logic.uploadDropped(lang(0, UPLOADS_USUAL_WEEK - 1))).toBe(false);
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
