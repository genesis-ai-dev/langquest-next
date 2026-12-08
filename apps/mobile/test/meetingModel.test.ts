import { afterEach, describe, expect, it, vi } from 'vitest';
import { meetingAfter, meetingOver, meetingStarted, movedAnything, NEARBY_MEETING_MS } from '../src/nearby/meetingModel';
import { checkMeeting, meetingHeard, meetingNow, onMeeting, setMeeting } from '../src/nearby/nearbyMeeting';
import { NEARBY_RUN_START } from '../src/nearby/nearbyRunModel';
import { forgetSharingRun, onSharingRun, sharingDid, sharingRunNow, sharingTap, sharingTapper } from '../src/nearby/sharingRunNow';

// The Meeting switch and the one sharing room that Share nearby's page shows on a phone with no cover
// (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md). Carl, 2026-12-04: a meeting turns itself
// off ten minutes after the last transfer.

const T0 = 1_000_000;
const MIN = 60_000;

describe('a meeting', () => {
  it('lasts ten minutes from being turned on when nothing comes across', () => {
    const m = meetingStarted(T0);
    expect(m).toEqual({ until: T0 + NEARBY_MEETING_MS, sharing: false });
    expect(NEARBY_MEETING_MS).toBe(10 * MIN);
    expect(meetingOver(m, T0 + 10 * MIN - 1)).toBe(false);
    expect(meetingOver(m, T0 + 10 * MIN)).toBe(true);
    // A session that moved nothing does not keep it on.
    expect(meetingAfter(m, { t: 'ended', moved: false }, T0 + 5 * MIN).until).toBe(T0 + 10 * MIN);
    expect(meetingOver(null, T0)).toBe(false);
  });

  it('stays on ten minutes after the last thing comes across, and never ends while a session is under way', () => {
    const m = meetingStarted(T0);
    const sharing = meetingAfter(m, { t: 'session' }, T0 + 9 * MIN);
    expect(sharing.sharing).toBe(true);
    expect(meetingAfter(sharing, { t: 'session' }, T0 + 9 * MIN)).toBe(sharing);
    // Its time passes during the session: not over until the session ends.
    expect(meetingOver(sharing, T0 + 30 * MIN)).toBe(false);
    const after = meetingAfter(sharing, { t: 'ended', moved: true }, T0 + 12 * MIN);
    expect(after).toEqual({ until: T0 + 22 * MIN, sharing: false });
    // An early session that moved something never shortens it.
    expect(meetingAfter(m, { t: 'ended', moved: true }, T0 - 5 * MIN).until).toBe(T0 + 10 * MIN);
    // The room stopping (the screen off, the internet back) ends no session's wait for good: the time goes on.
    expect(meetingAfter(sharing, { t: 'stopped' }, T0 + 9 * MIN)).toEqual({ until: T0 + 10 * MIN, sharing: false });
    expect(meetingAfter(m, { t: 'stopped' }, T0)).toBe(m);
  });

  it('counts a session that moved events, recordings or the library\'s files either way', () => {
    const none = { got: { events: 0 }, sent: { events: 0 }, files: { got: 0, served: 0 }, libraryFiles: { got: 0 } } as unknown as Parameters<typeof movedAnything>[0];
    expect(movedAnything(none)).toBe(false);
    expect(movedAnything({ ...none, libraryFiles: undefined } as typeof none)).toBe(false);
    expect(movedAnything({ ...none, got: { events: 1 } } as typeof none)).toBe(true);
    expect(movedAnything({ ...none, sent: { events: 2 } } as typeof none)).toBe(true);
    expect(movedAnything({ ...none, files: { got: 0, served: 1 } } as typeof none)).toBe(true);
    expect(movedAnything({ ...none, libraryFiles: { got: 3 } } as typeof none)).toBe(true);
  });
});

describe('the meeting on this phone', () => {
  afterEach(() => {
    setMeeting(false);
    vi.useRealTimers();
  });

  it('turns on and off with the switch, keeps its time if turned on again, and tells each change', () => {
    const heard = vi.fn();
    const off = onMeeting(heard);
    setMeeting(true, T0);
    const m = meetingNow();
    expect(m).toEqual({ until: T0 + 10 * MIN, sharing: false });
    setMeeting(true, T0 + MIN);
    expect(meetingNow()).toBe(m);
    setMeeting(false);
    expect(meetingNow()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    off();
  });

  it('ends by itself at its time, waits for a session under way, and hears nothing without a meeting', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    setMeeting(true);
    meetingHeard({ t: 'session' });
    vi.advanceTimersByTime(15 * MIN);
    checkMeeting();
    expect(meetingNow()).not.toBeNull();
    // The session moved something: ten more minutes from its end.
    meetingHeard({ t: 'ended', moved: true });
    expect(meetingNow()).toEqual({ until: T0 + 25 * MIN, sharing: false });
    vi.advanceTimersByTime(10 * MIN - 1_000);
    expect(meetingNow()).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    expect(meetingNow()).toBeNull();
    meetingHeard({ t: 'session' });
    expect(meetingNow()).toBeNull();
  });
});

describe('the one sharing room, as Share nearby\'s page shows it', () => {
  afterEach(() => {
    forgetSharingRun();
    sharingTapper(null);
  });

  it('keeps what came across as the room stops, and forgets it for another language or person', () => {
    const heard = vi.fn();
    const off = onSharingRun(heard);
    sharingDid({ t: 'started' });
    sharingDid({ t: 'room', worn: false, report: { t: 'teammates', seen: [{ tag: 's', key: 'k', older: false }] }, names: new Map([['k', 'sam']]) });
    sharingDid({ t: 'room', worn: false, report: { t: 'session', tag: 's', role: 'i' } });
    expect(sharingRunNow().running).toBe(true);
    expect(sharingRunNow().teammates).toHaveLength(1);
    const sessions = sharingRunNow().sessions;
    sharingDid('stopped');
    // Who is in range and the session under way go; the sessions this run has had stay.
    expect(sharingRunNow().running).toBe(false);
    expect(sharingRunNow().teammates).toEqual([]);
    expect(sharingRunNow().current).toBeNull();
    expect(sharingRunNow().sessions).toBe(sessions);
    forgetSharingRun();
    expect(sharingRunNow()).toBe(NEARBY_RUN_START);
    expect(heard).toHaveBeenCalled();
    off();
  });

  it('sends Connect from the page to the running room, and to no room once it stops', () => {
    const tap = vi.fn();
    sharingTapper(tap);
    sharingTap('s', false);
    expect(tap).toHaveBeenCalledWith('s');
    sharingTapper(null);
    sharingTap('s', false);
    expect(tap).toHaveBeenCalledTimes(1);
  });
});
