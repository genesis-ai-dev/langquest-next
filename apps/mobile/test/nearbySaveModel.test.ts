import type { KeptOffline } from '../src/sync/offlineText';
import {
  askedUnitsOf, bookOfferOf, holdersOf, inRangeNow, NEARBY_IN_RANGE_MS, NEARBY_SAVE_SHOWN_MS, NEARBY_SAVE_WAIT_MS, saveAfter, saveComplete, saveNow, saveProgressOf, type NearbySave
} from '../src/nearby/nearbySaveModel';

/**
 * Saving passages from a teammate's phone on the Map
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). Why: the Map must offer
 * only what a teammate in range holds and this phone lacks, from the one who holds most of it, and
 * a save must end in words that say what happened, so a person knows whether to stay close.
 */

const NOW = 1_000_000;
const heard = (entries: [string, string, number][]) => new Map(entries.map(([key, tag, at]) => [key, { tag, profileId: `p-${key}`, at }]));

describe('who in range holds what this phone lacks', () => {
  it('only teammates heard lately, only passages not held whole here and not being saved, the one heard last first', () => {
    const lists = new Map([['sam', new Set(['MAT.1', 'MAT.2', 'MAT.3'])], ['ana', new Set(['MAT.3', 'MAT.4'])], ['cy', new Set(['MAT.5'])]]);
    const inRange = inRangeNow(heard([['sam', 't-sam', NOW - 1000], ['ana', 't-ana', NOW - 10], ['cy', 't-cy', NOW - NEARBY_IN_RANGE_MS]]), NOW);
    expect([...inRange.keys()].sort()).toEqual(['ana', 'sam']);
    const holders = holdersOf(lists, inRange, new Set(['MAT.1']), new Set(['MAT.4']));
    expect(Object.fromEntries([...holders].map(([u, h]) => [u, h.key]))).toEqual({ 'MAT.2': 'sam', 'MAT.3': 'ana' });
    expect(holders.get('MAT.2')).toEqual({ key: 'sam', tag: 't-sam', profileId: 'p-sam' });
  });

  it('offers nothing until this phone knows what it holds itself', () => {
    const lists = new Map([['sam', new Set(['MAT.1'])]]);
    expect(holdersOf(lists, heard([['sam', 't', NOW]]), null, new Set()).size).toBe(0);
  });

  it('a book offers the teammate who holds most of what it lacks, with those passages in the book\'s order', () => {
    const holders = new Map([
      ['MAT.3', { key: 'sam', tag: 't1', profileId: null }], ['MAT.1', { key: 'sam', tag: 't1', profileId: null }], ['MAT.2', { key: 'ana', tag: 't2', profileId: null }]
    ]);
    expect(bookOfferOf(['MAT.1', 'MAT.2', 'MAT.3', 'MAT.4'], holders)).toEqual({ holder: { key: 'sam', tag: 't1', profileId: null }, unitIds: ['MAT.1', 'MAT.3'] });
    expect(bookOfferOf(['LUK.1'], holders)).toBeNull();
  });
});

const kept = (over: Partial<KeptOffline>): KeptOffline => ({
  reason: 'chosen', audio: 4, here: 1, toFetch: 0, bytesToFetch: 0, notSent: 3, ready: false, studyHere: 0, studyTotal: 0, studyUnknown: false, refHere: 1, refTotal: 2, refUnknown: false, ...over
});

describe('how much of a save is here', () => {
  it('counts every recording, sent to the server or not, with study files and reference audio', () => {
    const counted = new Map([['MAT.1', kept({})], ['MAT.2', kept({ audio: 2, here: 2, refHere: 0, refTotal: 0 })]]);
    expect(saveProgressOf(['MAT.1', 'MAT.2'], counted)).toEqual({ here: 4, total: 8 });
    expect(saveComplete(saveProgressOf(['MAT.2'], counted))).toBe(true);
  });

  it('is still checking while a passage just kept is not counted', () => {
    expect(saveProgressOf(['MAT.1'], new Map())).toBe('checking');
    expect(saveProgressOf(['MAT.1'], new Map([['MAT.1', kept({ reason: null })]]))).toBe('checking');
    expect(saveComplete('checking')).toBe(false);
  });
});

const save = (over: Partial<NearbySave> = {}): NearbySave => ({
  orgId: 'o1', languageId: 'L1', key: 'sam', tag: 't-sam', profileId: 'p-sam', what: 'Matthew', unitIds: ['MAT.1', 'MAT.2'], added: ['MAT.2'], phase: 'waiting', at: NOW, ...over
});
const ended = (over: Partial<{ key: string | null; how: string; filesGot: number; noRoom: boolean }> = {}) => ({ t: 'ended' as const, key: 'sam', how: 'done', filesGot: 3, noRoom: false, ...over });

describe('a save, as the room\'s sessions go', () => {
  it('moves once a session with the teammate begins, or one with a phone not named yet', () => {
    expect(saveAfter(save(), { t: 'session', tag: 't-sam' }, NOW + 5, false)).toMatchObject({ phase: 'moving', at: NOW + 5 });
    expect(saveAfter(save(), { t: 'session', tag: null }, NOW + 5, false).phase).toBe('moving');
    expect(saveAfter(save(), { t: 'session', tag: 't-ana' }, NOW + 5, false).phase).toBe('waiting');
  });

  it('ends done when every file is here, short of room, short of files after a whole session, or gone mid-way', () => {
    const moving = save({ phase: 'moving' });
    expect(saveAfter(moving, ended(), NOW, true).phase).toBe('done');
    expect(saveAfter(moving, ended({ noRoom: true }), NOW, false).phase).toBe('noRoom');
    expect(saveAfter(moving, ended(), NOW, false).phase).toBe('partial');
    expect(saveAfter(moving, ended({ how: 'dropped' }), NOW, false).phase).toBe('gone');
  });

  it('waits on, for the room to try again, after a session with nothing moved, another teammate\'s, or the room stopping', () => {
    const moving = save({ phase: 'moving' });
    expect(saveAfter(moving, ended({ how: 'said', filesGot: 0 }), NOW, false).phase).toBe('waiting');
    expect(saveAfter(moving, ended({ key: 'ana' }), NOW, false).phase).toBe('waiting');
    expect(saveAfter(moving, { t: 'stopped' }, NOW, false).phase).toBe('waiting');
  });

  it('an ended save hears nothing more', () => {
    const done = save({ phase: 'done' });
    expect(saveAfter(done, { t: 'session', tag: 't-sam' }, NOW, false)).toBe(done);
  });
});

describe('a save, as time passes', () => {
  it('is done once every file is here, whatever brought them, and after counts that caught up with a partial one', () => {
    expect(saveNow(save(), NOW + 1, true, null)?.phase).toBe('done');
    expect(saveNow(save({ phase: 'partial' }), NOW + 1, true, null)?.phase).toBe('done');
  });

  it('waiting, it ends gone once the teammate has not been heard for a while since the ask', () => {
    const waiting = save();
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS - 1, false, null)).toBe(waiting);
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS, false, null)?.phase).toBe('gone');
    // Heard a minute ago: it waits on.
    expect(saveNow(waiting, NOW + NEARBY_SAVE_WAIT_MS, false, NOW + 60_000)).toBe(waiting);
    // Moving, it never times out by itself: the session ends it.
    const moving = save({ phase: 'moving' });
    expect(saveNow(moving, NOW + 10 * NEARBY_SAVE_WAIT_MS, false, null)).toBe(moving);
  });

  it('an outcome goes by itself once shown long enough', () => {
    expect(saveNow(save({ phase: 'gone' }), NOW + NEARBY_SAVE_SHOWN_MS - 1, false, null)?.phase).toBe('gone');
    expect(saveNow(save({ phase: 'gone' }), NOW + NEARBY_SAVE_SHOWN_MS, false, null)).toBeNull();
  });
});

describe('what a save asks of a session', () => {
  it('its passages in its own language while it waits or moves, and nothing once it ended', () => {
    expect([...askedUnitsOf(save(), 'o1', 'L1')]).toEqual(['MAT.1', 'MAT.2']);
    expect([...askedUnitsOf(save({ phase: 'moving' }), 'o1', 'L1')]).toEqual(['MAT.1', 'MAT.2']);
    expect(askedUnitsOf(save(), 'o1', 'L2').size).toBe(0);
    expect(askedUnitsOf(save({ phase: 'done' }), 'o1', 'L1').size).toBe(0);
    expect(askedUnitsOf(null, 'o1', 'L1').size).toBe(0);
  });
});
