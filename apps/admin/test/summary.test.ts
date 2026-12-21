import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { GROUPS } from '../src/pageOps';
import { SUMMARY_LOGIC } from '../src/pageSummary';
import { METRICS } from '../src/sources/history';

type Health = { value: number | null; at: number; usual: [number, number] | null; said: string; tone: string; zero: boolean; grow: number | null };
type Counts = { need: number; decide: number; way: number; watch: number; unread: number; loading: number; off: number; parts: number };
const logic = new Function(`${SUMMARY_LOGIC}; return { usualOf, usualFor, offUsual, byPart, comparedTo, healthOf, lineBucket, verdictOf, PAGE_TILES };`)() as {
  usualFor: (values: (number | null)[], days: string[] | null, at: number, ok?: (i: number) => boolean) => [number, number] | null;
  offUsual: (h: { said: string }) => boolean;
  byPart: <T extends { part: string }>(rows: T[]) => [string, T[]][];
  usualOf: (v: (number | null)[]) => [number, number] | null;
  comparedTo: (v: number | null, u: [number, number] | null) => string;
  healthOf: (s: { agg: string; values: (number | null)[] }, metric: string, unit?: string, counted?: boolean[], days?: string[] | null) => Health;
  lineBucket: (level: string, fix: string) => string;
  verdictOf: (c: Counts) => { tone: string; text: string };
  PAGE_TILES: Record<string, [string, string][]>;
};
const none: Counts = { need: 0, decide: 0, way: 0, watch: 0, unread: 0, loading: 0, off: 0, parts: 2 };

describe('the usual range of a number', () => {
  it('is the lowest and highest day, less the one most far out at each end from ten days on', () => {
    expect(logic.usualOf([5, 6, 7, 8, 9])).toEqual([5, 9]);
    expect(logic.usualOf([1, 5, 6, 7, 8, 9, 6, 7, 5, 40])).toEqual([5, 9]);
  });
  it('needs five counted days, and skips days with no value', () => {
    expect(logic.usualOf([1, 2, null, 3])).toBeNull();
    expect(logic.usualOf([1, 2, null, 3, 4, 5])).toEqual([1, 5]);
  });
  it('says where a value is against it', () => {
    expect(logic.comparedTo(7, [5, 9])).toBe('normal');
    expect(logic.comparedTo(12, [5, 9])).toBe('high');
    expect(logic.comparedTo(1, [5, 9])).toBe('low');
    expect(logic.comparedTo(1, null)).toBe('none');
  });
});

describe('a day is read against days of its own kind (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md)', () => {
  // 14 days from Monday 2026-12-07: weekdays about 60, Saturdays and Sundays about 12. The last bucket, a Monday, is not over.
  const dates = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 11, 7 + i)).toISOString());
  const values = [60, 62, 58, 61, 59, 12, 10, 63, 60, 57, 62, 61, 13, 11];
  it('does not call a Sunday low because it is under the weekdays', () => {
    // Sunday the 20th (index 13) against the weekend days before it: 12, 10 and 13.
    expect(logic.usualFor(values, dates, 13)).toEqual([10, 13]);
    const h = logic.healthOf({ agg: 'sum', values: values.concat([5]) }, 'active_accounts', undefined, undefined, dates.concat([new Date(Date.UTC(2026, 11, 21)).toISOString()]));
    expect(h).toMatchObject({ value: 11, at: 13, usual: [10, 13], said: 'normal', tone: 'ok' });
    // Read with every day alike, as before, the same Sunday is far under its range.
    expect(logic.healthOf({ agg: 'sum', values: values.concat([5]) }, 'active_accounts').said).toBe('low');
  });
  it('reads a weekday against weekdays only, so a weekend does not widen its range', () => {
    expect(logic.usualFor(values, dates, 11)).toEqual([57, 63]);
    expect(logic.comparedTo(30, logic.usualFor(values, dates, 11))).toBe('low');
  });
  it('gives no range from fewer than two days of the kind, and reads every day alike with no dates', () => {
    expect(logic.usualFor(values, dates, 6)).toBeNull();
    expect(logic.usualFor([5, 6, 7, 8, 9, 7], null, 5)).toEqual([5, 9]);
    // A day that was not counted is left out.
    expect(logic.usualFor(values, dates, 13, (i) => i !== 5)).toEqual([10, 13]);
  });
  it('shows a number as a row only when it is out of its usual range', () => {
    expect(['high', 'low', 'normal', 'none', 'grow'].map((said) => logic.offUsual({ said }))).toEqual([true, true, false, false, false]);
  });
});

describe('a page\'s rows say their part once', () => {
  it('groups the rows of numbers by part, in the order the parts first show', () => {
    const rows = [{ part: 'clients', m: 'a' }, { part: 'fleet', m: 'b' }, { part: 'clients', m: 'c' }];
    expect(logic.byPart(rows)).toEqual([['clients', [rows[0], rows[2]]], ['fleet', [rows[1]]]]);
    expect(logic.byPart([])).toEqual([]);
  });
  it('puts the part\'s name above its rows only when the page has rows of more than one part, never under each row', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain("(groups.length > 1 ? '<h3 class=\"hpart\">' + esc(PART_TITLE[part] || part) + '</h3>' : '')");
    expect(html).not.toContain("'</span><small>' + esc(PART_TITLE[r.part] || r.part) + '</small></span>'");
  });
  it('lists a page\'s lines of every kind as cards folded to their line, as User issues does', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    for (const [title, list] of [['Needs you', 'need'], ['You decide', 'decide'], ['On its way', 'way'], ['Watching', 'watch']]) expect(html, title).toContain("block('" + title + "', " + list + ".length, '" + (list === 'need' ? 'need' : list === 'way' ? 'way' : 'watch') + "', lineList(" + list + ", g))");
    expect(html).toContain("fold: opts && opts.whole ? null : { open: issueOpen.has(lineCardId(a)), num: null, area: said },");
    expect(html).not.toContain('details class="srow');
  });
});

describe('what a number of 14 days says', () => {
  const days = (last: number, today = 1) => [5, 6, 5, 7, 6, 5, 6, 7, 5, 6, 6, 5, last, today];
  it('reads a count from its last full day, not today, which is not over', () => {
    const h = logic.healthOf({ agg: 'sum', values: days(6, 0) }, 'syncs');
    expect(h).toMatchObject({ value: 6, at: 12, said: 'normal', tone: 'ok' });
  });
  it('calls a change for the worse a warning (more failures, less work) and a change for the better a note', () => {
    expect(logic.healthOf({ agg: 'sum', values: days(30) }, 'uploads_failed')).toMatchObject({ said: 'high', tone: 'warn' });
    expect(logic.healthOf({ agg: 'sum', values: days(30) }, 'uploads')).toMatchObject({ said: 'high', tone: 'note' });
    expect(logic.healthOf({ agg: 'sum', values: days(0) }, 'uploads')).toMatchObject({ said: 'low', tone: 'warn' });
    expect(logic.healthOf({ agg: 'sum', values: days(0) }, 'uploads_failed')).toMatchObject({ said: 'low', tone: 'note' });
    expect(logic.healthOf({ agg: 'sum', values: days(30) }, 'partial')).toMatchObject({ tone: 'warn' });
  });
  it('reads a level from its newest value, and a size by how much it grows a day', () => {
    expect(logic.healthOf({ agg: 'max', values: days(6, 7) }, 'p95_ms', 'ms')).toMatchObject({ value: 7, at: 13 });
    // A day's highest count (people active) is a count: today is not over, so it reads the last full day.
    expect(logic.healthOf({ agg: 'max', values: days(6, 2) }, 'active_accounts')).toMatchObject({ value: 6, at: 12 });
    const size = logic.healthOf({ agg: 'max', values: [100, 110, 120, 130] }, 'db_bytes', 'bytes');
    expect(size).toMatchObject({ said: 'grow', grow: 10, usual: null });
  });
  it('skips a day the job has not counted, and says when the whole range is zero', () => {
    const counted = days(9).map((_, i) => i !== 12);
    expect(logic.healthOf({ agg: 'sum', values: days(9) }, 'syncs', undefined, counted).at).toBe(11);
    expect(logic.healthOf({ agg: 'sum', values: Array(14).fill(0) }, 'refused').zero).toBe(true);
    expect(logic.healthOf({ agg: 'sum', values: [] }, 'refused')).toMatchObject({ value: null, said: 'none' });
  });
});

describe('where a line goes on a summary', () => {
  it('puts a merged fix on its way, Act now and Fix soon as needing you, a choice as yours, the rest to watch', () => {
    expect(logic.lineBucket('problem', 'merged')).toBe('way');
    expect(logic.lineBucket('urgent', 'issue')).toBe('need');
    expect(logic.lineBucket('problem', 'person')).toBe('need');
    expect(logic.lineBucket('watch', 'person')).toBe('decide');
    expect(logic.lineBucket('watch', 'none')).toBe('watch');
  });
});

describe('the sentence under a page title', () => {
  it('says how many need you, and the rest', () => {
    expect(logic.verdictOf({ ...none, need: 2, watch: 1 })).toEqual({ tone: 'need', text: '2 problems need you. 1 thing to watch.' });
    expect(logic.verdictOf({ ...none, way: 1 })).toEqual({ tone: 'ok', text: '1 fix is merged and waits for its check.' });
  });
  it('never says more than the checks found', () => {
    expect(logic.verdictOf(none).text).toBe('Nothing needs you.');
    expect(logic.verdictOf(none).text).not.toMatch(/works/);
    expect(logic.verdictOf({ ...none, off: 1 }).text).toBe('Nothing needs you. 1 part is not connected.');
    expect(logic.verdictOf({ ...none, off: 2 })).toEqual({ tone: 'wait', text: 'Not connected.' });
    expect(logic.verdictOf({ ...none, loading: 1 })).toEqual({ tone: 'wait', text: 'Checking…' });
    // A part the dashboard could not read is its own fault: nothing for the reader to do.
    expect(logic.verdictOf({ ...none, unread: 1 })).toMatchObject({ tone: 'watch', text: 'Nothing needs you. 1 part could not be read.' });
    expect(logic.verdictOf({ ...none, need: 1, unread: 1 })).toMatchObject({ tone: 'need', text: '1 problem needs you. 1 part could not be read.' });
  });
});

describe('each page’s tiles', () => {
  it('name numbers that exist, at most four, of the page’s own parts', () => {
    for (const [id, tiles] of Object.entries(logic.PAGE_TILES)) {
      const g = GROUPS.find((x) => x.id === id);
      expect(g, id).toBeTruthy();
      expect(tiles.length).toBeLessThanOrEqual(4);
      for (const [part, metric] of tiles) {
        expect(g!.parts as readonly string[], `${id} ${part}`).toContain(part);
        expect(METRICS[part]?.[metric], `${part}.${metric}`).toBeTruthy();
      }
    }
  });
});

describe('every detail stays one tap away', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
  it('keeps each section’s card under its summary, as All the details', () => {
    expect(html).toContain('<div id="sum"></div>');
    expect(html).toContain('<span class="dt">All the details</span>');
    expect(html).toContain('<p class="verdict" id="view-say" role="status"></p>');
  });
  it('shows each line’s card once on a page: in the summary, not again in the details', () => {
    expect(html).toContain("const lines = cardsUp() ? '' : lineCards(");
    expect(html).toContain('const cardsUp = () => view().name === \'group\';');
  });
});
