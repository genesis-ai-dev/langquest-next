import { roomScore, roomScoreLines, type RoomRecord } from '../server/roomTest';

// Why: Carl's test of three phones (2026-12-24, docs/nearby-stability-plan.md) was read by hand out of a hundred records, and
// the longest wait came out as 18 minutes where one phone had gone 39 with nothing arriving. The next test is scored.
describe('the scorecard of a test with several phones', () => {
  const at = (m: number) => new Date(Date.parse('2026-12-24T02:00:00Z') + m * 60_000).toISOString();
  /** A session from minute `from` to `to`. */
  const session = (from: number, to: number, n: Record<string, number> = {}, t: Record<string, string> = {}): RoomRecord =>
    ({ at: at(to), n: { ms: (to - from) * 60_000, ...n }, t: { event: 'session', end: 'done', ...t } });
  const score = (records: Record<string, RoomRecord[]>, from = 0, to = 60) =>
    roomScore(Object.entries(records).map(([install, r]) => ({ install, label: install, records: r })), Date.parse(at(from)), Date.parse(at(to)));

  it('a phone waits from the end of one session that brought it something to the start of the next that did, giving or not', () => {
    const s = score({ ios: [
      session(1, 6, { files: 12, libGot: 12 }), session(16, 27, { libServed: 1107 }), session(28, 28, {}, { end: 'heard', bye: 'busy' }), session(46, 48, { libGot: 719, filesMs: 128_000, filesInKb: 810_000 })
    ] });
    expect(s.phones[0]).toMatchObject({ longestWaitMs: 40 * 60_000, givingMs: 11 * 60_000, waitFrom: at(6), filesGot: 743, filesGiven: 1107, mbGot: 810, busyHeard: 1, sessionsThatBrought: 2 });
    expect(s.wholeMs).toBe(47 * 60_000);
  });

  it('what a file takes is read from sessions that brought many, and after the last thing came nobody waits', () => {
    const s = score({ a: [session(0, 1, { files: 2, filesMs: 30_000 }), session(2, 10, { libGot: 400, filesMs: 200_000 }), session(50, 51, { served: 3 })] });
    expect(s.phones[0]!.secondsAFile).toBe(0.5);
    expect(s.phones[0]!.longestWaitMs).toBe(60_000);
    expect(s.phones[0]!.lastAt).toBe(at(10));
  });

  it('counts only sessions between the two moments, whatever order they came in, and leaves out a phone with none', () => {
    const s = score({ a: [session(20, 21, { files: 1 }), session(5, 6, { files: 1 })], b: [session(1, 2, { files: 9 })], c: [{ at: at(10), n: { ms: 1 }, t: { event: 'room' } }] }, 4, 30);
    expect(s.phones.map((p) => p.install)).toEqual(['a']);
    expect(s.phones[0]!.longestWaitMs).toBe(14 * 60_000);
  });

  it('says how many went past the goal, or that nothing was recorded', () => {
    const lines = roomScoreLines(score({ a: [session(0, 1, { files: 1 }), session(9, 10, { files: 1 })], b: [session(0, 10, { files: 60, filesMs: 30_000 })] }));
    expect(lines[0]).toBe('2 phones; from the first session to the last thing that came: 10.0 min; told "busy" 0 times');
    expect(lines[1]).toBe('1 of 2 went over 5 min with nothing arriving');
    expect(roomScoreLines(score({}))).toHaveLength(1);
  });
});
