// What a kept page is, and how one is written (reopen.ts). Apart from
// reopenModel.ts, which reads one back when the app starts, so a browser's
// first visit carries only this.

/** What `keepOpenPage` (reopen.ts) writes. */
export interface Kept {
  v: 1;
  savedAt: number;
  routes: { screen: string; params?: Record<string, string> }[];
  /** Who had the page open (phones). A page kept for another person is never reopened. */
  actor?: string;
  /** The store build that kept it (phones): another build here means a store update came between. */
  build?: string;
}

/**
 * Params that open something once, as a page is arrived at: Done's "Ask
 * someone" and "Do the check", a report's Open, Publish from the Versions
 * page. A page kept with one opened it again after a restart, though the
 * person had long finished with it, so a kept page leaves them out.
 */
const ONCE: readonly string[] = ['askSomeone', 'checkNow', 'reported', 'publish'];

export function stringParams(p: object): Record<string, string> {
  return Object.fromEntries(Object.entries(p).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/** The value to keep for these screens, oldest first; null when there is nothing to keep. Params that are not text are left out. */
export function keptValue(
  routes: readonly { name: string; params?: object }[],
  savedAt: number,
  owner: { actor?: string; build?: string | null }
): string | null {
  if (routes.length === 0) return null;
  const kept: Kept = {
    v: 1,
    savedAt,
    routes: routes.map((r) => {
      const params = r.params ? stringParams(r.params) : {};
      for (const once of ONCE) delete params[once];
      return Object.keys(params).length ? { screen: r.name, params } : { screen: r.name };
    })
  };
  if (owner.actor) kept.actor = owner.actor;
  if (owner.build) kept.build = owner.build;
  return JSON.stringify(kept);
}

