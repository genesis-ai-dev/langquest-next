import { LAST_SESSION_KEPT_MS, LAST_SESSIONS_KEPT, lastSessionKey, lastSessionsAfter, lastSessionsKept, parseLastSessions, sessionOutcomeOf } from '../src/nearby/lastSessionModel';

/**
 * When this phone last finished a session with each teammate (docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md).
 * Why: Carl asked that each teammate's row on Share nearby say when the two last shared and flag a try
 * that did not finish; decision 230 keeps when two phones met off the phone, so this keeps two times
 * per teammate, never older than 14 days, as the day-met note does.
 */

const DAY = 86_400_000;
const NOW = 20_000 * DAY;
const peer = (profileId: string) => ({ profileId });

describe('what a session says for the record', () => {
  it('counts a finished session and a try that did not finish, once the teammate is known', () => {
    expect(sessionOutcomeOf({ ended: { how: 'done' }, peer: peer('sam') })).toEqual({ profileId: 'sam', ok: true });
    for (const how of ['dropped', 'stalled', 'no-answer', 'failed']) expect(sessionOutcomeOf({ ended: { how }, peer: peer('sam') })).toEqual({ profileId: 'sam', ok: false });
    expect(sessionOutcomeOf({ ended: { how: 'said', reason: 'protocol' }, peer: peer('sam') })).toEqual({ profileId: 'sam', ok: false });
  });

  // 2026-12-08: the rest of the documents come after the recordings, so a cut then leaves no work in doubt.
  it('counts a session cut once all the work had gone across as finished', () => {
    for (const how of ['dropped', 'stalled', 'said', 'heard']) {
      expect(sessionOutcomeOf({ ended: { how }, peer: peer('sam'), workDone: true })).toEqual({ profileId: 'sam', ok: true });
    }
    expect(sessionOutcomeOf({ ended: { how: 'dropped' }, peer: peer('sam'), workDone: false })).toEqual({ profileId: 'sam', ok: false });
    expect(sessionOutcomeOf({ ended: { how: 'dropped' }, peer: null, workDone: true })).toBeNull();
  });

  it('counts nothing for a stranger or a teammate busy with someone else, since nothing was tried', () => {
    expect(sessionOutcomeOf({ ended: { how: 'done' }, peer: null })).toBeNull();
    expect(sessionOutcomeOf({ ended: { how: 'silent' }, peer: null })).toBeNull();
    expect(sessionOutcomeOf({ ended: { how: 'said', reason: 'busy' }, peer: peer('sam') })).toBeNull();
    expect(sessionOutcomeOf({ ended: { how: 'heard', reason: 'busy' }, peer: peer('sam') })).toBeNull();
  });
});

describe('the record', () => {
  it('keeps when the last session finished, and a later try that did not, until one finishes again', () => {
    let list = lastSessionsAfter([], { profileId: 'sam', ok: true }, NOW - 3 * DAY);
    expect(list).toEqual([{ profileId: 'sam', okAt: NOW - 3 * DAY, failedAt: null }]);
    list = lastSessionsAfter(list, { profileId: 'sam', ok: false }, NOW - DAY);
    expect(list).toEqual([{ profileId: 'sam', okAt: NOW - 3 * DAY, failedAt: NOW - DAY }]);
    list = lastSessionsAfter(list, { profileId: 'sam', ok: true }, NOW);
    expect(list).toEqual([{ profileId: 'sam', okAt: NOW, failedAt: null }]);
  });

  it('a try that did not finish with nothing finished in 14 days leaves the last session unknown', () => {
    expect(lastSessionsAfter([], { profileId: 'joe', ok: false }, NOW)).toEqual([{ profileId: 'joe', okAt: null, failedAt: NOW }]);
  });

  it('forgets every time older than 14 days, and a teammate with neither time left', () => {
    const old = NOW - LAST_SESSION_KEPT_MS - 1;
    const list = [
      { profileId: 'ana', okAt: old, failedAt: null },
      { profileId: 'sam', okAt: old, failedAt: NOW - DAY },
      { profileId: 'joe', okAt: NOW - LAST_SESSION_KEPT_MS, failedAt: null }
    ];
    expect(lastSessionsKept(list, NOW)).toEqual([{ profileId: 'sam', okAt: null, failedAt: NOW - DAY }, { profileId: 'joe', okAt: NOW - LAST_SESSION_KEPT_MS, failedAt: null }]);
    // A session noted now forgets the old lines too.
    expect(lastSessionsAfter(list, { profileId: 'eve', ok: true }, NOW).map((e) => e.profileId)).toEqual(['sam', 'joe', 'eve']);
  });

  it('moves the teammate just met to the end and keeps at most a team and more', () => {
    const many = Array.from({ length: LAST_SESSIONS_KEPT }, (_, i) => ({ profileId: `p${i}`, okAt: NOW - DAY, failedAt: null }));
    const after = lastSessionsAfter(many, { profileId: 'p0', ok: true }, NOW);
    expect(after).toHaveLength(LAST_SESSIONS_KEPT);
    expect(after.at(-1)).toEqual({ profileId: 'p0', okAt: NOW, failedAt: null });
    expect(lastSessionsAfter(many, { profileId: 'new', ok: true }, NOW).map((e) => e.profileId)).not.toContain('p0');
  });

  it('reads a line that is not one as nothing, and keeps only the person and two times', () => {
    expect(parseLastSessions(null)).toEqual([]);
    expect(parseLastSessions('not json')).toEqual([]);
    expect(parseLastSessions('{"profileId":"sam"}')).toEqual([]);
    expect(parseLastSessions(JSON.stringify([
      { profileId: 'sam', okAt: 5, failedAt: null, device: 'd1' }, { profileId: 'joe', okAt: 'today', failedAt: null }, { okAt: 5, failedAt: null }, { profileId: 'ana', okAt: -1, failedAt: null }
    ]))).toEqual([{ profileId: 'sam', okAt: 5, failedAt: null }]);
    expect(lastSessionKey('o1', 'L1')).toBe('nearbyLast:o1/L1');
  });
});
