import { docsLackingOf, docsLackingSince, type ContentIncludes, type NearbyLibrary } from '@langquest-next/sync/nearby';
import { docHere, docsTold, onDocs } from '../library/docStore';
import { contentChoices } from '../sync/contentChoice';
import { unitsWantedOf } from './nearbyRunModel';
import { nearbySaveState, nearbySaveTextAre, nearbyTextFromAre } from './nearbySave.native';
import { saveAsks, saveTextFrom } from './nearbySaveModel';
import { offersByTeammate, sizesNoted, teammateOffers } from './nearbySizes.native';

/**
 * The text this phone lacks and a teammate's holds (Carl, 2026-12-22): the library documents its person's choice includes.
 * A type switched on in a kept book's "What it includes" while offline needs them first, since they name its files, and
 * two phones that were up to date had no reason to meet for them. Two uses: the room's `docsWanted`, which makes the
 * teammate worth a session; and a save's own text, which it waits for before it asks for the files. Phones only.
 */

/** How long what this phone lacks stands with nothing said to have changed: the language's own record may name more. */
const LACKING_FRESH_MS = 30_000;
/** A session keeps documents many a second: a save's are looked for this long after the first. */
const LOOK_AFTER_MS = 1_000;
const NOTHING: readonly string[] = [];

/** The text the save under way asks this teammate's phone for. */
function saveWants(orgId: string, languageId: string, key: string): readonly string[] {
  const { save } = nearbySaveState();
  if (!save || !saveAsks(save) || save.key !== key || save.orgId !== orgId || save.languageId !== languageId) return NOTHING;
  return save.text && save.text !== 'working' ? save.text.left : NOTHING;
}

/**
 * The room's `docsWanted`, read at every turn: what each teammate said it holds is read again once one answers, and what
 * is lacking worked out again as documents arrive, the choice or the organization changes, or `LACKING_FRESH_MS` on.
 * Nothing is worked out where no teammate described a document. With it, what the save under way asks a teammate for,
 * which may be more than that teammate described.
 */
export function docsWantedBy(library: NearbyLibrary, orgId: string, languageId: string): () => Promise<(key: string) => readonly string[]> {
  let offers: { noted: number; by: { key: string; units: readonly string[] }[] } | null = null;
  let known: { at: number; stamp: readonly unknown[]; lacking: readonly string[] } | null = null;
  return async () => {
    const noted = sizesNoted();
    if (offers?.noted !== noted) offers = { noted, by: (await offersByTeammate(orgId, languageId)).filter((o) => o.units.length > 0) };
    const { by } = offers;
    if (by.length === 0) return (key) => saveWants(orgId, languageId, key);
    const now = Date.now();
    const stamp = [docsTold(), contentChoices(orgId, languageId), library.org()];
    if (!known || now - known.at >= LACKING_FRESH_MS || stamp.some((s, i) => s !== known!.stamp[i])) known = { at: now, stamp, lacking: await docsLackingOf(library) };
    const wanted = unitsWantedOf(by, known.lacking);
    nearbyTextFromAre(`${orgId}/${languageId}`, by.filter((o) => wanted(o.key).length > 0).map((o) => o.key));
    return (key) => {
      const saving = saveWants(orgId, languageId, key);
      return saving.length === 0 ? wanted(key) : [...new Set([...wanted(key), ...saving])];
    };
  };
}

/**
 * The text a save from this teammate's phone waits for (`saveTextFrom`), worked out once the save's choice is kept. `was`:
 * what the choice before it included. `still`: what the save it goes on from was waiting for.
 */
export async function saveTextOf(o: {
  library: NearbyLibrary; orgId: string; languageId: string; key: string; was: ContentIncludes | null; still: readonly string[];
}): Promise<string[]> {
  const [{ lacking, added }, offers] = await Promise.all([docsLackingSince(o.library, o.was), teammateOffers(o.orgId, o.languageId, o.key)]);
  return saveTextFrom({ lacking, added, offered: offers, still: o.still });
}

/** Follows the text of the save under way as it comes, from its teammate or any other way. Mounted once, with sharing nearby. */
export function followSaveText(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = onDocs(() => {
    timer ??= setTimeout(() => {
      timer = null;
      const text = nearbySaveState().save?.text;
      if (text && text !== 'working' && text.left.length > 0) nearbySaveTextAre(text.left.filter((h) => !docHere(h)));
    }, LOOK_AFTER_MS);
  });
  return () => {
    stop();
    if (timer) clearTimeout(timer);
  };
}
