import { describe, expect, it } from 'vitest';
import { arrowShift, MORE_BELOW, moreBelow, nextStop } from '../src/ui/moreBelowModel';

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

describe('arrowShift: the down arrow keeps off the choices on the page (LAN-479)', () => {
  const line = { x: 0, y: 800, width: 400, height: 48 };
  const choice = (x: number, width: number, y = 790) => ({ x, y, width, height: 48 });

  it('stays in the middle when no choice is there', () => {
    expect(arrowShift(line, 48, [])).toBe(0);
    expect(arrowShift(line, 48, [choice(16, 100), choice(300, 90)])).toBe(0);
  });

  it('stays in the middle when the choices are above or below it', () => {
    expect(arrowShift(line, 48, [choice(100, 200, 752), choice(100, 200, 848)])).toBe(0);
  });

  it('goes to the right side, then to the left, off a choice in the middle', () => {
    expect(arrowShift(line, 48, [choice(100, 200)])).toBe(168);
    expect(arrowShift(line, 48, [choice(100, 290)])).toBe(-168);
  });

  it('keeps to its own pane on a wide window', () => {
    expect(arrowShift({ ...line, x: 600 }, 48, [choice(700, 200)])).toBe(168);
  });

  it('has no place when choices fill the row', () => {
    expect(arrowShift(line, 48, [choice(16, 180), choice(204, 180)])).toBeNull();
  });
});
