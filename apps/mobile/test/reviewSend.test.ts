// Sending a review (src/reviewing/reviewSendModel.ts): its verdict or what it
// made, every note made in it naming it, what its Background offered, and
// what the toast says.
import { describe, expect, it } from 'vitest';
import {
  buildIndexes, commands, derivePassage, emptyLanguageState, flowTemplate, foldLanguage, HlcClock, instantiateFlow,
  type AnyEvent, type EventPayloads, type EventType
} from '@langquest-next/core';
import { reviewSentText, reviewSpecs, type ReviewSend } from '../src/reviewing/reviewSendModel';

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
  const state = () => foldLanguage(events, emptyLanguageState());
  emit('lead', 'v1.UnitAdded', { unitId: 'john3', parentUnitId: null, kind: 'passage', label: 'John 3:1-20', order: 'a' });
  for (const step of instantiateFlow('standard_bible')) emit('lead', 'v1.FlowStepSet', step);
  emit('lead', 'v1.FlowSelected', { flowId: 'standard_bible', name: flowTemplate('standard_bible')!.name });
  for (const spec of commands(state()).publishVersion({ commandId: 'v1', unitId: 'john3', cardHashes: ['a'] })) emit('akol', spec.type, spec.payload as never);
  return state();
}

const send = (over: Partial<ReviewSend> = {}): ReviewSend => ({
  commandId: 'r1', unitId: 'john3', kindId: 'peer', takeId: '', logged: false, outcome: 'looks_good', text: '', commentHash: null,
  answers: undefined, skipped: undefined, artifacts: [], place: '', people: 0, givenBy: '', group: false, request: undefined, fixing: undefined,
  makes: false, made: [], source: undefined, notes: [], used: [], ...over
});

describe('sending a review', () => {
  const state = language();
  const idx = buildIndexes(state);
  const takeId = derivePassage(state, 'john3').latest!.takeId;
  const used = [{ itemId: 'bible', name: 'BSB', kind: 'source' as const, opened: true }];
  const notes = [{ id: 'n1', anchor: { kind: 'passage' as const }, text: 'Verse 3' }, { id: 'n2', anchor: { kind: 'passage' as const }, hash: 'h' }];

  it('sends the verdict, then every note made in it naming it, then what its Background offered', () => {
    const specs = reviewSpecs(state, idx, send({ takeId, text: 'Clear', notes, used, people: 3 }));
    expect(specs.map((x) => x.type)).toEqual(['v1.ReviewRecorded', 'v1.NoteAdded', 'v1.NoteAdded', 'v1.ReferencesUsed']);
    const review = specs[0]!.payload as { reviewId: string; via: string; comment?: string; people?: number };
    expect(review).toMatchObject({ via: 'app', comment: 'Clear', people: 3 });
    expect(specs.slice(1, 3).map((x) => (x.payload as { reviewId?: string }).reviewId)).toEqual([review.reviewId, review.reviewId]);
    // No Background shown: nothing about it.
    expect(reviewSpecs(state, idx, send({ takeId })).map((x) => x.type)).toEqual(['v1.ReviewRecorded']);
  });

  it('refuses Needs changes with nothing said', () => {
    expect(() => reviewSpecs(state, idx, send({ takeId, outcome: 'needs_changes' }))).toThrow();
  });

  it('sends Needs changes with only a note, in the app or logged afterwards (LAN-731)', () => {
    for (const logged of [false, true]) {
      const specs = reviewSpecs(state, idx, send({ takeId, outcome: 'needs_changes', notes: [notes[0]!], logged }));
      expect(specs.map((x) => x.type)).toEqual(['v1.ReviewRecorded', 'v1.NoteAdded']);
      const review = specs[0]!.payload as { reviewId: string };
      expect(review).toEqual({ reviewId: 'review:r1:0', takeId, kindId: 'peer', outcome: 'needs_changes', via: logged ? 'logged' : 'app' });
      expect(specs[1]!.payload).toMatchObject({ reviewId: review.reviewId, text: 'Verse 3' });
    }
  });

  it('logs one that already happened with who gave it, and counts people only for a group', () => {
    const one = reviewSpecs(state, idx, send({ takeId, logged: true, givenBy: ' Mary ', people: 4 }))[0]!.payload;
    expect(one).toMatchObject({ via: 'logged', givenBy: 'Mary' });
    expect(one).not.toHaveProperty('people');
    const group = reviewSpecs(state, idx, send({ takeId, logged: true, kindId: 'community', givenBy: 'Mary', group: true, people: 4 }))[0]!.payload;
    expect(group).toMatchObject({ people: 4 });
    expect(group).not.toHaveProperty('givenBy');
  });

  it('says where it went, or that it is on the record', () => {
    const base = { logged: false, outcome: 'looks_good' as const, mine: false, toMine: false, offline: false, name: 'Akol Deng', checkpoint: false, check: 'Peer check' };
    expect(reviewSentText(base)).toBe('Looks good · sent to Akol Deng');
    expect(reviewSentText({ ...base, outcome: 'needs_changes', offline: true })).toBe('Feedback saved. Akol Deng gets it when this device is connected.');
    expect(reviewSentText({ ...base, logged: true })).toBe('Peer check added to the record');
    expect(reviewSentText({ ...base, logged: true, checkpoint: true })).toBe('Peer check added to the record. The checkpoint still waits for a check done in the app.');
  });
});
