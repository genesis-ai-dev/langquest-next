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

  it('counts the jobs that failed', () => {
    const a = timingsAlerts(data({ jobs: { total: 720, waiting: 700, running: 16, finished: 1, failed: 3 } }), NOW);
    expect(a.map((x) => [x.key, x.count])).toEqual([['timings-jobs-failed', 3]]);
  });
});
