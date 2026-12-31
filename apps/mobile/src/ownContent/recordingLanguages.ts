// The languages a team's recordings can go to, and their passages
// (docs/own-content.md, Recordings): each language is a stream of its own, so
// the ones the files name are read here without being opened in the app.
import { bookNameOf, languageName, orgLanguages, privilegesFor, unitTitle, USFM_BOOKS, usfmOf, type LanguageState, type OrgState, type VerseRange } from '@langquest-next/core';
import { ensureDeviceId, SyncClient } from '@langquest-next/sync';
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

export async function clientFor(orgId: string, languageId: string, actorId: string): Promise<SyncClient<LanguageState>> {
  const store = await getStore();
  const client = new SyncClient<LanguageState>({
    orgId, streamId: languageId, actorId, store, deviceId: await ensureDeviceId(store, () => Crypto.randomUUID()), transport: serverTransport(), newId: () => Crypto.randomUUID()
  });
  await client.load();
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

/** A language's passages, which have a published recording, and its own names of the books. Fails when the server is not reached. */
export async function readPassages(client: SyncClient<LanguageState>): Promise<LanguagePassages> {
  for (let more = true; more;) {
    const r = await client.sync();
    if (r.offline || r.refused !== null || r.tooOld) throw new Error('offline'); // i18n-ignore: for diagnostics
    more = r.more;
  }
  const state = await client.load(), lines = client.passageLines();
  return {
    units: indexesFor(state).passages.map((unitId) => ({ unitId, title: unitTitle(state, unitId), range: rangeOf(state, unitId), recorded: lines.get(unitId).recorded })),
    books: USFM_BOOKS.flatMap((book) => { const name = bookNameOf(state, book); return name ? [{ book, name }] : []; })
  };
}
