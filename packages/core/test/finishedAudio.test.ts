import { filePlanOf } from '../src/blobs';
import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { finishedEvictableOf, finishedOf } from '../src/finishedAudio';
import { languageLines } from '../src/passageLines';
import { foldLanguage } from '../src/reducer';
import { emptyLanguageState } from '../src/state';

/**
 * Why: a phone short of room clears its person's own recordings only when nothing is left to do on the passage and the
 * server has every file of it whole. Anything less could delete the only copy, or audio someone still works with
 * (docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md).
 */
let n = 0;
const ev = <T extends EventType>(type: T, payload: EventPayloads[T], actorId = 't1'): AnyEvent => {
  n += 1;
  return { id: `f${String(n).padStart(3, '0')}`, type, orgId: 'org1', streamId: 'L1', actorId, deviceId: 'dA', hlc: `0017000003${String(n).padStart(4, '0')}:000000:dA`, payload } as AnyEvent;
};
/** A passage recorded in two parts and handed on as version 1. */
const passage = (u: string) => [
  ev('v1.UnitAdded', { unitId: u, parentUnitId: null, kind: 'passage', label: u, order: u }),
  ev('v1.RecordingAdded', { recordingId: `r-${u}`, unitId: u, kind: 'target', cards: [{ hash: `${u}a`, durationMs: 1000 }, { hash: `${u}b`, durationMs: 1000 }] }),
  ev('v1.TakeComposed', { takeId: `t-${u}`, unitId: u, cardHashes: [`${u}a`, `${u}b`], parentTakeId: null }),
  ev('v1.TakeSubmitted', { takeId: `t-${u}` })
];
const stored = (hash: string, size = 100) => ev('v1.BlobStored', { hash, size }, 'service');
const review = (u: string, outcome: 'looks_good' | 'needs_changes') =>
  ev('v1.ReviewRecorded', { reviewId: `rv-${u}-${n}`, takeId: `t-${u}`, kindId: 'peer', outcome, via: 'app' }, 'r1');
const flow = () => [
  ev('v1.FlowSelected', { flowId: 'quick_check', name: 'Quick Check' }),
  ev('v1.FlowStepSet', { stepId: 'quick_check/s1', order: 's00', kindIds: ['peer'], checkpoint: false })
];
const fold = (events: AnyEvent[]) => foldLanguage(events, emptyLanguageState());
const finished = (events: AnyEvent[], ...units: string[]) => finishedOf(languageLines(fold(events)), units);

describe('a finished passage', () => {
  it('has every step of its flow done, whatever the flow', () => {
    expect(finished(passage('p1'), 'p1')).toEqual(['p1']);
    expect(finished([...flow(), ...passage('p1')], 'p1')).toEqual([]);
    expect(finished([...flow(), ...passage('p1'), review('p1', 'looks_good')], 'p1')).toEqual(['p1']);
  });

  it('is not one with a request open, feedback to answer or a draft begun', () => {
    const done = [...flow(), ...passage('p1'), review('p1', 'looks_good')];
    expect(finished([...done, ev('v1.RequestMade', { requestId: 'q', unitId: 'p1', what: 'record', profileId: 't1' })], 'p1')).toEqual([]);
    expect(finished([...done, review('p1', 'needs_changes')], 'p1')).toEqual([]);
    expect(finished([...done, ev('v1.TakeComposed', { takeId: 'd', unitId: 'p1', cardHashes: ['p1a'], parentTakeId: 't-p1' })], 'p1')).toEqual([]);
    // Nothing recorded yet is not finished either.
    expect(finished([ev('v1.UnitAdded', { unitId: 'p2', parentUnitId: null, kind: 'passage', label: 'p2', order: 'p2' })], 'p2')).toEqual([]);
  });

  it('comes in the order the versions were made, the oldest first', () => {
    expect(finished([...passage('p2'), ...passage('p1')], 'p1', 'p2')).toEqual(['p2', 'p1']);
  });
});

describe('the files of finished passages a phone may clear', () => {
  const clear = (events: AnyEvent[], sizes: Record<string, number>, scope = ['p1', 'p2'], done = ['p1']) => {
    const here = new Map(Object.entries(sizes));
    return finishedEvictableOf(filePlanOf(fold(events)), new Set(here.keys()), new Set(scope), done, here).map((r) => r.hash);
  };
  const two = () => [...passage('p1'), ...passage('p2')];

  it('are those the server confirmed at the size they have here, of the finished passages alone', () => {
    const events = [...two(), stored('p1a'), stored('p1b'), stored('p2a'), stored('p2b')];
    expect(clear(events, { p1a: 100, p1b: 100, p2a: 100, p2b: 100 })).toEqual(['p1a', 'p1b']);
  });

  it('are none while one file of the passage is not confirmed', () => {
    expect(clear([...two(), stored('p1a')], { p1a: 100, p1b: 100 })).toEqual([]);
  });

  it('are none while the server holds another size than the phone, or the phone does not know a size', () => {
    const events = [...two(), stored('p1a'), stored('p1b', 60)];
    expect(clear(events, { p1a: 100, p1b: 100 })).toEqual([]);
    const plan = filePlanOf(fold([...two(), stored('p1a'), stored('p1b')]));
    expect(finishedEvictableOf(plan, new Set(['p1a', 'p1b']), new Set(['p1']), ['p1'], new Map([['p1a', 100]]))).toEqual([]);
  });

  it('are none once the server said it no longer holds one of them', () => {
    const events = [...two(), stored('p1a'), stored('p1b'), ev('v1.BlobInvalidated', { hash: 'p1b', reason: 'hash mismatch' } as never, 'service')];
    expect(clear(events, { p1a: 100, p1b: 100 })).toEqual([]);
  });

  it('leave out a file a passage still being worked on plays, and none of a passage no one here kept', () => {
    // The word's recording was made in p1 and belongs to p2 as well.
    const shared = [...two(), stored('p1a'), stored('p1b'),
      ev('v1.MaterialDefined', { materialId: 'm', kind: 'overview', title: 'Overview', scope: { unitId: 'p2' } }),
      ev('v1.MaterialFieldSet', { materialId: 'm', fieldId: 'audio', blobHash: 'p1a' })];
    expect(clear(shared, { p1a: 100, p1b: 100 })).toEqual(['p1b']);
    expect(clear([...two(), stored('p2a'), stored('p2b')], { p2a: 100, p2b: 100 }, ['p1'], ['p1'])).toEqual([]);
  });
});
