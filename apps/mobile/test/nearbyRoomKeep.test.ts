import type { NearbyKeep, NearbyRoomEvent, NearbyRoomOptions, NearbySessionOptions } from '@langquest-next/sync/nearby';
import type { NearbyLanguage } from '../src/sync/useLanguage';

/**
 * The app's own room (nearbyRun.native.ts) hands its sessions a `keep` that tells the save under way what a teammate's
 * phone holds as soon as that phone has said it. Why: a book of 442 files from a phone met for the first time had no total
 * on its sheet until the last file had come (Carl's test of 2026-12-29), and nothing else here would say if the room went
 * back to a `keep` that tells nobody.
 */

const made = vi.hoisted(() => ({ room: null as unknown, session: null as unknown }));

vi.mock('@langquest-next/sync/nearby', async (load) => ({
  ...await load<typeof import('@langquest-next/sync/nearby')>(),
  NearbyRoom: class { constructor(opt: unknown) { made.room = opt; } },
  NearbySession: class { constructor(opt: unknown) { made.session = opt; } }
}));
vi.mock('expo-crypto', () => ({}));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: { allow: () => undefined, record: () => undefined } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));
vi.mock('../src/server/lock', () => ({ keepFindKeys: async () => undefined }));
vi.mock('../src/server/nearbySecrets', () => ({ readFindKeys: async () => null }));
vi.mock('../src/storage/store', () => ({ getStore: async () => ({}) }));
vi.mock('../src/nearby/nearbyPhone.native', () => ({ ROOT_KEYS: [] }));
vi.mock('../src/nearby/nearbyBattery.native', () => ({ nearbyBatteryLastHeard: () => ({ level: null, plugged: null }), nearbyBatteryNow: async () => null }));
vi.mock('../src/nearby/nearbyText.native', () => ({ docsWantedBy: () => async () => () => [] }));
vi.mock('../src/nearby/nearbyAwdl.native', () => ({ noteAwdlLink: async () => null }));
vi.mock('../src/nearby/nearbyRoomFacts.native', () => ({ roomFactsOf: () => ({}) }));

it('a session of the app\'s room says what its teammate holds to the save under way, before the session ends', async () => {
  const rows = new Map<string, string>();
  const client = { nearbyMeta: async (k: string) => rows.get(k) ?? null, writeNearbyMeta: async (r: Record<string, string>) => { for (const [k, v] of Object.entries(r)) rows.set(k, v); } };
  const language = { client, moves: null } as unknown as NearbyLanguage;
  const { nearbyRoomOf } = await import('../src/nearby/nearbyRun.native');
  const save = await import('../src/nearby/nearbySave.native');
  await save.nearbySaveRoomStarted({ ask: () => undefined, letGo: () => undefined }, language, 'o1', 'L1');
  nearbyRoomOf({
    radio: {}, pieces: { findKey: { gen: 1, key: 'k', floor: 0 }, chain: [], crypto: {}, signer: {}, gate: {}, revoked: null, deviceId: 'd', orgSeqHere: 0 },
    language, actorId: 'me', orgId: 'o1', languageId: 'L1', worn: false, mode: 'open', report: (_e: NearbyRoomEvent) => undefined, progress: () => undefined
  } as unknown as Parameters<typeof nearbyRoomOf>[0]);
  (made.room as NearbyRoomOptions).openSession({ role: 'i', link: {}, gen: 1 } as unknown as Parameters<NearbyRoomOptions['openSession']>[0]);
  const { keep } = made.session as NearbySessionOptions & { keep: NearbyKeep };
  await keep.noteLibraryHeld!({ key: 'sam', files: ['a'.repeat(64)], at: 1 });
  expect(save.nearbySaveState().libLists.get('sam')?.size).toBe(1);
  save.nearbySaveRoomStopped();
});
