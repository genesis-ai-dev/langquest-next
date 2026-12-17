/**
 * Delivering field diagnostics, and the tallies that wait in memory (diagnostics/diagnostics.ts).
 * Why these tests: a delivery that failed left no trace (`catch {}`), so a phone that never
 * delivered looked like a phone with nothing to say; and an hour's tally lived only in memory,
 * so a phone the system killed in the background lost it.
 */
import type { DiagRecord } from '@langquest-next/sync';

const env = vi.hoisted(() => ({
  appState: [] as ((state: string) => void)[],
  meta: new Map<string, string>()
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web', constants: {} },
  AppState: { addEventListener: (_type: string, fn: (state: string) => void) => { env.appState.push(fn); return { remove: () => undefined }; } }
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-file-system', () => ({ Paths: {} }));
vi.mock('expo-updates', () => ({}));
vi.mock('../src/build/webBuild', () => ({ BUILD_ID: 'abc1234' }));
vi.mock('../src/diagnostics/storeBuild', () => ({ storeBuild: () => undefined }));
vi.mock('../src/storage/store', async () => {
  const { MemoryDiagStore } = await import('@langquest-next/sync');
  const diag = new MemoryDiagStore();
  return {
    getDiagStore: async () => diag,
    getStore: async () => ({ meta: async (k: string) => env.meta.get(k), setMeta: async (k: string, v: string) => { env.meta.set(k, v); } })
  };
});

const { diagnostics, flushDiagnostics, setDiagnosticsDelivery, closeTalliesWhenHidden, timedTransfer } = await import('../src/diagnostics/diagnostics');

/** What PostgREST answers when the request never got out. */
const unreached = { message: 'TypeError: Network request failed', details: '', hint: '', code: '' };

describe('delivering diagnostics', () => {
  it('a delivery that fails is counted, and the next one that goes carries the count', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const sent: DiagRecord[][] = [];
      let tries = 0;
      setDiagnosticsDelivery({
        signedIn: async () => true,
        send: async (_context, records) => {
          tries++;
          if (tries === 1) return { error: unreached };
          sent.push(records as DiagRecord[]);
          return { error: null };
        }
      });
      await flushDiagnostics();
      expect(tries).toBe(1);
      // At most one attempt every ten minutes.
      vi.setSystemTime(Date.now() + 11 * 60_000);
      await flushDiagnostics();
      const expected = sent.flat().filter((r) => r.kind === 'expected');
      expect(expected).toEqual([expect.objectContaining({ t: { where: 'diagnostics delivery', name: 'Error', code: 'offline' }, n: { count: 1 } })]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('open tallies are closed when the app leaves the screen, so a kill does not lose them', async () => {
    closeTalliesWhenHidden();
    closeTalliesWhenHidden();
    expect(env.appState).toHaveLength(1);
    diagnostics.expected('pending request count', 'PostgrestError', 'offline');
    const before = await diagnostics.pendingCount();
    env.appState[0]!('active');
    await diagnostics.settle();
    expect(await diagnostics.pendingCount()).toBe(before);
    env.appState[0]!('background');
    await diagnostics.settle();
    expect(await diagnostics.pendingCount()).toBe(before + 1);
    env.appState[0]!('active');
  });

  it('the recorder hears while the app is in the background, so a sync then does not read as slow', () => {
    // Why (LAN-322): a browser froze a hidden tab mid-sync, and the sync's record read as minutes of the app's own work.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      closeTalliesWhenHidden();
      const since = Date.now();
      vi.setSystemTime(since + 1_000);
      env.appState[0]!('background');
      vi.setSystemTime(since + 61_000);
      env.appState[0]!('inactive');
      vi.setSystemTime(since + 91_000);
      env.appState[0]!('active');
      vi.setSystemTime(since + 100_000);
      expect(diagnostics.awayMs(since)).toBe(90_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a transfer leaves out the time the app was in the background, so a phone asleep is not a slow file', async () => {
    // Why (LAN-439): a phone slept 48 minutes during one upload, and the tally said one upload took 48 minutes.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // An hour on: the recorder is the app's one, and the spell the test above left lies ahead of the real clock.
      vi.setSystemTime(Date.now() + 3_600_000);
      closeTalliesWhenHidden();
      const transfer = (failure: boolean) => timedTransfer('up', { orgId: 'o', streamId: 'p' }, async () => {
        vi.setSystemTime(Date.now() + 2_000);
        env.appState[0]!('background');
        vi.setSystemTime(Date.now() + 30 * 60_000);
        env.appState[0]!('inactive');
        vi.setSystemTime(Date.now() + 60_000);
        env.appState[0]!('active');
        vi.setSystemTime(Date.now() + 3_000);
        if (failure) throw new Error('Network request failed');
        return 1_000;
      });
      await transfer(false);
      await expect(transfer(true)).rejects.toThrow();
      diagnostics.closeTallies();
      await diagnostics.settle();
      const sent: DiagRecord[] = [];
      await diagnostics.flush(async (records) => { sent.push(...records); });
      // 2 s before the spell and 3 s after it; the 31 minutes away are nobody's wait.
      const tallies = sent.filter((r) => r.kind === 'transfer').map((r) => r.n);
      expect(tallies).toEqual([
        expect.objectContaining({ count: 1, ms: 5_000, maxMs: 5_000, bytes: 1_000 }),
        expect.objectContaining({ count: 1, ms: 5_000, maxMs: 5_000, failOffline: 1 })
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
