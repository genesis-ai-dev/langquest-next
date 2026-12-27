import { useContext, useEffect, useRef } from 'react';
import type { ViewInstance } from 'react-native';
import { ArrowClearContext } from './arrowClear';

/** For a choice's own view: spread it there, and the page's down arrow keeps off it. */
export function useClearOfArrow() {
  const clear = useContext(ArrowClearContext);
  const ref = useRef<ViewInstance>(null);
  useEffect(() => {
    if (!clear) return;
    clear.views.add(ref);
    clear.moved();
    return () => { clear.views.delete(ref); clear.moved(); };
  }, [clear]);
  return { ref, onLayout: clear?.moved };
}
