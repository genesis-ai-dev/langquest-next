import { describe, expect, it } from 'vitest';
import {
  cardKeys, cardKindOf, cardsAfterEnded, cardsAfterHeard, cardsOf, NEARBY_CARD_GONE_MS, needsYouOf, NO_CARDS_STATE, type CardFacts, type CardsState, type NearbyCard, type TapNeed
} from '../src/nearby/nearbyCardsModel';
import { runStarted } from '../src/nearby/shareRunModel';
import type { QuietLine } from '../src/nearby/quietUntilModel';

/**
 * Share nearby's cards (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, plan 15.24). Why: with one switch
 * turned on once, the person is asked for something only when it is truly needed: recordings only a faster connection
 * can carry, a teammate the switch is about to stop taking, and a phone that never answered.
 */

const NOW = 5_000_000;
const sam = { tag: 's', key: 'k-sam', profileId: 'p-sam', state: 'here' as const };
const ana = { tag: 'a', key: 'k-ana', profileId: 'p-ana', state: 'here' as const };

const ended = (key: string, waiting: { mine: number; theirs: number; tap: TapNeed; wifi?: true } | undefined, workDone = false) => ({
  peer: { installKey: key, profileId: key === 'k-sam' ? 'p-sam' : 'p-ana' }, workDone, files: waiting ? { waiting } : {}
});

const facts = (over: Partial<CardFacts> = {}): CardFacts => ({
  state: NO_CARDS_STATE, now: NOW, teammates: [sam, ana], quiet: null, localNet: null, run: null, tapCoversAll: false, ...over
});

describe('what waits with a teammate', () => {
  it('keeps what a session left waiting, and forgets it once a later session got all the work across', () => {
    const s = cardsAfterEnded(NO_CARDS_STATE, ended('k-sam', { mine: 3, theirs: 9, tap: 'here' }), NOW);
    expect(s.waiting.get('k-sam')).toEqual({ key: 'k-sam', profileId: 'p-sam', count: 12, tap: 'here', at: NOW });
    expect(s.heardAt.get('k-sam')).toBe(NOW);
    // Cut before it said either way: the card stays.
    expect(cardsAfterEnded(s, ended('k-sam', undefined, false), NOW + 1).waiting.has('k-sam')).toBe(true);
    expect(cardsAfterEnded(s, ended('k-sam', undefined, true), NOW + 1).waiting.has('k-sam')).toBe(false);
    // A session with no install key says nothing.
    expect(cardsAfterEnded(s, { peer: null, workDone: true, files: {} }, NOW)).toBe(s);
  });

  it('notes when each teammate was last in range, and is the same state when nobody is', () => {
    const s = cardsAfterHeard(NO_CARDS_STATE, ['k-sam'], NOW);
    expect(s.heardAt.get('k-sam')).toBe(NOW);
    expect(cardsAfterHeard(s, [], NOW + 1)).toBe(s);
  });
});

describe('the cards', () => {
  const waiting = (tap: TapNeed, wifi?: true): CardsState => cardsAfterEnded(NO_CARDS_STATE, ended('k-sam', { mine: 2, theirs: 3, tap, ...(wifi ? { wifi } : {}) }), NOW - 60_000);

  it('asks this person to tap where their tap brings a faster connection up, and the teammate where only theirs does', () => {
    expect(cardsOf(facts({ state: waiting('here') }))).toEqual([{ t: 'recordings', key: 'k-sam', profileId: 'p-sam', count: 5, who: 'here' }]);
    expect(cardsOf(facts({ state: waiting('either') }))[0]).toMatchObject({ who: 'here' });
    expect(cardsOf(facts({ state: waiting('there') }))[0]).toMatchObject({ who: 'there' });
    // No tap would help, and Wi-Fi is on (two Androids that both tapped): no card.
    expect(cardsOf(facts({ state: waiting(null) }))).toEqual([]);
  });

  // 2026-12-21: two iPhones with Wi-Fi off shared the changes, the recording waited, and Share nearby said nothing.
  it('says to check Wi-Fi where an iPhone may have it off, as a card that needs this person, whose button shares with that teammate', () => {
    for (const localNet of ['granted', 'unknown', null] as const) {
      const cards = cardsOf(facts({ state: waiting(null, true), localNet }));
      expect(cards).toEqual([{ t: 'recordings', key: 'k-sam', profileId: 'p-sam', count: 5, who: 'wifi' }]);
      expect(needsYouOf(cards)).toBe(true);
      expect(cardKeys(cards[0]!)).toEqual(['k-sam']);
      expect(cardKindOf(cards[0]!)).toBe('cardsRecordings');
    }
    // Local Network refused comes first: no Wi-Fi link comes up without it.
    expect(cardsOf(facts({ state: waiting(null, true), localNet: 'denied' }))[0]).toMatchObject({ who: 'settings' });
    // The recordings came across, or a share for them is under way: no card.
    expect(cardsOf(facts({ state: cardsAfterEnded(waiting(null, true), ended('k-sam', undefined, true), NOW) }))).toEqual([]);
    expect(cardsOf(facts({ state: waiting(null, true), run: runStarted('recordings', ['k-sam'], NOW) }))).toEqual([]);
  });

  it('sends an iPhone whose Local Network was refused to its settings, whoever would tap', () => {
    for (const tap of ['here', 'there', null] as const) {
      expect(cardsOf(facts({ state: waiting(tap), localNet: 'denied' }))).toEqual([{ t: 'recordings', key: 'k-sam', profileId: 'p-sam', count: 5, who: 'settings' }]);
    }
  });

  it('keeps a recordings card ten minutes after its teammate went out of range, then drops it', () => {
    const away = facts({ state: waiting('here'), teammates: [ana] });
    const heard = NOW - 60_000;
    expect(cardsOf({ ...away, now: heard + NEARBY_CARD_GONE_MS - 1 })).toHaveLength(1);
    expect(cardsOf({ ...away, now: heard + NEARBY_CARD_GONE_MS })).toEqual([]);
    // Still in range: it stays however long ago the session was.
    expect(cardsOf(facts({ state: waiting('here'), now: heard + 10 * NEARBY_CARD_GONE_MS }))).toHaveLength(1);
  });

  it('offers Keep sharing for a teammate here whom the switch stops taking soon or has, and one card for two or more', () => {
    const soon: QuietLine = { t: 'soon', at: NOW + 86_400_000 };
    const quiet = new Map<string, QuietLine>([['p-sam', soon]]);
    expect(cardsOf(facts({ quiet }))).toEqual([{ t: 'keep', key: 'k-sam', profileId: 'p-sam', until: NOW + 86_400_000 }]);
    expect(cardsOf(facts({ quiet: new Map([['p-sam', { t: 'lapsed' }]]) }))).toEqual([{ t: 'keep', key: 'k-sam', profileId: 'p-sam', until: null }]);
    // A teammate it shares with for a while yet has none.
    expect(cardsOf(facts({ quiet: new Map([['p-sam', { t: 'until', at: NOW + 10 * 86_400_000 }]]) }))).toEqual([]);
    const both = new Map<string, QuietLine>([['p-sam', soon], ['p-ana', { t: 'lapsed' }]]);
    expect(cardsOf(facts({ quiet: both }))).toEqual([{ t: 'all', keys: ['k-sam', 'k-ana'] }]);
  });

  it('shows no card for a teammate a share under way was tapped for: the share does what the card would', () => {
    const quiet = new Map<string, QuietLine>([['p-sam', { t: 'lapsed' }], ['p-ana', { t: 'lapsed' }]]);
    const run = runStarted('keep', ['k-sam'], NOW);
    expect(cardsOf(facts({ state: waiting('here'), quiet, run }))).toEqual([{ t: 'keep', key: 'k-ana', profileId: 'p-ana', until: null }]);
  });

  it('offers Connect for a phone that never answered, once for all of them on an iPhone', () => {
    const maybes = [{ tag: 'm1', key: null, profileId: null, state: 'maybe' as const }, { tag: 'm2', key: null, profileId: null, state: 'maybe' as const }];
    expect(cardsOf(facts({ teammates: maybes }))).toEqual([{ t: 'connect', tag: 'm1' }, { t: 'connect', tag: 'm2' }]);
    expect(cardsOf(facts({ teammates: maybes, tapCoversAll: true }))).toEqual([{ t: 'connect', tag: 'm1' }]);
  });
});

describe('what the cards say elsewhere', () => {
  const cards: Record<string, NearbyCard> = {
    here: { t: 'recordings', key: 'k', profileId: null, count: 1, who: 'here' },
    there: { t: 'recordings', key: 'k', profileId: null, count: 1, who: 'there' },
    settings: { t: 'recordings', key: 'k', profileId: null, count: 1, who: 'settings' },
    keep: { t: 'keep', key: 'k', profileId: 'p', until: null },
    all: { t: 'all', keys: ['k', 'j'] },
    connect: { t: 'connect', tag: 't' }
  };

  // The header's button says "needs you" for any card but one that waits on the teammate's tap.
  it('needs the person for every card but one that asks the teammate to tap', () => {
    expect(needsYouOf([])).toBe(false);
    expect(needsYouOf([cards.there!])).toBe(false);
    for (const k of ['here', 'settings', 'keep', 'all', 'connect']) expect(needsYouOf([cards[k]!]), k).toBe(true);
  });

  it('shares with the teammates a card names, and Connect with none', () => {
    expect(cardKeys(cards.keep!)).toEqual(['k']);
    expect(cardKeys(cards.all!)).toEqual(['k', 'j']);
    expect(cardKeys(cards.connect!)).toEqual([]);
  });

  it('counts each kind for the room\'s record', () => {
    expect([cards.here, cards.settings, cards.keep, cards.all, cards.connect].map((c) => cardKindOf(c!))).toEqual(['cardsRecordings', 'cardsSettings', 'cardsKeep', 'cardsKeep', 'cardsConnect']);
  });
});
