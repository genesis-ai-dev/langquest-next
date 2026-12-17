import { beforeEach, describe, expect, it, vi } from 'vitest';

// The bell's number on the app icon (notifications.ts showBellOnIcon,
// docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md).
const store = new Map<string, string>();
const icon: number[] = [];
const told: [string, number][] = [];
let serverFails = false;
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => store.get(k) ?? null,
    setItem: async (k: string, v: string) => { store.set(k, v); },
    removeItem: async (k: string) => { store.delete(k); }
  }
}));
vi.mock('../src/notifications/push', () => ({
  requestPushToken: async () => 'token',
  setAppBadge: async (n: number) => { icon.push(n); return true; }
}));
vi.mock('../src/server/notifications', () => ({
  setPushBadge: async (token: string, n: number) => { told.push([token, n]); return { error: serverFails ? { message: 'offline' } : null }; },
  unregisterPushToken: async () => ({ error: null }),
  registerPushToken: async () => ({ error: null })
}));

describe('the app icon shows the bell\'s number', () => {
  beforeEach(() => { store.clear(); icon.length = 0; told.length = 0; serverFails = false; vi.resetModules(); });

  it('with notifications on, the icon and the server get the number', async () => {
    store.set('push-token', 'ExponentPushToken[a]');
    const m = await import('../src/notifications/notifications');
    expect(await m.showBellOnIcon(3)).toBe(true);
    expect(icon).toEqual([3]);
    expect(told).toEqual([['ExponentPushToken[a]', 3]]);
  });

  it('offline, the icon still changes, and the number is sent again later', async () => {
    store.set('push-token', 'ExponentPushToken[a]');
    serverFails = true;
    const m = await import('../src/notifications/notifications');
    expect(await m.showBellOnIcon(2)).toBe(false);
    expect(icon).toEqual([2]);
  });

  it('with notifications off, the icon has no number and nothing is sent', async () => {
    const m = await import('../src/notifications/notifications');
    expect(await m.showBellOnIcon(5)).toBe(true);
    expect(icon).toEqual([0]);
    expect(told).toEqual([]);
  });

  it('turning notifications off takes the number away', async () => {
    store.set('push-token', 'ExponentPushToken[a]');
    const m = await import('../src/notifications/notifications');
    expect(await m.tryUnregisterNotifications()).toBe(true);
    expect(icon).toEqual([0]);
  });
});

describe('turning notifications on', () => {
  beforeEach(() => { store.clear(); icon.length = 0; told.length = 0; vi.resetModules(); });

  it('tells the app icon to show the bell\'s number again', async () => {
    const m = await import('../src/notifications/notifications');
    let heard = 0;
    const off = m.onNotificationsOn(() => { heard += 1; });
    await m.enableNotifications();
    expect(heard).toBe(1);
    off();
    await m.enableNotifications();
    expect(heard).toBe(1);
  });
});
