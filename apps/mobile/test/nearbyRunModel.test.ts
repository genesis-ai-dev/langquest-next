import { NOTHING_TO_CARRY } from '../src/nearby/readyToCarryModel';
import { radiosMayRun, type RadiosGate } from '../src/nearby/nearbyModel';
import {
  certOrgSeqOf, listedKey, mergeFarAhead, NearbyStartHeld, startWithin, namesOf, NEARBY_RADIO_TUNABLES, NEARBY_RUN_LIMIT_MS, NEARBY_RUN_START, NEARBY_SESSIONS_KEPT, nearbyOffered,
  nearbyRunReducer, nearbyViewOf, orgSeqHereOf, radiosFor, recordUnless, roomLimitsFor, sessionLineOf, swapOf, unitsWantedOf, libraryWantedOf, NEARBY_OPEN_CADENCE, NEARBY_OPEN_FRESH_MS, NEARBY_OPEN_PAUSE, NEARBY_OPEN_REST_MS, turnedAwayUnwelcome,
  NEARBY_OPEN_SCAN, NEARBY_WAIT_LIMIT_MS, NEARBY_OPEN_AWAKE_MS, NEARBY_LOW_FILE_BYTES, openFilesOf, openKeptAwake, sharingKeptAwake,
  type NearbyRunAction, type NearbyRunState, type SessionReportLike
} from '../src/nearby/nearbyRunModel';

/**
 * Share nearby's run as plain data (src/nearby/nearbyRunModel.ts and `radiosMayRun` in
 * nearbyModel.ts; docs/nearby-sync-plan.md 5.8, section 8's Radios): the one gate, what a press,
 * a lock and the room's stops do, and what the screen is handed. `useNearby` asks the gate on
 * every start path, and turns the room's reports into these actions.
 */

const OPEN: RadiosGate = { focused: true, onScreen: true, covered: false, worn: false, pressed: false, stopped: false };

const run = (...actions: NearbyRunAction[]): NearbyRunState => actions.reduce(nearbyRunReducer, NEARBY_RUN_START);
/** The gate as the hook asks it, from the run's state. */
const gateOf = (s: NearbyRunState, g: Partial<RadiosGate> = {}) => radiosMayRun({ ...OPEN, ...g, pressed: s.pressed, stopped: s.stopped !== null });

const report = (over: Partial<SessionReportLike> = {}): SessionReportLike => ({
  role: 'i', ended: { how: 'done' }, peer: { profileId: 'sam', tag: 'aaaaaaaaaaaa' }, newerAppNeeded: false, clockOff: false, linkKind: 'wifi-direct',
  got: { events: 4, refused: 1 }, sent: { events: 2 }, files: { got: 3, served: 1, failed: 0, noRoom: false, cutBackups: false }, libraryFiles: null, older: false, farAhead: [],
  ...over
});

describe('the one gate', () => {
  it('opens only focused, on screen, not covered and not stopped', () => {
    expect(radiosMayRun(OPEN)).toBe(true);
    for (const closed of [{ focused: false }, { onScreen: false }, { covered: true }, { stopped: true }]) expect(radiosMayRun({ ...OPEN, ...closed })).toBe(false);
  });

  it('on a worn phone, also needs a press', () => {
    expect(radiosMayRun({ ...OPEN, worn: true })).toBe(false);
    expect(radiosMayRun({ ...OPEN, worn: true, pressed: true })).toBe(true);
    expect(radiosMayRun({ ...OPEN, worn: true, pressed: true, covered: true })).toBe(false);
  });
});

describe('a worn phone', () => {
  const worn = true;

  it('opening the screen starts nothing, and a press starts it', () => {
    expect(gateOf(NEARBY_RUN_START, { worn })).toBe(false);
    expect(gateOf(run({ t: 'reopened', worn }), { worn })).toBe(false);
    expect(gateOf(run({ t: 'press', worn }), { worn })).toBe(true);
  });

  it('a lock clears the press and stops it for good: a typed code is still refused, and only a new press restarts', () => {
    const locked = run({ t: 'press', worn }, { t: 'started' }, { t: 'covered', worn });
    expect(locked).toMatchObject({ pressed: false, running: false, stopped: 'left' });
    // The code typed: the cover is up again, and nothing restarts.
    expect(gateOf(locked, { worn, covered: false })).toBe(false);
    expect(gateOf(nearbyRunReducer(locked, { t: 'reopened', worn }), { worn })).toBe(false);
    const again = nearbyRunReducer(locked, { t: 'press', worn });
    expect(again).toMatchObject({ pressed: true, stopped: null });
    expect(gateOf(again, { worn })).toBe(true);
  });

  it('a lock with no press changes nothing', () => {
    expect(run({ t: 'covered', worn })).toBe(NEARBY_RUN_START);
  });

  it('stops at the run limit and at "Up to date", and both latch until a new press', () => {
    expect(roomLimitsFor(true)).toEqual({ idleLimitMs: 300_000, waitLimitMs: 1_800_000, runLimitMs: NEARBY_RUN_LIMIT_MS, stopWhenLevel: true });
    expect(NEARBY_RUN_LIMIT_MS).toBe(600_000);
    for (const why of ['run', 'level'] as const) {
      const stopped = run({ t: 'press', worn }, { t: 'started' }, { t: 'room', report: { t: 'stopped', why }, worn });
      expect(stopped).toMatchObject({ running: false, stopped: why, pressed: false });
      expect(gateOf(stopped, { worn })).toBe(false);
      expect(gateOf(nearbyRunReducer(stopped, { t: 'look-again', worn }), { worn })).toBe(true);
    }
  });

  it('is warned at the first press, and again at each press after a lock', () => {
    const warned = run({ t: 'press', worn }, { t: 'warned' });
    expect(warned).toMatchObject({ warned: true, warnedOnce: true });
    const pressedAgain = nearbyRunReducer(nearbyRunReducer(warned, { t: 'covered', worn }), { t: 'press', worn });
    expect(pressedAgain).toMatchObject({ warned: false, warnedOnce: true });
  });

  it('never joins a hotspot, whose dialog names the application, and may still host', () => {
    const caps = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
    expect(radiosFor(caps, true)).toEqual({ directByName: true, band5: true, hotspot: true, joinHotspot: false });
    expect(radiosFor(caps, false)).toEqual(caps);
    expect(radiosFor({ ...caps, joinHotspot: false }, false).joinHotspot).toBe(false);
  });
});

describe('a phone with no cover', () => {
  const worn = false;

  it('starts by itself, stops in the background or on a blur, and resumes on coming back', () => {
    expect(gateOf(NEARBY_RUN_START)).toBe(true);
    const away = run({ t: 'started' }, { t: 'room', report: { t: 'stopped', why: 'asked' }, worn });
    expect(away).toMatchObject({ running: false, stopped: null });
    expect(gateOf(away, { onScreen: false })).toBe(false);
    expect(gateOf(away, { focused: false })).toBe(false);
    expect(gateOf(away)).toBe(true);
  });

  it('is a tapped share\'s room: it looks all the time, never stops by itself and offers its taps (2026-12-08)', () => {
    // docs/decisions/2026-12-08-share-nearby-is-one-switch.md: the share ends itself once up to date, quiet or old
    // (shareRunModel), so its room has no timing and no idle stop.
    expect(roomLimitsFor(false, 'run')).toEqual({ idleLimitMs: Number.POSITIVE_INFINITY, waitLimitMs: NEARBY_WAIT_LIMIT_MS, stopWhenLevel: false });
    expect(roomLimitsFor(false, 'run').cadence).toBeUndefined();
    expect(roomLimitsFor(false, 'run').taps).toBeUndefined();
  });

  it('keeps the screen awake through a whole tapped share, and under the switch while it shares or a card waits, up to their limit (2026-12-08)', () => {
    const none = { sharingSince: null, workSince: null, battery: null, now: 0 };
    expect(sharingKeptAwake('run', none)).toBe(true);
    // A person who tapped asked for it: a low battery does not cut it short.
    expect(sharingKeptAwake('run', { ...none, battery: { level: 0.05, plugged: false } })).toBe(true);
    expect(sharingKeptAwake('open', none)).toBe(false);
    expect(sharingKeptAwake('open', { ...none, sharingSince: 0, now: NEARBY_OPEN_AWAKE_MS - 1 })).toBe(true);
    expect(sharingKeptAwake('open', { ...none, sharingSince: 0, now: NEARBY_OPEN_AWAKE_MS })).toBe(false);
  });

  it('a stop by itself latches through the background, and Look again or reopening the screen restarts it', () => {
    for (const why of ['idle', 'wait', 'no-key'] as const) {
      const idle = run({ t: 'started' }, { t: 'room', report: { t: 'stopped', why }, worn });
      expect(idle.stopped).toBe(why);
      expect(gateOf(idle)).toBe(false);
      expect(gateOf(nearbyRunReducer(idle, { t: 'look-again', worn }))).toBe(true);
      expect(gateOf(nearbyRunReducer(idle, { t: 'reopened', worn }))).toBe(true);
    }
    expect(run({ t: 'failed' }).stopped).toBe('failed');
  });

  it('is never covered, so a lock does nothing', () => {
    expect(run({ t: 'started' }, { t: 'covered', worn })).toMatchObject({ running: true, stopped: null });
  });
});

describe('teammates and what came across', () => {
  const worn = false;
  const seen = (tags: string[], key: string | null = null) => ({ t: 'room' as const, report: { t: 'teammates' as const, seen: tags.map((tag) => ({ tag, key, older: false })) }, worn });

  it('shows a teammate once echoed, named from nearbyNames, and one with no echo as waiting on a tap', () => {
    const names = new Map([['K1', 'sam']]);
    const s = run({ t: 'started' }, { ...seen(['t1'], 'K1'), names }, { t: 'room', report: { t: 'maybe', tag: 't2' }, worn });
    expect(s.teammates).toEqual([
      { tag: 't1', key: 'K1', profileId: 'sam', older: false, state: 'here' },
      { tag: 't2', key: null, profileId: null, older: false, state: 'maybe' }
    ]);
    // A repeated "maybe" adds nothing; a tap shows it; and once echoed it is here.
    expect(nearbyRunReducer(s, { t: 'room', report: { t: 'maybe', tag: 't2' }, worn }).teammates).toHaveLength(2);
    expect(nearbyRunReducer(s, { t: 'tapped', tag: 't2' }).teammates[1]!.state).toBe('here');
    expect(nearbyRunReducer(s, seen(['t1', 't2'])).teammates.map((t) => [t.tag, t.state])).toEqual([['t1', 'here'], ['t2', 'here']]);
    // Someone who left drops off the list; one waiting on a tap stays.
    expect(nearbyRunReducer(s, seen([])).teammates.map((t) => t.tag)).toEqual(['t2']);
  });

  it('follows a session: exchanging, progress, then a line of what came across and the teammate done', () => {
    let s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'level' }, worn });
    expect(s.level).toBe(true);
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn });
    expect(s).toMatchObject({ level: false, current: { tag: 't1', role: 'i', eventsIn: 0 } });
    expect(s.teammates[0]!.state).toBe('exchanging');
    // The teammate stays on the list while the room, scanning held, leaves it out.
    expect(nearbyRunReducer(s, seen([])).teammates.map((t) => [t.tag, t.state])).toEqual([['t1', 'exchanging']]);
    s = nearbyRunReducer(s, { t: 'progress', report: report() });
    expect(s.current).toMatchObject({ eventsIn: 4, eventsOut: 2, filesIn: 3, filesOut: 1 });
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: report({ clockOff: true, farAhead: [{ actorId: 'kim', hlc: '9' }] }) }, worn });
    expect(s.current).toBeNull();
    expect(s.teammates[0]).toMatchObject({ tag: 't1', profileId: 'sam', state: 'done' });
    expect(s.sessions).toEqual([sessionLineOf('t1', report())]);
    expect(s).toMatchObject({ clockOff: true, farAhead: [{ actorId: 'kim', hlc: '9' }], newerAppNeeded: false });
  });

  it('counts guide pictures and audio apart from recordings, as they come and in the line, and none when the phones swapped none', () => {
    // A newcomer's starting copy carries no guide files; their first Wi-Fi session brings them (5.12, Library files).
    const guides = report({ libraryFiles: { got: 7 } });
    let s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn });
    expect(s.current).toMatchObject({ guideFilesIn: 0 });
    s = nearbyRunReducer(s, { t: 'progress', report: guides });
    expect(s.current).toMatchObject({ filesIn: 3, guideFilesIn: 7 });
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: guides }, worn });
    expect(s.sessions[0]).toMatchObject({ filesIn: 3, guideFilesIn: 7 });
    // Over the Bluetooth pipe, or with a phone that cannot take them, the report says null.
    expect(sessionLineOf('t1', report()).guideFilesIn).toBe(0);
    // Those the teammate held that waited for room are said too (2026-11-24 review, item 22).
    expect(sessionLineOf('t1', report({ libraryFiles: { got: 1, short: 4 } })).guideFilesShort).toBe(4);
    expect(sessionLineOf('t1', report()).guideFilesShort).toBe(0);
  });

  // 2026-12-07: the library's documents come at a session's end, after the recordings; their count is what moves then.
  it('counts the library\'s documents taken, as they come and in the line, and none when it took none', () => {
    let s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn });
    expect(s.current).toMatchObject({ docsIn: 0 });
    s = nearbyRunReducer(s, { t: 'progress', report: report({ topUp: { kept: 12 } }) });
    expect(s.current).toMatchObject({ filesIn: 3, docsIn: 12 });
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: report({ topUp: { kept: 40 } }) }, worn });
    expect(s.sessions[0]).toMatchObject({ docsIn: 40 });
    expect(sessionLineOf('t1', report()).docsIn).toBe(0);
    expect(sessionLineOf('t1', report({ topUp: null })).docsIn).toBe(0);
  });

  // 2026-11-30: whichever room holds the radios says when they start and stop; the header reads it (radiosNow.ts).
  it('a radios report changes nothing in the run', () => {
    const on = run({ t: 'started' });
    expect(nearbyRunReducer(on, { t: 'room', report: { t: 'radios', on: true }, worn })).toBe(on);
  });

  it('says "Up to date" only once this run heard someone: level with nobody heard is still looking (5.11)', () => {
    const upToDate = (s: NearbyRunState) => nearbyViewOf({
      offered: true, whyNot: null, radiosOff: [], permissions: { state: 'granted', step: { t: 'ready' } }, worn, run: s, holding: 0, hold: true, carry: NOTHING_TO_CARRY
    }).level;
    const level = { t: 'room' as const, report: { t: 'level' as const }, worn };
    // Nobody ever heard: the room is level at once, and the screen keeps looking.
    const alone = run({ t: 'started' }, level);
    expect(upToDate(alone)).toBe(false);
    // Someone heard after the room went level, with nothing to swap: the room says level no more, and the screen is up to date.
    expect(upToDate(nearbyRunReducer(alone, seen(['t1'])))).toBe(true);
    // One who echoed no salt may be a played-back advert: met only once the person taps it, as the room counts it.
    const maybe = { t: 'room' as const, report: { t: 'maybe' as const, tag: 't2' }, worn };
    expect(upToDate(run({ t: 'started' }, maybe, level))).toBe(false);
    expect(upToDate(run({ t: 'started' }, maybe, { t: 'tapped', tag: 't2' }, level))).toBe(true);
    // One who connected to this phone was met too.
    expect(upToDate(run({ t: 'started' }, { t: 'room', report: { t: 'session', tag: null, role: 'r' }, worn }, { t: 'room', report: { t: 'ended', tag: null, report: report({ role: 'r' }) }, worn }, level))).toBe(true);
    // Met and gone stays met; a new run starts with nobody heard again.
    const met = run({ t: 'started' }, seen(['t1']), seen([]), level);
    expect(upToDate(met)).toBe(true);
    const again = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'stopped', why: 'asked' }, worn }, { t: 'started' }, level);
    expect(upToDate(again)).toBe(false);
    // Found on two emulators: opened again, the screen said the last run's "Up to date" until the room started.
    expect(upToDate(nearbyRunReducer(met, { t: 'reopened', worn }))).toBe(false);
    expect(upToDate(nearbyRunReducer(met, { t: 'reopened', worn: !worn }))).toBe(false);
  });

  // 2026-12-08: the rest of the documents come after the recordings; a session cut then shared the work.
  it('marks a session cut once all the work had gone across as shared, not missed, and its line says so', () => {
    let s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn });
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: report({ ended: { how: 'dropped' }, workDone: true }) }, worn });
    expect(s.teammates[0]).toMatchObject({ tag: 't1', profileId: 'sam', state: 'shared' });
    expect(s.sessions[0]).toMatchObject({ how: 'dropped', workDone: true });
    expect(sessionLineOf('t1', report()).workDone).toBe(false);
    // Ended well, it is done whatever it says of the work.
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: report({ workDone: true }) }, worn });
    expect(s.teammates[0]!.state).toBe('done');
  });

  it('learns a responder\'s teammate from its report, and marks a session that did not end well as missed', () => {
    let s = run({ t: 'started' }, { t: 'room', report: { t: 'session', tag: null, role: 'r' }, worn });
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: null, report: report({ role: 'r', ended: { how: 'dropped' }, newerAppNeeded: true }) }, worn });
    expect(s.teammates).toEqual([{ tag: 'aaaaaaaaaaaa', key: null, profileId: 'sam', older: false, state: 'missed' }]);
    expect(s.sessions[0]).toMatchObject({ role: 'r', how: 'dropped', tag: 'aaaaaaaaaaaa' });
    expect(s.newerAppNeeded).toBe(true);
    // A silent end with nobody known names no teammate.
    const silent = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: null, report: report({ peer: null, ended: { how: 'silent' } }) }, worn });
    expect(silent.teammates).toHaveLength(1);
  });

  // Carl's test of three phones, 2026-12-23: a teammate sharing with a third phone read "Did not finish" for minutes. Why:
  // nothing was tried with it, so nothing failed, and the person should know that it is busy and that they need do nothing.
  it('a teammate that answers busy is busy, not missed, with no line of its own, until a session with it', () => {
    const busy = { t: 'room' as const, report: { t: 'ended' as const, tag: 't1', report: report({ peer: null, ended: { how: 'heard', reason: 'busy' } }) }, worn };
    const s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn }, busy);
    expect(s.teammates[0]).toMatchObject({ tag: 't1', state: 'busy' });
    expect(s.sessions).toEqual([]);
    // Heard again meanwhile, it is still busy; turned away for another reason, or once met, it is not.
    expect(nearbyRunReducer(s, seen(['t1'])).teammates[0]!.state).toBe('busy');
    const other = { ...busy, report: { ...busy.report, report: report({ ended: { how: 'heard', reason: 'protocol' } }) } };
    expect(nearbyRunReducer(s, other).teammates[0]!.state).toBe('missed');
    expect(nearbyRunReducer(s, { ...busy, report: { ...busy.report, report: report() } }).teammates[0]!.state).toBe('done');
  });

  it('a teammate whose session ended for a phone that waits is busy, not done, and what came keeps its line', () => {
    const over = { t: 'ended' as const, tag: 't1', report: report({ files: { got: 40, served: 0, failed: 0, noRoom: false, cutBackups: false, turn: true } }) };
    const s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'session', tag: 't1', role: 'i' }, worn }, { t: 'room', report: over, worn });
    expect(s.teammates[0]).toMatchObject({ tag: 't1', state: 'busy' });
    expect(s.sessions).toHaveLength(1);
  });

  it('a stop clears who is here, keeps what came across, and progress with no session changes nothing', () => {
    let s = run({ t: 'started' }, seen(['t1']), { t: 'room', report: { t: 'ended', tag: 't1', report: report() }, worn });
    expect(nearbyRunReducer(s, { t: 'progress', report: report() })).toBe(s);
    s = nearbyRunReducer(s, { t: 'room', report: { t: 'stopped', why: 'asked' }, worn });
    expect(s).toMatchObject({ teammates: [], running: false });
    expect(s.sessions).toHaveLength(1);
    expect(nearbyRunReducer(s, { t: 'find-error', code: 'BLUETOOTH_OFF' }).findError).toBe('BLUETOOTH_OFF');
    expect(nearbyRunReducer({ ...s, findError: 'X' }, { t: 'started' }).findError).toBeNull();
  });

  // Carl's test, 2026-12-21: each session drew a card of its own, so one teammate stood on the page many times over.
  it('keeps one line for each teammate: counts summed, how it ended from the last, the newest teammates only', () => {
    const ended = (tag: string, over: Parameters<typeof report>[0] = {}) => ({ t: 'room' as const, report: { t: 'ended' as const, tag, report: report(over) }, worn });
    const of = (n: number) => ({ profileId: `p${n}`, tag: `t${n}` });
    let s = run({ t: 'started' }, ended('t1', { peer: of(1) }), ended('t2', { peer: of(2) }), ended('t1', { peer: of(1), ended: { how: 'dropped' } }));
    expect(s.sessions.map((l) => [l.profileId, l.how, l.filesIn, l.filesOut, l.eventsIn, l.eventsOut])).toEqual([['p2', 'done', 3, 1, 4, 2], ['p1', 'dropped', 6, 2, 8, 4]]);
    // Tries that move nothing never push out what did go across.
    const nothing = report({ peer: of(1), got: { events: 0, refused: 0 }, sent: { events: 0 }, files: { got: 0, served: 0, failed: 0, noRoom: false, cutBackups: false } });
    for (let i = 0; i < NEARBY_SESSIONS_KEPT + 3; i++) s = nearbyRunReducer(s, { t: 'room', report: { t: 'ended', tag: 't1', report: nothing }, worn });
    expect(s.sessions.map((l) => [l.profileId, l.filesIn])).toEqual([['p2', 3], ['p1', 6]]);
    for (let i = 3; i < NEARBY_SESSIONS_KEPT + 6; i++) s = nearbyRunReducer(s, ended(`t${i}`, { peer: of(i) }));
    expect(s.sessions).toHaveLength(NEARBY_SESSIONS_KEPT);
    expect(s.sessions.at(-1)!.tag).toBe(`t${NEARBY_SESSIONS_KEPT + 5}`);
  });

  // The same test: "Up to date" stood on both phones while the recording had not gone.
  it('marks a teammate whose recordings were left behind as waiting, not up to date, until a session brings them', () => {
    const left = (tap: 'there' | null, n = 1) => ({ got: 0, served: 0, failed: 0, noRoom: false, cutBackups: false, waiting: { mine: n, theirs: 0, tap } });
    const ended = (files: ReturnType<typeof report>['files']) => ({ t: 'room' as const, report: { t: 'ended' as const, tag: 't1', report: report({ files }) }, worn });
    let s = run({ t: 'started' }, seen(['t1']), ended(left(null)));
    expect(s.teammates[0]!.state).toBe('waiting');
    expect(s.sessions[0]!.triesAgain).toBe(true);
    expect(nearbyRunReducer(s, ended(left('there'))).sessions[0]!.triesAgain).toBe(false);
    // Nothing counted waits: only library files wanted a link.
    expect(nearbyRunReducer(s, ended(left(null, 0))).teammates[0]!.state).toBe('done');
    s = nearbyRunReducer(s, ended(report().files));
    expect(s.teammates[0]!.state).toBe('done');
    expect(s.sessions[0]).toMatchObject({ filesIn: 3, filesOut: 1, triesAgain: false });
  });

  it('a phone that was connected to shows who it shares with from Hello on, as they share', () => {
    let s = run({ t: 'started' }, { t: 'room', report: { t: 'session', tag: null, role: 'r' }, worn });
    s = nearbyRunReducer(s, { t: 'progress', report: report({ role: 'r', peer: null }) });
    expect(s).toMatchObject({ current: { tag: null }, teammates: [] });
    s = nearbyRunReducer(s, { t: 'progress', report: report({ role: 'r' }) });
    expect(s).toMatchObject({ current: { tag: 'aaaaaaaaaaaa', filesIn: 3 }, teammates: [{ tag: 'aaaaaaaaaaaa', profileId: 'sam', state: 'exchanging' }] });
  });

  it('keeps one far-ahead line per author, the furthest', () => {
    expect(mergeFarAhead([{ actorId: 'a', hlc: '5' }], [{ actorId: 'a', hlc: '3' }, { actorId: 'b', hlc: '1' }, { actorId: 'a', hlc: '7' }]))
      .toEqual([{ actorId: 'a', hlc: '7' }, { actorId: 'b', hlc: '1' }]);
  });
});

describe('what the room is given', () => {
  it('offers Share nearby only with a certificate and a discovery key', () => {
    const key = { gen: 1, key: 'k', floor: 1, direct: true };
    expect(nearbyOffered(true, key)).toBe(true);
    expect(nearbyOffered(false, key)).toBe(false);
    expect(nearbyOffered(true, null)).toBe(false);
    expect(nearbyOffered(true, undefined)).toBe(false);
  });

  it('takes orgSeqHere as the organization\'s cursor or its checkpoint, whichever is further', () => {
    expect(orgSeqHereOf(null)).toBe(0);
    expect(orgSeqHereOf({ cursor: 12, checkpointSeq: null })).toBe(12);
    expect(orgSeqHereOf({ cursor: 12, checkpointSeq: 40 })).toBe(40);
  });

  it('reads the certificate\'s orgSeq, and an unreadable one never allows a hand-on', () => {
    expect(certOrgSeqOf([{ kind: 'worker@1', body: { org: { orgSeq: 77 } } }])).toBe(77);
    expect(certOrgSeqOf(undefined)).toBe(Number.POSITIVE_INFINITY);
    expect(certOrgSeqOf([{ body: { org: { orgSeq: '7' } } }])).toBe(Number.POSITIVE_INFINITY);
  });

  it('keeps a key on the revocation list from being picked, and an unknown key is not listed', () => {
    const list = { keys: [['K1', 'sam', 5]] as const };
    expect(listedKey(list, 'K1')).toBe(true);
    expect(listedKey(list, 'K2')).toBe(false);
    expect(listedKey(list, null)).toBe(false);
    expect(listedKey(null, 'K1')).toBe(false);
  });

  it('works out from holdings whether two phones have anything to swap, and an unknown key counts as yes', () => {
    const holdings = new Map([['me', { files: ['a', 'b'] }], ['them', { files: ['b', 'c'] }], ['same', { files: ['a', 'b'] }]]);
    expect(swapOf(holdings, 'me', 'them')).toEqual({ hasWhatIWant: true, wantsWhatIHave: true });
    expect(swapOf(holdings, 'me', 'same')).toEqual({ hasWhatIWant: false, wantsWhatIHave: false });
    expect(swapOf(holdings, 'me', null)).toEqual({ hasWhatIWant: true, wantsWhatIHave: true });
    expect(swapOf(holdings, 'nobody', 'them')).toEqual({ hasWhatIWant: true, wantsWhatIHave: false });
  });

  it('reads nearbyNames, and anything unreadable as nothing', () => {
    expect(namesOf(JSON.stringify([['K1', 'sam'], ['K2', 3], 'x']))).toEqual(new Map([['K1', 'sam']]));
    expect(namesOf(null)).toEqual(new Map());
    expect(namesOf('{')).toEqual(new Map());
    expect(namesOf('{}')).toEqual(new Map());
  });
});

describe('what the screen is handed', () => {
  it('asks a worn phone for a press until it has one, and passes the run through', () => {
    const facts = {
      offered: true, iphone: false, tapCoversAll: false, whyNot: null, radiosOff: [], permissions: { state: 'granted' as const, step: { t: 'ready' as const } }, worn: true,
      holding: 3, hold: false, carry: NOTHING_TO_CARRY
    };
    expect(nearbyViewOf({ ...facts, run: NEARBY_RUN_START })).toMatchObject({ needsPress: true, holding: 3, hold: false, running: false });
    const pressed = run({ t: 'press', worn: true }, { t: 'started' });
    expect(nearbyViewOf({ ...facts, run: pressed })).toMatchObject({ needsPress: false, running: true });
    expect(nearbyViewOf({ ...facts, worn: false, run: NEARBY_RUN_START }).needsPress).toBe(false);
    // An iPhone: its words, and its one tap for every teammate without an echo.
    expect(nearbyViewOf({ ...facts, worn: false, iphone: true, tapCoversAll: true, run: NEARBY_RUN_START })).toMatchObject({ iphone: true, tapCoversAll: true, needsPress: false });
  });
});

// Found on two emulators: a start held on the language's turn left "Starting…" up for good, with no button.
describe('a start that does not finish in time', () => {
  it('fails, naming where it waited, so the screen offers Look again', async () => {
    const never = new Promise<void>(() => undefined);
    const err = await startWithin(never, Promise.resolve(), () => 'summary').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NearbyStartHeld);
    expect((err as NearbyStartHeld).at).toBe('summary');
    expect((err as Error).name).toBe('NearbyStartHeld');
  });

  it('a start in time goes on, and its own failure is its own', async () => {
    await expect(startWithin(Promise.resolve(), new Promise<void>(() => undefined), () => null)).resolves.toBeUndefined();
    await expect(startWithin(Promise.reject(new Error('BLUETOOTH_OFF')), new Promise<void>(() => undefined), () => 'find')).rejects.toThrow('BLUETOOTH_OFF');
  });
});

describe('an iPhone (section 7, phase 5)', () => {
  const worn = false;
  const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
  const iphone = { directByName: false, band5: false, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };

  it("says awdl and joinDirect in arrange's radios when the module does, and Android's radios stay as they were", () => {
    expect(radiosFor(iphone, worn)).toEqual(iphone);
    expect(radiosFor(android, worn)).toEqual(android);
    expect(Object.keys(radiosFor({ ...android, awdl: false, joinDirect: false }, worn)).sort()).toEqual(['band5', 'directByName', 'hotspot', 'joinHotspot']);
  });

  it('leaves joinDirect out when the tunable turns it off, and keeps awdl and the hotspot', () => {
    expect(NEARBY_RADIO_TUNABLES.joinDirect).toBe(true);
    expect(radiosFor(iphone, worn, { joinDirect: false })).toEqual({ directByName: false, band5: false, hotspot: false, joinHotspot: true, awdl: true });
  });

  it('marks every teammate waiting on a tap as here with one tap, where one tap covers them all', () => {
    const maybe = (tag: string): NearbyRunAction => ({ t: 'room', report: { t: 'maybe', tag }, worn });
    const s = run({ t: 'started' }, maybe('@salt1'), maybe('@salt2'), maybe('t3'));
    expect(s.teammates.map((t) => t.state)).toEqual(['maybe', 'maybe', 'maybe']);
    // Known only by their salts, they have no key and no name.
    expect(s.teammates[0]).toMatchObject({ tag: '@salt1', key: null, profileId: null });
    expect(nearbyRunReducer(s, { t: 'tapped', tag: '@salt1', all: true }).teammates.map((t) => t.state)).toEqual(['here', 'here', 'here']);
    expect(nearbyRunReducer(s, { t: 'tapped', tag: '@salt1' }).teammates.map((t) => t.state)).toEqual(['here', 'maybe', 'maybe']);
    expect(nearbyRunReducer(s, { t: 'tapped', tag: '@salt1', all: true }).met).toBe(true);
  });
});

// Sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6).
describe('the room while LangQuest is open', () => {
  it('has no idle stop and no run limit, offers its taps, keeps the meetup, steady and sleep timing, and keeps the wait backstop', () => {
    // 2026-12-08: Connect is a card under the switch, so the switch's room offers the tap a meeting's did.
    expect(roomLimitsFor(false, 'open')).toEqual({
      idleLimitMs: Number.POSITIVE_INFINITY, waitLimitMs: NEARBY_WAIT_LIMIT_MS, stopWhenLevel: false, cadence: NEARBY_OPEN_CADENCE
    });
    // 2026-11-29: ten minutes of meetup from each start and from hearing a teammate again; steady is the timing before
    // it at "Up to date"; asleep after half an hour with nobody heard, a burst every three minutes, the same pause.
    expect(NEARBY_OPEN_CADENCE).toEqual({
      meetupMs: 10 * 60_000, sleepAfterMs: 30 * 60_000,
      steady: { levelScan: NEARBY_OPEN_SCAN, levelPause: NEARBY_OPEN_PAUSE },
      sleep: { levelScan: { onMs: 6_000, everyMs: 3 * 60_000 }, levelPause: NEARBY_OPEN_PAUSE }
    });
    expect(NEARBY_OPEN_CADENCE.sleep.levelScan.everyMs).toBeGreaterThan(NEARBY_OPEN_CADENCE.steady.levelScan.everyMs);
    expect(NEARBY_OPEN_SCAN.onMs).toBeLessThan(NEARBY_OPEN_SCAN.everyMs);
    // Carl, 2026-11-24: three minutes on the air of every four at "Up to date", the share the old 30-minute run and
    // 10-minute rest gave, with a burst at the start of each on-time; a rest of a minute; a window of two weeks.
    expect(NEARBY_OPEN_PAUSE).toEqual({ onMs: 3 * 60_000, everyMs: 4 * 60_000 });
    expect(NEARBY_OPEN_PAUSE.onMs / NEARBY_OPEN_PAUSE.everyMs).toBe(30 / 40);
    expect(NEARBY_OPEN_PAUSE.everyMs % NEARBY_OPEN_SCAN.everyMs).toBe(0);
    expect([NEARBY_OPEN_REST_MS, NEARBY_OPEN_FRESH_MS]).toEqual([60_000, 14 * 86_400_000]);
    // A tapped share's room has none of the timing (2026-12-08).
    expect(roomLimitsFor(false, 'run')).toEqual(roomLimitsFor(false, 'screen'));
    expect(roomLimitsFor(false, 'run').cadence).toBeUndefined();
  });

  it('never offers a hotspot, a hotspot join or a Wi-Fi Direct join of its own accord: Wi-Fi Direct between Androids, else Bluetooth', () => {
    const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
    const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
    const unanswered = { directWifi: false };
    // 2026-12-08: it says what a tap would do: an Android hosts a hotspot for a partner whose person tapped, and each
    // would join a partner's Wi-Fi once its own person taps (sync's `arrangePlan`).
    expect(radiosFor(android, false, NEARBY_RADIO_TUNABLES, unanswered)).toEqual({ directByName: true, band5: true, hotspot: false, joinHotspot: false, hostsForRun: true, joinsInRun: true });
    expect(radiosFor(iphone, false, NEARBY_RADIO_TUNABLES, unanswered)).toEqual({ directByName: false, band5: true, hotspot: false, joinHotspot: false, joinsInRun: true });
    // Without the tunable an iPhone still joins a hotspot once tapped.
    expect(radiosFor(iphone, false, { joinDirect: false }, unanswered).joinsInRun).toBe(true);
    expect(radiosFor({ ...iphone, joinHotspot: false }, false, { joinDirect: false }, unanswered).joinsInRun).toBeUndefined();
  });

  it('a tapped share says all the phone can do, and `run` (2026-12-08)', () => {
    const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
    expect(radiosFor(android, false, NEARBY_RADIO_TUNABLES, null, true)).toEqual({ directByName: true, band5: true, hotspot: true, joinHotspot: true, run: true });
    expect(radiosFor(android, false, NEARBY_RADIO_TUNABLES, null).run).toBeUndefined();
  });

  it('two iPhones use Apple\'s Wi-Fi once Local Network was asked on this phone, so iOS asks nothing then (2026-12-04, 2026-12-22)', () => {
    const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
    expect(radiosFor(iphone, false, NEARBY_RADIO_TUNABLES, { directWifi: true })).toEqual({ directByName: false, band5: true, hotspot: false, joinHotspot: false, awdl: true, joinsInRun: true });
    // Never an Android's Wi-Fi of its own accord, which asks each time, and nothing an Android cannot do.
    const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
    expect(radiosFor(android, false, NEARBY_RADIO_TUNABLES, { directWifi: true })).toEqual({ directByName: true, band5: true, hotspot: false, joinHotspot: false, hostsForRun: true, joinsInRun: true });
  });

  it('keeps the screen awake while it shares or a card waits, up to ten minutes from each, never on a low battery (2026-12-08)', () => {
    expect(NEARBY_OPEN_AWAKE_MS).toBe(10 * 60_000);
    const at = (over: Partial<Parameters<typeof openKeptAwake>[0]>) => openKeptAwake({ sharingSince: null, workSince: null, battery: null, now: 1_000, ...over });
    expect(at({})).toBe(false);
    expect(at({ sharingSince: 1_000 })).toBe(true);
    expect(at({ sharingSince: 1_000, now: 1_000 + NEARBY_OPEN_AWAKE_MS - 1 })).toBe(true);
    expect(at({ sharingSince: 1_000, now: 1_000 + NEARBY_OPEN_AWAKE_MS })).toBe(false);
    // A card that waits on the person: the screen stays on so they see it.
    expect(at({ workSince: 1_000, now: 1_000 + NEARBY_OPEN_AWAKE_MS - 1 })).toBe(true);
    expect(at({ workSince: 1_000, now: 1_000 + NEARBY_OPEN_AWAKE_MS })).toBe(false);
    // Below a fifth of the battery and off the charger, never; on the charger, or a level it cannot read, as above.
    expect(at({ sharingSince: 1_000, battery: { level: 0.19, plugged: false } })).toBe(false);
    expect(at({ sharingSince: 1_000, battery: { level: 0.2, plugged: false } })).toBe(true);
    expect(at({ sharingSince: 1_000, battery: { level: 0.05, plugged: true } })).toBe(true);
  });

  it('moves files with no limit on the charger or at half the battery, a limit below, and recordings alone below a fifth (2026-12-08)', () => {
    expect(openFilesOf(100, { level: 0.9, plugged: false })).toEqual({ recordingsOnly: false });
    expect(openFilesOf(100, { level: 0.5, plugged: false })).toEqual({ recordingsOnly: false });
    expect(openFilesOf(100, { level: 0.05, plugged: true })).toEqual({ recordingsOnly: false });
    expect(openFilesOf(100, { level: 0.49, plugged: false })).toEqual({ fileBytes: 100, limit: 'mid', recordingsOnly: false });
    expect(openFilesOf(100, { level: 0.2, plugged: false })).toEqual({ fileBytes: 100, limit: 'mid', recordingsOnly: false });
    expect(openFilesOf(100, { level: 0.19, plugged: false })).toEqual({ fileBytes: NEARBY_LOW_FILE_BYTES, limit: 'low', recordingsOnly: true });
    // A phone that cannot say its level counts as the middle.
    expect(openFilesOf(100, { level: null, plugged: false })).toEqual({ fileBytes: 100, limit: 'mid', recordingsOnly: false });
  });

  it('a room stopped as a cover goes on writes no record, read at the moment it is written', () => {
    const kept: string[] = [];
    let worn = false;
    const record = recordUnless((r: string) => kept.push(r), () => worn);
    record('a session');
    worn = true;
    record('the room, stopped by the cover');
    expect(kept).toEqual(['a session']);
    // Share nearby passes no such rule, and records as before.
    const plain = recordUnless((r: string) => kept.push(r), undefined);
    plain('a screen room');
    expect(kept).toEqual(['a session', 'a screen room']);
  });

  // Carl, 2026-11-24: a teammate whose window ran out, standing near the team, must not stop the mode for everyone.
  it('rests only after turning away a phone whose chain did not check; a teammate past the window is passed over', () => {
    expect(turnedAwayUnwelcome({ ended: { how: 'said', reason: 'identity', detail: 'listed' } })).toBe(true);
    expect(turnedAwayUnwelcome({ ended: { how: 'said', reason: 'identity', detail: 'wrong organization' } })).toBe(true);
    for (const ended of [
      { how: 'said', reason: 'identity', detail: 'certificate not recent' }, { how: 'said', reason: 'not-member' }, { how: 'heard', reason: 'identity' },
      { how: 'done' }, { how: 'said', reason: 'busy' }, { how: 'heard', reason: 'stopped' }, { how: 'silent' }, { how: 'dropped' }
    ]) {
      expect(turnedAwayUnwelcome({ ended }), JSON.stringify(ended)).toBe(false);
    }
  });

  // The one switch (2026-11-29): a phone that wears a cover has none, and waits for a press each time (decision 231).
  it('shows the Share nearby switch once read, never on a worn phone, and whether the phone is offline', () => {
    const facts = {
      offered: true, iphone: false, tapCoversAll: false, whyNot: null, radiosOff: [], permissions: { state: 'granted' as const, step: { t: 'ready' as const } },
      worn: false, run: NEARBY_RUN_START, holding: 0, hold: true, carry: NOTHING_TO_CARRY
    };
    expect(nearbyViewOf(facts).switchOn).toBeNull();
    expect(nearbyViewOf(facts).offline).toBe(false);
    expect(nearbyViewOf({ ...facts, switchOn: true, offline: true })).toMatchObject({ switchOn: true, offline: true });
    expect(nearbyViewOf({ ...facts, switchOn: false }).switchOn).toBe(false);
    expect(nearbyViewOf({ ...facts, worn: true, switchOn: true }).switchOn).toBeNull();
  });
});

// 2026-11-30: a passage kept here that a teammate said its phone holds whole makes that teammate worth a session.
describe('what this phone wants of each teammate\'s phone', () => {
  const lists = [{ key: 'sam', units: ['MAT.1', 'MAT.2', 'MAT.3'] }, { key: 'ana', units: ['MAT.3'] }];
  it('the passages kept here and not held whole that each said it holds, in its order, and none of anyone else', () => {
    const wanted = unitsWantedOf(lists, ['MAT.3', 'MAT.1', 'LUK.1']);
    expect(wanted('sam')).toEqual(['MAT.1', 'MAT.3']);
    expect(wanted('ana')).toEqual(['MAT.3']);
    expect(wanted('cy')).toEqual([]);
  });

  it('nothing at all while every passage kept here is held whole', () => {
    expect(unitsWantedOf(lists, [])('sam')).toEqual([]);
  });
});

// docs/decisions/2026-12-01-study-files-a-teammate-holds-are-a-reason-to-meet.md: a library file a kept passage here lacks,
// that a teammate said its phone holds, makes that teammate worth a session.
describe('the library files this phone wants of each teammate\'s phone', () => {
  const short = (k: string) => k.slice(0, 4);
  const lists = [{ key: 'sam', files: ['aaaa', 'bbbb', 'cccc'] }, { key: 'ana', files: ['cccc'] }];
  it('the files kept passages here lack that each said it holds, by the start of each key, and none of anyone else', () => {
    const wanted = libraryWantedOf(lists, ['cccc1111', 'aaaa2222', 'dddd3333'], short);
    expect(wanted('sam')).toEqual(['cccc1111', 'aaaa2222']);
    expect(wanted('ana')).toEqual(['cccc1111']);
    expect(wanted('cy')).toEqual([]);
  });

  it('nothing at all while kept passages lack no library file', () => {
    expect(libraryWantedOf(lists, [], short)('sam')).toEqual([]);
  });
});
