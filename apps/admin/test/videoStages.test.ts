import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { page } from '../src/page';
import { HELP } from '../src/pageHelp';
import { VS_LOGIC } from '../src/pageVideoStages';
import { MAP_STAGE, placeCode, STAGES, stageOf, videoPlaces, videoStages, type StageRead, type VideoStages } from '../src/sources/videoStages';
import { reviewRuns, type FixedSuggestion, type StatusFile, type VideoRow } from '../src/sources/videos';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

// The queues of the tutorial videos (docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md): which
// stage each video waits for, what each stage did, and when it works next.

interface Cards { pictures?: { picture: string; language?: string }[]; watch?: { label: string; links: { href: string }[] }[] }
/** The page's own logic, as it runs there (pageVideoStages.ts VS_LOGIC). */
const logic = new Function(`${VS_LOGIC}; return { STAGE, STAGE_KEYS, stageKey, stPerDay, stNext, stRuns, stTurns, stStep, stRun, stTubeFull, cardPicture };`)() as {
  STAGE: Record<string, { id: string; name: string }>; STAGE_KEYS: string[]; stageKey: (id: string) => string | undefined;
  stPerDay: (st: VideoStages, key: string) => number;
  stNext: (key: string, now: number) => number | null;
  stRuns: (st: VideoStages, key: string, now: number, days: number) => { at: number; takes: number; left: number }[];
  stTurns: (st: VideoStages, key: string) => number | null;
  stStep: (key: string, value: number, way: number) => number | null;
  stRun: (st: VideoStages, key: string, now: number, more: { plan: string; tubeFull: boolean; clock: (at: number) => string; cards: number; sent: number }) => { can: boolean; words: string; why: string } | null;
  stTubeFull: (youtube: { days: { day: string; stop: string }[] } | undefined, now: number) => boolean;
  cardPicture: (a: Cards) => { picture?: { picture: string }; film?: string; label?: string } | null;
};

const NOW = Date.parse('2026-12-22T22:30:00Z'); // 2:30 PM in California
const AT = '2026-12-22T08:00:00Z';
const row = (keys: [string, ('bad' | 'warn' | 'info' | 'good')?][], over: Partial<VideoRow> = {}): VideoRow => ({ tutorial: 'a', language: 'en', title: 'A', marks: [], youtube: 'https://youtu.be/x',
  film: { madeAt: '2026-12-20T00:00:00Z', why: null, causes: [], up: true }, states: keys.map(([key, level]) => ({ key, text: key, level: level ?? 'info' })) as VideoRow['states'], ...over });
const suggestion = (over: Partial<FixedSuggestion>): FixedSuggestion => ({ id: 's', kind: 'script', tutorial: 'a', language: null, title: 't', detail: 'd', inputs: [], madeAt: AT, decision: null, decidedAt: null, reason: null,
  issue: null, issueUrl: null, clear: false, fix: null, ...over } as unknown as FixedSuggestion);
const stages = (over: Partial<Parameters<typeof videoStages>[0]> = {}) => videoStages({ videos: [], films: [], suggestions: [], status: { en: { language: 'en', at: AT, videos: [] } as unknown as StatusFile },
  read: null, review: null, filming: null, found: {}, ...over }, NOW);

describe('the stage a video waits for', () => {
  it('is where its problem is, the furthest one first, whatever YouTube or the filming still has to do', () => {
    expect(stageOf(row([['held'], ['approve'], ['merge'], ['upload']]), 'live')).toBe('test');
    expect(stageOf(row([['held'], ['toFix']]), 'live')).toBe('change');
    expect(stageOf(row([['held'], ['approve']]), 'live')).toBe('person');
    expect(stageOf(row([['held'], ['slotted']]), null)).toBe('look');
    // An older question about the video does not hide a film that no look read.
    for (const a of [null, 'again'] as const) expect(stageOf(row([['held'], ['approve'], ['fixFailed']]), a)).toBe('look');
    expect(stageOf(row([['fails']]), 'rejected')).toBe('person');
    // Its change merged: the next filming shows whether it is gone.
    expect(stageOf(row([['held'], ['tonight']]), 'live')).toBeNull();
    expect(stageOf(row([['held'], ['filming']]), 'live')).toBeNull();
    expect(stageOf(row([['upload']]), null)).toBeNull();
    expect(stageOf(row([['upload', 'bad']]), null)).toBe('person');
  });

  it('is a person only where a card waits for an answer, and else the filming (51 videos waited with no card on 2026-12-26)', () => {
    for (const k of ['approve', 'fixFailed']) expect([stageOf(row([[k]]), null, true), stageOf(row([[k]]), null, false)]).toEqual(['person', null]);
    const answered = suggestion({ decision: 'accepted', clear: true, madeAt: '2026-12-22T09:00:00Z', decidedAt: '2026-12-22T09:00:00Z', fix: { state: 'merged', pr: 1, at: '2026-12-22T10:00:00Z', run: null, note: null } });
    const videos = [row([['held'], ['filming']]), row([['held'], ['upload']]), row([['fixFailed']])];
    const st = stages({ videos, suggestions: [answered], asks: () => false });
    expect(st.lines.person).toEqual([]);
    expect(st.lines.film.map((x) => x[0])).toEqual([0, 1]);
  });

  it('puts a video in one line of the repair path at most, and in the lines of the filming and YouTube too', () => {
    const st = stages({ videos: [row([['held'], ['slotted'], ['upload']]), row([['upload']], { tutorial: 'b' }), row([['current', 'good']], { tutorial: 'c' })] });
    expect(st.lines).toMatchObject({ look: [[0, AT]], film: [[0, AT]], tube: [[0, '2026-12-20T00:00:00Z'], [1, '2026-12-20T00:00:00Z']], person: [], change: [], test: [] });
  });

  it('has the videos with no film on YouTube first, however long the others wait', () => {
    const film = (madeAt: string) => ({ madeAt, why: null, causes: [], up: false });
    const st = stages({ videos: [row([['upload']], { film: film('2026-12-01T00:00:00Z') }), row([['upload']], { tutorial: 'b', youtube: null, film: film('2026-12-20T00:00:00Z') }), row([['upload']], { tutorial: 'c', youtube: null, film: film('2026-12-10T00:00:00Z') })] });
    expect(st.lines.tube.map((x) => x[0])).toEqual([2, 1, 0]);
    expect(st.codes).toEqual(['yo', 'yx', 'yx']);
  });

  it('never loses a video that has a problem, and never counts it twice (any states)', () => {
    const keys = ['fails', 'held', 'approve', 'fixFailed', 'merge', 'fixing', 'toFix', 'filming', 'tonight', 'slotted', 'upload', 'new', 'current'];
    fc.assert(fc.property(fc.array(fc.subarray(keys, { minLength: 1 }), { maxLength: 20 }), (all) => {
      const st = stages({ videos: all.map((ks, i) => row(ks.map((k) => [k]), { tutorial: 'v' + i })) });
      const path = (['look', 'person', 'change', 'test'] as const).flatMap((k) => st.lines[k].map((x) => x[0]));
      expect(new Set(path).size).toBe(path.length);
      all.forEach((ks, i) => { if (ks.some((k) => ['fails', 'held', 'approve', 'fixFailed', 'merge', 'fixing', 'toFix'].includes(k)) && !ks.includes('tonight')) expect([...path, ...st.lines.film.map((x) => x[0])]).toContain(i); });
      expect(st.up.now.length + st.up.old.length + st.up.none.length).toBe(all.length);
    }));
  });

  it('says of every video whether its newest film is on YouTube', () => {
    const st = stages({ videos: [row([['current', 'good']]), row([['held']]), row([['upload']], { film: { madeAt: AT, why: null, causes: [], up: false } }), row([['new']], { youtube: null, film: null })] });
    // A held film means the app changed: YouTube shows the film before it.
    expect(st.up).toEqual({ now: [0], old: [1, 2], none: [3] });
  });
});

describe('a video\'s place', () => {
  it('is a letter for each line it waits in, then what YouTube has', () => {
    expect(placeCode(['tube', 'film', 'look'], 'old')).toBe('flyo');
    expect(placeCode([], 'now')).toBe('n');
    expect(placeCode(['person'], 'none')).toBe('px');
  });

  it('is not kept for a language whose nightly state could not be read, so a failed read is no move', () => {
    const videos = [{ tutorial: 'a', language: 'en' }, { tutorial: 'a', language: 'es' }];
    const board = { videos, languages: [{ language: 'en', statusAt: '2026-12-22T08:00:00Z' }, { language: 'es', statusAt: null }], stages: { codes: ['lo', 'n'] } };
    expect(videoPlaces(board)).toEqual([['a', 'en', 'lo']]);
    expect(videoPlaces({ videos, languages: board.languages })).toEqual([]);
  });
});

describe('what each stage did in the last 14 days', () => {
  it('counts films, looks, answers, changes, test films and uploads on their day in California', () => {
    const read: StageRead = { settings: { lookFilms: 40, filmLanguages: 6, fixChanges: 2, setAt: AT }, looks: [{ at: '2026-12-22T10:05:00Z', runUrl: 'https://github.com/r', suggested: 7 }] };
    const st = stages({ read, films: [{ tutorial: 'a', language: 'en', madeAt: '2026-12-22T06:00:00Z', publishedAt: '2026-12-22T08:06:00Z', youtubeId: 'x' }], suggestions: [
      suggestion({ decision: 'accepted', decidedAt: '2026-12-21T20:00:00Z', fix: { state: 'merged', pr: 1, at: '2026-12-22T09:00:00Z', run: null, note: null } }),
      suggestion({ decision: 'accepted', clear: true, decidedAt: '2026-12-21T20:00:00Z', fix: { state: 'failed', pr: 2, at: '2026-12-22T09:00:00Z', run: null, note: null } }),
      suggestion({ decision: 'accepted', clear: true, decidedAt: '2026-12-21T20:00:00Z', fix: { state: 'failed', pr: null, at: '2026-12-22T09:00:00Z', run: null, note: null } })
    ] });
    expect([st.days.length, st.days[0], st.days[13]]).toEqual([14, '2026-12-09', '2026-12-22']);
    const last = (k: (typeof STAGES)[number]) => [st.done[k].ok.slice(-2), st.done[k].bad.slice(-2)];
    expect(last('film')).toEqual([[1, 0], [0, 0]]);
    expect(last('tube')).toEqual([[0, 1], [0, 0]]);
    expect(last('look')).toEqual([[0, 7], [0, 0]]);
    // Claude's own yes to a clear change is not a person's answer.
    expect(last('person')).toEqual([[1, 0], [0, 0]]);
    expect(last('change')).toEqual([[0, 2], [0, 1]]);
    expect(last('test')).toEqual([[0, 1], [0, 1]]);
    expect(st.settings).toEqual({ lookFilms: 40, filmLanguages: 6, fixChanges: 2, setAt: AT });
    expect(stages().settings).toEqual({ lookFilms: 30, filmLanguages: 5, fixChanges: 3, setAt: null });
  });
});

describe('the drawing\'s numbers', () => {
  const line = (n: number) => Array.from({ length: n }, (_, i): [number, null] => [i, null]);

  it('says when each stage works next', () => {
    const at = (k: string) => { const t = logic.stNext(k, NOW); return t && new Date(t).toISOString(); };
    expect(['film', 'look', 'change', 'tube', 'person', 'test'].map(at)).toEqual(['2026-12-23T20:10:00.000Z', '2026-12-23T10:00:00.000Z', '2026-12-22T22:50:00.000Z', '2026-12-23T08:00:00.000Z', null, null]);
    expect(new Date(logic.stNext('change', Date.parse('2026-12-22T22:50:10Z'))!).toISOString()).toBe('2026-12-22T23:20:00.000Z');
  });

  it('takes the look\'s number from its line at each look, until the line is empty', () => {
    const st = stages(); st.lines.look = line(70);
    expect(logic.stRuns(st, 'look', NOW, 6).filter((r) => r.takes).map((r) => [r.takes, r.left])).toEqual([[30, 40], [30, 10], [10, 0]]);
    expect(logic.stTurns(st, 'look')).toBe(3);
    // No upload in the last 7 days: no speed, so no end is said.
    st.lines.tube = line(9);
    expect([logic.stRuns(st, 'tube', NOW, 6), logic.stTurns(st, 'tube')]).toEqual([[], null]);
    st.done.tube.ok.splice(-7, 7, 8, 23, 22, 66, 84, 72, 62);
    expect(logic.stPerDay(st, 'tube')).toBe(62);
  });

  it('steps a setting inside its limits', () => {
    expect([logic.stStep('lookFilms', 30, 1), logic.stStep('lookFilms', 30, -1), logic.stStep('lookFilms', 10, -1), logic.stStep('lookFilms', 5, -1), logic.stStep('lookFilms', 5, 1), logic.stStep('lookFilms', 100, 1)]).toEqual([40, 20, 5, null, 10, null]);
    expect([logic.stStep('filmLanguages', 8, 1), logic.stStep('fixChanges', 1, -1), logic.stStep('fixChanges', 3, 1)]).toEqual([null, null, 4]);
  });

  it('gives a card its own picture, else a still of our own film, and never a picture from another site', () => {
    const film = `/api/tutorials/en/a/${'a'.repeat(64)}.mp4`;
    expect(logic.cardPicture({ pictures: [{ picture: 'x.jpg' }], watch: [] })).toEqual({ picture: { picture: 'x.jpg' } });
    expect(logic.cardPicture({ watch: [{ label: 'On YouTube now', links: [{ href: 'https://youtu.be/x' }] }, { label: 'The same film', links: [{ href: film + '#t=9' }] }] })).toEqual({ film: film + '#t=9', label: 'The same film' });
    expect(logic.cardPicture({ watch: [{ label: 'The newest film', links: [{ href: film }] }] })).toMatchObject({ film: film + '#t=3' });
    expect(logic.cardPicture({ watch: [{ label: 'On YouTube now', links: [{ href: 'https://youtu.be/x' }] }] })).toBeNull();
  });
});

describe('Run now on each stage (docs/decisions/2026-12-23-run-now-on-each-stage-of-the-tutorial-videos.md)', () => {
  const more = { plan: '', tubeFull: false, clock: (at: number) => new Date(at).toISOString().slice(11, 16), cards: 1, sent: 0 };
  const busy = () => { const st = stages(); for (const k of STAGES) st.lines[k] = [[0, null]]; return st; };
  const said = (st: VideoStages, over: Partial<typeof more> = {}) => STAGES.map((k) => logic.stRun(st, k, NOW, { ...more, ...over })!.words);
  const run = (status: string, at = '2026-12-22T22:29:00Z') => ({ status, conclusion: null, at, url: 'https://github.com/r' });

  it('starts each stage where something waits, and opens the cards where a person answers', () => {
    expect(said(busy())).toEqual(['Run now', 'Run now', 'Answer now', 'Run now', 'Run now', 'Run now']);
    expect(logic.stRun(busy(), 'up', NOW, more)).toBeNull();
    // The filming tries every video, and the look reads comments and changes too, so both start with an empty line.
    expect(said(stages(), { cards: 0 })).toEqual(['Run now', 'Run now', 'Nothing waits', 'Nothing waits', 'Nothing waits', 'Nothing waits']);
  });

  it('says that a stage runs or starts, and starts it only once', () => {
    const st = busy();
    st.lookRun = run('in_progress'); st.changeRun = run('pending'); st.filming.on = true;
    expect(said(st)).toEqual(['Runs now', 'Runs now', 'Answer now', 'Starts soon', 'Starts soon', 'Run now']);
    // Just pressed, and GitHub does not show the run yet; then it shows it, done.
    const pressed = { sent: NOW - 10_000 };
    expect(logic.stRun(busy(), 'change', NOW, { ...more, ...pressed })!.can).toBe(false);
    const old = busy(); old.changeRun = run('completed', '2026-12-22T22:20:00Z');
    expect(logic.stRun(old, 'change', NOW, { ...more, ...pressed })!.words).toBe('Starts soon');
    old.changeRun = run('completed', '2026-12-22T22:29:52Z');
    expect(logic.stRun(old, 'change', NOW, { ...more, ...pressed })!.can).toBe(true);
    expect(logic.stRun(busy(), 'film', NOW, { ...more, sent: NOW - 121_000 })!.can).toBe(true);
  });

  it('does not offer what cannot start early: YouTube\'s day is full, or Claude\'s plan is', () => {
    expect(said(busy(), { tubeFull: true, plan: 'Thu 5 PM' })).toEqual(['Run now', 'Claude\'s plan is full', 'Answer now', 'Claude\'s plan is full', 'Run now', 'Full until 08:00']);
    expect(logic.stRun(busy(), 'look', NOW, { ...more, plan: 'Thu 5 PM' })!.why).toContain('It starts again Thu 5 PM.');
    const day = (d: string, stop: string) => ({ days: [{ day: d, stop }] });
    expect([day('2026-12-22', 'units'), day('2026-12-22', 'channel'), day('2026-12-21', 'units'), undefined].map((y) => logic.stTubeFull(y, NOW))).toEqual([true, false, false, false]);
  });

  it('tells a look from a run of the changes by the name the workflow gives each', () => {
    const yml = readFileSync('.github/workflows/tutorial-review.yml', 'utf8');
    expect(yml).toContain("&& 'Tutorial changes' || 'Tutorial look' }}");
    const r = (display_title: string, n: number) => ({ display_title, status: 'completed', conclusion: 'success', created_at: AT, html_url: `https://github.com/r/${n}` });
    expect(reviewRuns([r('Tutorial changes', 3), r('Tutorial changes', 2), r('Tutorial look', 1)])).toMatchObject({ look: { url: 'https://github.com/r/1' }, change: { url: 'https://github.com/r/3' } });
    expect(reviewRuns([r('tutorial-review', 1)])).toEqual({ look: null, change: null });
  });
});

it('is on the page, with help, and no inline style', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
  for (const f of ['function videoStagesHtml(', 'function vsCalendar(', 'function svRun(', 'function svNow(', "block('When each stage works next'", 'href="#stages/videos"']) expect(html).toContain(f);
  expect(html).not.toMatch(/ style="/);
  expect(HELP['When each stage works next']).toBeTruthy();
  expect(logic.STAGE_KEYS).toEqual([...STAGES, 'up']);
});

it('names a stage of the real flow for each line of the videos, so that its link and its buttons find it', () => {
  const flow = JSON.parse(readFileSync('scripts/flow.json', 'utf8')) as { stages: { id: string; area: string }[] };
  const ids = flow.stages.filter((s) => s.area === 'videos').map((s) => s.id);
  for (const [line, id] of Object.entries(MAP_STAGE)) {
    expect(ids).toContain(id);
    expect(logic.stageKey(id)).toBe(line);
  }
});
