/**
 * iOS's Local Network question on this iPhone, asked and kept (src/nearby/nearbyAwdl.native.ts;
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md as amended 2026-12-22): asked where it was never asked, by the
 * page or by the sharing room, once for both; looked at again without losing a yes; and never on Android.
 */

const fake = vi.hoisted(() => ({
  os: 'ios', active: 'active', module: true, meta: new Map<string, string>(), looks: 0,
  look: null as null | (() => Promise<'granted' | 'denied' | 'unknown'>)
}));
vi.mock('react-native', () => ({
  Platform: { get OS() { return fake.os; } },
  AppState: { get currentState() { return fake.active; } }
}));
vi.mock('../modules/nearby-link', () => ({
  nearbyLinkNative: () => (fake.module ? { askLocalNetwork: async () => { fake.looks += 1; return fake.look!(); } } : null)
}));
vi.mock('../src/storage/store', () => ({
  getStore: async () => ({ meta: async (k: string) => fake.meta.get(k), setMeta: async (k: string, v: string) => { fake.meta.set(k, v); } })
}));

async function load() {
  vi.resetModules();
  return import('../src/nearby/nearbyAwdl.native');
}

beforeEach(() => {
  Object.assign(fake, { os: 'ios', active: 'active', module: true, meta: new Map(), looks: 0, look: async () => 'granted' });
});

describe("an iPhone's Local Network question", () => {
  // Bluetooth allowed from the phone's settings restarts LangQuest, so the page never asked; before 2026-12-22 the room
  // then never did either, and recordings between two iPhones waited for a tap on both for good.
  it('the sharing room asks it where the page never got to, and keeps the answer', async () => {
    const a = await load();
    expect(await a.localNetAnswer()).toBeNull();
    expect(await a.settleLocalNetwork({ recheck: true })).toBe('granted');
    expect(await a.localNetAnswer()).toBe('granted');
  });

  it('is one question for the page and the room that ask together', async () => {
    let answer: (a: 'granted') => void = () => undefined;
    fake.look = () => new Promise((done) => { answer = done; });
    const a = await load();
    const both = Promise.all([a.settleLocalNetwork({ recheck: false }), a.settleLocalNetwork({ recheck: true })]);
    await vi.waitFor(() => expect(fake.looks).toBe(1));
    // The question is up: leaving the screen for it is not leaving LangQuest.
    expect(a.askingLocalNetwork()).toBe(true);
    answer('granted');
    expect(await both).toEqual(['granted', 'granted']);
    expect(fake.looks).toBe(1);
    expect(a.askingLocalNetwork()).toBe(false);
  });

  it('a yes is taken as heard on the page, and looked at again as a room starts, where a change in Settings is seen', async () => {
    fake.meta.set('nearbyLocalNet', 'granted');
    fake.look = async () => 'denied';
    const a = await load();
    expect(await a.settleLocalNetwork({ recheck: false })).toBe('granted');
    expect(fake.looks).toBe(0);
    expect(await a.settleLocalNetwork({ recheck: true })).toBe('denied');
    expect(await a.localNetAnswer()).toBe('denied');
  });

  it('a no is looked at again by the page, which the person comes back to from Settings', async () => {
    fake.meta.set('nearbyLocalNet', 'denied');
    const a = await load();
    expect(await a.settleLocalNetwork({ recheck: false })).toBe('granted');
    expect(await a.localNetAnswer()).toBe('granted');
  });

  it('a look that finds nothing, as with Wi-Fi off, keeps what was heard before, and is kept where nothing was', async () => {
    fake.look = async () => 'unknown';
    const a = await load();
    expect(await a.settleLocalNetwork({ recheck: true })).toBe('unknown');
    expect(await a.localNetAnswer()).toBe('unknown');
    for (const before of ['granted', 'denied'] as const) {
      fake.meta.set('nearbyLocalNet', before);
      expect(await a.settleLocalNetwork({ recheck: true }), before).toBe(before);
      expect(await a.localNetAnswer(), before).toBe(before);
    }
  });

  it('a look that fails counts as one that found nothing, so the room still starts', async () => {
    fake.look = async () => { throw new Error('no listener'); };
    const a = await load();
    expect(await a.settleLocalNetwork({ recheck: true })).toBe('unknown');
    expect(a.askingLocalNetwork()).toBe(false);
  });

  it('a direct Wi-Fi link that came up is a yes, over a refusal too, and no other link says anything', async () => {
    const a = await load();
    expect(await a.noteAwdlLink('hotspot')).toBeNull();
    expect(await a.noteAwdlLink(null)).toBeNull();
    expect(await a.localNetAnswer()).toBeNull();
    fake.meta.set('nearbyLocalNet', 'denied');
    expect(await a.noteAwdlLink('awdl')).toBe('granted');
    expect(await a.localNetAnswer()).toBe('granted');
  });

  it('reads the flag phones kept before 2026-12-22', async () => {
    fake.meta.set('nearbyAwdl', 'true');
    expect(await (await load()).localNetAnswer()).toBe('granted');
  });

  it('never on Android, nor in a build without the nearby module', async () => {
    fake.os = 'android';
    const a = await load();
    expect(await a.settleLocalNetwork({ recheck: true })).toBeNull();
    expect(await a.localNetAnswer()).toBeNull();
    fake.os = 'ios';
    fake.module = false;
    expect(await a.settleLocalNetwork({ recheck: true })).toBeNull();
    expect(fake.looks).toBe(0);
    expect(fake.meta.size).toBe(0);
  });
});
