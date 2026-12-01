import type { OsNetwork } from '../src/sync/osNetworkModel';

// One copy of the operating system's network state (src/sync/osNetwork.ts), read again where Android sends no event.
// Seen on an Android phone (API 36): Wi-Fi left and rejoined with LangQuest behind another app, and LangQuest said
// Offline until the next network change, with no sync.

const fake = vi.hoisted(() => ({
  network: [] as ((s: OsNetwork) => void)[],
  app: [] as ((s: string) => void)[],
  reads: [] as ((s: OsNetwork) => void)[],
  appState: 'active'
}));

vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return fake.appState; },
    addEventListener: (_type: string, l: (s: string) => void) => {
      fake.app.push(l);
      return { remove: () => { fake.app.splice(fake.app.indexOf(l), 1); } };
    }
  }
}));
vi.mock('expo-network', () => ({
  addNetworkStateListener: (l: (s: OsNetwork) => void) => {
    fake.network.push(l);
    return { remove: () => { fake.network.splice(fake.network.indexOf(l), 1); } };
  },
  // Each read waits until the test answers it (`answer`), as a native call does.
  getNetworkStateAsync: () => new Promise<OsNetwork>((resolve) => { fake.reads.push(resolve); })
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));

const { onOsNetwork, osNetworkNow, readOsNetworkAgain } = await import('../src/sync/osNetwork');

const online = { isConnected: true, isInternetReachable: true, type: 'WIFI' };
const offline = { isConnected: false, isInternetReachable: false, type: 'NONE' };

const event = (s: OsNetwork) => { for (const l of [...fake.network]) l(s); };
const appIs = (s: string) => { fake.appState = s; for (const l of [...fake.app]) l(s); };
/** Answer the oldest read still waiting, and let its answer land. */
async function answer(s: OsNetwork): Promise<void> {
  const resolve = fake.reads.shift();
  if (!resolve) throw new Error('no read is waiting');
  resolve(s);
  await Promise.resolve();
  await Promise.resolve();
}

let heard: OsNetwork[] = [];
let off: () => void = () => undefined;

beforeEach(async () => {
  fake.reads.length = 0;
  fake.appState = 'active';
  heard = [];
  off = onOsNetwork((s) => heard.push(s));
  // The first listener starts it with a read.
  await answer(online);
});

afterEach(() => {
  off();
  vi.useRealTimers();
});

describe('the operating system network state, read again where no event comes', () => {
  it('back in front after Android blocked it, the app reads again and hears it is online', async () => {
    appIs('background');
    // Behind another app, Android blocks its network and tells it there is none, then sends nothing when it is back.
    event(offline);
    appIs('active');
    await answer(online);
    expect(osNetworkNow()).toEqual(online);
    expect(heard).toEqual([online, offline, online]);
  });

  it('Sync now reads again', async () => {
    event(offline);
    readOsNetworkAgain();
    await answer(online);
    expect(osNetworkNow()).toEqual(online);
  });

  it('a read answered after a newer event changes nothing', async () => {
    readOsNetworkAgain();
    event(offline);
    await answer(online);
    expect(osNetworkNow()).toEqual(offline);
    expect(heard.at(-1)).toEqual(offline);
  });

  it('a read that finds the same state tells no one', async () => {
    readOsNetworkAgain();
    await answer({ ...online });
    expect(heard).toEqual([online]);
  });

  it('while it says offline and the app is in front, it reads again every 30 seconds; online, it stops', async () => {
    vi.useFakeTimers();
    event(offline);
    vi.advanceTimersByTime(30_000);
    expect(fake.reads).toHaveLength(1);
    await answer(online);
    vi.advanceTimersByTime(120_000);
    expect(fake.reads).toHaveLength(0);
  });

  it('in the background, the timer reads nothing', () => {
    vi.useFakeTimers();
    event(offline);
    fake.appState = 'background';
    vi.advanceTimersByTime(90_000);
    expect(fake.reads).toHaveLength(0);
  });

  it('stops listening when the last listener goes, and starts unknown again', () => {
    off();
    off = () => undefined;
    expect(fake.network).toHaveLength(0);
    expect(fake.app).toHaveLength(0);
    expect(osNetworkNow()).toEqual({});
  });
});
