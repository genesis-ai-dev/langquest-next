import { beforeEach, describe, expect, it, vi } from 'vitest';

// The phone tells the server the language the app shows, for the words of its alerts (tellPushLanguage.native.ts,
// docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md).
const store = new Map<string, string>();
const told: [string, string][] = [];
let language = 'am';
let serverFails = false;
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v); },
    removeItem: async (k: string) => { store.delete(k); }
  }
}));
vi.mock('../src/i18n', () => ({ currentLanguage: () => language, t: (k: string) => k }));
vi.mock('../src/notifications/push', () => ({ requestPushToken: async () => 'token', setAppBadge: async () => true }));
vi.mock('../src/server/pushLanguage.native', () => ({
  setPushLanguage: async (token: string, l: string) => { told.push([token, l]); return { error: serverFails ? { message: 'offline' } : null }; }
}));
vi.mock('../src/server/notifications', () => ({
  unregisterPushToken: async () => ({ error: serverFails ? { message: 'offline' } : null }),
  registerPushToken: async () => ({ error: null })
}));

describe('the server knows the app\'s language on each phone it alerts', () => {
  beforeEach(() => { store.clear(); told.length = 0; language = 'am'; serverFails = false; vi.resetModules(); });

  it('is told once, and again when the person chooses another language', async () => {
    store.set('push-token', 'token');
    const m = await import('../src/notifications/tellPushLanguage.native');
    expect(await m.tellPushLanguage()).toBe(true);
    expect(await m.tellPushLanguage()).toBe(true);
    expect(told).toEqual([['token', 'am']]);
    language = 'fr';
    await m.tellPushLanguage();
    expect(told).toEqual([['token', 'am'], ['token', 'fr']]);
  });

  it('is told nothing with notifications off', async () => {
    const m = await import('../src/notifications/tellPushLanguage.native');
    expect(await m.tellPushLanguage()).toBe(true);
    expect(told).toEqual([]);
  });

  it('is asked again after a try offline', async () => {
    store.set('push-token', 'token');
    serverFails = true;
    const m = await import('../src/notifications/tellPushLanguage.native');
    expect(await m.tellPushLanguage()).toBe(false);
    serverFails = false;
    expect(await m.tellPushLanguage()).toBe(true);
    expect(told).toHaveLength(2);
  });

  // The same phone keeps its token, and the server starts its row with no language (register_push_token).
  it('is told again as notifications turn on, after they were off or the phone was handed on offline', async () => {
    const n = await import('../src/notifications/notifications');
    const { tellPushLanguage } = await import('../src/notifications/tellPushLanguage.native');
    // As usePushLanguage.native.ts does it.
    const off = n.onNotificationsOn(() => { void tellPushLanguage(true); });
    await n.enableNotifications();
    await vi.waitFor(() => { expect(told).toHaveLength(1); });
    await n.tryUnregisterNotifications();
    await n.enableNotifications();
    await vi.waitFor(() => { expect(told).toHaveLength(2); });
    serverFails = true;
    expect(await n.handOverPushToken()).toBe('token');
    serverFails = false;
    await n.enableNotifications();
    await vi.waitFor(() => { expect(told).toHaveLength(3); });
    off();
  });

  it('is asked again at the next start when the telling failed as notifications turned on', async () => {
    store.set('push-token', 'token');
    store.set('push-language', 'am token');
    serverFails = true;
    const m = await import('../src/notifications/tellPushLanguage.native');
    expect(await m.tellPushLanguage(true)).toBe(false);
    serverFails = false;
    expect(await m.tellPushLanguage()).toBe(true);
    expect(told).toHaveLength(2);
  });
});
