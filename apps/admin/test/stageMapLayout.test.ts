import { describe, expect, it } from 'vitest';
import { layoutDifference, placesOf, sameProcess, withLayout } from '../map/layout';
import { copyOf, stageOf, type StageMap } from '../map/model';
import { processDifferences } from '../map/request';
import { TODAY } from '../map/today';

const change = (map: StageMap, by: (map: StageMap) => void) => { const next = copyOf(map); by(next); return next; };
const moved = change(TODAY, (map) => {
  stageOf(map, 'fix')!.x += 40;
  stageOf(map, 'fix')!.y = -30;
  stageOf(map, 'who')!.exits[0]!.shape = { leave: 'right', enter: 'left', bends: [{ at: 500 }] };
  stageOf(map, 'look')!.exits.reverse();
});
/** As the page keeps it, and as the database gives it back: with its keys in another order. */
const kept = (map: StageMap, from = TODAY): StageMap => ({ stages: map.stages.map((s) => Object.fromEntries(Object.entries(s).reverse())), placedFrom: placesOf(from), ...Object.fromEntries(Object.entries(map).reverse()) }) as unknown as StageMap;

describe('layout and process', () => {
  it('sees that places, the way of a line and the order of exits are not the process', () => {
    expect(sameProcess(TODAY, moved)).toBe(true);
    expect(processDifferences(TODAY, moved)).toEqual([]);
    expect(layoutDifference(TODAY, moved)).toEqual({ words: ['1 stage', '1 line', '1 list of exits'], stages: ['fix', 'who', 'look'] });
  });

  it.each<[string, (map: StageMap) => void]>([
    ['a name', (m) => { stageOf(m, 'fix')!.name += '!'; }],
    ['a setting', (m) => { stageOf(m, 'fix')!.settings['tries'] = '9'; }],
    ['where an exit goes', (m) => { stageOf(m, 'who')!.exits[0]!.to = null; }],
    ['a stage less', (m) => { m.stages.pop(); }],
    ['another area', (m) => { stageOf(m, 'fix')!.area = 'videos'; }]
  ])('sees that %s is the process', (_, by) => {
    expect(sameProcess(TODAY, change(moved, by))).toBe(false);
  });
});

describe('the team\'s layout of today\'s map', () => {
  it('goes on today\'s map, and nothing else does', () => {
    const map = withLayout(TODAY, kept(moved));
    expect(sameProcess(TODAY, map)).toBe(true);
    expect(placesOf(map)).toEqual(placesOf(moved));
    expect(withLayout(TODAY, undefined)).toEqual(TODAY);
  });

  it('stays when a pull request changes the process, and gives way where the pull request changed the places', () => {
    const next = change(TODAY, (m) => { stageOf(m, 'tests')!.x += 100; stageOf(m, 'who')!.exits[0]!.to = 'start'; stageOf(m, 'live')!.name = 'New name'; });
    const saved = kept(change(moved, (m) => { stageOf(m, 'tests')!.x -= 70; }));
    const map = withLayout(next, saved);
    expect(sameProcess(next, map)).toBe(true);
    expect(stageOf(map, 'fix')).toMatchObject({ x: stageOf(moved, 'fix')!.x, y: -30 });
    expect(stageOf(map, 'tests')!.x).toBe(stageOf(next, 'tests')!.x);
    // The line goes to another stage now, so its old shape says nothing.
    expect(stageOf(map, 'who')!.exits[0]!.shape).toEqual(stageOf(TODAY, 'who')!.exits[0]!.shape);
  });
});
