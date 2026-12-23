import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { VR_LOGIC } from '../src/pageVideoReplay';
import { placeCode, STAGES, videoPlaces, type StageKey } from '../src/sources/videoStages';

// The slider over the last 72 hours of the tutorial videos' map
// (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md).

type Track = [number, string][];
type Lines = Record<StageKey, [number, number][]>;
/** The page's own logic, as it runs there (pageVideoReplay.ts VR_LOGIC). */
const logic = new Function(`${VR_LOGIC}; return { vrTracks, vrPlace, vrStages, vrWays, vrHours, vrAlong };`)() as {
  vrTracks: (h: { from: number; start?: unknown[]; moves?: unknown[] }, videos: { tutorial: string; language: string }[], codes: string[], now: number) => Track[];
  vrPlace: (t: Track, at: number) => { code: string; since: Record<string, number> };
  vrStages: (t: Track[], at: number) => { lines: Lines; up: Record<'now' | 'old' | 'none', number[]>; codes: string[] };
  vrWays: (was: string, is: string) => [string, string][];
  vrHours: (t: Track[], from: number, now: number) => number[];
  vrAlong: (way: number[][], k: number) => number[];
};
const videos = [{ tutorial: 'a', language: 'en' }, { tutorial: 'a', language: 'es' }];
const code = fc.tuple(fc.subarray([...STAGES]), fc.constantFrom('now' as const, 'old' as const, 'none' as const)).map(([lines, up]) => placeCode(lines, up));

describe('a video\'s place', () => {
  it('is a letter for each line it waits in, then what YouTube has', () => {
    expect(placeCode(['tube', 'film', 'look'], 'old')).toBe('flyo');
    expect(placeCode([], 'now')).toBe('n');
    expect(placeCode(['person'], 'none')).toBe('px');
  });

  it('is not kept for a language whose nightly state could not be read, so a failed read is no move', () => {
    const board = { videos, languages: [{ language: 'en', statusAt: '2026-12-22T08:00:00Z' }, { language: 'es', statusAt: null }], stages: { codes: ['lo', 'n'] } };
    expect(videoPlaces(board)).toEqual([['a', 'en', 'lo']]);
    expect(videoPlaces({ videos, languages: board.languages })).toEqual([]);
  });
});

describe('the videos in the past', () => {
  const h = { from: 1000, start: [['a', 'en', 500, 'lyo'], ['gone', 'en', 500, 'n']], moves: [['a', 'en', 2000, 'cyo'], ['a', 'es', 3000, 'n']] };

  it('are where the records say at that time, and end where the page has them now', () => {
    const t = logic.vrTracks(h, videos, ['tyo', 'n'], 9000);
    expect(t).toEqual([[[500, 'lyo'], [2000, 'cyo'], [9000, 'tyo']], [[3000, 'n']]]);
    expect(logic.vrStages(t, 1500).lines).toMatchObject({ look: [[0, 500]], tube: [[0, 500]], change: [], test: [] });
    // Still in YouTube's line since the start, and in Claude's since its move.
    expect(logic.vrStages(t, 2500).lines).toMatchObject({ look: [], change: [[0, 2000]], tube: [[0, 500]] });
    expect(logic.vrStages(t, 9000)).toMatchObject({ lines: { test: [[0, 9000]] }, up: { now: [1], old: [0], none: [] }, codes: ['tyo', 'n'] });
  });

  it('that are not on YouTube stand first in each line, as on the map now', () => {
    const t = logic.vrTracks({ from: 1000, start: [['a', 'en', 500, 'lo'], ['a', 'es', 800, 'lx']] }, videos, ['lo', 'lx'], 9000);
    expect(logic.vrStages(t, 2000).lines.look).toEqual([[1, 800], [0, 500]]);
  });

  it('stand where they are now when the records do not know them', () => {
    expect(logic.vrTracks({ from: 1000 }, videos, ['fx', 'n'], 9000)).toEqual([[[1000, 'fx']], [[1000, 'n']]]);
  });

  it('are each on YouTube\'s panel once at any time, and the end is the page\'s now (any moves)', () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: 1001, max: 8999 }), code), { maxLength: 8 }), code, code, fc.integer({ min: 0, max: 9000 }), (moves, first, last, at) => {
      const t = logic.vrTracks({ from: 1000, start: [['a', 'en', 900, first]], moves: [...moves].sort((a, b) => a[0] - b[0]).map(([m, c]) => ['a', 'en', m, c]) }, videos, [last, 'n'], 9000);
      const st = logic.vrStages(t, at);
      expect([...st.up.now, ...st.up.old, ...st.up.none].sort()).toEqual([0, 1]);
      expect(logic.vrPlace(t[0]!, 9000).code).toBe(last);
    }));
  });
});

describe('the way a square flies', () => {
  it('goes from the stage it left to the stage it came to', () => {
    expect(logic.vrWays('lo', 'co')).toEqual([['look', 'change']]);
    expect(logic.vrWays('po', 'pyo')).toEqual([['box:film', 'tube']]);
    expect(logic.vrWays('yo', 'n')).toEqual([['tube', 'up']]);
    expect(logic.vrWays('fo', 'lyo')).toEqual([['film', 'look'], ['box:film', 'tube']]);
    expect(logic.vrWays('n', 'fo')).toEqual([['up', 'film']]);
    expect(logic.vrWays('n', 'o')).toEqual([]);
  });

  it('brings a square to each line it came to and takes one from each it left (any places)', () => {
    fc.assert(fc.property(code, code, (was, is) => {
      const ways = logic.vrWays(was, is), count = (s: string, other: string) => [...s].filter((c) => !'nox'.includes(c) && !other.includes(c)).length;
      expect(ways.filter(([, to]) => to !== 'up').length).toBe(count(is, was));
      expect(ways.filter(([from]) => from !== 'up' && !from.startsWith('box:')).length).toBe(count(was, is));
    }));
  });

  it('starts and ends at its two places, and passes the box', () => {
    const way = [[0, 0], [100, 0], [100, 50]];
    expect(logic.vrAlong(way, 0)).toEqual([0, 0]);
    expect(logic.vrAlong(way, 1)).toEqual([100, 50]);
    expect(logic.vrAlong(way, 0.5)).toEqual([75, 0]);
    expect(logic.vrAlong([[5, 5], [5, 5]], 0.3)).toEqual([5, 5]);
  });

  it('counts each move in its hour', () => {
    expect(logic.vrHours([[[0, 'n'], [3600, 'o'], [7300, 'n']], [[0, 'n']]], 0, 10800)).toEqual([0, 1, 1]);
  });
});
