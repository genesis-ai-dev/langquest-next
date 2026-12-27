import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import type { ViewInstance } from 'react-native';
import type { ArrowClear } from './arrowClear';
import { arrowShift, type Box } from './moreBelowModel';
import { target } from './theme';

/** Where a view is in the window; null when it is not drawn. */
function boxOf(view: ViewInstance | null): Promise<Box | null> {
  return new Promise((done) => {
    if (!view) { done(null); return; }
    view.measureInWindow((x, y, width, height) => done(width > 0 && height > 0 ? { x, y, width, height } : null));
  });
}

/**
 * How far from the middle of `line` the page's down arrow sits, to keep off
 * the choices on the page (`arrowShift`); null until it is known, and while
 * no place is free. It looks only while the arrow is `wanted`: then, when a
 * choice or the page's length changes, and when `look` is called.
 */
export function useArrowShift(line: RefObject<ViewInstance | null>, wanted: boolean, clear: ArrowClear | undefined) {
  const [shift, setShift] = useState<number | null>(null);
  // The frame that looks next: one look for all that moves before it, and an answer that comes after a newer look does not count.
  const next = useRef(0);
  const look = useCallback(() => {
    if (!wanted) return;
    cancelAnimationFrame(next.current);
    const mine = requestAnimationFrame(() => {
      const choices = [...(clear?.views ?? [])].map((v) => boxOf(v.current));
      void Promise.all([boxOf(line.current), ...choices]).then(([at, ...boxes]) => {
        if (at && mine === next.current) setShift(arrowShift(at, target.min, boxes.filter((b) => b !== null)));
      });
    });
    next.current = mine;
  }, [line, wanted, clear]);
  useEffect(() => {
    look();
    return clear?.watch(look);
  }, [clear, look]);
  return { shift, look };
}
