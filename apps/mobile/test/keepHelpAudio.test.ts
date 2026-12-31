/**
 * Keeping help's recorded lines for offline (helpMode/useKeepHelpAudio.ts), as the app's root runs it on a phone:
 * through the hook, with only the platform faked. LAN-721: when the connection went part way, every line left was
 * still asked for, each failing at once, and leaving Wi-Fi did not end a run that had started.
 */
const fake = vi.hoisted(() => ({
  lines: [] as string[],
  kept: new Set<string>(),
  asked: [] as string[],
  /** What a download does before its file is there; throws as the phone would. */
  download: (_line: string): void => {},
  effect: null as null | { go: unknown; cleanup: unknown }
}));

// One hook with one effect: run again when what it depends on changes, its cleanup first, as React does.
vi.mock('react', () => ({
  useEffect: (fn: () => unknown, deps: readonly unknown[]) => {
    if (fake.effect && Object.is(fake.effect.go, deps[0])) return;
    if (typeof fake.effect?.cleanup === 'function') (fake.effect.cleanup as () => void)();
    fake.effect = { go: deps[0], cleanup: fn() };
  }
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => JSON.stringify(fake.lines), setItem: async () => undefined } }));
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: {}, digestStringAsync: async () => '' }));
vi.mock('expo-audio', () => ({ createAudioPlayer: () => { throw new Error('no player here'); } }));
vi.mock('expo-file-system', () => {
  class Directory { exists = true; }
  class File {
    uri: string;
    size = 1;
    constructor(_dir: unknown, name: string) { this.uri = name; }
    get exists() { return fake.kept.has(this.uri); }
    static async downloadFileAsync(_url: string, to: File) {
      fake.asked.push(to.uri);
      await new Promise((done) => setTimeout(done, 10));
      fake.download(to.uri);
      fake.kept.add(to.uri);
      return to;
    }
  }
  return { Directory, File, Paths: { cache: '' } };
});
vi.mock('../src/i18n', () => ({ currentLanguage: () => 'en' }));
vi.mock('../src/ui/playback', () => ({ registerPlayback: () => () => {} }));

const LINES = Array.from({ length: 200 }, (_, i) => `line${i}`);
const noConnection = () => { throw new Error('Unable to resolve host "api.test": No address associated with hostname'); };

let useKeepHelpAudio: typeof import('../src/helpMode/useKeepHelpAudio').useKeepHelpAudio;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.test');
  Object.assign(fake, { lines: LINES, kept: new Set(), asked: [], download: () => {}, effect: null });
  vi.resetModules();
  (await import('../src/helpMode/helpAudio')).setHelpAudioFetch(async () => new Response(JSON.stringify({ lines: LINES })));
  ({ useKeepHelpAudio } = await import('../src/helpMode/useKeepHelpAudio'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('help\'s recorded lines are kept for offline', () => {
  it('stops at the first line that finds no connection, and goes on by itself once there is one', async () => {
    fake.download = () => { if (fake.kept.size >= 50) noConnection(); };
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.kept.size).toBe(50);
    expect(fake.asked).toHaveLength(51);

    // The phone still calls it Wi-Fi, so no change of network starts it again.
    fake.download = () => {};
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.kept.size).toBe(LINES.length);
  });

  it('a line the server does not have is passed over, and the rest are kept', async () => {
    fake.download = (line) => { if (line === 'line3.m4a') throw new Error('Unable to download a file: response status 404'); };
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.kept.size).toBe(LINES.length - 1);
    expect(fake.asked).toHaveLength(LINES.length);
  });

  it('leaving Wi-Fi ends the run, so no more comes over the data plan, and Wi-Fi again starts it', async () => {
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(505);
    useKeepHelpAudio(true, 'CELLULAR');
    const then = fake.asked.length;
    expect(then).toBeLessThan(LINES.length);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.asked).toHaveLength(then);

    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.kept.size).toBe(LINES.length);
  });

  it('leaving Wi-Fi while it waits to go on ends the wait too', async () => {
    fake.download = noConnection;
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(1_000);
    useKeepHelpAudio(true, 'NONE');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.asked).toHaveLength(1);
  });

  it('another organization opening starts it again, and does not leave two runs asking for the same lines', async () => {
    // Android refuses a download whose file another run has put there meanwhile.
    fake.download = (line) => { if (fake.kept.has(line)) throw new Error('Destination already exists'); };
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(15);
    useKeepHelpAudio(false, 'WIFI');
    await vi.advanceTimersByTimeAsync(3);
    useKeepHelpAudio(true, 'WIFI');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.kept.size).toBe(LINES.length);
    // Only the line under way at the change is asked for twice.
    expect(fake.asked.length).toBeLessThanOrEqual(LINES.length + 1);
  });
});
