import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A nearby permission answered on Share nearby's page reaches the one sharing room (2026-12-08). The room reads the
 * permissions when the app comes to the front, the switch changes or a nearby screen lets the radios go, and the
 * page holds no radios on a phone with no cover. Android's question takes the app to the background, which the room
 * does not count as leaving (`askingForNearby`), and an iPhone's leaves it `inactive`: so nothing told the room, and
 * an Android turned on offline showed "Starting…" for good once it allowed nearby devices. Each phone's ask tells
 * whoever listens once the prompt is answered (`onPromptAnswered`), and the room reads the permissions again.
 */

const fake = vi.hoisted(() => ({ os: 'android', answer: 'granted', throws: false, asked: 0 }));
vi.mock('react-native', () => ({
  Platform: { get OS() { return fake.os; }, get Version() { return fake.os === 'ios' ? '18.0' : 34; } },
  Linking: { openSettings: async () => undefined },
  PermissionsAndroid: {
    check: async () => false,
    requestMultiple: async (ps: string[]) => {
      fake.asked += 1;
      if (fake.throws) throw new Error('no activity');
      return Object.fromEntries(ps.map((p) => [p, fake.answer]));
    }
  }
}));
vi.mock('../modules/nearby-link', () => ({
  nearbyLinkNative: () => ({
    capabilities: async () => ({ granted: fake.answer === 'granted' }),
    askPermission: async () => { fake.asked += 1; if (fake.throws) throw new Error('no manager'); return fake.answer === 'granted'; }
  })
}));

async function load(os: 'android' | 'ios') {
  vi.resetModules();
  fake.os = os;
  const answered = await import('../src/nearby/nearbyPromptAnswered');
  const permissions = os === 'ios' ? await import('../src/nearby/nearbyPermissions.ios') : await import('../src/nearby/nearbyPermissions.android');
  return { answered, permissions };
}

beforeEach(() => {
  Object.assign(fake, { os: 'android', answer: 'granted', throws: false, asked: 0 });
});

describe.each([
  ['android', ['BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT', 'NEARBY_WIFI_DEVICES']],
  ['ios', ['BLUETOOTH']]
] as const)('a nearby prompt answered on %s', (os, asked) => {
  it.each(['granted', 'denied'])('tells whoever listens once, after the prompt closes (%s)', async (answer) => {
    fake.answer = answer;
    const { answered, permissions } = await load(os);
    const heard: boolean[] = [];
    const off = answered.onPromptAnswered(() => heard.push(permissions.askingForNearby()));
    await permissions.askNearbyPermissions(asked);
    off();
    expect(fake.asked).toBe(1);
    // Told after the prompt is no longer counted as up, so a read it starts is not taken for one under the question.
    expect(heard).toEqual([false]);
    expect(answered.promptsAnswered()).toBe(1);
  });

  it('tells them even when the prompt fails', async () => {
    fake.throws = true;
    const { answered, permissions } = await load(os);
    let heard = 0;
    answered.onPromptAnswered(() => { heard += 1; });
    await permissions.askNearbyPermissions(asked).catch(() => undefined);
    expect(heard).toBe(1);
  });

  it('tells nobody when nothing is asked', async () => {
    const { answered, permissions } = await load(os);
    let heard = 0;
    answered.onPromptAnswered(() => { heard += 1; });
    await permissions.askNearbyPermissions([]);
    expect(heard).toBe(0);
  });
});

describe('the one sharing room', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'nearby', 'useNearbyWhileOpen.native.ts'), 'utf8');

  it('reads the permissions again once a prompt is answered', () => {
    expect(src).toMatch(/const answered = useSyncExternalStore\(onPromptAnswered, promptsAnswered\);/);
    // The effect that reads the permissions runs again when the count changes.
    const effect = /checkNearbyPermissions\(\)[\s\S]*?\}, \[([^\]]*)\]\);/.exec(src);
    expect(effect?.[1]?.split(',').map((d) => d.trim())).toContain('answered');
  });
});
