import { ROOMS } from './fleet/room/scenarios';
import { World, type RoomResult } from './fleet/room/world';

/**
 * Rooms of three phones and more on simulated time (docs/fleet-simulation.md, Rooms): the app's own room, session, cards
 * and rows on every phone, with radios, phones and people set from field records. Why: Share nearby was built and tested
 * pair by pair, and in Carl's test of three phones (2026-12-24, docs/nearby-stability-plan.md) one went 40 minutes with
 * nothing arriving. A few seeds here, held loosely; `npm run fleet:room` runs many.
 */
const MIN = 60_000;
const run = (name: keyof typeof ROOMS, knobs: Record<string, number>, seed: number): Promise<RoomResult> => {
  const room = ROOMS[name]!;
  return new World(room.world({ ...room.defaults, ...knobs }, seed)).run();
};
const longest = (r: RoomResult) => Math.max(...r.phones.map((p) => p.longestWaitMs));
const untrue = (r: RoomResult) => Math.max(...r.phones.map((p) => p.saidUpToDateMs));

describe('a room of phones sharing nearby', { timeout: 60_000 }, () => {
  it.each([[3, 1], [5, 2], [8, 3]])('%i phones share a day\'s recordings, everyone whole within ten minutes (seed %i)', async (phones, seed) => {
    const r = await run('day', { phones }, seed);
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    expect(r.ms).toBeLessThan(10 * MIN);
  });

  // A book small enough to run in a second or two, and long enough for one pair to hold it for many turns.
  const BOOK = { phones: 4, files: 500 };

  it.each([1, 2])('a book handed to a team of four: nobody waits as long as another\'s whole copy takes, or reads "Up to date" meanwhile (seed %i)', async (seed) => {
    const r = await run('book', BOOK, seed);
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    // Six rooms on 2026-12-24: 3.2 to 4.9 minutes, and a third of a minute at most.
    expect(longest(r)).toBeLessThan(6.5 * MIN);
    expect(untrue(r)).toBeLessThan(MIN);
  });

  it('with none of the rules for a team, the same room keeps someone waiting past those limits', async () => {
    // 8.6 to 9.5 minutes, and 2 to 5 of a phone's wait under "Up to date": if this fails, the limits above no longer say anything.
    const r = await run('book', { ...BOOK, turnS: 0, busyWaitMin: 0, lookUpS: 0, lookAgainS: 0, fileSlowKb: 0 }, 1);
    expect(longest(r)).toBeGreaterThan(6.5 * MIN);
    expect(untrue(r)).toBeGreaterThan(MIN);
  });

  it('one who walks off in the middle of a file does not hold the others for ten minutes', async () => {
    // Most who walk off are between two files, and the room is as quick either way; in this one the sender was mid-file.
    const leaves = (fileSlowKb?: number) => run('book', { ...BOOK, leavesAtS: 170, ...(fileSlowKb === undefined ? {} : { fileSlowKb }) }, 12);
    const [now, before] = [await leaves(), await leaves(0)];
    expect(now.complete).toBe(true);
    expect(now.ms).toBeLessThan(17 * MIN);
    expect(before.ms).toBeGreaterThan(20 * MIN);
  });

  // Carl's test of 2026-12-29: a book the iPhone held was asked for on an Android after the two were up to date, and never
  // came. The app of that day gets it in 12 of 60 rooms within an hour; this one in all 60, 1.2 to 3.5 minutes after it.
  it.each([1, 2, 3, 4])('a book asked for once everyone is up to date comes from the phone that has it, within five minutes (seed %i)', async (seed) => {
    const r = await run('laterBook', {}, seed);
    expect(r.errors).toEqual([]);
    expect(r.complete).toBe(true);
    expect(r.phones.map((p) => p.filesGot)).toEqual([87, 0, 0]);
    expect(r.ms).toBeLessThan((ROOMS.laterBook!.defaults.wantsAtMin! + 5) * MIN);
  });

  it('is the same for a seed, so a room that goes wrong can be run again', async () => {
    const [a, b] = [await run('day', { phones: 3 }, 7), await run('day', { phones: 3 }, 7)];
    expect({ ...b, realMs: 0 }).toEqual({ ...a, realMs: 0 });
  });
});
