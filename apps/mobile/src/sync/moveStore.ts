/** A value a move can change in the turn the move starts, which React reads in step with the navigator's own state (useJustEmptied.ts, useHeldHeight.ts). */
export function moveStore<T>(initial: T) {
  let mark = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => mark,
    set(next: T) {
      if (next === mark) return;
      mark = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    }
  };
}
