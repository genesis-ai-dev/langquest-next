import { NEARBY_OPEN_REST_MS, NEARBY_START_MS } from '../src/nearby/nearbyRunModel';
import { NEARBY_SLOW_START_MS, STARTING_WORDS, startingLookOf } from '../src/nearby/startingLookModel';
import en from '../src/nearby/i18n/en.json';

/**
 * A spinner is for a wait that ends (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md). "Starting…" should
 * last seconds: a start gives up after `NEARBY_START_MS` and the room rests `NEARBY_OPEN_REST_MS` before it tries again,
 * so one still up after `NEARBY_SLOW_START_MS` says so, and says the room is resting where it is, rather than spin on.
 */

const at = 1_000_000;

describe('what "Starting…" says', () => {
  it('waits out a whole start before it calls one slow', () => {
    expect(NEARBY_SLOW_START_MS).toBeGreaterThan(NEARBY_START_MS);
    expect(NEARBY_SLOW_START_MS).toBeLessThan(NEARBY_START_MS + NEARBY_OPEN_REST_MS);
  });

  it('says Starting… until then', () => {
    expect(startingLookOf({ since: at, now: at, held: null })).toBe('starting');
    expect(startingLookOf({ since: at, now: at + NEARBY_SLOW_START_MS - 1, held: ['rest'] })).toBe('starting');
  });

  it('says nothing is starting where it has not begun', () => {
    expect(startingLookOf({ since: null, now: at, held: ['rest'] })).toBe('starting');
  });

  it('says the room rests and tries again, where it does', () => {
    expect(startingLookOf({ since: at, now: at + NEARBY_SLOW_START_MS, held: ['rest'] })).toBe('retrying');
    expect(startingLookOf({ since: at, now: at + 10 * NEARBY_SLOW_START_MS, held: ['audio', 'rest'] })).toBe('retrying');
  });

  it('says it is slow, where nothing says why', () => {
    expect(startingLookOf({ since: at, now: at + NEARBY_SLOW_START_MS, held: null })).toBe('slow');
    expect(startingLookOf({ since: at, now: at + NEARBY_SLOW_START_MS, held: ['starting'] })).toBe('slow');
  });

  it('names words the catalog has', () => {
    const words = en as unknown as Record<string, Record<string, unknown>>;
    for (const key of Object.values(STARTING_WORDS)) expect(typeof words['nearby']?.[key.replace('nearby.', '')]).toBe('string');
  });
});
