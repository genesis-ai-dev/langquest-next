/**
 * A phone keeps the help audio of the app's language, about 40 MB. A change of language left the
 * old audio on the phone with nobody asked (Caleb, 2026-12-31). The Language sheet now asks, from
 * what `helpAudioNotIn` finds, and `removeHelpAudio` takes away what the person says to remove.
 */
const MB = 1024 ** 2;
const fake = vi.hoisted(() => ({
  os: 'android', language: 'en',
  /** Each file kept, by its path, and its size. */
  files: new Map<string, number>(),
  kept: new Map<string, string>(),
  fetched: [] as string[],
  onFetch: (_: string) => {}
}));
vi.mock('react-native', () => ({ Platform: { get OS() { return fake.os; } } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => fake.kept.get(k) ?? null,
    setItem: async (k: string, v: string) => { fake.kept.set(k, v); },
    removeItem: async (k: string) => { fake.kept.delete(k); }
  }
}));
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async () => '' }));
vi.mock('expo-audio', () => ({ createAudioPlayer: () => { throw new Error('no player here'); } }));
vi.mock('expo-file-system', () => {
  const join = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) { this.uri = join(parts); }
    get name() { return this.uri.split('/').at(-1)!; }
    get inside() { return [...fake.files].filter(([path]) => path.startsWith(`${this.uri}/`)); }
    get exists() { return this.inside.length > 0; }
    get size() { return this.inside.reduce((sum, [, bytes]) => sum + bytes, 0); }
    create() {}
    delete() { for (const [path] of this.inside) fake.files.delete(path); }
    list() { return [...new Set(this.inside.map(([path]) => path.slice(this.uri.length + 1).split('/')[0]!))].map((name) => new Directory(this, name)); }
  }
  class File {
    uri: string;
    constructor(...parts: unknown[]) { this.uri = join(parts); }
    get exists() { return fake.files.has(this.uri); }
    static async downloadFileAsync(url: string, to: File) {
      fake.fetched.push(url);
      fake.files.set(to.uri, 1000);
      fake.onFetch(url);
      return { size: 1000, uri: to.uri };
    }
  }
  return { Directory, File, Paths: { cache: 'cache' } };
});
vi.mock('../src/i18n', () => ({ currentLanguage: () => fake.language }));
vi.mock('../src/ui/playback', () => ({ registerPlayback: () => () => {} }));

let help: typeof import('../src/helpMode/helpAudio');
beforeEach(async () => {
  fake.os = 'android';
  fake.language = 'en';
  fake.fetched = [];
  fake.onFetch = () => {};
  fake.files = new Map([
    ['cache/help-audio/en/a.m4a', 20 * MB], ['cache/help-audio/en/b.m4a', 15 * MB],
    ['cache/help-audio/es/a.m4a', 39 * MB],
    ['cache/help-audio/fr/a.m4a', 12_000],
    ['cache/heard/a.m4a', 5 * MB]
  ]);
  fake.kept = new Map([['help-audio:en', '["a","b"]'], ['help-audio:es', '["a"]']]);
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://help.test');
  vi.resetModules();
  help = await import('../src/helpMode/helpAudio');
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('the help audio of the languages the app no longer shows', () => {
  it('names each kept language but the one picked, with its size; a few heard lines are not worth a question', () => {
    expect(help.helpAudioNotIn('es')).toEqual([{ language: 'en', bytes: 35 * MB }]);
    expect(help.helpAudioNotIn('fr')).toEqual([{ language: 'en', bytes: 35 * MB }, { language: 'es', bytes: 39 * MB }]);
  });

  it('asks nothing on a phone that kept none, and nothing in a browser', () => {
    fake.files.clear();
    expect(help.helpAudioNotIn('es')).toEqual([]);
    fake.files.set('cache/help-audio/en/a.m4a', 35 * MB);
    fake.os = 'web';
    expect(help.helpAudioNotIn('es')).toEqual([]);
  });

  it('removes only the languages named, with their lists', async () => {
    await help.removeHelpAudio(['en']);
    expect([...fake.files.keys()]).toEqual(['cache/help-audio/es/a.m4a', 'cache/help-audio/fr/a.m4a', 'cache/heard/a.m4a']);
    expect([...fake.kept.keys()]).toEqual(['help-audio:es']);
  });

  it('a download still running for the language fetches no more of it once it is removed', async () => {
    fake.files.clear();
    help.setHelpAudioFetch(async () => new Response('{"lines":["a","b","c"]}'));
    let removing: Promise<void> | undefined;
    fake.onFetch = () => { removing ??= help.removeHelpAudio(['en']); };
    await help.keepHelpAudio();
    await removing;
    expect(fake.fetched).toEqual(['https://help.test/api/help-audio/en/a.m4a']);
    expect(fake.files.size).toBe(0);
  });
});
