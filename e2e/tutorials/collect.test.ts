import { describe, expect, it } from 'vitest';
import { collect, COLLECT_DAYS, type Collect } from './collect';
import type { StatusEntry } from './test-films';
import type { Cause } from './why';

const AT = Date.parse('2026-12-26T20:00:00Z');
const ago = (days: number) => new Date(AT - days * 24 * 3600_000).toISOString();
const screen: Cause = { kind: 'screen', steps: [2], screens: ['my_work'], changes: [] };
const read = { look: 'a', script: 'b', frame: 'c', plays: 'd' };
const ask = (over: Partial<Collect> = {}) => collect({ causes: [screen], filmedAt: ago(3), now: read, open: false, at: AT, days: 14, ...over });
const held = (over: Partial<StatusEntry> = {}): StatusEntry => ({ tutorial: 'x', title: 'X', tonight: 'held', film: null, why: [], slots: [], checked: [], held: ['Words are cut off.'], at: ago(2), read, ...over });

describe('when a video whose screens changed is filmed again (collect.ts)', () => {
  it('takes the days from the approved flow', () => {
    expect(COLLECT_DAYS).toBeGreaterThanOrEqual(1);
  });

  it('lets the changes to its screens collect while its film is young, and films it one time after that', () => {
    expect(ask()).toEqual({ act: 'waits', until: ago(-11) });
    expect(ask({ causes: [{ kind: 'frame' }, screen] })).toMatchObject({ act: 'waits' });
    expect(ask({ filmedAt: ago(14) })).toEqual({ act: 'film' });
  });

  it('films at once a video with no film, a change to what it says, and one whose problem waits for its next film', () => {
    expect(ask({ causes: [{ kind: 'new' }], filmedAt: undefined })).toEqual({ act: 'film' });
    expect(ask({ causes: [{ kind: 'script', changes: [] }, screen] })).toEqual({ act: 'film' });
    expect(ask({ open: true })).toEqual({ act: 'film' });
  });

  it('makes no second film of a held video that reads the same, and films it as soon as it reads another way', () => {
    expect(ask({ last: held(), filmedAt: ago(30) })).toEqual({ act: 'held' });
    expect(ask({ last: held(), filmedAt: ago(30), open: true })).toEqual({ act: 'held' });
    // A test film that was held says how it read in `testFilm`.
    expect(ask({ last: held({ read: undefined, testFilm: { pr: 1, merge: 'm', run: 2, ...read } } as Partial<StatusEntry>) })).toEqual({ act: 'held' });
    expect(ask({ last: held(), now: { ...read, look: 'other' } })).toEqual({ act: 'film' });
    expect(ask({ last: held(), now: { ...read, script: 'other' } })).toEqual({ act: 'film' });
    // The code that moves the light changed: a film held for its light can pass now.
    expect(ask({ last: held(), now: { ...read, plays: 'other' } })).toEqual({ act: 'film' });
    expect(ask({ last: held({ at: ago(15) }) })).toEqual({ act: 'film' });
    // A film held before the status kept how it read: filmed one more time.
    expect(ask({ last: held({ read: undefined } as Partial<StatusEntry>) })).toEqual({ act: 'film' });
  });
});
