import { ORG_STREAM, setLanguageCountry, setLanguageTarget, type LanguageTarget } from '@langquest-next/core';
import { appendConfirmed, ensureDeviceId } from '@langquest-next/sync';
import * as Crypto from 'expo-crypto';
import { serverTransport } from '../sync/serverTransport';
import { getStore } from '../storage/store';

/** A language's country, or what it aims to record and by when, as Reports' settings set them (decision 41). */
export type LanguageSetting = { country: string } | { target: LanguageTarget };

/**
 * Write one to the organization's stream and wait for the server to take it
 * (`appendConfirmed`): Reports reads it back from the server, so a change it
 * has not taken is said as not saved (`NotSavedError`).
 */
export async function saveLanguageSetting(orgId: string, actorId: string, languageId: string, setting: LanguageSetting): Promise<void> {
  const deviceId = await ensureDeviceId(await getStore(), () => Crypto.randomUUID());
  const who = { orgId, streamId: ORG_STREAM, actorId, deviceId, transport: serverTransport() };
  // Reports may show another organization's language, whose fold this phone has not got: core builds the
  // event from nothing (null), so it is always written, as Save asked.
  if ('country' in setting) {
    for (const s of setLanguageCountry(null, languageId, setting.country)) await appendConfirmed(who, s.type, s.payload);
  } else {
    for (const s of setLanguageTarget(null, languageId, setting.target)) await appendConfirmed(who, s.type, s.payload);
  }
}
