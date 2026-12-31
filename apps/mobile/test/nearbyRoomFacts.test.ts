import { nearbyKeepOf } from '@langquest-next/sync/nearby';
import { roomFactsOf, type RoomFactsFrom } from '../src/nearby/nearbyRoomFacts.native';

/**
 * Who the room meets for a kept book's library files (docs/nearby-sync-plan.md 15.35). Why: Carl's test of 2026-12-29. A book
 * was kept "when possible" beside an iPhone that had it, the two up to date with each other, and nothing made them meet:
 * that phone had never said what it held, so nothing it held could be wanted of it.
 */

const LACKS = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function factsWith(lacking: { files: readonly string[]; links: readonly string[] }) {
  const rows = new Map<string, string>();
  const keep = nearbyKeepOf(
    { nearbyMeta: async (k) => rows.get(k) ?? null, writeNearbyMeta: async (r) => { for (const [k, v] of Object.entries(r)) rows.set(k, v); } }, { orgId: 'o1', streamId: 'L1' }
  );
  let now = 1_000_000;
  const facts = roomFactsOf({
    client: {}, moves: { libraryLacking: async () => lacking }, keep, crypto: { publicKey: 'me', sha256: async () => new Uint8Array(32) }, signer: {}, revoked: null,
    names: async () => new Map(), docsWanted: null, now: () => now
  } as unknown as RoomFactsFrom);
  return { facts, keep, later: () => { now += 60_000; } };
}

it('while a kept passage lacks library files, a teammate that never said what its phone holds is one to meet, and one that said is known', async () => {
  const { facts, keep, later } = factsWith({ files: [LACKS], links: [] });
  expect((await facts.libraryKnown!())!('sam')).toBe(false);
  // Nothing is wanted of a phone that never said.
  expect((await facts.libraryWanted!())('sam')).toEqual([]);
  await keep.noteLibraryHeld!({ key: 'sam', files: [OTHER], at: 1 });
  await keep.noteLibraryHeld!({ key: 'ana', files: [LACKS], at: 1 });
  later();
  const known = (await facts.libraryKnown!())!;
  expect([known('sam'), known('ana'), known('new')]).toEqual([true, true, false]);
  const wanted = await facts.libraryWanted!();
  expect([wanted('sam'), wanted('ana')]).toEqual([[], [LACKS]]);
});

it('a study file named by address counts as lacking too', async () => {
  const { facts } = factsWith({ files: [], links: ['https://fia.bible/audio/gal1.mp3'] });
  expect((await facts.libraryKnown!())!('sam')).toBe(false);
});

it('with nothing lacking, no teammate is met to learn what its phone holds', async () => {
  const { facts } = factsWith({ files: [], links: [] });
  expect(await facts.libraryKnown!()).toBeNull();
});
