/**
 * What a phone says about its build with each delivery (diagnostics/diagnostics.ts, phoneContext).
 * Why: a development build has no update channel, so it sent none, and the server, which leaves
 * out the channel `development`, counted a developer's phone run against production
 * (`npm run start:remote`) as a person's.
 */
const env = vi.hoisted(() => ({ os: 'ios', channel: '' as string | null }));

vi.mock('react-native', () => ({
  Platform: { get OS() { return env.os; }, Version: '27.2', constants: {} },
  AppState: { addEventListener: () => ({ remove: () => undefined }) }
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-file-system', () => ({ Paths: {} }));
vi.mock('expo-updates', () => ({ get channel() { return env.channel; }, runtimeVersion: 'abc', updateId: null, isEmbeddedLaunch: true }));
vi.mock('../src/build/webBuild', () => ({ BUILD_ID: 'abc1234' }));
vi.mock('../src/diagnostics/storeBuild', () => ({ storeBuild: () => undefined }));
vi.mock('../src/storage/store', async () => {
  const { MemoryDiagStore } = await import('@langquest-next/sync');
  const diag = new MemoryDiagStore();
  const meta = new Map<string, string>();
  return {
    getDiagStore: async () => diag,
    getStore: async () => ({ meta: async (k: string) => meta.get(k), setMeta: async (k: string, v: string) => { meta.set(k, v); } })
  };
});

const { phoneContext } = await import('../src/diagnostics/diagnostics');

const channelOf = async (os: string, dev: boolean, channel: string | null) => {
  Object.assign(env, { os, channel });
  vi.stubGlobal('__DEV__', dev);
  return (await phoneContext()).channel;
};

describe('the channel a phone reports', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is development in a development build, which has no channel of its own', async () => {
    expect(await channelOf('ios', true, '')).toBe('development');
    expect(await channelOf('android', true, null)).toBe('development');
  });

  it('is the store build\'s own in a release build', async () => {
    expect(await channelOf('ios', false, 'production')).toBe('production');
    expect(await channelOf('android', false, 'production')).toBe('production');
  });

  it('is web in a browser, whichever build served the page', async () => {
    expect(await channelOf('web', true, null)).toBe('web');
    expect(await channelOf('web', false, null)).toBe('web');
  });
});
