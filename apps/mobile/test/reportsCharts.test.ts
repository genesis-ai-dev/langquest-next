// Where the words of the report charts go (src/reports/chartsModel.ts): whole, and never on each other.
import { describe, expect, it } from 'vitest';
import { dateStep, nameLines } from '../src/reports/chartsModel';

describe('the dates under a bar chart', () => {
  it('stand about 64pt apart when they are short', () => {
    expect(dateStep(16, 30)).toBe(4);
    expect(dateStep(80, 30)).toBe(1);
  });

  it('never touch, the newest one at the edge included, however wide they are', () => {
    for (const group of [4, 6.5, 11, 23, 40, 90]) for (const widest of [20, 42, 61, 75, 110]) {
      const step = dateStep(group, widest);
      // Two in the middle of their bars, then the newest, which ends 2pt before the edge.
      expect(step * group - widest).toBeGreaterThanOrEqual(4);
      const newestLeft = -2 - widest, beforeRight = -(step + 0.5) * group + widest / 2;
      expect(newestLeft - beforeRight, `${group}, ${widest}`).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('the names under the recency strip', () => {
  const W = 700;
  it('take three lines in turn when nothing touches', () => {
    expect(nameLines([{ x: 100, width: 80 }, { x: 220, width: 80 }, { x: 340, width: 80 }, { x: 460, width: 80 }], W))
      .toEqual([{ left: 100, line: 0 }, { left: 220, line: 1 }, { left: 340, line: 2 }, { left: 460, line: 0 }]);
  });

  it('stay inside the strip and off each other when many fall on the same day', () => {
    const names = Array.from({ length: 12 }, (_, i) => ({ x: [160, 170, 260, 500, 690][i % 5]!, width: 90 + ((i * 37) % 160) }));
    const placed = nameLines(names, W).map((p, i) => ({ ...p, right: p.left + names[i]!.width }));
    for (const [i, a] of placed.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(W);
      for (const b of placed.slice(i + 1)) if (a.line === b.line) expect(a.left > b.right || b.left > a.right, JSON.stringify([a, b])).toBe(true);
    }
  });
});
