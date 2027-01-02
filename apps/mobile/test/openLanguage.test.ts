import { MemoryStore } from '@langquest-next/sync';
import { nearbyClient, type NearbyPort } from '@langquest-next/sync/nearby';
import { FakeServer } from '../../../packages/sync/src/testing/fakeServer';
import { keepOpening, openLanguage, reopenDelay, type LanguagePlatform, type OpenLanguageInput } from '../src/sync/openLanguage';
import { RateMeter } from '../src/sync/rate';
import { waitForSaves } from '../src/storage/savesBeforeRestart';
import { unsentAfterSaves } from '../src/account/unsentAfterSaves';

function fakeFiles() {
  const sizes = new Map<string, number>();
  const urlListeners = new Set<() => void>();
  return {
    sizes: () => sizes, snapshot: () => new Set(sizes.keys()), sizeOf: (h: string) => sizes.get(h), formatOf: () => undefined,
    reclaim: () => {}, onChange: () => () => {},
    onUrlReady: (l: () => void) => { urlListeners.add(l); return () => { urlListeners.delete(l); }; },
    urlListeners
  };
}

function setup() {
  const server = new FakeServer();
  const files = fakeFiles();
  const probes = new Set<string>();
  const reported: string[] = [];
  let ids = 0;
  const platform = {
    store: new MemoryStore(), files, transport: server.transportFor(), budget: undefined,
    limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER }, isDeferred: undefined,
    client: { newId: () => `e${(ids += 1)}` }, aroundSync: undefined, build: 'test',
    newId: () => 'device-1',
    send: async () => {}, fetch: async () => {},
    timedTransfer: async (_dir: 'up' | 'down', _where: unknown, run: (t: never) => Promise<number>) => run({} as never),
    registerProbe: (name: string) => { probes.add(name); return () => { probes.delete(name); }; },
    settled: () => {},
    reportError: (where: string, error: unknown) => { reported.push(`${where}: ${error instanceof Error ? error.message : String(error)}`); }
  } as unknown as LanguagePlatform;
  const seen = { changes: 0, opens: 0 };
  const input: OpenLanguageInput = {
    orgId: 'org1', languageId: 'luke', actorId: 'akol', upMeter: new RateMeter(), downMeter: new RateMeter(),
    onAnswered: () => {}, onOpen: () => { seen.opens += 1; }, onChange: () => { seen.changes += 1; }, onUrlReady: () => {}
  };
  return { platform, input, probes, seen, files, reported };
}

describe('openLanguage: the language session wired without React', () => {
  it('opens, hands over the session and files, publishes once started and registers its probe', async () => {
    const { platform, input, probes, seen } = setup();
    const opened = await openLanguage(input, platform);
    expect(opened).not.toBeNull();
    expect(seen).toEqual({ changes: expect.any(Number), opens: 1 });
    expect(seen.changes).toBeGreaterThan(0);
    expect([...probes]).toEqual(['language:org1/luke']);
    opened?.close();
    expect(probes.size).toBe(0);
  });

  // React may draw the first state, and run the effects that call the handle, before `openLanguage` resolves: the quiet
  // room started then found no session, gave up, and shared nothing for minutes on a phone just let in offline (2026-12-03).
  it('hands over the session and its files before the first change it publishes', async () => {
    const { platform, input, files } = setup();
    const order: string[] = [];
    let held: { session: unknown; files: unknown } | null = null;
    input.onOpen = (session, f) => { held = { session, files: f }; order.push('open'); };
    input.onChange = (session) => { order.push(held?.session === session ? 'change' : 'change before open'); };
    const opened = await openLanguage(input, platform);
    expect(order[0]).toBe('open');
    expect(order).not.toContain('change before open');
    expect(held).toEqual({ session: opened?.session, files });
    opened?.close();
  });

  it('close stops the url subscription too', async () => {
    const { platform, input, files } = setup();
    const opened = await openLanguage(input, platform);
    expect(files.urlListeners.size).toBe(1);
    opened?.close();
    expect(files.urlListeners.size).toBe(0);
  });

  // A reviewer's tap shows at once; its write can wait seconds behind others on a big language. The update line's restart
  // waited for drafts and the page, not for this write, and the tap was gone after the restart (LAN-458).
  it('an app restart waits for a tap the screen shows but the store has not written, even after the language closed', async () => {
    const { platform, input } = setup();
    const opened = await openLanguage(input, platform);
    const store = platform.store as MemoryStore;
    const base = MemoryStore.prototype.commit;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    store.commit = async (b) => { await gate; await base.call(store, b); };
    const written = opened!.session.client.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'P1', order: 'a1' });
    opened!.close();
    let waited: string | null = null;
    const restart = waitForSaves(60_000).then((r) => { waited = r; });
    await new Promise((r) => setTimeout(r, 10));
    expect(waited).toBeNull();
    release();
    await restart;
    expect(waited).toBe('saved');
    await written;
    expect(await store.pending('org1', 'luke')).toHaveLength(1);
    // Once written, the closed language holds no later restart.
    expect(await waitForSaves(0)).toBe('saved');
  });

  // A translator's tap shows at once; its write can wait seconds behind a sync's. Sign-out and deletion counted only the
  // changes on disk, saw none, and a browser forgot its databases with the tap still on its way (LAN-540).
  it('sign-out and deletion find a tap the store has not written yet, which the counts on screen miss', async () => {
    const { platform, input } = setup();
    const opened = await openLanguage(input, platform);
    const session = opened!.session;
    session.start();
    const store = platform.store as MemoryStore;
    const streams = { actorId: 'akol', org: { inspect: async () => null, unsentFiles: async () => [] }, language: { refused: null as string | null, inspect: () => session.inspect() } };
    expect(await unsentAfterSaves(streams)).toBe(false);
    const base = MemoryStore.prototype.commit;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    store.commit = async (b) => { await gate; await base.call(store, b); };
    const written = session.client.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'P1', order: 'a1' });
    // What the screen counts: nothing waits to send.
    expect(session.status.pending).toBe(0);
    let answer: boolean | null = null;
    const asked = unsentAfterSaves(streams).then((a) => { answer = a; });
    await new Promise((r) => setTimeout(r, 10));
    expect(answer).toBeNull();
    release();
    await asked;
    await written;
    expect(answer).toBe(true);
    // A language this session cannot deliver to holds nobody back, as on the screen.
    expect(await unsentAfterSaves({ ...streams, language: { ...streams.language, refused: 'removed' } })).toBe(false);
    // Another person's change on a shared phone is theirs to send.
    expect(await unsentAfterSaves({ ...streams, actorId: 'someone-else' })).toBe(false);
    opened!.close();
  });

  it('a cancelled open leaves nothing running', async () => {
    const { platform, input, probes, seen } = setup();
    expect(await openLanguage(input, platform, () => true)).toBeNull();
    expect(probes.size).toBe(0);
    expect(seen).toEqual({ changes: 0, opens: 0 });
  });

  it('gives the client the nearby half the platform has for this person and organization, and none without one', async () => {
    const { platform, input } = setup();
    const asked: string[] = [];
    const ports: NearbyPort[] = [];
    const half = nearbyClient();
    (platform as { nearby?: unknown }).nearby = async (orgId: string, actorId: string) => {
      asked.push(`${actorId}@${orgId}`);
      return (port: NearbyPort) => { ports.push(port); return half(port); };
    };
    const opened = await openLanguage(input, platform);
    expect(asked).toEqual(['akol@org1']);
    expect(ports.map((p) => `${p.orgId}/${p.streamId}`)).toEqual(['org1/luke']);
    opened?.close();
    const plain = setup();
    const again = await openLanguage(plain.input, plain.platform);
    expect(again).not.toBeNull();
    again?.close();
  });

  // 2026-12-04: the nearby marks' table failed to open on new phones ("database is locked"), openLanguage rejected,
  // and the person was left on "Loading…" after signing in.
  it('opens without nearby files when they fail to open, and reports it', async () => {
    const { platform, input, reported, seen } = setup();
    (platform as { nearby?: unknown }).nearby = async () => nearbyClient();
    (platform as { nearbyFiles?: unknown }).nearbyFiles = async () => { throw new Error('database is locked'); };
    const opened = await openLanguage(input, platform);
    expect(opened).not.toBeNull();
    expect(seen.opens).toBe(1);
    expect(reported).toEqual(['nearby: language files: database is locked']);
    opened?.close();
  });

  it('opens without sharing nearby at all when its half fails to open, and reports it', async () => {
    const { platform, input, reported } = setup();
    let filesAsked = false;
    (platform as { nearby?: unknown }).nearby = async () => { throw new Error('no meta'); };
    (platform as { nearbyFiles?: unknown }).nearbyFiles = async () => { filesAsked = true; return {}; };
    const opened = await openLanguage(input, platform);
    expect(opened).not.toBeNull();
    expect(filesAsked).toBe(false);
    expect(reported).toEqual(['nearby: language: no meta']);
    opened?.close();
  });
});

// 2026-12-04: a failed open was never tried again, and a new phone stayed on "Loading…" after signing in.
describe('keepOpening: a language that failed to open is opened again', () => {
  it('waits one second, doubling, at most thirty', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(reopenDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('tries until it opens, reporting the first failure only', async () => {
    const waits: number[] = [];
    const reported: unknown[] = [];
    let tries = 0;
    const opened = await keepOpening(async () => {
      tries += 1;
      if (tries < 3) throw new Error('database is locked');
      return 'open';
    }, () => false, (e) => reported.push(e), async (ms) => { waits.push(ms); });
    expect(opened).toBe('open');
    expect(tries).toBe(3);
    expect(waits).toEqual([1000, 2000]);
    expect(reported).toHaveLength(1);
  });

  it('stops once the caller leaves, and opens nothing more', async () => {
    let cancelled = false;
    let tries = 0;
    const opened = await keepOpening(async () => { tries += 1; throw new Error('database is locked'); }, () => cancelled, () => {}, async () => { cancelled = true; });
    expect(opened).toBeNull();
    expect(tries).toBe(1);
  });

  it('closes a session that failed after it opened, so the next try does not sync beside it', async () => {
    const { platform, input } = setup();
    let session: { close: () => void } | null = null;
    let closed = 0;
    input.onOpen = (s) => {
      session = s;
      const close = s.close.bind(s);
      s.close = () => { closed += 1; close(); };
    };
    (platform as { registerProbe: unknown }).registerProbe = () => { throw new Error('no probe'); };
    await expect(openLanguage(input, platform)).rejects.toThrow('no probe');
    expect(session).not.toBeNull();
    expect(closed).toBe(1);
  });
});
