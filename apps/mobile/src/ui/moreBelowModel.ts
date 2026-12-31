/**
 * Whether a scrolling page shows the down arrow at its foot (Caleb,
 * 2026-12-02): the page is longer than the window onto it, and the person
 * has not scrolled down yet. Scrolled back to the top, the arrow shows again.
 */
export const MORE_BELOW = {
  /** Less than this hidden below is only the page's bottom padding, not more to read. */
  minHidden: 48,
  /** Scrolled more than this, the person has found that the page scrolls. */
  topSlack: 24
} as const;

export type ScrollMeasure = {
  /** Height of the window onto the page. */
  view: number;
  /** Height of the whole page. */
  content: number;
  /** How far down the page is scrolled. */
  y: number;
};

export function moreBelow(m: ScrollMeasure): boolean {
  if (m.view <= 0 || m.content <= 0) return false;
  return m.content - m.view > MORE_BELOW.minHidden && m.y < MORE_BELOW.topSlack;
}

/** How much of the window a tap on the arrow scrolls: the last lines stay in sight, so the person keeps their place. */
const SCROLL_STEP = 0.8;

/** Where a tap on the arrow scrolls the page to: most of a window down, never past the end. */
export function nextStop(m: ScrollMeasure): number {
  return Math.max(0, Math.min(m.y + Math.round(m.view * SCROLL_STEP), m.content - m.view));
}

/** A part of the window, in points. */
export type Box = { x: number; y: number; width: number; height: number };

/** How far from the page's side the arrow's touch square stays when it is not in the middle. */
const SIDE = 8;

/**
 * How far sideways from the middle the arrow goes so that it covers no choice
 * (LAN-479): 0 where the middle is free, else to the right side, else to the
 * left. Null when a choice is at each of them: no arrow then. `line` is the
 * part of the page's foot the arrow can be in, as wide as the page, and
 * `size` the width of its touch square.
 */
export function arrowShift(line: Box, size: number, choices: readonly Box[]): number | null {
  const beside = choices.filter((c) => c.y < line.y + line.height && line.y < c.y + c.height);
  const middle = line.x + (line.width - size) / 2;
  const left = [middle, line.x + line.width - size - SIDE, line.x + SIDE]
    .find((x) => !beside.some((c) => c.x < x + size && x < c.x + c.width));
  return left === undefined ? null : left - middle;
}
