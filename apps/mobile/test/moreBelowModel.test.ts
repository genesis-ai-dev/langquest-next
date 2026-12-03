import { describe, expect, it } from 'vitest';
import { MORE_BELOW, moreBelow, nextStop } from '../src/ui/moreBelowModel';

describe('moreBelow: the down arrow at the foot of a long page', () => {
  it('shows on a page longer than the screen, before the person scrolls', () => {
    expect(moreBelow({ view: 700, content: 1600, y: 0 })).toBe(true);
  });

  it('hides once the person scrolls down, and shows again back at the top', () => {
    expect(moreBelow({ view: 700, content: 1600, y: MORE_BELOW.topSlack + 1 })).toBe(false);
    expect(moreBelow({ view: 700, content: 1600, y: 400 })).toBe(false);
    expect(moreBelow({ view: 700, content: 1600, y: 0 })).toBe(true);
  });

  it('hides on a page that fits, or where only the bottom padding is below', () => {
    expect(moreBelow({ view: 700, content: 500, y: 0 })).toBe(false);
    expect(moreBelow({ view: 700, content: 700 + MORE_BELOW.minHidden, y: 0 })).toBe(false);
  });

  it('hides before the page is measured', () => {
    expect(moreBelow({ view: 0, content: 1600, y: 0 })).toBe(false);
    expect(moreBelow({ view: 700, content: 0, y: 0 })).toBe(false);
  });
});

describe('nextStop: where a tap on the down arrow scrolls the page', () => {
  it('scrolls most of a window down, so the last lines stay in sight', () => {
    expect(nextStop({ view: 700, content: 3000, y: 0 })).toBe(560);
  });

  it('never scrolls past the end of the page', () => {
    expect(nextStop({ view: 700, content: 1000, y: 0 })).toBe(300);
    expect(nextStop({ view: 700, content: 1000, y: 300 })).toBe(300);
  });

  it('never scrolls up, even on a page that fits', () => {
    expect(nextStop({ view: 700, content: 500, y: 0 })).toBe(0);
  });
});
