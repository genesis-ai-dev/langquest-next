// How long clips are, and how a player shows the time (audio/clipPlayer.tsx, useClip.ts).
import { recordedDurationMs, type LanguageState } from '@langquest-next/core';
import { formatClock } from '../i18n/format';
import type { LanguageHandle } from '../sync/useLanguage';

/** "1:05" from seconds. */
export function clock(seconds: number): string {
  return formatClock(seconds * 1000);
}

/** A length not known yet, as recording/model.ts `mmss` shows one. */
export const UNKNOWN_LENGTH = '–:––';

/**
 * The parts' length together, or undefined when any is unknown: each part
 * as long as its row shows it, in whole seconds, so the total is what the
 * rows add up to ("0:09" three times is "0:27", not the "0:26" that their
 * 25.8 seconds round to; the tutorial frame check caught one, 2026-11-13).
 */
export function totalMs(lengths: (number | undefined)[]): number | undefined {
  let sum = 0;
  for (const l of lengths) {
    if (l === undefined) return undefined;
    sum += Math.max(0, Math.round(l / 1000)) * 1000;
  }
  return sum;
}

/**
 * The clips' length together in milliseconds, each as long as its own row
 * shows it, as every other total of a recording's parts (`totalMs`): a
 * version's player said 0:26 under a card that said 0:27 (LAN-675). Null
 * while any clip has no length yet.
 */
function wholeMs(lengths: readonly number[]): number | null {
  return lengths.length > 0 && lengths.every((l) => l > 0) ? totalMs(lengths.map((l) => l * 1000)) ?? null : null;
}

/**
 * A player's whole length, or null while any clip in it has no length yet:
 * then it shows `UNKNOWN_LENGTH`, never "0:00". A voice note (feedback, a
 * reason) has no length on the record, so the player learns it only once the
 * clip is loaded; it read "0:00" until then (the Answer feedback video,
 * 2026-11-02).
 */
export function lengthClock(lengths: readonly number[]): string | null {
  const ms = wholeMs(lengths);
  return ms === null ? null : formatClock(ms);
}

/** Where a player is, never past the whole length it shows: three parts of 8.4 seconds end at 0:24, not 0:25. */
export function elapsedClock(elapsed: number, lengths: readonly number[]): string {
  return formatClock(Math.min(elapsed * 1000, wholeMs(lengths) ?? Infinity));
}

/** The length of these cards together, in seconds (0 when unknown). */
export function clipSeconds(state: LanguageState | null | undefined, hashes: string[]): number {
  if (!state) return 0;
  let total = 0;
  for (const hash of hashes) total += recordedDurationMs(state, hash) / 1000;
  return total;
}

/** Each card's length in seconds, from the recording that holds it (0 when unknown). */
export function cardSeconds(language: LanguageHandle, hashes: string[]): number[] {
  const state = language.state;
  return hashes.map((hash) => (state ? recordedDurationMs(state, hash) / 1000 : 0));
}
