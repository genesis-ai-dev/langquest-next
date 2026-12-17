// The page the app opens again after a restart
// (docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md,
// amended 2026-12-09): the screens that were open, kept on each move and when
// the app leaves the screen, and opened again once the app is back. A store
// update, an app update, a crash or the phone turned off all reopen it. Pure,
// so it is tested without a phone (test/reopenModel.test.ts).
import type { ScreenId } from './flow';
import type { Route } from './nav';
import { stringParams, type Kept } from './reopenKept';

/** A kept page older than this is from another time, not this restart: the app opens on its home. */
export const REOPEN_WITHIN_MS = 60 * 60 * 1000;
/**
 * After a store update the kept page waits longer: the store can put a new
 * build on the phone hours after the person last used the app (at night, on
 * Wi-Fi and charging), and they still were part way through.
 */
export const REOPEN_AFTER_STORE_UPDATE_MS = 24 * 60 * 60 * 1000;

/** Who opens the app now, and which store build it is (null in a browser). */
export interface Here {
  actor: string;
  build: string | null;
}

/**
 * The stack to reopen, or null: nothing kept, a kept page too old, one this
 * version cannot read, another person's, or a screen it does not know.
 * `known` is every screen this version has; `never` the screens a restart
 * must not reopen (those a signed-out person sees, and those that confirm or
 * start something).
 */
export function pageToReopen(raw: string | null, nowMs: number, known: ReadonlySet<string>, never: readonly ScreenId[], here?: Here): Route[] | null {
  if (!raw) return null;
  let kept: Partial<Kept>;
  try { kept = JSON.parse(raw) as Partial<Kept>; } catch { return null; }
  if (kept.v !== 1 || typeof kept.savedAt !== 'number' || !Array.isArray(kept.routes) || kept.routes.length === 0) return null;
  if (here && typeof kept.actor === 'string' && kept.actor !== here.actor) return null;
  const storeUpdate = !!here?.build && typeof kept.build === 'string' && kept.build !== here.build;
  if (nowMs - kept.savedAt > (storeUpdate ? REOPEN_AFTER_STORE_UPDATE_MS : REOPEN_WITHIN_MS) || nowMs < kept.savedAt) return null;
  const routes: Route[] = [];
  for (const r of kept.routes) {
    if (!r || typeof r.screen !== 'string' || !known.has(r.screen) || (never as readonly string[]).includes(r.screen)) return null;
    const params = r.params && typeof r.params === 'object' ? stringParams(r.params) : undefined;
    routes.push(params && Object.keys(params).length ? { screen: r.screen as ScreenId, params } : { screen: r.screen as ScreenId });
  }
  return routes;
}
