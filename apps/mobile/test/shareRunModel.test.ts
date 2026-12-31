import { describe, expect, it } from 'vitest';
import {
  movedAnything, NEARBY_RUN_LEVEL_MS, NEARBY_RUN_MAX_MS, NEARBY_RUN_QUIET_MS, runAfter, runEndsOnline, runOver, runShown, runStarted, runTakes, runUntil, type ShareRun
} from '../src/nearby/shareRunModel';

/**
 * A share a person tapped for on Share nearby (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, plan 15.24).
 * Why: Meeting was a switch a person had to remember to turn off and to turn on together; a tapped share ends itself
 * once there is nothing left to do with the teammates it was for, and never runs the battery down for nobody.
 */

const T0 = 1_000_000;

describe('a share a person tapped for', () => {
  it('starts for the teammates the card names, once each, with nothing heard yet', () => {
    expect(runStarted('keep', ['k1', 'k1', 'k2'], T0)).toEqual({ card: 'keep', keys: ['k1', 'k2'], started: T0, lastMoved: null, levelSince: null, sharing: false, done: [] });
  });

  // The starting guesses: ten quiet minutes, two once up to date, thirty at most.
  it('ends ten minutes after it began when nothing moves, and ten after the last session that moved anything', () => {
    expect([NEARBY_RUN_QUIET_MS, NEARBY_RUN_LEVEL_MS, NEARBY_RUN_MAX_MS]).toEqual([10 * 60_000, 2 * 60_000, 30 * 60_000]);
    const r = runStarted('recordings', ['k1'], T0);
    expect(runUntil(r)).toBe(T0 + NEARBY_RUN_QUIET_MS);
    const moved = runAfter(runAfter(r, { t: 'session' }, T0 + 60_000), { t: 'ended', key: 'k1', moved: true, workDone: false }, T0 + 5 * 60_000);
    expect(runUntil(moved)).toBe(T0 + 5 * 60_000 + NEARBY_RUN_QUIET_MS);
    // A session that moved nothing leaves the clock where it was.
    const idle = runAfter(runAfter(moved, { t: 'session' }, T0 + 6 * 60_000), { t: 'ended', key: 'k1', moved: false, workDone: false }, T0 + 7 * 60_000);
    expect(runUntil(idle)).toBe(T0 + 5 * 60_000 + NEARBY_RUN_QUIET_MS);
  });

  it('ends two minutes after it is up to date with every teammate it was for, and not before the last of them', () => {
    const r = runStarted('all', ['k1', 'k2'], T0);
    const one = runAfter(r, { t: 'ended', key: 'k1', moved: true, workDone: true }, T0 + 60_000);
    expect(one.done).toEqual(['k1']);
    expect(one.levelSince).toBeNull();
    // A teammate it was not for changes nothing.
    expect(runAfter(one, { t: 'ended', key: 'k9', moved: true, workDone: true }, T0 + 90_000).done).toEqual(['k1']);
    const both = runAfter(one, { t: 'ended', key: 'k2', moved: true, workDone: true }, T0 + 2 * 60_000);
    expect(both.levelSince).toBe(T0 + 2 * 60_000);
    expect(runUntil(both)).toBe(T0 + 2 * 60_000 + NEARBY_RUN_LEVEL_MS);
    // A new session puts the wait off until it ends.
    expect(runAfter(both, { t: 'session' }, T0 + 3 * 60_000)).toMatchObject({ sharing: true, levelSince: null });
  });

  it('counts the room up to date with everyone in range as up to date', () => {
    const r = runAfter(runStarted('keep', ['k1'], T0), { t: 'level' }, T0 + 30_000);
    expect(r.levelSince).toBe(T0 + 30_000);
    expect(runAfter(r, { t: 'level' }, T0 + 60_000).levelSince).toBe(T0 + 30_000);
  });

  it('never ends while a session is under way, and ends at thirty minutes at most once none is', () => {
    let r: ShareRun = runStarted('recordings', ['k1'], T0);
    for (let m = 1; m < 40; m += 5) r = runAfter(runAfter(r, { t: 'session' }, T0 + m * 60_000), { t: 'ended', key: 'k1', moved: true, workDone: false }, T0 + (m + 4) * 60_000);
    expect(runUntil(r)).toBe(T0 + NEARBY_RUN_MAX_MS);
    const busy = runAfter(r, { t: 'session' }, T0 + NEARBY_RUN_MAX_MS - 1);
    expect(runOver(busy, T0 + NEARBY_RUN_MAX_MS + 60_000)).toBe(false);
    expect(runOver(runAfter(busy, { t: 'stopped' }, T0 + NEARBY_RUN_MAX_MS + 60_000), T0 + NEARBY_RUN_MAX_MS + 60_000)).toBe(true);
    expect(runOver(null, T0)).toBe(false);
  });

  it('takes only the teammates it was tapped for whatever their certificate\'s age', () => {
    const r = runStarted('keep', ['k1'], T0);
    expect(runTakes(r, 'k1')).toBe(true);
    expect(runTakes(r, 'k2')).toBe(false);
    expect(runTakes(null, 'k1')).toBe(false);
  });

  it('counts a session as moving anything when events, recordings or the library\'s files went either way', () => {
    const none = { got: { events: 0 }, sent: { events: 0 }, files: { got: 0, served: 0 }, libraryFiles: { got: 0 } };
    expect(movedAnything(none as never)).toBe(false);
    expect(movedAnything({ ...none, sent: { events: 1 } } as never)).toBe(true);
    expect(movedAnything({ ...none, files: { got: 0, served: 2 } } as never)).toBe(true);
    expect(movedAnything({ ...none, libraryFiles: { got: 3 } } as never)).toBe(true);
  });

  // Carl's test, 2026-12-21: with both phones back on the internet, "Sharing at full speed" stayed up for minutes. The
  // radios had stopped; nothing told the share.
  it('is over once the phone has internet and no session is under way, and not before', () => {
    const r = runStarted('recordings', ['k1'], T0);
    expect(runEndsOnline(r, { offline: true })).toBe(false);
    expect(runEndsOnline(r, { offline: false })).toBe(true);
    // A session under way finishes first, as the room lets it (`offlineForSharing`).
    const sharing = runAfter(r, { t: 'session' }, T0 + 1_000);
    expect(runEndsOnline(sharing, { offline: false })).toBe(false);
    expect(runEndsOnline(runAfter(sharing, { t: 'ended', key: 'k1', moved: true, workDone: false }, T0 + 2_000), { offline: false })).toBe(true);
    expect(runEndsOnline(null, { offline: false })).toBe(false);
  });

  it('is not shown online but for a session finishing, and shows again when the internet goes within the minute', () => {
    const r = runStarted('recordings', ['k1'], T0);
    expect([runShown(r, { offline: true }), runShown(r, { offline: false }), runShown(null, { offline: true })]).toEqual([true, false, false]);
    expect(runShown(runAfter(r, { t: 'session' }, T0 + 1_000), { offline: false })).toBe(true);
  });
});
