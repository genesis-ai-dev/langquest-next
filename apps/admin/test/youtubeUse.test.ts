import { describe, expect, it } from 'vitest';
import { dayStop, pacificDay, youtubeUse, type YouTubeRun } from '../src/sources/youtubeUse';
import { YT_LOGIC } from '../src/pageYouTubeUse';
import { page } from '../src/page';
import { HELP } from '../src/pageHelp';

type Upload = { at: string; tutorial: string; language: string; video: string; youtube?: string; before: string | null };
type Day = { day: string; uploads: Upload[]; stop: string; units: number | null; parts: Record<string, number> | null; runs: number; emptyRuns: number };
const logic = new Function(`${YT_LOGIC}; return { ytStack, ytSummary, ytDaySaid, ytAgain, ytTop };`)() as {
  ytStack: (d: Day) => { lang: string; again: boolean; n: number }[];
  ytSummary: (yt: { days: Day[]; waiting: { language: string; videos: number; since: string }[] }) => Record<string, number | null>;
  ytDaySaid: (d: Day, name: (l: string) => string) => string;
  ytAgain: (u: Upload) => boolean;
  ytTop: (days: Day[]) => number;
};

const NOW = Date.parse('2026-12-16T01:00:00Z'); // Dec 15 in California
const film = (tutorial: string, language: string, madeAt: string, publishedAt: string | null, chosen = true) =>
  ({ tutorial, language, madeAt, chosenAt: chosen ? madeAt : null, publishedAt, youtubeId: publishedAt ? `y-${tutorial}-${publishedAt}` : null });
const run = (at: string, n: Record<string, number>, job: YouTubeRun['job'] = 'tutorial_publish'): YouTubeRun => ({ job, at, ms: 1000, outcome: 'partial', error: null, n });

describe("YouTube's days", () => {
  it('counts a day from midnight in California, not UTC', () => {
    expect(pacificDay('2026-12-15T08:07:00Z')).toBe('2026-12-15');
    expect(pacificDay('2026-12-15T07:59:00Z')).toBe('2026-12-14');
  });

  it('lists each day\'s uploads with the version each replaced, and why the day stopped', () => {
    const films = [
      film('a', 'en', '2026-12-13T20:00:00Z', '2026-12-14T08:08:00Z'),
      film('a', 'en', '2026-12-14T20:00:00Z', '2026-12-15T08:08:00Z'),
      film('b', 'es', '2026-12-01T20:00:00Z', '2026-12-15T08:09:00Z'),
      film('c', 'es', '2026-12-02T20:00:00Z', null),
      film('c', 'es', '2026-12-05T20:00:00Z', null)
    ];
    const runs = [
      run('2026-12-15T08:06:57Z', { published: 2, due: 3, out_of_quota: 1, units: 9800, units_home: 4000, units_playlists: 300 }),
      run('2026-12-15T20:20:00Z', { published: 0, due: 0, out_of_quota: 1, units: 1 }),
      run('2026-12-15T08:00:10Z', { read: 3, units: 16, units_comments: 16 }, 'tutorial_comments')
    ];
    const yt = youtubeUse(films, runs, (t) => t.toUpperCase(), NOW);
    expect(yt.days).toHaveLength(21);
    const today = yt.days[0]!;
    expect(today.day).toBe('2026-12-15');
    expect(today.uploads.map((u) => [u.tutorial, u.language, u.video, u.before])).toEqual([['a', 'en', 'A', '2026-12-14T08:08:00Z'], ['b', 'es', 'B', null]]);
    // Each upload links to that version on YouTube.
    expect(today.uploads.map((u) => u.youtube)).toEqual(['https://youtu.be/y-a-2026-12-15T08:08:00Z', 'https://youtu.be/y-b-2026-12-15T08:09:00Z']);
    expect([today.stop, today.units, today.runs, today.emptyRuns]).toEqual(['units', 9817, 2, 1]);
    expect(today.parts).toEqual({ home: 4000, playlists: 300, comments: 16 });
    expect(yt.days[1]!.uploads).toHaveLength(1);
    expect(yt.days[1]!.units).toBeNull();
    // c waits since its first film, though its newest is younger.
    expect(yt.waiting).toEqual([{ language: 'es', videos: 1, since: '2026-12-02T20:00:00Z' }]);
  });

  it('says a full channel or a finished queue apart from the units running out', () => {
    expect(dayStop([run('x', { published: 8, channels_full: 1 })])).toBe('channel');
    expect(dayStop([run('x', { published: 3 })])).toBe('done');
    expect(dayStop([run('x', { published: 20, out_of_quota: 1 }), run('y', { published: 0, out_of_quota: 1 })])).toBe('units');
    expect(dayStop([])).toBe('none');
  });
});

describe('the tab YouTube use', () => {
  const u = (language: string, at: string, before: string | null): Upload => ({ at, tutorial: 't', language, video: 'T', before });
  const day: Day = { day: '2026-12-15', stop: 'units', units: null, parts: null, runs: 1, emptyRuns: 0, uploads: [
    u('en', '2026-12-15T08:08:00Z', '2026-12-14T08:08:00Z'), u('en', '2026-12-15T08:08:30Z', '2026-11-01T08:08:00Z'),
    u('fr', '2026-12-15T08:09:00Z', null), u('es', '2026-12-15T08:10:00Z', '2026-12-10T08:00:00Z'), u('ar', '2026-12-15T08:11:00Z', null)
  ] };
  it('stacks each language, its uploads that replaced a version less than 7 days old apart', () => {
    expect(logic.ytStack(day)).toEqual([
      { lang: 'en', again: false, n: 1 }, { lang: 'en', again: true, n: 1 }, { lang: 'fr', again: false, n: 1 }, { lang: 'es', again: true, n: 1 }, { lang: 'other', again: false, n: 1 }
    ]);
  });
  it('says a day in words', () => {
    expect(logic.ytDaySaid(day, (l) => ({ en: 'English', fr: 'French', es: 'Spanish' })[l] ?? l))
      .toBe('Dec 15: 5 videos (English 2, French 1, Spanish 1, other languages 1); 2 replaced a version less than 7 days old. The day’s 10,000 units ran out.');
  });
  it('sums the last 7 days and what waits', () => {
    const empty = (d: string): Day => ({ ...day, day: d, uploads: [], stop: 'done' });
    const s = logic.ytSummary({ days: [day, empty('2026-12-14'), { ...empty('2026-12-13'), units: 9000 }], waiting: [{ language: 'es', videos: 40, since: '2026-12-01' }, { language: 'en', videos: 12, since: '2026-12-15' }] });
    expect(s).toMatchObject({ uploads: 5, again: 2, againShare: 40, unitsOut: 1, waits: 52, unitsAvg: 9000 });
    expect(logic.ytTop([day])).toBe(100);
  });
  it('is on the page, with help for each part', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain("['yt', 'YouTube use']");
    expect(html).toContain('function youtubeUseHtml(');
    for (const key of ['YouTube use', 'Google allows each day', 'Put up in the last 7 days', 'Replaced a version less than 7 days old', 'Waits for YouTube now', 'Videos put on YouTube each day']) expect(HELP[key], key).toBeTruthy();
  });
});
