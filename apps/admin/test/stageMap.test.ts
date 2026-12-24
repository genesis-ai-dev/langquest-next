import { describe, expect, it, vi } from 'vitest';
import { builtInIdeas } from '../map/builtIn';
import { findingsOf, NO_LIVE, type Live } from '../map/checks';
import { copyOf, isMap, placed, stageOf, type Exit, type StageMap } from '../map/model';
import { movesPerHour, Places, wayBetween, type Past } from '../map/moves';
import { applySteps, difference, mapForClaude, type Step } from '../map/steps';
import { TODAY } from '../map/today';

// A map that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

const change = (steps: Step[], map: StageMap = TODAY) => {
  const applied = applySteps(map, steps);
  if (applied.refused !== undefined) throw new Error(applied.refused);
  return applied.map;
};
const refused = (steps: Step[]) => applySteps(TODAY, steps).refused;
const bad = (map: StageMap, live?: Live) => findingsOf(map, live).filter((f) => f.bad).map((f) => f.text);

/** Numbers of a busy week. */
const BUSY: Live = {
  issues: { yes: { failure: [1, 2, 3], film: [4, 5, 6, 7, 8, 9, 10, 11] }, start: { person: Array.from({ length: 31 }, (_, i) => 100 + i) }, fix: { failure: [200, 201] } },
  videos: { vperson: 33, look: 200, tube: 9 }, youtube: { now: 500, old: 200, none: 9 },
  cost: { fix: 300, gone: 160 }, used: 900, days: 7, facts: {}, doneFixes: [20, 21]
};

describe('the map of today', () => {
  it('is a whole map in which nothing must change', () => {
    expect(isMap(TODAY)).toBe(true);
    expect(bad(TODAY)).toEqual([]);
    expect(bad(TODAY, BUSY)).toEqual([]);
  });

  it('reads as one text for Claude, with what waits', () => {
    const text = mapForClaude(TODAY, BUSY);
    expect(text).toContain('A person starts the work');
    expect(text.length).toBeLessThan(40_000);
    expect(mapForClaude(TODAY, { ...BUSY, notUp: { tube: 4, look: 0 } })).toContain('"videosThatWait":9,"ofThemNotOnYouTubeAtAll":4');
  });
});

describe('the steps that change a map', () => {
  it('refuse a merge with no test, and leave the map as it was', () => {
    const before = JSON.stringify(TODAY);
    expect(refused([{ op: 'connect', stage: 'fix', exit: 'out', to: 'merge' }])).toMatch(/test/);
    expect(JSON.stringify(TODAY)).toBe(before);
  });

  it('refuse all steps when one is wrong', () => {
    expect(refused([{ op: 'edit_stage', id: 'fix', name: 'Repair' }, { op: 'connect', stage: 'merge', exit: 'ok', to: 'nochange' }])).toBeTruthy();
    expect(refused([{ op: 'toString' }])).toBeTruthy();
    expect(refused([null as unknown as Step])).toBeTruthy();
  });

  it('put a new check into a line', () => {
    const map = change([
      { op: 'add_stage', id: 'small', kind: 'check', name: 'Can Claude do it?', after: 'who', exits: [{ id: 'y', label: 'yes', to: 'fix' }, { id: 'n', label: 'no', to: 'start' }], rules: [{ to: 'y', any: ['It is one text'] }], otherwise: 'n' },
      { op: 'connect', stage: 'who', exit: 'person', to: 'small' }
    ]);
    expect(bad(map)).toEqual([]);
    expect(difference(TODAY, map)).toMatchObject({ added: new Set(['small']), changed: new Set(['who']) });
  });

  it('keep a locked rule', () => {
    const map = change([{ op: 'set_rules', stage: 'may', rules: [{ to: 'alone', any: ['always'] }], otherwise: 'alone' }]);
    const locked = TODAY.stages.find((s) => s.id === 'may')!.rules!.flatMap((g) => g.any.filter((r) => r.locked).map((r) => r.text));
    expect(locked.length).toBeGreaterThan(0);
    expect(stageOf(map, 'may')!.rules!.flatMap((g) => g.any.map((r) => r.text))).toEqual(expect.arrayContaining(locked));
  });

  it('put the exits of a stage in another order, with their lines', () => {
    const exits = (map: StageMap) => stageOf(map, 'look')!.exits.map((e) => e.id);
    expect(exits(TODAY)).toEqual(['video', 'ask', 'app']);
    const map = change([{ op: 'order_exits', stage: 'look', exits: ['app'] }]);
    expect(exits(map)).toEqual(['app', 'video', 'ask']);
    for (const e of stageOf(TODAY, 'look')!.exits) expect(stageOf(map, 'look')!.exits.find((x) => x.id === e.id)!.to).toBe(e.to);
    expect(difference(TODAY, map).changed).toEqual(new Set(['look']));
    expect(difference(TODAY, map).text.join(' ')).toContain('the exits are now in this order');
    expect(refused([{ op: 'order_exits', stage: 'look', exits: ['none'] }])).toBeTruthy();
  });

  it('put a held exit where the pointer is, also between exits of other heights', () => {
    const [video, ask, app] = stageOf(TODAY, 'look')!.exits as [Exit, Exit, Exit];
    const others = [{ exit: video, h: 20 }, { exit: ask, h: 40 }];
    const at = (y: number) => placed(others, app, y).map((e) => e.id).join(' ');
    expect([-50, 9, 11, 39, 41, 500].map(at)).toEqual(['app video ask', 'app video ask', 'video app ask', 'video app ask', 'video ask app', 'video ask app']);
  });

  it('add new kinds of stages, areas and limits', () => {
    const map = change([
      { op: 'add_kind', id: 'partner', name: 'Partner', like: 'person', about: 'A partner answers', fields: [{ key: 'org', label: 'Which partner', type: 'text' }] },
      { op: 'add_area', id: 'research', name: 'Research' },
      { op: 'add_stage', id: 'p1', kind: 'partner', name: 'A partner agrees', area: 'research', settings: { org: 'A' } },
      { op: 'add_limit', from: { area: 'issues' }, to: { area: 'research' }, why: 'No.' }
    ]);
    expect(isMap(map)).toBe(true);
    expect(applySteps(map, [{ op: 'connect', stage: 'start', exit: 'ok', to: 'p1' }]).refused).toBeTruthy();
  });
});

describe('the checks', () => {
  it('find a circle that nothing stops', () => {
    const map = change([{ op: 'edit_stage', id: 'fix', settings: { tries: '' } }]);
    expect(bad(map).join(' ')).toMatch(/for ever/);
  });

  it('find work that can never finish', () => {
    const map = copyOf(TODAY);
    for (const e of stageOf(map, 'live')!.exits) e.to = 'merge';
    for (const e of stageOf(map, 'merge')!.exits) e.to = 'live';
    expect(findingsOf(map).some((f) => f.bad && f.key.endsWith(':stuck'))).toBe(true);
  });

  it('name the stages where much waits and nobody is reminded', () => {
    expect(findingsOf(TODAY, BUSY).filter((f) => f.key.endsWith(':reminder')).map((f) => f.stage).sort()).toEqual(['start', 'vperson', 'yes']);
  });
});

describe('the suggestions from the numbers', () => {
  it('each work alone and all together', () => {
    const ideas = builtInIdeas(TODAY, BUSY);
    expect(ideas).toHaveLength(4);
    for (const idea of ideas) expect(bad(change(idea.steps)), idea.title).toEqual([]);
    expect(bad(ideas.reduce((map, idea) => change(idea.steps, map), copyOf(TODAY)))).toEqual([]);
  });

  it('are none when nothing waits, and go when the map has them', () => {
    expect(builtInIdeas(TODAY, NO_LIVE)).toEqual([]);
    const all = builtInIdeas(TODAY, BUSY);
    const map = all.reduce((m, idea) => change(idea.steps, m), copyOf(TODAY));
    expect(builtInIdeas(map, BUSY)).toEqual([]);
  });
});

describe('the replay', () => {
  const past: Past = {
    from: 0, now: 7200, videos: 1, items: ['A video', 'LAN-1'], start: [[0, 'film'], [0, 'youtube'], [1, 'fix']],
    moves: [[100, 0, 'film', 'look'], [4000, 1, 'fix', 'tests'], [5000, 1, 'tests', 'may']]
  };

  it('knows who is where at each time, forwards and back', () => {
    const places = new Places(past);
    expect(places.goTo(100)).toHaveLength(1);
    expect(places.counts()).toEqual({ look: { videos: 1, issues: 0 }, youtube: { videos: 1, issues: 0 }, fix: { videos: 0, issues: 1 } });
    expect(places.goTo(7200)).toHaveLength(2);
    expect(places.counts().may).toEqual({ videos: 0, issues: 1 });
    expect(places.goTo(50)).toEqual([]);
    expect(places.counts().film).toEqual({ videos: 1, issues: 0 });
  });

  it('counts the moves of each hour', () => { expect(movesPerHour(past)).toEqual([1, 2]); });

  it('finds the lines that a dot follows, also through stages in between', () => {
    expect(wayBetween(TODAY, 'film', 'right')).toEqual(['film/out']);
    expect(wayBetween(TODAY, 'film', 'look')).toEqual(['film/out', 'right/bad']);
    expect(wayBetween(TODAY, 'closed', 'fix')).toBeNull();
    expect(wayBetween(TODAY, 'fix', 'fix')?.length).toBeGreaterThan(1);
  });
});
