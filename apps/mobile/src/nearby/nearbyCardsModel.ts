import type { LocalNetAnswer } from './localNetModel';
import type { NearbyTeammate, SessionReportLike } from './nearbyRunModel';
import type { QuietLine } from './quietUntilModel';
import type { ShareRun } from './shareRunModel';

/**
 * Share nearby's cards (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, docs/nearby-sync-plan.md 15.24): with
 * one switch turned on once, the times a person is truly needed, each said where they look (Share nearby, a teammate's
 * row) and on the header's button ("needs you"). Pure; the facts come from the one sharing room (nearbyCards.ts) and the
 * words are the screen's.
 *
 * - `recordings`: a session with this teammate ended with recordings wanted and no Wi-Fi link to carry them (an iPhone
 *   with an Android phone, or Android phones whose Wi-Fi Direct failed). Its button starts a share at full speed with
 *   them (`shareRunModel`); where only the teammate's tap would help, the card says to ask them; where no tap alone would
 *   and an iPhone is among the two, it says to check that Wi-Fi is on on both, then tap on either; on an iPhone whose Local
 *   Network question was answered no, it points to the settings. It goes when a later session with them leaves
 *   nothing waiting, or once they have been out of range `NEARBY_CARD_GONE_MS`.
 * - `keep`: a teammate in range whom the switch stops taking within `QUIET_SOON_MS`, or has stopped taking (`QuietLine`).
 *   Its button starts a share for them, which notes the day met and so renews the window. With two or more, one `all`
 *   card for everyone here in their place.
 * - `connect`: a phone that never answered ("A teammate may be nearby"); its button is today's Connect.
 *
 * None for a teammate a share under way was tapped for: that share is doing what the card would.
 */

/** A recordings card goes once its teammate has been out of range this long (2026-12-08; a starting guess). */
export const NEARBY_CARD_GONE_MS = 10 * 60_000;

/** Whose tap would bring a Wi-Fi link up, as a session said it (sync's `NearbyTapNeed`). */
export type TapNeed = 'here' | 'there' | 'either' | null;

/** Recordings that waited with one teammate, from the last session with them. */
interface WaitingWith {
  key: string;
  profileId: string | null;
  /** About how many recordings would move, both ways; 0 where only a book's other files or text wait, which are not counted: the card then names no number. */
  count: number;
  tap: TapNeed;
  /** No tap alone would bring a link up, and an iPhone among the two may have its Wi-Fi off (2026-12-21). */
  wifi?: true;
  at: number;
}

/** What the cards remember between the room's reports: what waits with whom, and when each teammate was last in range. */
export interface CardsState {
  waiting: ReadonlyMap<string, WaitingWith>;
  heardAt: ReadonlyMap<string, number>;
}

export const NO_CARDS_STATE: CardsState = { waiting: new Map(), heardAt: new Map() };

/** A session ended: what it left waiting with that teammate, or nothing once it left nothing. */
export function cardsAfterEnded(s: CardsState, r: Pick<SessionReportLike, 'peer' | 'workDone'> & { files: { waiting?: { mine: number; theirs: number; tap: TapNeed; wifi?: true } } }, now: number): CardsState {
  const key = r.peer?.installKey ?? null;
  if (key === null) return s;
  const heardAt = new Map(s.heardAt).set(key, now);
  const waiting = new Map(s.waiting);
  const left = r.files.waiting;
  if (left) waiting.set(key, { key, profileId: r.peer?.profileId ?? null, count: left.mine + left.theirs, tap: left.tap, ...(left.wifi ? { wifi: left.wifi } : {}), at: now });
  // All the work went across: nothing waits. A session cut before it said either way leaves the card as it was.
  else if (r.workDone === true) waiting.delete(key);
  return { waiting, heardAt };
}

/** Who the room hears now, by install key: each in range is heard now. The same state when nothing changed. */
export function cardsAfterHeard(s: CardsState, keys: readonly string[], now: number): CardsState {
  if (keys.length === 0) return s;
  const heardAt = new Map(s.heardAt);
  for (const k of keys) heardAt.set(k, now);
  return { ...s, heardAt };
}

export type NearbyCard =
  /** `who`: `here`, this person's tap; `there`, ask the teammate to tap; `wifi`, check Wi-Fi on both phones, then either taps; `settings`, this iPhone's Local Network is off. */
  | { t: 'recordings'; key: string; profileId: string | null; count: number; who: 'here' | 'there' | 'wifi' | 'settings' }
  /** `until`: when the switch stops taking them; null once it has. */
  | { t: 'keep'; key: string; profileId: string; until: number | null }
  | { t: 'all'; keys: readonly string[] }
  | { t: 'connect'; tag: string };

export interface CardFacts {
  state: CardsState;
  now: number;
  /** Who the room sees now (`NearbyRunState.teammates`). */
  teammates: readonly Pick<NearbyTeammate, 'tag' | 'key' | 'profileId' | 'state'>[];
  /** The window's line for each teammate, by person (`quietLineOf`); null where none is worked out. */
  quiet: ReadonlyMap<string, QuietLine> | null;
  /** An iPhone's answer to Local Network; null on Android. */
  localNet: LocalNetAnswer | null;
  /** The share under way, if any. */
  run: ShareRun | null;
  /** One Connect covers every phone that never answered (an iPhone, Carl's answer 26). */
  tapCoversAll: boolean;
}

export function cardsOf(f: CardFacts): NearbyCard[] {
  const covered = (key: string) => f.run !== null && f.run.keys.includes(key);
  const inRange = (key: string) => f.teammates.some((m) => m.key === key);
  const cards: NearbyCard[] = [];
  for (const w of f.state.waiting.values()) {
    if (covered(w.key)) continue;
    const heard = f.state.heardAt.get(w.key) ?? w.at;
    if (!inRange(w.key) && f.now - heard >= NEARBY_CARD_GONE_MS) continue;
    // A Wi-Fi link to any phone needs Local Network on an iPhone: its settings come first.
    if (f.localNet === 'denied') cards.push({ t: 'recordings', key: w.key, profileId: w.profileId, count: w.count, who: 'settings' });
    else if (w.tap === 'here' || w.tap === 'either') cards.push({ t: 'recordings', key: w.key, profileId: w.profileId, count: w.count, who: 'here' });
    else if (w.tap === 'there') cards.push({ t: 'recordings', key: w.key, profileId: w.profileId, count: w.count, who: 'there' });
    // No tap alone would help. An iPhone cannot say its Wi-Fi is off, so the card asks the person to check it (2026-12-21).
    else if (w.wifi) cards.push({ t: 'recordings', key: w.key, profileId: w.profileId, count: w.count, who: 'wifi' });
  }
  const keeps: NearbyCard[] = [];
  const seen = new Set<string>();
  for (const m of f.teammates) {
    if (m.key === null || m.profileId === null || seen.has(m.profileId) || covered(m.key)) continue;
    const line = f.quiet?.get(m.profileId);
    if (!line || line.t === 'until') continue;
    seen.add(m.profileId);
    keeps.push({ t: 'keep', key: m.key, profileId: m.profileId, until: line.t === 'soon' ? line.at : null });
  }
  if (keeps.length >= 2) cards.push({ t: 'all', keys: keeps.map((k) => (k as Extract<NearbyCard, { t: 'keep' }>).key) });
  else cards.push(...keeps);
  const maybes = f.teammates.filter((m) => m.state === 'maybe');
  for (const m of f.tapCoversAll ? maybes.slice(0, 1) : maybes) cards.push({ t: 'connect', tag: m.tag });
  return cards;
}

/** Whether a card waits on this person: any but one that asks the teammate to tap. */
export function needsYouOf(cards: readonly NearbyCard[]): boolean {
  return cards.some((c) => c.t !== 'recordings' || c.who !== 'there');
}

/** The teammates a card's button shares with: its install keys. Connect shares with none: it taps. */
export function cardKeys(card: NearbyCard): readonly string[] {
  switch (card.t) {
    case 'recordings': case 'keep': return [card.key];
    case 'all': return card.keys;
    case 'connect': return [];
  }
}

/** The cards shown, by kind, for a room's record: how often each comes up is what the thresholds are tuned from. */
export function cardKindOf(card: NearbyCard): 'cardsRecordings' | 'cardsKeep' | 'cardsConnect' | 'cardsSettings' {
  if (card.t === 'recordings') return card.who === 'settings' ? 'cardsSettings' : 'cardsRecordings';
  return card.t === 'connect' ? 'cardsConnect' : 'cardsKeep';
}

/** A card's identity, to count each one once a room however often it is drawn. */
export function cardId(card: NearbyCard): string {
  switch (card.t) {
    case 'recordings': return `r:${card.key}:${card.who}`;
    case 'keep': return `k:${card.key}`;
    case 'all': return `a:${[...card.keys].sort().join(',')}`;
    case 'connect': return `c:${card.tag}`;
  }
}
