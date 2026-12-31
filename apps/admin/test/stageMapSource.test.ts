import { describe, expect, it } from 'vitest';
import { NO_LIVE } from '../map/checks';
import { Places } from '../map/moves';
import { SETTING_DEFAULTS } from '../../../server/tutorialStages';
import { TODAY } from '../map/today';
import type { FixPr } from '../src/sources/fixes';
import { agentStage, issueMoves, sourceOf, stageAfter, stageMapData, stageNow, videoMoves, type IssueFacts, type StageFacts } from '../src/sources/stageMap';
import type { Videos } from '../src/sources/videos';

const NOW = Date.UTC(2026, 11, 23, 17), S = NOW / 1000, H = 3600;
const issue = (over: Partial<IssueFacts> = {}): IssueFacts => ({ n: 1, state: 'Backlog', type: 'backlog', made: S - 500 * H, ...over });
const facts = (over: Partial<StageFacts> = {}): StageFacts => ({ issues: [], steps: {}, used: {}, did: { tries: 0, tried: 0, ready: 0, nofix: 0, back: 0 }, live: 0, mergeHours: [], ...over });
const pr = (over: Partial<FixPr>): FixPr => ({ number: 7, title: 'x', url: 'https://github.com/x', state: 'open', mergedAt: null, issues: ['LAN-1'], ...over });
const STAGES = new Set(TODAY.stages.map((s) => s.id));

describe('where an issue is', () => {
  it('knows where an issue came from', () => {
    expect(sourceOf({ title: 'Tutorial feedback' })).toBe('film');
    expect(sourceOf({ title: 'Nightly' })).toBe('night');
    expect(sourceOf({ kinds: ['error', 'email'] })).toBe('sent');
    expect(sourceOf({ kinds: ['error'] })).toBe('failure');
    expect(sourceOf({})).toBe('person');
  });

  it('takes the first rule that is true', () => {
    expect(stageNow(issue(), undefined)).toBe('start');
    expect(stageNow(issue({ asked: true }), pr({}))).toBe('fix');
    expect(stageNow(issue(), pr({}))).toBe('yes');
    expect(stageNow(issue(), pr({ autoMerge: true }))).toBe('merge');
    // In its day: it merges by itself later, and then its merge begins.
    expect(stageNow(issue(), pr({ mergesAt: '2027-01-01T16:00:00.000Z' }))).toBe('day');
    expect(stageNow(issue(), pr({ mergesAt: '2027-01-01T16:00:00.000Z', autoMerge: true }))).toBe('merge');
    expect(stageNow(issue({ state: 'Verifying', type: 'started' }), undefined)).toBe('live');
    expect(stageNow(issue({ title: 'Tutorial feedback', film: {} }), undefined)).toBe('vperson');
    expect(stageNow(issue({ title: 'Tutorial feedback', film: { decision: 'accepted' } }), undefined)).toBe('change');
    expect(stageNow(issue({ title: 'Tutorial feedback', film: { decision: 'accepted', waits: true } }), undefined)).toBe('vperson');
    expect(stageNow(issue({ research: true }), undefined)).toBe('fix');
    expect(stageNow(issue({ next: 'never' }), undefined)).toBe('answer');
    expect(stageNow(issue({ next: 'set' }), undefined)).toBe('fix');
    expect(stageNow(issue({ decision: 'none' }), undefined)).toBe('answer');
    expect(stageNow(issue({ kinds: ['error'], filed: true }), undefined)).toBe('fix');
    expect(stageNow(issue({ state: 'Live', type: 'completed' }), undefined)).toBe('closed');
    expect(stageNow(issue({ state: 'Canceled', type: 'canceled' }), pr({}))).toBe('canceled');
  });

  it('gives the page its numbers, only at stages that the map has', () => {
    const { live } = stageMapData(facts({
      issues: [issue({ kinds: ['error'], filed: true }), issue({ n: 2 }), issue({ n: 3, state: 'Live', type: 'completed', pr: 9 })],
      used: { 'fix team': 10.004, 'fix team: web researcher': 2, 'fix reviewer': 1, 'phone tests': 3 }, mergeHours: [1, 2, 60, 80, 400], live: 1, did: { tries: 3, tried: 1, ready: 1, nofix: 2, back: 0 }
    }), [pr({ number: 9, issues: ['LAN-3'] })], null, null, NOW);
    expect(live.issues).toEqual({ fix: { failure: [1] }, start: { person: [2] } });
    expect(live.doneFixes).toEqual([3]);
    expect(live.cost).toEqual({ fix: 12, tests: 1 });
    expect(live.used).toBe(16);
    expect(live.facts).toEqual({
      fix: ['3 tries on 1 issue in 7 days.', '1 try ended with a fix.', '2 tries ended with no fix.'],
      yes: ['From the first fix to its merge, half took more than 3 days, and one in ten more than 17 days (5 fixes, 14 days).', '1 fix waits for issues that are done.'],
      closed: ['1 issue went Live in 7 days.']
    });
    expect(live.days).toBeGreaterThan(NO_LIVE.days);
    for (const id of [...Object.keys(live.issues), ...Object.keys(live.cost), ...Object.keys(live.facts)]) expect(STAGES, id).toContain(id);
  });

  it('puts each agent at a stage of the map', () => {
    for (const a of ['fix team', 'fix team: card reader', 'fix reviewer', 'merge proofs', 'research twins', 'tutorial review', 'watch']) expect(STAGES, a).toContain(agentStage(a));
    expect(agentStage('phone tests')).toBeNull();
  });
});

describe('the last 72 hours', () => {
  const from = S - 72 * H;
  it('follows an issue from its source to where it is now', () => {
    const i = issue({ kinds: ['error'], filed: true, made: S - 10 * H });
    const steps = { 'LAN-1': [{ at: S - 10 * H + 30, k: 'filed' }, { at: S - 9 * H, k: 'handed' }, { at: S - 8 * H, k: 'fix', dec: 'waits' }, { at: S - 7 * H, k: 'plan' }, { at: S - 6 * H, k: 'fix', dec: 'merge' }] };
    expect(issueMoves([i], steps, new Map([[1, 'live']]), from)).toEqual([{ n: 1, start: null, moves: [[S - 10 * H, 's-fail', 'fix'], [S - 8 * H, 'fix', 'yes'], [S - 6 * H, 'yes', 'live']] }]);
  });

  it('starts an older issue where its last step before then put it', () => {
    const steps = { 'LAN-1': [{ at: S - 100 * H, k: 'fix', dec: 'waits' }, { at: S - 5 * H, k: 'state', st: 'Live' }] };
    expect(issueMoves([issue({ type: 'completed' })], steps, new Map([[1, 'closed']]), from)).toEqual([{ n: 1, start: 'yes', moves: [[S - 5 * H, 'yes', 'closed']] }]);
    // One with no step stands where it is; a done one with no step is not shown.
    expect(issueMoves([issue(), issue({ n: 2, type: 'completed' })], {}, new Map([[1, 'start'], [2, 'closed']]), from)).toEqual([{ n: 1, start: 'start', moves: [] }]);
  });

  it('moves an issue only to stages of the map', () => {
    for (const film of [false, true]) {
      for (const k of ['filed', 'handed', 'taken', 'reopened', 'merged', 'closed']) expect(STAGES).toContain(stageAfter({ at: 0, k }, film));
      for (const dec of ['merge', 'waits', 'none']) expect(STAGES).toContain(stageAfter({ at: 0, k: 'fix', dec }, film));
    }
    expect(stageAfter({ at: 0, k: 'plan' }, false)).toBeNull();
    expect(stageAfter({ at: 0, k: 'state', st: 'Backlog' }, false)).toBeNull();
  });

  it('takes a video along the lines, and leaves it on YouTube while a new film is made', () => {
    expect(videoMoves('fn', 'yo')).toEqual([['film', 'tube']]);
    expect(videoMoves('yo', 'n')).toEqual([['tube', '']]);
    expect(videoMoves('lx', 'cx')).toEqual([['look', 'change']]);
    expect(videoMoves('n', 'ln')).toEqual([['film', 'look']]);
    expect(videoMoves('yx', 'n')).toEqual([['tube', 'youtube']]);
    expect(videoMoves('n', 'fn')).toEqual([['', 'film']]);
  });

  it('knows which videos were not on YouTube, and when the first film of one came up', () => {
    const videos = {
      videos: [{ tutorial: 'a', language: 'en', title: 'A' }, { tutorial: 'b', language: 'tl', title: 'B' }],
      stages: { codes: ['n', 'yx'], lines: { film: [], look: [], person: [], change: [], test: [], tube: [[1, null]] }, up: { now: [0], old: [], none: [1] }, settings: SETTING_DEFAULTS }
    } as unknown as Videos;
    const { past, live } = stageMapData(facts({}), [], videos, { from, start: [['a', 'en', from - 5, 'yx'], ['b', 'tl', from - 5, 'fx']], moves: [['a', 'en', S - H, 'n'], ['b', 'tl', S - 2 * H, 'yx']] }, NOW);
    expect(live.notUp).toMatchObject({ tube: 1, film: 0 });
    expect(live.youtube.none).toBe(1);
    const places = new Places(past!);
    places.goTo(past!.from);
    expect(places.notUp).toBe(2);
    expect(places.counts()).toMatchObject({ tube: { videos: 1, notUp: 1 }, film: { videos: 1, notUp: 1 } });
    places.goTo(past!.now);
    expect(places.notUp).toBe(1);
    expect(places.counts()).toMatchObject({ tube: { videos: 1, notUp: 1 } });
    expect(places.counts().youtube).toEqual({ videos: 1, issues: 0 });
  });

  it('ends where the page is now', () => {
    const videos = { videos: [{ tutorial: 'a', language: 'en', title: 'A' }, { tutorial: 'b', language: 'fr', title: 'B' }], stages: { codes: ['ln', 'x'], lines: { film: [], look: [[0, null]], person: [], change: [], test: [], tube: [] }, up: { now: [0], old: [], none: [1] }, settings: SETTING_DEFAULTS } } as unknown as Videos;
    const { past, live } = stageMapData(facts({ issues: [issue()] }), [], videos, { from, start: [['a', 'en', from - 5, 'fn']], moves: [['a', 'en', S - H, 'yn']] }, NOW);
    expect(live.videos).toMatchObject({ look: 1, youtube: 1 });
    expect(live.notUp).toMatchObject({ look: 0, tube: 0 });
    expect(live.set).toBeUndefined();
    const more = { ...videos, stages: { ...videos.stages!, settings: { ...SETTING_DEFAULTS, lookFilms: 100, setAt: 'x' } } };
    expect(stageMapData(facts({}), [], more, null, NOW).live.set).toEqual({ look: { max: 100 } });
    expect(past!.notUp).toEqual([[1, null]]);
    expect(past!.items).toEqual(['A (en)', 'B (fr)', 'LAN-1']);
    expect(past!.videos).toBe(2);
    const places = new Places(past!);
    places.goTo(past!.now);
    expect(places.counts()).toEqual({ youtube: { videos: 1, issues: 0 }, look: { videos: 1, issues: 0 }, start: { videos: 0, issues: 1 } });
  });
});
