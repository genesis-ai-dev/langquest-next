// How close the chips of what is attached sit (recording/blocks.tsx RefChips): a row
// a little wider than the screen gives up some of its spacing, so every chip shows whole.
import { space } from '../ui/theme';

export const CHIP_ICON = 18;

/** The usual spacing across a row: from the screen's side, and inside a chip's ends; between two chips, and from an icon to its words. */
export const CHIP_ENDS = space.lg;
export const CHIP_GAP = space.sm;

/** The least of it: 7 points at a chip's ends, 48 high still. Swahili and Tagalog with a note fit a phone 430 wide at this, not at a half. */
export const CLOSEST = 0.45;

/**
 * How much of the usual spacing a row this wide has room for, its chips' words
 * measured: 1 when they fit, down to CLOSEST when that makes them fit. 0 for a
 * row too long even then, which keeps the usual spacing and scrolls sideways,
 * and for one not measured yet.
 */
export function chipScale(row: number, words: readonly (number | undefined)[]): number {
  // Each chip's words, icon and two borders. One point more, since a browser measures in whole points.
  const drawn = words.reduce<number>((sum, w) => sum + Math.ceil(w ?? NaN) + 1 + CHIP_ICON + 2, 0);
  const n = words.length;
  const scale = (row - drawn) / (CHIP_ENDS * (2 + 2 * n) + CHIP_GAP * (2 * n - 1));
  return scale >= CLOSEST ? Math.min(1, scale) : 0;
}
