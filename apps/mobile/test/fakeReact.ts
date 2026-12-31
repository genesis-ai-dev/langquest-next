/**
 * A small stand-in for React, for a hook or one component drawn in a test:
 * the app's own tests render no components (docs/testing.md). It keeps state,
 * refs and memos by their order, draws again on a state change (also one made
 * while drawing), and runs effects after the draw. Use it as
 * `vi.mock('react', async () => (await import('./fakeReact')).fakeReact)`.
 */
interface Effect { deps: readonly unknown[] | undefined; cleanup: unknown }

let current: Drawing | null = null;

class Drawing {
  slots: unknown[] = [];
  at = 0;
  pending: (() => void)[] = [];
  busy = false;
  again = false;
  gone = false;
  constructor(readonly render: () => void) {}
  draw(): void {
    if (this.gone) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      do {
        this.again = false;
        const outer = current;
        current = this;
        this.at = 0;
        this.pending = [];
        try { this.render(); } finally { current = outer; }
        // State set while drawing draws again before any effect, as React does.
        if (this.again) continue;
        for (const effect of this.pending.splice(0)) effect();
      } while (this.again);
    } finally {
      this.busy = false;
    }
  }
}

const slot = (): [Drawing, number] => {
  if (!current) throw new Error('a hook was called outside a draw');
  return [current, current.at++];
};
const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
  !!a && !!b && a.length === b.length && a.every((d, i) => Object.is(d, b[i]));

function useState<T>(init: T | (() => T)): [T, (v: T | ((before: T) => T)) => void] {
  const [r, k] = slot();
  if (!(k in r.slots)) {
    const cell = { value: typeof init === 'function' ? (init as () => T)() : init, set: (v: T | ((before: T) => T)) => {
      const next = typeof v === 'function' ? (v as (before: T) => T)(cell.value) : v;
      if (Object.is(next, cell.value)) return;
      cell.value = next;
      r.draw();
    } };
    r.slots[k] = cell;
  }
  const cell = r.slots[k] as { value: T; set: (v: T | ((before: T) => T)) => void };
  return [cell.value, cell.set];
}

function useRef<T>(value: T): { current: T } {
  const [r, k] = slot();
  if (!(k in r.slots)) r.slots[k] = { current: value };
  return r.slots[k] as { current: T };
}

function useEffect(fn: () => unknown, deps?: readonly unknown[]): void {
  const [r, k] = slot();
  const before = r.slots[k] as Effect | undefined;
  if (before && same(before.deps, deps)) return;
  r.pending.push(() => {
    if (typeof before?.cleanup === 'function') (before.cleanup as () => void)();
    r.slots[k] = { deps, cleanup: fn() } satisfies Effect;
  });
}

function useMemo<T>(make: () => T, deps: readonly unknown[]): T {
  const [r, k] = slot();
  const before = r.slots[k] as { deps: readonly unknown[]; value: T } | undefined;
  if (before && same(before.deps, deps)) return before.value;
  const value = make();
  r.slots[k] = { deps, value };
  return value;
}

function useSyncExternalStore<T>(subscribe: (listener: () => void) => () => void, get: () => T): T {
  const [, setTick] = useState(0);
  const value = get();
  const shown = useRef(value);
  useEffect(() => { shown.current = value; });
  useEffect(() => {
    const look = () => { if (!Object.is(shown.current, get())) setTick((n) => n + 1); };
    look();
    return subscribe(look);
  }, [subscribe]);
  return value;
}

export const fakeReact = {
  useState, useRef, useEffect, useMemo, useSyncExternalStore,
  useLayoutEffect: useEffect, useInsertionEffect: useEffect,
  useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps)
};

/** Draw `render` now and whenever its state changes; `result` is what the last draw gave. */
export function drawn<P, R>(render: (props: P) => R, props: P): { result: () => R; props: (next: P) => void; close: () => void } {
  let given = props;
  let result: R;
  const drawing = new Drawing(() => { result = render(given); });
  drawing.draw();
  return {
    result: () => result,
    props: (next) => { given = next; drawing.draw(); },
    close: () => {
      drawing.gone = true;
      for (const s of drawing.slots) {
        const cleanup = (s as Partial<Effect> | null | undefined)?.cleanup;
        if (typeof cleanup === 'function') (cleanup as () => void)();
      }
    }
  };
}

/** The first element of `type` in a drawn tree, with its props. */
export function findElement(tree: unknown, type: unknown): { props: Record<string, unknown> } | null {
  if (Array.isArray(tree)) {
    for (const x of tree) { const found = findElement(x, type); if (found) return found; }
    return null;
  }
  if (typeof tree !== 'object' || tree === null) return null;
  const el = tree as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === type && el.props) return el as { props: Record<string, unknown> };
  return el.props ? Object.values(el.props).reduce<ReturnType<typeof findElement>>((found, v) => found ?? findElement(v, type), null) : null;
}
