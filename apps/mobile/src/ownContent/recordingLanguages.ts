// The languages a team's recordings can go to, and their passages
// (docs/own-content.md, Recordings): each language is a stream of its own, so
// the ones the files name are read here without being opened in the app.
// They are read into memory, never into the browser's own store: the app may
// have the same language open there, and its session keeps the place it has
// read up to and its checkpoint there.
import { bookNameOf, languageName, orgLanguages, privilegesFor, unitTitle, USFM_BOOKS, usfmOf, type LanguageState, type OrgState, type VerseRange } from '@langquest-next/core';
import { ensureDeviceId, MemoryStore, SyncClient } from '@langquest-next/sync';
import type { RecordingLanguage } from '@langquest-next/own-content';
import * as Crypto from 'expo-crypto';
import { catalogVerses, unitCoordinates } from '../sources/model';
import { getStore } from '../storage/store';
import { unitRange } from '../study/range';
import { indexesFor } from '../sync/indexes';
import { serverTransport } from '../sync/serverTransport';

/** Every language of the organization, its passages not read yet. */
export const languagesOf = (org: OrgState | null, actorId: string): RecordingLanguage[] => orgLanguages(org).map((l) => ({
  languageId: l.languageId, name: languageName(org, l.languageId), code: l.code, may: !!org && privilegesFor(org, actorId, l.languageId).has('translate'), units: null
}));

/** A language as the server has it now, in memory alone. Fails when the server is not reached. */
export async function clientFor(orgId: string, languageId: string, actorId: string): Promise<SyncClient<LanguageState>> {
  const newId = () => Crypto.randomUUID();
  const client = new SyncClient<LanguageState>({
    orgId, streamId: languageId, actorId, store: new MemoryStore(), deviceId: await ensureDeviceId(await getStore(), newId), transport: serverTransport(), newId,
    // Each passage's line comes first, and its recordings only when asked for (decisions.md 147): the lines are all that is read here.
    keepOnDisk: true
  });
  await client.load();
  for (let more = true; more;) {
    const r = await client.sync();
    if (r.offline || r.refused !== null || r.tooOld) throw new Error('offline'); // i18n-ignore: for diagnostics
    more = r.more;
  }
  return client;
}

export interface LanguagePassages { units: NonNullable<RecordingLanguage['units']>; books: { book: string; name: string }[] }

/** The verses of a passage, by its id, else by its label ("Luke 15:11-32", made by hand); null for one that is no part of the Bible. */
function rangeOf(state: LanguageState, unitId: string): VerseRange | null {
  const byId = unitCoordinates(unitId);
  if (byId) return byId;
  const r = unitRange(state, unitId);
  return r ? { book: usfmOf(r.book), start: r.start, end: { chapter: r.end.chapter, verse: r.end.verse ?? catalogVerses(r.book, r.end.chapter) ?? 999 } } : null;
}

/** A language's passages, which have a published recording, and its own names of the books. */
export function passagesIn(client: SyncClient<LanguageState>): LanguagePassages {
  const state = client.getState(), lines = client.passageLines();
  return {
    units: indexesFor(state).passages.map((unitId) => ({ unitId, title: unitTitle(state, unitId), range: rangeOf(state, unitId), recorded: lines.get(unitId).recorded })),
    books: USFM_BOOKS.flatMap((book) => { const name = bookNameOf(state, book); return name ? [{ book, name }] : []; })
  };
}
