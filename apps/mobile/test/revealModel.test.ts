import { describe, expect, it } from 'vitest';
import { revealBy } from '../src/ui/revealModel';

// What a tap opens in a scrolling pane shows whole (LAN-646).
describe('A pane shows whole what a tap opens in it', () => {
  const pane = { top: 270, bottom: 450 };
  it('stays where it is when the button shows', () => {
    expect(revealBy({ top: 300, bottom: 348 }, pane)).toBe(0);
    expect(revealBy({ top: 402, bottom: 450 }, pane)).toBe(0);
  });
  it('scrolls down no more than it must when the foot cuts the button off, or hides it', () => {
    expect(revealBy({ top: 440, bottom: 488 }, pane)).toBe(38);
    expect(revealBy({ top: 500, bottom: 548 }, pane)).toBe(98);
  });
  it('scrolls back up to a button above what shows', () => {
    expect(revealBy({ top: 250, bottom: 298 }, pane)).toBe(-20);
  });
  it('waits until the pane is laid out', () => {
    expect(revealBy({ top: 440, bottom: 488 }, { top: 0, bottom: 0 })).toBe(0);
  });
});
