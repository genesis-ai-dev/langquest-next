import { foldLanguage } from '../src/reducer';
import { resume, takeSnapshot } from '../src/snapshot';
import { emptyLanguageState } from '../src/state';
import { buildFixture, shuffle } from './fixtures';

describe('snapshot + tail equals full fold (PLAN.md invariant 10)', () => {
  const events = buildFixture();
  const full = foldLanguage(events, emptyLanguageState());

  it('resuming from a mid-history snapshot reproduces the full state', () => {
    // Why: a new phone must not replay a year of events. Snapshot at N plus
    // events after N has to be indistinguishable from folding everything.
    const cut = Math.floor(events.length / 2);
    const snapshot = takeSnapshot('org1', 'L1', events.slice(0, cut));
    const resumed = resume(snapshot, shuffle(events, 3));
    expect(stripIds(resumed)).toEqual(stripIds(full));
  });

  it('pending events (no serverSeq) are always applied on resume', () => {
    const snapshot = takeSnapshot('org1', 'L1', events);
    const { serverSeq: _seq, ...last } = events[events.length - 1]!;
    const pending = { ...last, id: 'local1' } as (typeof events)[number];
    const resumed = resume(snapshot, [pending]);
    expect(resumed.appliedEventIds['local1']).toBe(true);
  });

  it('is tagged with the newest serverSeq it folded, in whatever order the events came', () => {
    // Why: the sync client pulls from the snapshot's serverSeq (foldStream.ts). A lower one
    // downloads again what the snapshot holds; a higher one never downloads what it skipped.
    const newest = Math.max(...events.map((e) => e.serverSeq ?? 0));
    expect(newest).toBeGreaterThan(0);
    for (const seed of [1, 2, 3]) expect(takeSnapshot('org1', 'L1', shuffle(events, seed)).serverSeq).toBe(newest);
    expect(takeSnapshot('org1', 'L1', []).serverSeq).toBe(0);
  });

  it('compacts the ids of the events it holds', () => {
    const snapshot = takeSnapshot('org1', 'L1', events);
    expect(snapshot.state.appliedEventIds).toEqual({});
    expect(snapshot).toMatchObject({ orgId: 'org1', streamId: 'L1' });
  });

  it('resumes onto a copy, so one snapshot serves twice; clone: false folds onto it in place', () => {
    const cut = Math.floor(events.length / 2);
    const snapshot = takeSnapshot('org1', 'L1', events.slice(0, cut));
    const before = structuredClone(snapshot.state);
    const resumed = resume(snapshot, events.slice(cut));
    expect(resumed).not.toBe(snapshot.state);
    expect(snapshot.state).toEqual(before);
    expect(resume(snapshot, [], { clone: false })).toBe(snapshot.state);
  });

  it('refuses a snapshot from a different reducer version', () => {
    const snapshot = { ...takeSnapshot('org1', 'L1', events), reducerVersion: 0 };
    expect(() => resume(snapshot, [])).toThrow(/reducer version/);
  });
});

function stripIds(state: ReturnType<typeof emptyLanguageState>) {
  const { appliedEventIds: _ignored, ...rest } = state;
  return rest;
}
