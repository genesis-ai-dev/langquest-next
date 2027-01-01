import type { NearbyPermission, PermissionAnswers } from '../src/nearby/nearbyPermissionsModel';

/**
 * Android asks for a permission twice at most; after the second no only the app's settings can allow it (LAN-758).
 * Share nearby's page kept that answer, but the prompt's closing brings the app to the front, where the page checks
 * the permissions again, and Android's check says only granted or not. The check took the answer's place, so the page
 * offered Continue, which asks nothing, and never Open settings. This runs the page's order through Android's own
 * file: ask, then check, then what the page offers (`permissionStepOf`). `PermissionsAndroid` is a stand-in that
 * answers as React Native's module does. On a phone: test/maestro/flows/NEAR-014.yaml.
 */

const phone = vi.hoisted(() => ({
  sdk: 35,
  granted: new Set<string>(),
  /** What the next prompts answer, in order; each one a request's answers by short name, or one answer for all. */
  next: [] as (string | Record<string, string>)[]
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android', get Version() { return phone.sdk; } },
  Linking: { openSettings: async () => undefined },
  PermissionsAndroid: {
    check: async (p: string) => phone.granted.has(p),
    requestMultiple: async (asked: string[]) => {
      const answer = phone.next.shift()!;
      const out = Object.fromEntries(asked.map((p) => [p, typeof answer === 'string' ? answer : answer[p.replace('android.permission.', '')]!]));
      for (const [p, a] of Object.entries(out)) if (a === 'granted') phone.granted.add(p);
      return out;
    }
  }
}));

/** The page: what it holds, a press of its button, and its coming to the front, as useNearby.native.ts does them. */
async function openPage() {
  vi.resetModules();
  const android = await import('../src/nearby/nearbyPermissions.android');
  const { afterPrompt, missingPermissions, permissionStepOf } = await import('../src/nearby/nearbyPermissionsModel');
  let answers: PermissionAnswers = {};
  const toFront = async () => { answers = await android.checkNearbyPermissions(); };
  await toFront();
  return {
    toFront,
    offers: () => permissionStepOf({ sdk: phone.sdk, answers, worn: false, warned: false, firstPress: false }),
    /** Continue: the question, its answer kept, and then the app in front again. */
    press: async () => {
      answers = afterPrompt(answers, await android.askNearbyPermissions(missingPermissions(phone.sdk, answers)));
      await toFront();
    }
  };
}

const allow = (...ps: NearbyPermission[]) => { for (const p of ps) phone.granted.add(`android.permission.${p}`); };

beforeEach(() => {
  phone.sdk = 35;
  phone.granted.clear();
  phone.next = [];
});

describe('Share nearby on an Android that will not ask again', () => {
  it('offers Continue after one no, and the settings after the second, also once the page checks again', async () => {
    phone.next = ['denied', 'never_ask_again'];
    const page = await openPage();
    expect(page.offers().t).toBe('explain');
    await page.press();
    expect(page.offers().t).toBe('explain');
    await page.press();
    expect(page.offers().t).toBe('settings');
    // Back from the settings without allowing it.
    await page.toFront();
    expect(page.offers().t).toBe('settings');
  });

  it('goes on once it is allowed in the settings', async () => {
    phone.next = ['never_ask_again'];
    const page = await openPage();
    await page.press();
    expect(page.offers().t).toBe('settings');
    allow('BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE', 'BLUETOOTH_CONNECT', 'NEARBY_WIFI_DEVICES');
    await page.toFront();
    expect(page.offers().t).toBe('ready');
    // Taken back later, it may be asked for again.
    phone.granted.clear();
    await page.toFront();
    expect(page.offers().t).toBe('explain');
  });

  it('still asks for precise after "Approximate" on Android 12, and offers the settings once that is refused for good', async () => {
    phone.sdk = 31;
    allow('BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE', 'BLUETOOTH_CONNECT');
    // React Native's answer right after "Approximate", though Android asks once more.
    phone.next = [{ ACCESS_COARSE_LOCATION: 'granted', ACCESS_FINE_LOCATION: 'never_ask_again' }, 'never_ask_again'];
    const page = await openPage();
    await page.press();
    expect(page.offers()).toEqual({ t: 'explain', reason: 'precise', permissions: ['ACCESS_FINE_LOCATION'] });
    await page.press();
    expect(page.offers().t).toBe('settings');
  });
});
