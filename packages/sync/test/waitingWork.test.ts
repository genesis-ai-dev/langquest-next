import { emptyLanguageState, type AnyEvent, type LanguageState } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import { commandsOf, passagesOf, readWork, sameWork, waitingOrgWork, waitingWork, workOf } from '../src/waitingWork';

let hlc = 0;
const ev = (id: string, type: string, payload: object): AnyEvent =>
  ({ id, type, payload, orgId: 'o', streamId: 'l', actorId: 'a', deviceId: 'd', hlc: String(hlc++).padStart(8, '0') }) as unknown as AnyEvent;

/** One part recorded and published offline, as the recorder writes it: six events. */
const recordAndPublish = (unitId: string, n: string): AnyEvent[] => [
  ev(`by:a:rec${n}:0`, 'v1.RecordingAdded', { recordingId: `r${n}`, unitId, kind: 'target', cards: [] }),
  ev(`by:a:keep${n}:0`, 'v1.TakeComposed', { takeId: `take:by:a:keep${n}`, unitId, cardHashes: ['h'], parentTakeId: null }),
  ev(`by:a:verse${n}:0`, 'v1.CardVerseSet', { unitId, hash: 'h', mark: 'verse', verse: '1' }),
  ev(`by:a:pub${n}:0`, 'v1.TakeComposed', { takeId: `take:by:a:pub${n}`, unitId, cardHashes: ['h'], parentTakeId: null }),
  ev(`by:a:pub${n}:1`, 'v1.TakeArchived', { takeId: `take:by:a:keep${n}` }),
  ev(`by:a:pub${n}:2`, 'v1.TakeSubmitted', { takeId: `take:by:a:pub${n}`, questionSetIds: [] })
];

const withTake = (takeId: string, unitId: string): LanguageState => {
  const s = emptyLanguageState();
  (s.takes as Record<string, unknown>)[takeId] = { unitId, cardHashes: [], parentTakeId: null, actorId: 'b', hlc: '0', archived: false };
  return s;
};

describe('the work waiting to upload, as people count it', () => {
  it('counts a recording made and published offline as one passage, not a recording and six changes', () => {
    const events = recordAndPublish('u1', '1');
    expect(events).toHaveLength(6);
    expect(waitingWork(emptyLanguageState(), events, [{ unitId: 'u1', mine: true }])).toEqual({ passages: 1, teammates: 0, other: 0 });
  });

  it('counts a teammate\'s recording held here as their passage, and a passage with work of this person\'s own as theirs', () => {
    expect(waitingWork(null, [], [{ unitId: 'u1', mine: false }])).toEqual({ passages: 0, teammates: 1, other: 0 });
    expect(waitingWork(null, recordAndPublish('u1', '1'), [{ unitId: 'u1', mine: false }, { unitId: 'u2', mine: false }]))
      .toEqual({ passages: 1, teammates: 1, other: 0 });
  });

  it('finds a review\'s passage in memory, and counts one it cannot place as a thing done on its own', () => {
    const review = ev('by:a:rev:0', 'v1.ReviewRecorded', { reviewId: 'rv', takeId: 'take:other', kindId: 'k' });
    expect(waitingWork(withTake('take:other', 'u3'), [review], [])).toEqual({ passages: 1, teammates: 0, other: 0 });
    expect(waitingWork(emptyLanguageState(), [review], [])).toEqual({ passages: 0, teammates: 0, other: 1 });
  });

  it('lends a command\'s passage to its events that name none, and counts things done about no passage once each', () => {
    const cleanUp = [
      ev('by:a:clean:0', 'v1.CardCleanUpSet', { unitId: 'u1', hash: 'h', use: 'cleaned' }),
      ev('by:a:clean:take:0', 'v1.TakeComposed', { takeId: 'take:by:a:clean:take', unitId: 'u1', cardHashes: ['h2'], parentTakeId: null }),
      ev('by:a:clean:take:1', 'v1.TakeArchived', { takeId: 'take:gone' })
    ];
    const flow = [ev('by:a:flow:0', 'v1.FlowStepRemoved', { stepId: 's' }), ev('by:a:flow:1', 'v1.FlowSelected', { flowId: 'custom' }), ev('by:a:flow:2', 'v1.FlowStepSet', { stepId: 's2' })];
    const bookName = ev('by:a:name-it', 'v1.BookNameSet', { book: 'GEN', name: 'Genesis' });
    // Dividing a book lays out passages: one thing done, not a passage each.
    const divide = [0, 1, 2].map((i) => ev(`by:a:divide:${i}`, 'v1.UnitAdded', { unitId: `new${i}` }));
    expect(waitingWork(emptyLanguageState(), [...cleanUp, ...flow, bookName, ...divide], [])).toEqual({ passages: 1, teammates: 0, other: 3 });
  });

  it('counts a recording of no passage as a thing done on its own', () => {
    expect(waitingWork(null, [], [{ unitId: '', mine: true }])).toEqual({ passages: 0, teammates: 0, other: 1 });
  });

  it('names the passages behind the counts', () => {
    const w = workOf(null, recordAndPublish('u1', '1'), [{ unitId: 'u2', mine: false }]);
    expect([[...w.own], [...w.held], w.other]).toEqual([['u1'], ['u2'], 0]);
  });

  it('counts the organization\'s waiting changes as things done', () => {
    expect(waitingOrgWork([ev('by:a:org:0', 'v1.OrgCreated', {}), ev('by:a:org:1', 'v1.LanguageAdded', {}), ev('by:a:role', 'v1.RoleSet', {})])).toBe(2);
    expect(waitingOrgWork([])).toBe(0);
    // A shared word's recording is one thing done with its change, and waits on its own once the change went up (LAN-779).
    const said = ev('said', 'v1.OrgKeyTermRecordingSet', { termId: 't', blobHash: 'h1', format: 'm4a', durationMs: 900 });
    expect(waitingOrgWork([said], [{ hash: 'h1' }])).toBe(1);
    expect(waitingOrgWork([], [{ hash: 'h1' }])).toBe(1);
    expect(waitingOrgWork([said], [{ hash: 'h1' }, { hash: 'h2' }])).toBe(2);
  });
});

describe('the command that wrote an event', () => {
  it('joins a command\'s events, its own id and the ids that extend it', () => {
    const of = commandsOf(['by:a:c:0', 'by:a:c:1', 'by:a:c:take:0', 'by:a:c:archive', 'by:a:single', 'by:a:seed-flow:u1:0', 'by:a:seed-flow:u2:0', 'legacy:0']);
    expect([...new Set(of.values())].sort()).toEqual(['by:a:c', 'by:a:seed-flow:u1', 'by:a:seed-flow:u2', 'by:a:single', 'legacy'].sort());
    expect(of.get('by:a:c:take:0')).toBe('by:a:c');
    expect(of.get('by:a:c:archive')).toBe('by:a:c');
  });
});

describe('waiting work kept for other languages\' screens', () => {
  it('reads what a session saved, and nothing from what it cannot read', () => {
    expect(readWork(JSON.stringify({ passages: 2, teammates: 1, other: 3 }))).toEqual({ passages: 2, teammates: 1, other: 3 });
    expect(readWork('{"passages":-1,"other":"x"}')).toEqual({ passages: 0, teammates: 0, other: 0 });
    expect(readWork('not json')).toBeNull();
    expect(readWork(null)).toBeNull();
  });

  it('tells a screen only of a change', () => {
    expect(sameWork({ passages: 1, teammates: 0, other: 2 }, { passages: 1, teammates: 0, other: 2 })).toBe(true);
    expect(sameWork({ passages: 1, teammates: 0, other: 2 }, { passages: 1, teammates: 1, other: 2 })).toBe(false);
  });
});

// What the server refused is listed by passage; refused work has left the fold, so a take is placed by the events that made it.
describe('the passage each event is about', () => {
  it("is the event's own, or its command's where it names none", () => {
    const events = recordAndPublish('u1', '1');
    expect([...passagesOf(emptyLanguageState(), events).values()]).toEqual(Array.from({ length: 6 }, () => 'u1'));
  });

  it('is none for a thing done about no passage, or one not in memory', () => {
    const events = [
      ev('by:a:div:0', 'v1.UnitAdded', { unitId: 'u1', name: 'x' }),
      ev('by:a:old:0', 'v1.TakeArchived', { takeId: 'take:gone' })
    ];
    expect([...passagesOf(null, events).values()]).toEqual([null, null]);
    expect(passagesOf(withTake('take:gone', 'u9'), events).get('by:a:old:0')).toBe('u9');
  });
});
