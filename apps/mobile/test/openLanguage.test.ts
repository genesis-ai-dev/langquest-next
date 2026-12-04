import { MemoryStore } from '@langquest-next/sync';
import { nearbyClient, type NearbyPort } from '@langquest-next/sync/nearby';
import { FakeServer } from '../../../packages/sync/src/testing/fakeServer';
import { openLanguage, type LanguagePlatform, type OpenLanguageInput } from '../src/sync/openLanguage';
import { RateMeter } from '../src/sync/rate';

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
  let ids = 0;
  const platform = {
    store: new MemoryStore(), files, transport: server.transportFor(), budget: undefined,
    limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER }, isDeferred: undefined,
    client: { newId: () => `e${(ids += 1)}` }, aroundSync: undefined, build: 'test',
    newId: () => 'device-1',
    send: async () => {}, fetch: async () => {},
    timedTransfer: async (_dir: 'up' | 'down', _where: unknown, run: (t: never) => Promise<number>) => run({} as never),
    registerProbe: (name: string) => { probes.add(name); return () => { probes.delete(name); }; },
    settled: () => {}
  } as unknown as LanguagePlatform;
  const seen = { changes: 0, opens: 0 };
  const input: OpenLanguageInput = {
    orgId: 'org1', languageId: 'luke', actorId: 'akol', upMeter: new RateMeter(), downMeter: new RateMeter(),
    onAnswered: () => {}, onOpen: () => { seen.opens += 1; }, onChange: () => { seen.changes += 1; }, onUrlReady: () => {}
  };
  return { platform, input, probes, seen, files };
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
});
