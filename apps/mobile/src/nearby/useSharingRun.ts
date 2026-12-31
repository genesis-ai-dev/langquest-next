import { useMemo, useSyncExternalStore } from 'react';
import { cardsOf, type NearbyCard } from './nearbyCardsModel';
import { cardsNow, onCards } from './nearbyCards';
import type { LocalNetAnswer } from './localNetModel';
import type { NearbyRunState } from './nearbyRunModel';
import { onShareRun, shareRunNow } from './shareRun';
import type { ShareRun } from './shareRunModel';
import { onSharingRun, sharingNotedNow, sharingRunNow } from './sharingRunNow';

/**
 * What the one sharing room sees (sharingRunNow.ts): who is in range, the session under way and its counts, "Up to
 * date", what came across. The start state while it is not running. Read by Share nearby's page, the header's button
 * and Sync's row.
 */
export function useSharingRun(): NearbyRunState {
  return useSyncExternalStore(onSharingRun, sharingRunNow);
}

/** Changes each time the room finishes noting a session, or says "Up to date": Share nearby reads its lines again. */
export function useSharingNoted(): number {
  return useSyncExternalStore(onSharingRun, sharingNotedNow);
}

/** The share a person tapped for, under way now (shareRun.ts), or null. */
export function useShareRun(): ShareRun | null {
  return useSyncExternalStore(onShareRun, shareRunNow);
}

/** This iPhone's answer to Local Network, as last heard; null on Android, or not read yet. */
export function useLocalNet(): LocalNetAnswer | null {
  return useSyncExternalStore(onCards, () => cardsNow().localNet);
}

/**
 * Share nearby's cards now (`cardsOf`, docs/decisions/2026-12-08-share-nearby-is-one-switch.md): what waits on a person,
 * from what the room heard. The same array while nothing they read changes. `tapCoversAll` on an iPhone.
 */
export function useNearbyCards(tapCoversAll: boolean): readonly NearbyCard[] {
  const run = useSharingRun();
  const share = useShareRun();
  const cards = useSyncExternalStore(onCards, cardsNow);
  // The ten minutes a recordings card stays once its teammate left are read as the room reports, often enough for a card.
  return useMemo(() => cardsOf({ ...cards, now: Date.now(), teammates: run.teammates, run: share, tapCoversAll }), [cards, run.teammates, share, tapCoversAll]);
}
