import { describe, expect, it } from 'vitest';
import { daysLeft, timingsAlerts, type Timings } from '../src/sources/timings';

/** The Verse timings page (sources/timings.ts): how far the batch run is, about when it ends, and when to say it stopped. */

const NOW = Date.parse('2026-12-17T06:00:00Z');
function data(over: Partial<Timings> = {}): Timings {
  return {
    jobs: { total: 720, waiting: 700, running: 16, finished: 4, failed: 0 },
    bibles: 460, languages: 420, languagesDone: 1,
    chapters: { passed: 400, failed: 4 }, remaining: 177_000, perHour: 460, lastHour: 455,
    lastSavedAt: '2026-12-17T05:59:00Z', days: [], reviews: { good: 0, close: 0, off: 0 }, failedJobs: [],
    ...over
  };
}

describe('the verse timings batch run on the ops dashboard', () => {
  it('says about how many days are left at the pace of the last hours', () => {
    expect(daysLeft(data())).toBeCloseTo(16.03, 1);
    expect(daysLeft(data({ remaining: 0 }))).toBe(0);
    expect(daysLeft(data({ perHour: 0 }))).toBeNull();
  });

  it('says nothing while chapters arrive', () => {
    expect(timingsAlerts(data(), NOW)).toEqual([]);
    expect(timingsAlerts(data({ jobs: { total: 4, waiting: 0, running: 0, finished: 4, failed: 0 }, lastSavedAt: '2026-12-01T00:00:00Z' }), NOW)).toEqual([]);
  });

  it('says the aligners stopped when jobs wait and nothing was timed for 3 hours', () => {
    const a = timingsAlerts(data({ lastSavedAt: '2026-12-17T02:30:00Z' }), NOW);
    expect(a.map((x) => [x.level, x.key])).toEqual([['problem', 'timings-stalled']]);
    expect(a[0]!.text).toContain('716 verse timing jobs wait');
    expect(timingsAlerts(data({ lastSavedAt: null }), NOW).map((x) => x.key)).toEqual(['timings-stalled']);
  });

  const failedAt = (n: number, at: string): Timings['failedJobs'] => Array.from({ length: n }, () => (
    { bibleId: 'GNDWYI', bibleName: null, language: 'gnd', fileset: 'GNDWYIN2DA', books: 27, error: '1 chapters failed: JHN 21', at }));

  it('says nothing about a few jobs that failed, or many over the days: those recordings go without (LAN-517)', () => {
    const jobs = { total: 720, waiting: 530, running: 16, finished: 144, failed: 30 };
    expect(timingsAlerts(data({ jobs, failedJobs: failedAt(9, '2026-12-17T05:00:00Z') }), NOW)).toEqual([]);
    expect(timingsAlerts(data({ jobs, failedJobs: [...failedAt(9, '2026-12-17T05:00:00Z'), ...failedAt(21, '2026-12-16T05:00:00Z')] }), NOW)).toEqual([]);
  });

  it('says so when 10 or more jobs failed in a day, as when Bible Brain refused one machine', () => {
    const ten = timingsAlerts(data({ failedJobs: failedAt(10, '2026-12-17T05:00:00Z') }), NOW);
    expect(ten.map((x) => [x.level, x.key])).toEqual([['watch', 'timings-jobs-failed']]);
    expect(ten[0]!.text).toContain('10 verse timing jobs ended with an error in the last 24 hours');
    expect(timingsAlerts(data({ failedJobs: failedAt(30, '2026-12-17T05:00:00Z') }), NOW)[0]!.text).toContain('30 or more');
  });
});
