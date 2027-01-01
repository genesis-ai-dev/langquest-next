import type { NearbyRoomEvent } from '@langquest-next/sync/nearby';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEARBY_ONLINE_GRACE_MS } from '../src/nearby/nearbyModel';
import type { Ctx } from '../src/shell/ctx';
import { fakeReact, drawn } from './fakeReact';

/**
 * When the one sharing room starts and stops (src/nearby/useNearbyWhileOpen.native.ts, mounted by
 * src/shell/NearbyWhileOpen.native.tsx; docs/nearby-sync-plan.md 15.6), with the room itself, the radios and the phone faked and
 * the app's own owner, tapped share, cards and gate (`openMayRun`, nearbyModel.test.ts) as they are. Why: the gate's rules were
 * tested and what carries them out was not. A radio left on behind the app lock, the disguise or a closed app tells whoever holds
 * the phone, or stands near it, what it is; a room swapped or stopped in the middle of a session leaves a teammate's recordings
 * behind; and two rooms at once turn each other's radios off.
 */

const phone = vi.hoisted(() => {
  const storeOf = <T,>(first: T) => {
    let value = first;
    const listeners = new Set<() => void>();
    return {
      get: () => value,
      set: (next: T) => { value = next; for (const hear of [...listeners]) hear(); },
      on: (hear: () => void) => { listeners.add(hear); return () => { listeners.delete(hear); }; }
    };
  };
  return {
    /** What the phone keeps for nearby: the switch, and the organizations staff turned it on for. */
    held: storeOf({ on: true, orgs: ['o1'] }),
    locked: storeOf(false),
    worn: storeOf(false),
    recording: storeOf(false),
    app: { state: 'active', listeners: new Set<(state: string) => void>() },
    /** A system question is up: a permission's, or a meeting's Wi-Fi join. */
    asking: false,
    /** The microphone's question is up. */
    microphone: false,
    joining: null as null | Promise<void>,
    findError: null as null | ((code: string) => void),
    /** Held back until the test lets the room's pieces come. */
    pieces: null as null | Promise<void>,
    startFails: false,
    rooms: [] as { mode: string; log: string[]; report: (e: unknown) => void; from: unknown; isRunning: boolean; held: boolean }[],
    /** Every room's starts and stops, in order; and the most that ran at once. */
    log: [] as string[],
    most: 0,
    awake: false,
    noted: [] as string[],
    diag: [] as string[]
  };
});

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    get currentState() { return phone.app.state; },
    addEventListener: (_: string, hear: (state: string) => void) => { phone.app.listeners.add(hear); return { remove: () => { phone.app.listeners.delete(hear); } }; }
  }
}));
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => { phone.awake = true; }, deactivateKeepAwake: async () => { phone.awake = false; } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string) => { phone.noted.push(where); }, reportError: () => 'E-0' }));
vi.mock('../src/storage/store', () => ({ getStore: async () => ({ clearMeta: async () => undefined }) }));
vi.mock('../src/recording/recorderState', () => ({ isRecording: phone.recording.get, onRecordingChange: phone.recording.on }));
vi.mock('../src/recording/askForMicrophone', () => ({ microphonePromptOpen: () => phone.microphone }));
vi.mock('../src/appLock/useAppLock', async () => {
  const { fakeReact: react } = await import('./fakeReact');
  return { useAppLock: () => ({ people: ['ana'], actorId: 'ana', locked: react.useSyncExternalStore(phone.locked.on, phone.locked.get) }) };
});
vi.mock('../src/shell/useAppCovered', async () => {
  const { fakeReact: react } = await import('./fakeReact');
  return { useAppCovered: () => ({ covered: false, worn: react.useSyncExternalStore(phone.worn.on, phone.worn.get) }) };
});
vi.mock('../src/shell/appCovered', () => ({ wornNow: phone.worn.get }));
vi.mock('../src/nearby/nearbyIdentity.native', () => ({
  nearbyOpenOrgs: async () => new Set(phone.held.get().orgs), nearbyOpenSwitch: async () => phone.held.get().on, onNearbyHeld: phone.held.on
}));
vi.mock('../src/nearby/nearbyLink.native', () => {
  const radio = {
    facts: async () => ({ sdk: 34, bluetoothOn: true, wifiOn: true, locationOn: true, granted: true }),
    joiningHotspot: () => phone.joining !== null,
    whenJoinsEnd: () => phone.joining ?? Promise.resolve(),
    onFindError: (hear: (code: string) => void) => { phone.findError = hear; return () => { phone.findError = null; }; }
  };
  return { nearbyRadio: () => radio };
});
vi.mock('../src/nearby/nearbyPermissions', async () => {
  const { nearbyPermissionsFor } = await import('../src/nearby/nearbyPermissionsModel');
  return {
    phoneSystem: () => ({ os: 'android', sdk: 34 }), askingForNearby: () => phone.asking,
    checkNearbyPermissions: async () => Object.fromEntries(nearbyPermissionsFor(34).map((p) => [p, 'granted']))
  };
});
vi.mock('../src/nearby/nearbyAwdl.native', () => ({ askingLocalNetwork: () => false, settleLocalNetwork: async () => null }));
vi.mock('../src/nearby/nearbyBattery.native', () => ({ nearbyBatteryLastHeard: () => ({ level: 0.9, plugged: false }) }));
vi.mock('../src/nearby/nearbyCarry.native', () => ({ quietFactsOf: async () => ({ teammates: [] }), noteLastSession: async () => undefined }));
vi.mock('../src/nearby/quietUntilModel', () => ({ quietUntilOf: () => new Map(), quietLineOf: () => null }));
vi.mock('../src/nearby/nearbySave.native', () => ({
  nearbySaveHeard: async () => undefined, nearbySaveProgress: () => undefined, nearbySaveRoomStarted: async () => undefined, nearbySaveRoomStopped: () => undefined
}));
vi.mock('../src/nearby/nearbyLibrary.native', () => ({ nearbyLibraryOf: () => ({}) }));
vi.mock('../src/nearby/nearbyCopyTarget.native', () => ({ roomCopyTargetFor: async () => null }));
vi.mock('../src/nearby/chainNames', () => ({ noteChainNames: async () => undefined }));
vi.mock('../src/nearby/useNearby.native', () => ({ useNearbyOffered: () => ({ offered: true, whyNot: null }) }));
vi.mock('../src/nearby/useRadiosRecheck.native', () => ({ useRadiosRecheck: () => undefined }));
vi.mock('../src/nearby/useNearbyCanRun', () => ({ usePublishNearbyCanRun: () => undefined }));
vi.mock('../src/nearby/useLibraryNeedsWatch.native', () => ({ useLibraryNeedsWatch: () => undefined }));
vi.mock('../src/sync/useTellSavedHere', () => ({ useTellSavedHere: () => undefined }));
vi.mock('../src/nearby/nearbyRun.native', () => ({
  nearbyDiagFor: () => (input: { t: { event: string } }) => { phone.diag.push(input.t.event); },
  nearbyNamesOf: async () => new Map([['key-deng', 'deng']]),
  nearbyPiecesFor: async () => { await phone.pieces; return { ok: true, pieces: {} }; },
  nearbyRoomOf: (o: { mode: string; report: (e: unknown) => void }) => {
    const say = (what: string) => { room.log.push(what); phone.log.push(`${o.mode}: ${what}`); };
    const room = {
      mode: o.mode, report: o.report, log: [] as string[], from: undefined as unknown, isRunning: false, held: false, startingAt: null,
      cadenceState: { since: phone.rooms.length + 1 },
      start: async (_now: number, from: unknown) => {
        if (phone.startFails) throw new Error('Bluetooth said no');
        room.from = from;
        say('start');
        room.isRunning = true;
        phone.most = Math.max(phone.most, phone.rooms.filter((r) => r.isRunning).length);
      },
      stop: async (why?: string) => { if (!room.isRunning) return; say(`stop ${why ?? 'claimed'}`); room.isRunning = false; },
      hold: async (cut: boolean) => { room.held = true; say(cut ? 'hold, session cut' : 'hold'); },
      release: async () => { room.held = false; say('release'); },
      tick: async () => undefined, tap: () => undefined, ask: () => undefined, letGo: () => undefined, findFailed: (code: string) => { say(`find failed ${code}`); }
    };
    phone.rooms.push(room);
    return room;
  }
}));

const { NearbyWhileOpen } = await import('../src/shell/NearbyWhileOpen.native');
const { nearbyOwner } = await import('../src/nearby/nearbyOwner');
const { startShareRun, shareRunNow } = await import('../src/nearby/shareRun');
const { clearNowPlaying, showNowPlaying } = await import('../src/audio/nowPlaying');

let languages = 0;
/** Another language each time: a rest and the radio timing are kept for one as long as the app runs. */
const ctxOf = (o: { online?: boolean | null; languageId?: string; readOnly?: boolean } = {}): Ctx => ({
  session: { actorId: 'ana', readOnly: o.readOnly ?? false },
  org: { state: {}, inspect: async () => null, client: () => null },
  language: { orgId: 'o1', languageId: o.languageId ?? `L${languages}`, online: o.online ?? false, state: {}, nearby: openLanguage }
}) as unknown as Ctx;
const openLanguage = () => ({ client: {} });

/** What `<NearbyWhileOpen>` draws, and the room's component inside it while there is one, as the shell mounts them. */
const open: { close: () => void }[] = [];
async function mounted(first = ctxOf()) {
  type Element = { type: (props: unknown) => unknown; props: unknown } | null;
  let inside: ReturnType<typeof drawn<unknown, unknown>> | null = null;
  const show = (el: Element) => {
    if (!el) { inside?.close(); inside = null; }
    else if (inside) inside.props(el.props);
    else inside = drawn(el.type, el.props);
  };
  const screen = drawn((ctx: Ctx) => {
    let el: Element = null;
    // First, as React runs what a child does before its parent's own effects.
    fakeReact.useEffect(() => { show(el); });
    el = NearbyWhileOpen({ ctx }) as Element;
  }, first);
  open.push({ close: () => { show(null); screen.close(); } });
  await settled();
  return { ctx: async (next: Ctx) => { screen.props(next); await settled(); } };
}
const settled = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const runs = () => phone.rooms.filter((r) => r.isRunning).map((r) => r.mode);
const roomNow = () => phone.rooms.find((r) => r.isRunning)!;
const app = async (state: string) => { phone.app.state = state; for (const hear of [...phone.app.listeners]) hear(state); await settled(); };

const ended = (o: object = {}): NearbyRoomEvent => ({
  t: 'ended', tag: 'deng',
  report: {
    role: 'i', ended: { how: 'done' }, peer: { profileId: 'deng', tag: 'deng', installKey: 'key-deng' }, names: [], newerAppNeeded: false, clockOff: false, linkKind: 'wifi-direct',
    got: { events: 3, refused: 0 }, sent: { events: 0 }, files: { got: 2, served: 0, failed: 0, noRoom: false, cutBackups: false }, libraryFiles: null, workDone: false, older: false, farAhead: [], ...o
  }
}) as unknown as NearbyRoomEvent;
const say = async (e: NearbyRoomEvent) => { roomNow().report(e); await settled(); };
const session: NearbyRoomEvent = { t: 'session', tag: 'deng', role: 'i' };

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 8) });
  languages += 1;
  phone.held.set({ on: true, orgs: ['o1'] });
  phone.locked.set(false);
  phone.worn.set(false);
  phone.recording.set(false);
  phone.app.state = 'active';
  Object.assign(phone, { asking: false, microphone: false, joining: null, pieces: null, startFails: false, rooms: [], log: [], most: 0, noted: [], diag: [] });
});
afterEach(async () => {
  for (const s of open.splice(0)) s.close();
  await settled();
  // Whatever a test did: nothing is left running once nothing is mounted, no two rooms ran at once, and the screen may sleep.
  expect(runs()).toEqual([]);
  expect(phone.most).toBeLessThanOrEqual(1);
  expect(phone.awake).toBe(false);
  vi.useRealTimers();
});

describe('the sharing room runs', () => {
  it('while the switch is on, the organization has it and the language is offline, and not otherwise', async () => {
    const screen = await mounted();
    expect(runs()).toEqual(['open']);
    phone.held.set({ on: false, orgs: ['o1'] });
    await settled();
    expect(phone.log).toEqual(['open: start', 'open: stop asked']);
    phone.held.set({ on: true, orgs: ['another'] });
    await settled();
    expect(runs()).toEqual([]);
    phone.held.set({ on: true, orgs: ['o1'] });
    await settled();
    expect(runs()).toEqual(['open']);
    await screen.ctx(ctxOf({ readOnly: true }));
    expect(runs()).toEqual([]);
  });

  it('for the language that is open: another one stops it and starts its own', async () => {
    const screen = await mounted();
    await screen.ctx(ctxOf({ languageId: `L${languages}-other` }));
    expect(phone.log).toEqual(['open: start', 'open: stop asked', 'open: start']);
  });

  it('not online, where the server carries the work', async () => {
    await mounted(ctxOf({ online: true }));
    expect(phone.rooms).toEqual([]);
  });
});

describe('it stops at once, with a session under way too', () => {
  for (const [what, on, off] of [
    ['behind the app lock', async () => { phone.locked.set(true); await settled(); }, async () => { phone.locked.set(false); await settled(); }],
    ['under the disguise', async () => { phone.worn.set(true); await settled(); }, async () => { phone.worn.set(false); await settled(); }],
    ['as the app is left', () => app('background'), () => app('active')]
  ] as const) {
    it(`${what}, and starts again after`, async () => {
      await mounted();
      await say(session);
      await on();
      expect(runs()).toEqual([]);
      expect(phone.awake).toBe(false);
      await wait(10 * 60_000);
      expect(runs()).toEqual([]);
      await off();
      expect(runs()).toEqual(['open']);
    });

    it(`${what} while it is still starting: the radios never come on`, async () => {
      let come = () => {};
      phone.pieces = new Promise((done) => { come = done; });
      await mounted();
      await on();
      come();
      await wait(60_000);
      expect(phone.log).toEqual([]);
      phone.pieces = null;
      await off();
      expect(runs()).toEqual(['open']);
    });
  }

  it('and a tapped share, whose room is the louder one', async () => {
    await mounted();
    startShareRun('recordings', ['key-deng']);
    await settled();
    phone.locked.set(true);
    await settled();
    expect(phone.log.at(-1)).toBe('run: stop asked');
    phone.locked.set(false);
    await settled();
    // The share's time goes on behind the lock, so it is there again after. The disguise ends it.
    expect(runs()).toEqual(['run']);
    phone.worn.set(true);
    await settled();
    expect(shareRunNow()).toBeNull();
    expect(runs()).toEqual([]);
  });

  it('writing nothing that dates the disguise', async () => {
    await mounted();
    phone.diag = [];
    phone.worn.set(true);
    await settled();
    await wait(5 * 60_000);
    phone.worn.set(false);
    await settled();
    expect(phone.diag).toEqual([]);
  });
});

describe('it goes on', () => {
  it('through a system question, a Wi-Fi join and an iPhone\'s Control Center, which are not leaving', async () => {
    await mounted();
    await app('inactive');
    phone.asking = true;
    await app('background');
    phone.asking = false;
    await app('active');
    let joined = () => {};
    phone.joining = new Promise((done) => { joined = done; });
    await app('background');
    expect(phone.log).toEqual(['open: start']);
    // The join is over and the person left meanwhile: that is leaving.
    phone.joining = null;
    joined();
    await settled();
    expect(phone.log).toEqual(['open: start', 'open: stop asked']);
  });

  it('while a clip plays, held: nothing is stopped, and it finds again once the phone has been quiet', async () => {
    await mounted();
    const player = {};
    showNowPlaying(player, { hash: 'h', at: 0, length: 9, playing: true });
    await settled();
    expect(roomNow().log).toEqual(['start', 'hold']);
    clearNowPlaying(player);
    await wait(10_000);
    showNowPlaying(player, { hash: 'h2', at: 0, length: 9, playing: true });
    clearNowPlaying(player);
    await wait(14_000);
    expect(roomNow().held).toBe(true);
    await wait(1_500);
    expect(roomNow().held).toBe(false);
    expect(runs()).toEqual(['open']);
  });

  it('while someone records, held, with its session cut: the microphone comes first', async () => {
    await mounted();
    phone.recording.set(true);
    await settled();
    expect(roomNow().log).toEqual(['start', 'hold, session cut']);
    phone.recording.set(false);
    await wait(15_500);
    expect(roomNow().log.at(-1)).toBe('release');
    expect(phone.rooms).toHaveLength(1);
  });

  // Carl's test of 2026-12-29: the microphone's question took the app off the screen, which stopped the room at each recording.
  it('through the microphone\'s question, held for the recording it is asked for, and finds again after', async () => {
    await mounted();
    phone.recording.set(true);
    phone.microphone = true;
    await app('background');
    phone.microphone = false;
    await app('active');
    expect(roomNow().log).toEqual(['start', 'hold, session cut']);
    phone.recording.set(false);
    await wait(15_000);
    expect(roomNow().log).toEqual(['start', 'hold, session cut', 'release']);
    // Off the screen with no question up is leaving, as before.
    await app('background');
    expect(runs()).toEqual([]);
  });

  it('but does not start while someone records', async () => {
    phone.recording.set(true);
    await mounted();
    expect(phone.rooms).toEqual([]);
    phone.recording.set(false);
    await settled();
    expect(runs()).toEqual(['open']);
  });
});

describe('no session is cut', () => {
  it('by a share that starts: its room waits for the session to end', async () => {
    await mounted();
    await say(session);
    startShareRun('recordings', ['key-deng']);
    await wait(30_000);
    expect(phone.log).toEqual(['open: start']);
    await say(ended());
    expect(phone.log).toEqual(['open: start', 'open: stop asked', 'run: start']);
  });

  it('by a share whose time is up: it ends after the session, and the switch\'s room takes over', async () => {
    await mounted();
    startShareRun('recordings', ['key-deng']);
    await settled();
    await say(session);
    await wait(45 * 60_000);
    expect(runs()).toEqual(['run']);
    expect(shareRunNow()).not.toBeNull();
    await say(ended());
    expect(shareRunNow()).toBeNull();
    expect(phone.log).toEqual(['open: start', 'open: stop asked', 'run: start', 'run: stop asked', 'open: start']);
  });

  it('by the internet coming back: it finishes, however long it takes, and then the room stops', async () => {
    const screen = await mounted();
    await say(session);
    await screen.ctx(ctxOf({ online: true }));
    await wait(10 * 60_000);
    expect(runs()).toEqual(['open']);
    await say(ended());
    expect(runs()).toEqual([]);
  });

  it('by one bar of signal: online for less than a minute, the room goes on', async () => {
    const screen = await mounted();
    await screen.ctx(ctxOf({ online: true }));
    await wait(50_000);
    await screen.ctx(ctxOf());
    await wait(5 * 60_000);
    expect(phone.log).toEqual(['open: start']);
    await screen.ctx(ctxOf({ online: true }));
    await wait(61_000);
    expect(runs()).toEqual([]);
  });

  // LAN-760: airplane mode on and off. The phone flow gave the row 20 s, and failed when the room had begun in between.
  it('by an outage of a second: a room that began in it goes on for the minute, stops, and NEAR-001 waits longer than that', async () => {
    const screen = await mounted(ctxOf({ online: true }));
    await screen.ctx(ctxOf());
    await wait(1_400);
    await screen.ctx(ctxOf({ online: true }));
    await wait(26_000);
    expect(runs()).toEqual(['open']);
    await wait(NEARBY_ONLINE_GRACE_MS - 26_000 + 100);
    expect(phone.log).toEqual(['open: start', 'open: stop asked']);
    await wait(5 * 60_000);
    expect(runs()).toEqual([]);

    const flow = readFileSync(join(__dirname, 'maestro/flows/NEAR-001.yaml'), 'utf8');
    const rowWait = /id: "sync-share-nearby"\n\s+text: "[^"]*only while this phone has no internet[^"]*"\n\s+timeout: (\d+)/.exec(flow);
    expect(Number(rowWait?.[1])).toBeGreaterThan(NEARBY_ONLINE_GRACE_MS);
  });
});

describe('the radios have one user at a time', () => {
  it('a screen that takes them stops the room first, and gets them back to it after', async () => {
    await mounted();
    const release = nearbyOwner.claim();
    await nearbyOwner.settled();
    expect(runs()).toEqual([]);
    await wait(60_000);
    expect(runs()).toEqual([]);
    release();
    await settled();
    expect(runs()).toEqual(['open']);
  });

  it('a screen that takes them while the room is starting keeps them', async () => {
    let come = () => {};
    phone.pieces = new Promise((done) => { come = done; });
    await mounted();
    const release = nearbyOwner.claim();
    come();
    await wait(5_000);
    expect(phone.log).toEqual([]);
    phone.pieces = null;
    release();
    await settled();
    expect(runs()).toEqual(['open']);
  });
});

describe('it rests a minute, and tries again', () => {
  it('after a radio\'s error, whose record is written once an hour at most', async () => {
    await mounted();
    phone.findError!('scan-2');
    await settled();
    expect(phone.log).toEqual(['open: start', 'open: find failed scan-2', 'open: stop rest']);
    await wait(59_000);
    expect(runs()).toEqual([]);
    await wait(1_500);
    expect(runs()).toEqual(['open']);
    phone.findError!('scan-2');
    await settled();
    expect(phone.diag.filter((e) => e === 'find')).toHaveLength(1);
  });

  it('after turning away a phone the team does not know, but not one only out of date', async () => {
    await mounted();
    await say(session);
    await say(ended({ ended: { how: 'said', reason: 'identity', detail: 'certificate not recent' } }));
    expect(runs()).toEqual(['open']);
    await say(session);
    await say(ended({ ended: { how: 'said', reason: 'identity', detail: 'unknown' } }));
    expect(runs()).toEqual([]);
    await wait(61_000);
    expect(runs()).toEqual(['open']);
  });

  it('after a start that failed', async () => {
    phone.startFails = true;
    await mounted();
    expect(phone.noted).toContain('nearby: open start');
    phone.startFails = false;
    await wait(30_000);
    expect(runs()).toEqual([]);
    await wait(31_000);
    expect(runs()).toEqual(['open']);
  });
});

describe('the battery', () => {
  it('coming back to the app begins no new meetup: the radios go on where their timing stood, until the switch goes off', async () => {
    await mounted();
    await app('background');
    await app('active');
    expect(phone.rooms.map((r) => r.from)).toEqual([undefined, { since: 1 }]);
    // The switch's new answer reaches what mounts the room before the room itself, which kept its timing as it was unmounted.
    phone.held.set({ on: false, orgs: ['o1'] });
    await settled();
    phone.held.set({ on: true, orgs: ['o1'] });
    await settled();
    expect(phone.rooms[2]!.from).toBeUndefined();
  });

  it('keeps the screen on through a tapped share, and under the switch only while it shares, ten minutes at most', async () => {
    await mounted();
    expect(phone.awake).toBe(false);
    await say(session);
    expect(phone.awake).toBe(true);
    await wait(9 * 60_000);
    expect(phone.awake).toBe(true);
    await wait(61_000);
    expect(phone.awake).toBe(false);
    await say(ended({ workDone: true }));
    startShareRun('keep', ['key-deng']);
    await settled();
    expect(phone.awake).toBe(true);
  });
});
