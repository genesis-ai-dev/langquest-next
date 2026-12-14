// Reordering a list by dragging its cards: where a dragged card lands, and
// the list after the move. Pure, so it is tested (test/adminModel.test.ts).

/** Where a dragged card lands: its place moved by how many cards it crossed. */
export function dropIndex(from: number, dy: number, cardHeight: number, count: number): number {
  if (cardHeight <= 0) return from;
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / cardHeight)));
}

/** A list with one item moved from one place to another. */
export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it!);
  return next;
}
