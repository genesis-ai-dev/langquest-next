// Where a scrolling pane goes so that what a tap just opened inside it shows
// whole (LAN-646). RevealScroll.tsx measures; this is its rule.

/** A view's top and bottom on the screen. */
export interface Span { top: number; bottom: number }

/** How far down the pane scrolls to show all of what opened: no more than it must, and none when it shows. Its end wins when it is taller than the pane. */
export function revealBy(opened: Span, pane: Span): number {
  if (pane.bottom <= pane.top) return 0;
  if (opened.bottom > pane.bottom) return opened.bottom - pane.bottom;
  if (opened.top < pane.top) return Math.max(opened.top - pane.top, opened.bottom - pane.bottom);
  return 0;
}
