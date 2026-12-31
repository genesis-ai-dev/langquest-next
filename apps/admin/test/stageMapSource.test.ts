import { describe, expect, it } from 'vitest';
import { NO_LIVE } from '../map/checks';
import { Places } from '../map/moves';
import { SETTING_DEFAULTS } from '../../../server/tutorialStages';
import { TODAY } from '../map/today';
import type { FixPr } from '../src/sources/fixes';
import { agentStage, issueMoves, rulesOf, sourceOf, stageAfter, stageMapData, videoMoves, type MapIssue, type StageFacts } from '../src/sources/stageMap';
import type { IssueFacts } from '../../../server/issueWay';
import type { Videos } from '../src/sources/videos';

const NOW = Date.UTC(2026, 11, 23, 17), S = NOW / 1000, H = 3600;
const issue = (over: Partial<MapIssue> = {}): MapIssue => ({ n: 1, state: 'Backlog', type: 'backlog', made: S - 500 * H, ...over });
const facts = (over: Partial<StageFacts> = {}): StageFacts => ({ issues: [], steps: {}, used: {}, did: { tries: 0, tried: 0, ready: 0, nofix: 0, back: 0 }, live: 0, mergeHours: [], ...over });
const pr = (over: Partial<FixPr>): FixPr => ({ number: 7, title: 'x', url: 'https://github.com/x', state: 'open', mergedAt: null, issues: ['LAN-1'], ...over });
const STAGES = new Set<string>(TODAY.stages.map((s) => s.id));
/** The one rule over the same issues (server/issueWay.ts); more: what its facts say of an issue that the map does not draw. */
const rules = (issues: MapIssue[], more: Record<number, Partial<IssueFacts>> = {}) => rulesOf(issues.map(({ pr: _pr, ...i }) => ({ ...i, ...more[i.n] })), S);

describe('where an issue is', () => {
  it('knows where an issue came from', () => {
    expect(sourceOf({ title: 'Tutorial feedback' })).toBe('film');
    expect(sourceOf({ title: 'Nightly' })).toBe('night');
    expect(sourceOf({ kinds: ['error', 'email'] })).toBe('sent');
    expect(sourceOf({ kinds: ['error'] })).toBe('failure');
    expect(sourceOf({})).toBe('person');
  });

  // Which stage an issue is at: server/issueWay.test.ts. The map draws that answer, and has each of its stages.
  it('has every stage that the one rule can say', () => {
    const pull = { n: 7, state: 'open' as const }, says: Partial<IssueFacts>[] = [{}, { asked: 'person' }, { pulls: [pull] }, { pulls: [{ ...pull, auto: true }] }, { pulls: [{ ...pull, mergesAt: S + H }] }, { state: 'Verifying', type: 'started' },
      { title: 'Tutorial feedback', film: {} }, { film: { decision: 'accepted' } }, { next: 'never' }, { state: 'Live', type: 'completed' }, { state: 'Canceled', type: 'canceled' }];
    const got = says.map((more) => rules([issue()], { 1: more }).get(1)!.stage);
    expect(got).toEqual(['start', 'fix', 'yes', 'merge', 'day', 'live', 'vperson', 'change', 'answer', 'closed', 'canceled']);
    for (const stage of got) expect(STAGES, stage).toContain(stage);
  });

  it('leaves out an issue that the list of issues does not have', () => {
    expect(stageMapData(facts({ issues: [issue(), issue({ n: 2 })] }), rules([issue()]), [], null, null, NOW).live.issues).toEqual({ start: { person: [1] } });
  });

  it('gives the page its numbers, only at stages that the map has', () => {
    const issues = [issue({ kinds: ['error'] }), issue({ n: 2 }), issue({ n: 3, state: 'Live', type: 'completed', pr: 9 })];
    const { live } = stageMapData(facts({
      issues,
      used: { 'fix team': 10.004, 'fix team: web researcher': 2, 'fix reviewer': 1, 'phone tests': 3 }, mergeHours: [1, 2, 60, 80, 400], live: 1, did: { tries: 3, tried: 1, ready: 1, nofix: 2, back: 0 }
    }), rules(issues, { 1: { queue: 'new' } }), [pr({ number: 9, issues: ['LAN-3'] })], null, null, NOW);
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
    const i = issue({ kinds: ['error'], made: S - 10 * H });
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
    const { past, live } = stageMapData(facts({}), rules([]), [], videos, { from, start: [['a', 'en', from - 5, 'yx'], ['b', 'tl', from - 5, 'fx']], moves: [['a', 'en', S - H, 'n'], ['b', 'tl', S - 2 * H, 'yx']] }, NOW);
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
    const { past, live } = stageMapData(facts({ issues: [issue()] }), rules([issue()]), [], videos, { from, start: [['a', 'en', from - 5, 'fn']], moves: [['a', 'en', S - H, 'yn']] }, NOW);
    expect(live.videos).toMatchObject({ look: 1, youtube: 1 });
    expect(live.notUp).toMatchObject({ look: 0, tube: 0 });
    expect(live.set).toBeUndefined();
    const more = { ...videos, stages: { ...videos.stages!, settings: { ...SETTING_DEFAULTS, lookFilms: 100, setAt: 'x' } } };
    expect(stageMapData(facts({}), rules([]), [], more, null, NOW).live.set).toEqual({ look: { max: 100 } });
    expect(past!.notUp).toEqual([[1, null]]);
    expect(past!.items).toEqual(['A (en)', 'B (fr)', 'LAN-1']);
    expect(past!.videos).toBe(2);
    const places = new Places(past!);
    places.goTo(past!.now);
    expect(places.counts()).toEqual({ youtube: { videos: 1, issues: 0 }, look: { videos: 1, issues: 0 }, start: { videos: 0, issues: 1 } });
  });
});
