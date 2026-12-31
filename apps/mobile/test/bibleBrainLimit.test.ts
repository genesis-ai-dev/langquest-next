import { ANSWER_WITHIN_MS, stopRequestsInFlight } from '../src/server/sessionSafeFetch';

/**
 * The app's Bible Brain client (src/sources/store.ts) is held to the app's time limit and stopped by a network
 * change (docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md). On 2026-12-02 the link for
 * Acts 20, asked for while the Wi-Fi dropped, never answered on Android, and a book's download of its reference audio
 * waited on it until the app was closed. Faked: AsyncStorage, the diagnostics, the Worker's address, and the global fetch.
 */
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, getAllKeys: async () => [] }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/reports/reportsServer', () => ({ reportsServer: { baseUrl: 'https://w.test', token: async () => 'tok' } }));

/** A request on a connection that died with the network: it neither answers nor fails. */
const silent = vi.fn((_input: string, _init?: RequestInit) => new Promise<Response>(() => {}));

beforeEach(() => {
  silent.mockClear();
  vi.stubGlobal('fetch', silent);
  stopRequestsInFlight();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const { bibleBrain } = await import('../src/sources/store');
const ACTS_20 = 'https://w.test/api/bible/audio/ENGWEBN2DA/ACT/20?offline=1';

describe("the app's Bible Brain client", () => {
  it('a link that never answers ends as no connection once the time limit passes', async () => {
    vi.useFakeTimers();
    const outcome = bibleBrain!.audio('ENGWEBN2DA', 'ACT', 20, { offline: true }).then(() => 'answered', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1);
    expect(silent).toHaveBeenCalledWith(ACTS_20, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toMatchObject({ name: 'BibleError', kind: 'offline' });
  });

  it('a network change stops a link still out, at once', async () => {
    const outcome = bibleBrain!.audio('ENGWEBN2DA', 'ACT', 20, { offline: true }).then(() => 'answered', (e: unknown) => e);
    await vi.waitFor(() => expect(silent).toHaveBeenCalledWith(ACTS_20, expect.anything()));
    expect(stopRequestsInFlight()).toBe(1);
    expect(await outcome).toMatchObject({ kind: 'offline' });
  });
});
