// What the Inbox badge says: how many of the waiting things are new since this
// person last looked at the Inbox (2026-12-03), and whether a count could not load (LAN-221). Pure.

/** Things read from the server for the badge: the ids last loaded, and whether the latest read failed since. */
export interface BadgeCount { ids: readonly string[]; stale: boolean }

/** No ids, nothing failed: a source that is off for this person. */
export const NO_BADGE: BadgeCount = { ids: [], stale: false };

/** What a read of the ids leaves: the same count as before when nothing is new, so a read every minute redraws nothing. */
export function readCount(was: BadgeCount, ids: readonly string[]): BadgeCount {
  const before = new Set(was.ids);
  const same = !was.stale && was.ids.length === ids.length && ids.every((id) => before.has(id));
  return same ? was : { ids, stale: false };
}

/** What a read that failed leaves: the last count, marked stale. */
export function staleCount(was: BadgeCount): BadgeCount {
  return was.stale ? was : { ...was, stale: true };
}

/** How soon a failed count is read again, instead of waiting for the next regular read. */
export const RETRY_MS = 15_000;

/** How many seen ids a device keeps for one account in one organization; the oldest go first. */
export const SEEN_CAP = 2000;

/**
 * The badge from what waits (unread updates on this phone, and what the
 * server lists) and the ids this person has seen in the Inbox. `waiting`
 * counts everything that still wants something, seen or not, so a list can
 * read again when it moves; `total` counts only what is new since the last
 * look, which is what the bell shows. It is stale when any source is.
 */
export function badgeTotal(local: readonly string[], remote: readonly BadgeCount[], seen: ReadonlySet<string>): { ids: string[]; waiting: number; total: number; stale: boolean } {
  const ids = [...local];
  let stale = false;
  for (const r of remote) { ids.push(...r.ids); if (r.stale) stale = true; }
  return { ids, waiting: ids.length, total: ids.filter((id) => !seen.has(id)).length, stale };
}

/** The seen ids once the Inbox showed `ids`: the old ones, then the new ones, at most `SEEN_CAP`. Null when nothing is new. */
export function seeAll(seen: ReadonlySet<string>, ids: readonly string[]): string[] | null {
  const fresh = ids.filter((id) => !seen.has(id));
  if (!fresh.length) return null;
  return [...seen, ...new Set(fresh)].slice(-SEEN_CAP);
}

/**
 * How the badge looks. A count that could not be refreshed keeps its last
 * number but turns grey, so it is never shown as certain; with no number
 * to show, a grey dot says something may be waiting.
 */
export function badgeShape(count: number, stale: boolean): { kind: 'none' } | { kind: 'count'; n: number; grey: boolean } | { kind: 'dot' } {
  if (count > 0) return { kind: 'count', n: count, grey: stale };
  return stale ? { kind: 'dot' } : { kind: 'none' };
}
