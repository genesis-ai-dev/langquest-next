// The page an update's restart reopens
// (docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md):
// the screens open when the person tapped the update line, kept just before
// the restart and opened again once the app is back. Pure, so it is tested
// without a phone (test/reopenModel.test.ts).
import type { ScreenId } from './flow';
import type { Route } from './nav';

/** A kept page older than this is from another time, not this restart: the app opens on its home. */
export const REOPEN_WITHIN_MS = 5 * 60 * 1000;

/** What `keepPageForRestart` (reopen.ts) writes. */
export interface Kept {
  v: 1;
  savedAt: number;
  routes: { screen: string; params?: Record<string, string> }[];
}

function stringParams(p: object): Record<string, string> {
  return Object.fromEntries(Object.entries(p).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/**
 * The stack to reopen, or null: nothing kept, a kept page too old, one this
 * version cannot read, or a screen it does not know. `known` is every
 * screen this version has; `never` the screens a restart must not reopen
 * (those a signed-out person sees).
 */
export function pageToReopen(raw: string | null, nowMs: number, known: ReadonlySet<string>, never: readonly ScreenId[]): Route[] | null {
  if (!raw) return null;
  let kept: Partial<Kept>;
  try { kept = JSON.parse(raw) as Partial<Kept>; } catch { return null; }
  if (kept.v !== 1 || typeof kept.savedAt !== 'number' || !Array.isArray(kept.routes) || kept.routes.length === 0) return null;
  if (nowMs - kept.savedAt > REOPEN_WITHIN_MS || nowMs < kept.savedAt) return null;
  const routes: Route[] = [];
  for (const r of kept.routes) {
    if (!r || typeof r.screen !== 'string' || !known.has(r.screen) || (never as readonly string[]).includes(r.screen)) return null;
    const params = r.params && typeof r.params === 'object' ? stringParams(r.params) : undefined;
    routes.push(params && Object.keys(params).length ? { screen: r.screen as ScreenId, params } : { screen: r.screen as ScreenId });
  }
  return routes;
}
