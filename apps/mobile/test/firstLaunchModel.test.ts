import { describe, expect, it } from 'vitest';
import { afterWait, FIRST_LAUNCH_WAIT_MS, lookedOnThisBuild, storeBuildOf, waitsForUpdate } from '../src/appVersion/firstLaunchModel';

// The first launch after install waits a few seconds for the latest OTA
// update, and no other launch waits (firstLaunchModel.ts, decisions.md 153).

const first = { web: false, dev: false, updatesEnabled: true, embedded: true, looked: false };

describe('the first launch after install', () => {
  it('waits on a phone running the code built into the app, once', () => {
    expect(waitsForUpdate(first)).toBe(true);
    expect(waitsForUpdate({ ...first, looked: true })).toBe(false);
  });

  it('never waits in a browser, in development, without OTA updates, or once an update runs', () => {
    expect(waitsForUpdate({ ...first, web: true })).toBe(false);
    expect(waitsForUpdate({ ...first, dev: true })).toBe(false);
    expect(waitsForUpdate({ ...first, updatesEnabled: false })).toBe(false);
    expect(waitsForUpdate({ ...first, embedded: false })).toBe(false);
  });

  it('waits a few seconds at most', () => {
    expect(FIRST_LAUNCH_WAIT_MS).toBeLessThanOrEqual(5000);
  });

  it('restarts only into an update that arrived, and otherwise opens the app as it is', () => {
    expect(afterWait('fetched')).toBe('restart');
    for (const r of ['none', 'failed', 'timeout'] as const) expect(afterWait(r), r).toBe('open');
  });
});

// The first launch of each new store version waits too, so an app updated from the store opens on
// today's code without a second tap on the update line (2026-12-15-one-update-bar-at-a-time).
describe('the first launch after an update from the store', () => {
  const build = storeBuildOf('2026.1215.0400', '61');

  it('names the store version and its build number, or nothing on a phone that cannot say', () => {
    expect(build).toBe('2026.1215.0400 (61)');
    expect(storeBuildOf(null, '61')).toBeNull();
  });

  it('waits once for each store version', () => {
    expect(lookedOnThisBuild(null, build)).toBe(false);
    expect(lookedOnThisBuild(build, build)).toBe(true);
    expect(lookedOnThisBuild(storeBuildOf('2026.1130.1445', '58'), build)).toBe(false);
  });

  it('waits once more on the first store version after the mark held a time', () => {
    expect(lookedOnThisBuild('2026-11-02T10:00:00.000Z', build)).toBe(false);
  });

  it('waits only after install on a phone that cannot name its store version', () => {
    expect(lookedOnThisBuild(null, null)).toBe(false);
    expect(lookedOnThisBuild('2026-11-02T10:00:00.000Z', null)).toBe(true);
  });
});
