import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { HlcClock } from '../src/hlc';
import { CommandError, commands } from '../src/commands';
import { foldLanguage as fold } from '../src/reducer';
import { emptyLanguageState as emptyState } from '../src/state';
import { derivePassage, versionChecks } from '../src/passage';
import { deriveKinds } from '../src/passageFlow';
import { flowTemplate, instantiateFlow } from '../src/record';
import { validateEvent } from '../src/validate';

/**
 * Ask for review on any version (docs/decisions/2026-12-02-ask-for-review-on-any-version.md):
 * a translator records several versions, listens, and sends the one they
 * choose to a check. The check hears that version, not the latest, and
 * each version has its own next check.
 */

function language() {
  const events: AnyEvent[] = [];
  let wall = 1_700_000_000_000;
  let seq = 0;
  const clocks = new Map<string, HlcClock>();
  const emit = <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T]) => {
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    wall += 1000;
    seq += 1;
    events.push({ id: `x${seq}`, type, orgId: 'o', streamId: 'din', actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  };
  const state = () => fold(events, emptyState());
  const run = (actorId: string, build: (c: ReturnType<typeof commands>) => { type: EventType; payload: unknown }[]) => {
    const specs = build(commands(state()));
    for (const spec of specs) emit(actorId, spec.type, spec.payload as never);
    return specs;
  };
  emit('lead', 'v1.UnitAdded', { unitId: 'john', parentUnitId: null, kind: 'book', label: 'John', order: 'a' });
  emit('lead', 'v1.UnitAdded', { unitId: 'john3', parentUnitId: 'john', kind: 'passage', label: 'John 3:1-21', order: 'a1' });
  for (const step of instantiateFlow('standard_bible')) emit('lead', 'v1.FlowStepSet', step);
  emit('lead', 'v1.FlowSelected', { flowId: 'standard_bible', name: flowTemplate('standard_bible')!.name });
  const passage = () => derivePassage(state(), 'john3');
  const checksOf = (n: number) => versionChecks(passage(), passage().versions[n - 1]!.takeId, deriveKinds(state()));
  return { emit, run, state, passage, checksOf };
}

/** Akol publishes Version 1, then Version 2. */
function twoVersions() {
  const l = language();
  l.run('akol', (c) => c.publishVersion({ commandId: 'v1', unitId: 'john3', cardHashes: ['a1', 'a2'], actorId: 'akol' }));
  l.run('akol', (c) => c.publishVersion({ commandId: 'v2', unitId: 'john3', cardHashes: ['b1'], actorId: 'akol', note: 'Second try' }));
  const [v1, v2] = l.passage().versions;
  return { ...l, v1: v1!, v2: v2! };
}

const ask = (unitTake: string | undefined, kindId: string, commandId: string) => (c: ReturnType<typeof commands>) =>
  c.ask({ commandId, unitId: 'john3', what: 'review', kindId, profileId: 'rita', ...(unitTake ? { takeId: unitTake } : {}) });

describe('a check asked about one version', () => {
  it('asks about an older version with v2.RequestMade, and the request names it', () => {
    // Why: Version 1 sounded better, so that is the one the peer check must hear.
    const l = twoVersions();
    const specs = l.run('akol', ask(l.v1.takeId, 'peer', 'q1'));
    expect(specs.map((s) => s.type)).toEqual(['v2.RequestMade']);
    expect(specs[0]!.payload).toMatchObject({ takeId: l.v1.takeId, kindId: 'peer' });
    const [r] = l.passage().openRequests;
    expect(r).toMatchObject({ takeId: l.v1.takeId, versionN: 1, status: 'open' });
  });

  it('asks about the latest version with v1.RequestMade, which every build shows', () => {
    const l = twoVersions();
    expect(l.run('akol', ask(l.v2.takeId, 'peer', 'q1')).map((s) => s.type)).toEqual(['v1.RequestMade']);
    expect(l.run('akol', ask(undefined, 'bt', 'q2')).map((s) => s.type)).toEqual(['v1.RequestMade']);
  });

  it('refuses a version of another passage, a draft, or a recording request', () => {
    const l = twoVersions();
    l.emit('lead', 'v1.UnitAdded', { unitId: 'john4', parentUnitId: 'john', kind: 'passage', label: 'John 4', order: 'a2' });
    const c = commands(l.state());
    expect(() => c.ask({ commandId: 'x', unitId: 'john4', what: 'review', kindId: 'peer', profileId: 'rita', takeId: l.v1.takeId })).toThrow(CommandError);
    expect(() => c.ask({ commandId: 'x', unitId: 'john3', what: 'record', profileId: 'rita', takeId: l.v1.takeId })).toThrow(CommandError);
    l.run('akol', (k) => k.keepTake({ commandId: 'd1', unitId: 'john3', cardHashes: ['c1'], actorId: 'akol', parentTakeId: null }));
    const draft = l.passage().drafts[0]!.takeId;
    expect(() => commands(l.state()).ask({ commandId: 'x', unitId: 'john3', what: 'review', kindId: 'peer', profileId: 'rita', takeId: draft })).toThrow(CommandError);
  });

  it('stays open after a check of an older version, and closes with a check of that version or a newer one', () => {
    const l = twoVersions();
    l.run('akol', ask(l.v2.takeId, 'peer', 'q2'));
    l.run('lead', (c) => c.publishVersion({ commandId: 'v3', unitId: 'john3', cardHashes: ['c1'], actorId: 'akol', note: 'Third' }));
    const v3 = l.passage().versions[2]!;
    // Version 2 is no longer the latest: asking about it now is v2.
    l.run('akol', ask(l.v2.takeId, 'community', 'qc'));
    const before = l.passage().openRequests.find((r) => r.kindId === 'community')!;
    expect(before.versionN).toBe(2);
    // A community check of Version 1 (an older version) does not answer it.
    l.run('rita', (c) => c.recordReview({ commandId: 'r1', takeIds: [l.v1.takeId], kindId: 'community', outcome: 'looks_good', via: 'app' }));
    expect(l.passage().openRequests.map((r) => r.kindId)).toContain('community');
    // A check of Version 3 does: the team moved past Version 2.
    l.run('rita', (c) => c.recordReview({ commandId: 'r3', takeIds: [v3.takeId], kindId: 'community', outcome: 'looks_good', via: 'app' }));
    expect(l.passage().openRequests.map((r) => r.kindId)).not.toContain('community');
  });

  it('is no longer open once the version it asks about is deleted', () => {
    const l = twoVersions();
    l.run('akol', ask(l.v1.takeId, 'peer', 'q1'));
    l.run('akol', (c) => c.deleteVersion({ commandId: 'del', unitId: 'john3', takeId: l.v1.takeId, actorId: 'akol' }));
    expect(l.passage().openRequests).toEqual([]);
    expect(l.passage().requests[0]!.status).toBe('withdrawn');
  });

  it('is a valid event, and a v2 request without a version is not', () => {
    const base = { id: 'e', orgId: 'o', streamId: 'din', actorId: 'akol', deviceId: 'd', hlc: '0', type: 'v2.RequestMade' } as const;
    const payload = { requestId: 'req:1', unitId: 'john3', takeId: 't1', what: 'review', kindId: 'peer', profileId: 'rita' };
    expect(validateEvent({ ...base, payload } as unknown as AnyEvent)).toBeNull();
    const { takeId: _t, ...none } = payload;
    expect(validateEvent({ ...base, payload: none } as unknown as AnyEvent)).toMatch(/takeId/);
  });
});

describe('each version has its own next check', () => {
  it('a new version starts at the first step; one that passed it goes on', () => {
    // Why: "Ask for review" picks the check this very version needs next.
    const l = twoVersions();
    l.run('rita', (c) => c.recordReview({ commandId: 'r1', takeIds: [l.v1.takeId], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
    l.run('rita', (c) => c.produceContent({ commandId: 'r2', fromTakeId: l.v1.takeId, kindId: 'bt', cards: [{ hash: 'bt1', durationMs: 900 }], via: 'app' }));
    expect(l.checksOf(1).next?.kindId).toBe('community');
    expect(l.checksOf(1).checks.map((c) => [c.kindId, c.state])).toEqual([
      ['peer', 'passed'], ['bt', 'passed'], ['community', 'todo'], ['consultant', 'todo'], ['final', 'locked']
    ]);
    expect(l.checksOf(2).next?.kindId).toBe('peer');
  });

  it('shows a check asked about this version as asked, and the next one as next', () => {
    const l = twoVersions();
    l.run('akol', ask(l.v1.takeId, 'peer', 'q1'));
    expect(l.checksOf(1).checks[0]).toMatchObject({ kindId: 'peer', state: 'asked' });
    expect(l.checksOf(1).next?.kindId).toBe('bt');
    // The v2 request is about Version 1 only.
    expect(l.checksOf(2).checks[0]).toMatchObject({ kindId: 'peer', state: 'todo' });
  });

  it('a v1 request belongs to the latest version', () => {
    const l = twoVersions();
    l.run('akol', ask(undefined, 'peer', 'q1'));
    expect(l.checksOf(2).checks[0]!.state).toBe('asked');
    expect(l.checksOf(1).checks[0]!.state).toBe('todo');
  });

  it('a set-aside check counts as passed for every version', () => {
    const l = twoVersions();
    l.run('lead', (c) => c.depart({ commandId: 'skip', unitId: 'john3', type: 'skip', kindId: 'bt', reason: 'No back translator' }));
    expect(l.checksOf(1).checks.find((c) => c.kindId === 'bt')!.state).toBe('passed');
  });
});
