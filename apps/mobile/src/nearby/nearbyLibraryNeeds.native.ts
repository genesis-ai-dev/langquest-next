import * as Crypto from 'expo-crypto';
import { referenceState } from '../sync/referenceCounts';
import { guideFilesLacking, guideFilesOfUnit } from '../study/guideFilesAhead.native';
import { studyFolder } from '../study/studyFiles';

/**
 * Each kept passage's library files it needs and lacks (docs/book-download-plan.md, Carl, 2026-12-01), by the key a
 * teammate's `lib-held` names each by: a guide file's or a reference chapter's hash, or the SHA-256 of a study file's
 * address (`libraryLinkKey`). Two uses: a teammate in range whose phone said it holds one of a book's makes the book offer
 * "Download from Sam's phone", where before only recordings did, so a newcomer whose recordings were all here was offered
 * nothing; and a save asks for these first and outside the session's limit, as it does its recordings. Worked out again as
 * the study folder, the guide files or the reference audio change (`useLibraryNeedsWatch`), and kept in the save store. A study file its source
 * refused is not lacking: no teammate holds it. Phones only.
 */

/** Each study address's SHA-256, worked out once a run. */
const linkKeys = new Map<string, string>();
const LINK_KEYS_KEPT = 20_000;

export async function linkKeyOf(url: string): Promise<string> {
  const held = linkKeys.get(url);
  if (held) return held;
  const key = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, url)).toLowerCase();
  if (linkKeys.size >= LINK_KEYS_KEPT) linkKeys.clear();
  linkKeys.set(url, key);
  return key;
}

/**
 * The library keys these kept passages lack, each passage's own; a passage lacking none is left out. The caller hands
 * them to the save store (`nearbyLibraryNeedsAre`), which stays light: the phone's nearby files read it.
 */
export async function libraryNeedsOf(unitIds: Iterable<string>): Promise<Map<string, string[]>> {
  const wantedStudy = studyFolder.wanted();
  const ref = referenceState();
  const next = new Map<string, string[]>();
  for (const unitId of unitIds) {
    const keys: string[] = [];
    for (const url of wantedStudy.get(unitId) ?? []) {
      if (studyFolder.present.has(studyFolder.nameOf(url)) || studyFolder.refused.has(url)) continue;
      keys.push(await linkKeyOf(url));
    }
    keys.push(...guideFilesLacking(unitId));
    // A library source's chapter is wanted by its hash (`lib:<hash>`); Bible Brain's never moves between phones.
    for (const key of ref.wanted.get(unitId) ?? []) if (key.startsWith('lib:') && !ref.here.has(key) && !ref.missing.has(key)) keys.push(key.slice(4));
    if (keys.length > 0) next.set(unitId, [...new Set(keys)]);
  }
  return next;
}

/**
 * Every library key these kept passages of this phone need, here or not, by the key `lib-held` names each by: what Let
 * someone in offers a newcomer given these passages, and no other guide's files (`keptLibrary`, Carl 2026-12-09). Known
 * only for passages this phone keeps: of another, none.
 */
export async function libraryKeysOf(unitIds: Iterable<string>): Promise<Set<string>> {
  const wantedStudy = studyFolder.wanted();
  const ref = referenceState();
  const keys = new Set<string>();
  for (const unitId of unitIds) {
    for (const url of wantedStudy.get(unitId) ?? []) keys.add(await linkKeyOf(url));
    for (const hash of guideFilesOfUnit(unitId)) keys.add(hash);
    for (const key of ref.wanted.get(unitId) ?? []) if (key.startsWith('lib:')) keys.add(key.slice(4));
  }
  return keys;
}
