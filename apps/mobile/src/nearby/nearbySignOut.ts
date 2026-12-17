import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { noteExpected } from '../diagnostics/report';
import { keepFindKeys } from '../server/lock';
import { getStore } from '../storage/store';

/**
 * What nearby sync leaves behind at any sign-out (docs/nearby-sync-plan.md 5.12 "The store",
 * decisions.md 168 as amended). App calls this from supabase-js's listener with whoever was
 * signed in before.
 *
 * - Their discovery keys never stay in the clear. A sign-out they chose sealed them already
 *   (lock.ts), so this finds nothing; one the server forced sealed nothing, and sealing now
 *   would be pointless, since their lock key is still in the clear on that path, so the keys
 *   go and their next certificate answer brings them back.
 * - `nearbyPeers` goes, phone-wide: it says who is on the team, and a taken phone gives it up.
 *   `nearbyToday` joins it here once something writes it.
 * - `nearbyMet` goes too, phone-wide: the day this phone last met each teammate on Share nearby
 *   (decision 230 as amended), which says who was together and when.
 * - `nearbyLetIn` goes too, phone-wide: whom this phone let in under each of its passes
 *   (2026-11-24, review item 7), which says who joined the team through it. Its count of a pass
 *   starts again only if the same person signs in again while that pass still holds, and the
 *   server still refuses past the count at first contact (decision 240 as amended).
 * - `nearbyUnits` goes too, phone-wide: the passages each teammate's phone held whole, as it last
 *   said them (2026-11-30), which says who was met and what their phones hold.
 * - `nearbyLibHeld` goes too, phone-wide: the library files each teammate's phone held, as it
 *   last said them (2026-12-01), which says who was met and what their phones hold.
 * - `nearbySizes` goes too, phone-wide: what each teammate's phone said of the documents this phone
 *   lacked (2026-12-11), which says who was met and what their phones hold.
 * - `nearbyLast` goes too, phone-wide: when this phone last finished a session with each teammate,
 *   and a later try that did not (2026-11-30), which says who was together and when.
 *
 * Plain on every build: no nearby entry is imported, and on the web there is
 * nothing to find. It never throws and never holds up the sign-out.
 */
export async function nearbyAfterAuthEvent(event: AuthChangeEvent, before: Pick<Session, 'user'> | null | undefined): Promise<void> {
  if (event !== 'SIGNED_OUT' || !before) return;
  // Each goes on its own, so one that fails is noted and the rest still go. `what` names it in the diagnostics label only.
  const clear = (prefix: string, what: string) =>
    (async () => { await (await getStore()).clearMeta(prefix); })().catch((e: unknown) => noteExpected(`nearby sign-out: ${what}`, e));
  await Promise.all([
    keepFindKeys(before.user.id, null).catch((e: unknown) => noteExpected('nearby sign-out: keys', e)),
    clear('nearbyPeers:', 'peers'), // i18n-ignore: a diagnostics label
    clear('nearbyMet:', 'met'), // i18n-ignore: a diagnostics label
    clear('nearbyLetIn:', 'let in'), // i18n-ignore: a diagnostics label
    clear('nearbyUnits:', 'units held'), // i18n-ignore: a diagnostics label
    clear('nearbyLibHeld:', 'library held'), // i18n-ignore: a diagnostics label
    clear('nearbySizes:', 'sizes'), // i18n-ignore: a diagnostics label
    clear('nearbyLast:', 'last sessions') // i18n-ignore: a diagnostics label
  ]);
}
