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
export const SCROLL_STEP = 0.8;

/** Where a tap on the arrow scrolls the page to: most of a window down, never past the end. */
export function nextStop(m: ScrollMeasure): number {
  return Math.max(0, Math.min(m.y + Math.round(m.view * SCROLL_STEP), m.content - m.view));
}
