import type { LanguageReport } from '../src/reports';
import {
  activityWindow, alertsFor, attentionCount, combinedActivity, coverageAverage, coverageOn, csvCell, dayPercents, defaultLedgerMonth,
  fieldReport, isSettled, ledgerFor, logByDay, orgTotals, paceGroups, portfolioCounts,
  sortLanguages, toCsv, watchList, weeklyCardsFrom, workingScope,
  type LanguageRow
} from '../src/portfolio';

/**
 * Organization figures are summed on the device from the rows the
 * app's Worker returned for this person (decision 44), so these sums
 * are the whole of what a coordinator reads as "the organization".
 */

const DAY = 86_400_000;
const NOW = Date.parse('2026-09-30T12:00:00Z');
const cov = (g = 0, nt = 0, ot = 0) => ({ gospels: g, nt, ot, bible: 0 });
const days = (from: string, n: number, cards: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(`${from}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10), cards: cards(i), chapters: cards(i) ? 1 : 0 }));

function report(over: Partial<LanguageReport> & { name: string }): LanguageReport {
  return {
    languageId: over.name.toLowerCase(), code: over.name.slice(0, 3).toLowerCase(), country: null, flowName: 'Quick Check', templateItemId: null, target: null,
    progress: { total: 10, recorded: 4, done: 2, steps: [], waiting: 0, feedback: 0 },
    work: { not_started: 5, drafting: 1, in_review: 2, feedback: 0, done: 2 },
    stages: [], bottleneck: null,
    attention: { feedback: 0, openRequests: 0, atCheckpoint: 0 },
    books: [], activity: [], lastActivity: null,
    coverage: { recorded: cov(), done: cov(), weekly: [] },
    milestones: [],
    progressDaily: [],
    uploads: { cards: 0, chapters: 0, firstAt: null, lastAt: null, daily: [], log: [] },
    ledger: [],
    alerts: { stuckCards: 0, stuckPassages: 0, stuckSince: null, invalidCards: 0 },
    ...over
  };
}

const row = (r: LanguageReport, updatedAt = '2026-09-30T11:00:00Z'): LanguageRow => ({ orgId: 'o', languageId: r.languageId, updatedAt, report: r });
const uploadedDaysAgo = (d: number) => ({ cards: 1, chapters: 1, firstAt: null, lastAt: new Date(NOW - d * DAY).toISOString(), daily: [], log: [] });

describe('orgTotals', () => {
  it('sums every visible language and keeps the stalest update', () => {
    const t = orgTotals([
      row(report({ name: 'Dinka', attention: { feedback: 1, openRequests: 3, atCheckpoint: 0 }, lastActivity: '2026-09-20T00:00:00Z' }), '2026-09-29T12:00:00Z'),
      row(report({ name: 'Nuer', progress: { total: 5, recorded: 5, done: 5, steps: [], waiting: 0, feedback: 0 }, work: { not_started: 0, drafting: 0, in_review: 0, feedback: 0, done: 5 }, lastActivity: '2026-09-25T00:00:00Z' }), '2026-09-29T08:00:00Z')
    ]);
    expect(t).toMatchObject({ languages: 2, total: 15, recorded: 9, done: 7, feedback: 1, openRequests: 3 });
    expect(t.work).toEqual({ not_started: 5, drafting: 1, in_review: 2, feedback: 0, done: 7 });
    expect(t.lastActivity).toBe('2026-09-25T00:00:00Z');
    expect(t.oldestUpdate).toBe('2026-09-29T08:00:00Z');
  });
});

describe('coverage across languages', () => {
  it('averages shares (every language has the same canon, so this is also the share of all verses)', () => {
    expect(coverageAverage([row(report({ name: 'A', coverage: { recorded: cov(100, 50, 0), done: cov(), weekly: [] } })), row(report({ name: 'B', coverage: { recorded: cov(20, 10, 3), done: cov(), weekly: [] } }))], 'recorded'))
      .toEqual({ gospels: 60, nt: 30, ot: 1.5, bible: 0 });
  });
  it('a language works toward its target, else the first part of the canon it has not finished', () => {
    expect(workingScope(report({ name: 'A' }))).toBeNull();
    expect(workingScope(report({ name: 'A', uploads: uploadedDaysAgo(1), coverage: { recorded: cov(100, 60, 0), done: cov(), weekly: [] } }))).toBe('nt');
    expect(workingScope(report({ name: 'A', target: { scope: 'ot', startDate: '2026-01-01', targetDate: '2027-01-01' } }))).toBe('ot');
  });
  it('reads coverage on a day from the week that ended before it', () => {
    const r = report({ name: 'A', coverage: { recorded: cov(), done: cov(), weekly: [{ weekEnd: '2026-09-20', recorded: cov(10) }, { weekEnd: '2026-09-27', recorded: cov(20) }] } });
    expect(coverageOn(r, 'gospels', '2026-09-24')).toBe(10);
    expect(coverageOn(r, 'gospels', '2026-09-28')).toBe(20);
    expect(coverageOn(r, 'gospels', '2026-09-01')).toBe(0);
  });
});

describe('recency', () => {
  const rows = [
    row(report({ name: 'Fresh', uploads: uploadedDaysAgo(2) })),
    row(report({ name: 'Check', uploads: uploadedDaysAgo(16) })),
    row(report({ name: 'Warn', uploads: uploadedDaysAgo(33) })),
    row(report({ name: 'Gone', uploads: uploadedDaysAgo(90) })),
    row(report({ name: 'New' }))
  ];
  it('counts the portfolio', () => {
    expect(portfolioCounts(rows, NOW)).toEqual({ active: 1, quiet: 2, inactive: 1, not_started: 1 });
  });
  it('lists who to contact, longest quiet first, with the days left before inactive', () => {
    expect(watchList(rows, NOW).map((w) => [w.row.report.name, w.band, w.untilInactive])).toEqual([['Warn', 'four_weeks', 12], ['Check', 'check_in', 29]]);
  });
});

describe('activity windows', () => {
  const a = report({ name: 'A', uploads: { cards: 30, chapters: 3, firstAt: null, lastAt: null,
    daily: days('2026-09-17', 14, (i) => (i < 7 ? 1 : 3)),
    log: [
      { day: '2026-09-29', at: '2026-09-29T10:00:00.000Z', unitId: 'u1', label: 'Luke 1', book: 'Luke', cards: 3, verses: 80 },
      { day: '2026-09-30', at: '2026-09-30T09:00:00.000Z', unitId: 'u2', label: 'Luke 2', book: 'Luke', cards: 3, verses: 52 },
      { day: '2026-09-20', at: '2026-09-20T09:00:00.000Z', unitId: 'u0', label: 'Mark 1', book: 'Mark', cards: 1, verses: 45 }
    ] } });
  it('compares the last week with the one before', () => {
    const w = activityWindow([row(a)], 7, NOW);
    expect([w.cards, w.previousCards, w.passages, w.books, w.languages]).toEqual([21, 7, 2, 1, 1]);
    expect(w.daily).toHaveLength(7);
  });
  it('groups the log by day, newest first', () => {
    expect(logByDay([row(a)], 7, NOW).map((d) => [d.day, d.cards])).toEqual([['2026-09-30', 3], ['2026-09-29', 3]]);
  });
  it('adds weeks across languages, oldest first', () => {
    const w = (weekStart: string, cards: number) => ({ weekStart, cards, versions: 1, reviews: 0, requests: 0 });
    expect(combinedActivity([row(report({ name: 'A', activity: [w('2026-09-21', 1), w('2026-09-28', 2)] })), row(report({ name: 'B', activity: [w('2026-09-28', 3)] }))]))
      .toEqual([{ weekStart: '2026-09-21', cards: 1, versions: 1, reviews: 0, requests: 0 }, { weekStart: '2026-09-28', cards: 5, versions: 2, reviews: 0, requests: 0 }]);
  });
});

describe('field report', () => {
  it('says what happened', () => {
    const a = report({ name: 'Dinka', country: 'SS', uploads: { ...uploadedDaysAgo(0), daily: days('2026-08-27', 35, (i) => (i >= 28 ? 10 : 0)) },
      coverage: { recorded: cov(40, 20), done: cov(), weekly: [{ weekEnd: '2026-09-20', recorded: cov(30, 15) }] },
      milestones: [{ scope: 'gospels', threshold: 25, at: '2026-09-28T00:00:00.000Z' }] });
    const b = report({ name: 'Nuer', uploads: uploadedDaysAgo(20) });
    const fr = fieldReport([row(a), row(b)], 'week', NOW);
    expect([fr.cards, fr.previousCards, fr.languagesRecording, fr.countries]).toEqual([70, 0, 1, 1]);
    expect(fr.advanced.map((x) => [x.row.report.name, x.scope, x.before, x.after])).toEqual([['Dinka', 'gospels', 30, 40]]);
    expect(fr.milestones).toHaveLength(1);
    expect(fr.wentQuiet.map((r) => r.report.name)).toEqual(['Nuer']);
    expect([fr.window, fr.from, fr.to]).toEqual(['week', '2026-09-24', '2026-09-30']);
  });
  it('counts only real countries: a language that recorded with none set adds none', () => {
    const recorded = (name: string, country: string | null) =>
      row(report({ name, country, uploads: { ...uploadedDaysAgo(0), daily: days('2026-08-27', 35, () => 2) } }));
    const counts = (rows: LanguageRow[]) => { const fr = fieldReport(rows, 'week', NOW); return [fr.languagesRecording, fr.countries]; };
    expect(counts([recorded('Dinka', null)])).toEqual([1, 0]);
    expect(counts([recorded('Dinka', null), recorded('Nuer', 'SS'), recorded('Bari', 'SS'), recorded('Acholi', 'UG')])).toEqual([4, 2]);
    // A country whose language did not record in the window is not one the recordings came from.
    expect(counts([recorded('Dinka', null), row(report({ name: 'Nuer', country: 'SS' }))])).toEqual([1, 0]);
  });
  it('year to date starts on 1 January and has no comparison', () => {
    const fr = fieldReport([], 'ytd', NOW);
    expect([fr.from, fr.to, fr.previousCards]).toEqual(['2026-01-01', '2026-09-30', null]);
  });
  // The chart left out the week that holds 1 January, so the year's first days showed no recordings (LAN-772).
  it('the weeks of the year add up to its recordings, from 1 January on', () => {
    const uploads: [day: string, cards: number][] = [['2026-12-22', 7], ['2026-12-31', 5], ['2027-01-01', 3], ['2027-01-05', 2], ['2027-02-04', 4]];
    // Two languages with the same uploads.
    const year = (today: string) => {
      const now = Date.parse(`${today}T12:00:00Z`);
      const between = (from: string, n: number) => uploads.reduce((k, [day, cards]) => {
        const after = (Date.parse(day) - Date.parse(from)) / DAY;
        return day <= today && after >= 0 && after < n ? k + cards : k;
      }, 0);
      const monday = Date.parse(today) - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
      const activity = Array.from({ length: 53 }, (_, i) => new Date(monday - (52 - i) * 7 * DAY).toISOString().slice(0, 10))
        .map((weekStart) => ({ weekStart, cards: between(weekStart, 7), versions: 0, reviews: 0, requests: 0 }));
      const first = new Date(Date.parse(today) - 34 * DAY).toISOString().slice(0, 10);
      const daily = days(first, 35, (i) => between(new Date(Date.parse(first) + i * DAY).toISOString().slice(0, 10), 1));
      const rows = ['Dinka', 'Nuer'].map((name) => row(report({ name, activity, uploads: { ...uploadedDaysAgo(0), daily } })));
      const fr = fieldReport(rows, 'ytd', now);
      const weeks = weeklyCardsFrom(rows, fr.from);
      expect(weeks.map((w) => w.weekStart)).toEqual(activity.map((w) => w.weekStart));
      expect(weeks.reduce((n, w) => n + w.cards, 0)).toBe(fr.cards);
      return weeks.filter((w) => w.cards).map((w) => [w.weekStart, w.cards]);
    };
    expect(year('2026-12-31').slice(-2)).toEqual([['2026-12-21', 14], ['2026-12-28', 10]]);
    expect(year('2027-01-01')).toEqual([['2026-12-28', 6]]);
    expect(year('2027-02-04')).toEqual([['2026-12-28', 6], ['2027-01-04', 4], ['2027-02-01', 8]]);
    // From 5 February the daily counts start after 1 January: that week counts whole, in the chart as in the total.
    expect(year('2027-02-05')).toEqual([['2026-12-28', 16], ['2027-01-04', 4], ['2027-02-01', 8]]);
  });
});

describe('ledger', () => {
  const m = (month: string, chapters: number) => ({ month, chapters, books: chapters ? [{ bookId: 'luk', label: 'Luke', chapters }] : [] });
  const rows = [row(report({ name: 'Dinka', country: 'SS', ledger: [m('2026-08', 12), m('2026-09', 3)] })), row(report({ name: 'Nuer', ledger: [m('2026-08', 0), m('2026-09', 5)] }))];
  it('opens on the newest settled month', () => {
    expect(isSettled('2026-09', NOW)).toBe(false);
    expect(isSettled('2026-08', NOW)).toBe(true);
    expect(defaultLedgerMonth(['2026-08', '2026-09'], NOW)).toBe('2026-08');
    expect(defaultLedgerMonth(['2026-09'], NOW)).toBe('2026-09');
  });
  it('lists languages with chapters that month, most first,', () => {
    expect(ledgerFor(rows, '2026-09').lines.map((l) => [l.row.report.name, l.chapters])).toEqual([['Nuer', 5], ['Dinka', 3]]);
    expect(ledgerFor(rows, '2026-08')).toMatchObject({ chapters: 12, books: 1, languages: 1 });
  });
});

describe('pace groups', () => {
  it('puts languages without a target last', () => {
    const t = { scope: 'nt' as const, startDate: '2026-01-01', targetDate: '2027-01-01' };
    const groups = paceGroups([row(report({ name: 'A', target: t, coverage: { recorded: cov(0, 90), done: cov(), weekly: [] } })), row(report({ name: 'B' }))], NOW);
    expect(groups.find((g) => g.band === 'ahead')!.items.map((i) => i.row.report.name)).toEqual(['A']);
    expect(groups.at(-1)).toMatchObject({ band: 'no_target' });
    expect(groups.at(-1)!.items.map((i) => i.row.report.name)).toEqual(['B']);
  });
});

describe('alerts', () => {
  it('raises stuck audio, stale figures and missing settings, the serious first', () => {
    const stuck = report({ name: 'Berom', country: 'NG', target: { scope: 'nt', startDate: '2026-01-01', targetDate: '2027-01-01' },
      alerts: { stuckCards: 400, stuckPassages: 30, stuckSince: '2026-08-01T00:00:00.000Z', invalidCards: 0 } });
    const alerts = alertsFor([row(stuck), row(report({ name: 'Nuer' }))], '2026-09-30T11:00:00Z', NOW);
    expect(alerts.map((a) => [a.id, a.level])).toEqual([['stuck', 'attention'], ['stale', 'look'], ['country', 'fyi'], ['target', 'fyi']]);
    expect(alertsFor([row(report({ name: 'Ok', country: 'SS', target: { scope: 'nt', startDate: '2026-01-01', targetDate: '2027-01-01' } }))], '2026-09-30T11:50:00Z', NOW)).toEqual([]);
  });
});

describe('sortLanguages', () => {
  const rows = [
    row(report({ name: 'nuer', progress: { total: 10, recorded: 9, done: 1, steps: [], waiting: 0, feedback: 0 } })),
    row(report({ name: 'Dinka', progress: { total: 4, recorded: 1, done: 1, steps: [], waiting: 0, feedback: 0 }, attention: { feedback: 2, openRequests: 0, atCheckpoint: 1 } })),
    row(report({ name: 'Bari', progress: { total: 0, recorded: 0, done: 0, steps: [], waiting: 0, feedback: 0 } }))
  ];
  const names = (key: Parameters<typeof sortLanguages>[1], dir: 'asc' | 'desc') => sortLanguages(rows, key, dir).map((r) => r.report.name);
  it('sorts names without regard to case, and shares not counts', () => {
    expect(names('name', 'asc')).toEqual(['Bari', 'Dinka', 'nuer']);
    expect(names('recorded', 'desc')).toEqual(['nuer', 'Dinka', 'Bari']);
    expect(attentionCount(rows[1]!.report)).toBe(3);
  });
});

describe('CSV', () => {
  it('quotes commas, quotes and line breaks, and never lets a name run as a formula', () => {
    expect(csvCell('Luke 15:11-32, the lost son')).toBe('"Luke 15:11-32, the lost son"');
    expect(csvCell('say "hello"')).toBe('"say ""hello"""');
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a']])).toBe('a\r\n');
  });
});

describe('dayPercents', () => {
  it('reads an empty day as zero', () => {
    expect(dayPercents(report({ name: 'Empty', progress: { total: 0, recorded: 0, done: 0, steps: [], waiting: 0, feedback: 0 }, progressDaily: [{ day: '2026-09-28', recorded: 0, done: 0 }] })))
      .toEqual([{ day: '2026-09-28', recorded: 0, done: 0 }]);
    expect(dayPercents(report({ name: 'Half', progressDaily: [{ day: '2026-09-29', recorded: 5, done: 1 }] }))).toEqual([{ day: '2026-09-29', recorded: 50, done: 10 }]);
  });
});
