import { describe, expect, it } from 'vitest';
import { CHIP_ENDS, CHIP_GAP, CHIP_ICON, chipScale, CLOSEST } from '../src/recording/chipRowModel';

// Words as wide as the three chips of a passage with one note, measured in the web app.
const ENGLISH = [42, 86, 47];
const PORTUGUESE = [46, 124, 47];
const TOO_LONG = [126, 139, 89];

/** How wide the row is drawn: its sides and gaps, and each chip's borders, ends, icon and words. */
const drawn = (words: number[], scale: number) =>
  2 * CHIP_ENDS * scale + CHIP_GAP * scale * (words.length - 1)
  + words.reduce((sum, w) => sum + 2 + 2 * CHIP_ENDS * scale + CHIP_ICON + CHIP_GAP * scale + w, 0);

describe('chipScale: how close the chips above a passage sit', () => {
  it('keeps the usual spacing when the chips fit', () => {
    expect(drawn(ENGLISH, 1)).toBeLessThan(430);
    expect(chipScale(430, ENGLISH)).toBe(1);
  });

  it('closes a row a little too wide only as much as makes every chip fit', () => {
    expect(drawn(PORTUGUESE, 1)).toBeGreaterThan(430);
    const scale = chipScale(430, PORTUGUESE);
    expect(drawn(PORTUGUESE, scale)).toBeLessThanOrEqual(430);
    expect(drawn(PORTUGUESE, scale)).toBeGreaterThan(425);
  });

  it('fits English on a small phone too', () => {
    expect(drawn(ENGLISH, 1)).toBeGreaterThan(360);
    expect(drawn(ENGLISH, chipScale(360, ENGLISH))).toBeLessThanOrEqual(360);
  });

  it('never goes under the closest spacing: a longer row scrolls, as one not measured yet does', () => {
    for (let row = 250; row <= 500; row++) {
      const scale = chipScale(row, PORTUGUESE);
      expect(scale === 0 || (scale >= CLOSEST && scale <= 1)).toBe(true);
    }
    expect(chipScale(430, TOO_LONG)).toBe(0);
    expect(chipScale(0, ENGLISH)).toBe(0);
    expect(chipScale(430, [42, undefined, 47])).toBe(0);
  });
});
