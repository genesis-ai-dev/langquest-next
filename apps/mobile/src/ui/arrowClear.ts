import { createContext, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';

/**
 * The choices (a `Chip`) and the players' play buttons (LAN-730) on a page
 * that its down arrow keeps clear of (`MoreBelow`, LAN-479): each one on the page is in `views`, and `moved`
 * says that one came, went or changed its place, so the arrow looks again.
 */
export type ArrowClear = {
  views: Set<RefObject<ViewInstance | null>>;
  moved: () => void;
  /** Called on each move; returns what stops it. */
  watch: (look: () => void) => () => void;
};

export function arrowClear(): ArrowClear {
  const looks = new Set<() => void>();
  return {
    views: new Set(),
    moved: () => looks.forEach((look) => look()),
    watch: (look) => { looks.add(look); return () => { looks.delete(look); }; }
  };
}

/** Screen gives its page's; null outside one, where no arrow looks. */
export const ArrowClearContext = createContext<ArrowClear | null>(null);
