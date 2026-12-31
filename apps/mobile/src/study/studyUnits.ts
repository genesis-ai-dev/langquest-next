// Which study files each kept passage of a language uses, saved beside the language's flat lists (studyFiles.ts,
// guideFilesAhead.native.ts) so that Sync and offline can say what each passage of a language that is not open takes
// (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md). Only a whole list is saved, as with those.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import type { GuideFile } from './guideFilesAhead';
import { studyFolder } from './studyFiles';

export const STUDY_UNITS = 'study-units:';
/** A study file kept by its address, apart from the hashes the other files go by. */
export const BY_ADDRESS = 'study:';

const saved = new Map<string, string>();

export function saveStudyUnits(orgId: string, languageId: string, byAddress: ReadonlyMap<string, readonly string[]>, byHash: ReadonlyMap<string, readonly GuideFile[]>): void {
  const units = new Map<string, string[]>();
  const add = (unitId: string, names: string[]) => { if (names.length) units.set(unitId, [...(units.get(unitId) ?? []), ...names]); };
  for (const [unitId, urls] of byAddress) add(unitId, urls.map((url) => BY_ADDRESS + studyFolder.nameOf(url)));
  for (const [unitId, files] of byHash) add(unitId, files.map((f) => f.hash));
  const key = `${STUDY_UNITS}${orgId}/${languageId}`;
  const text = JSON.stringify([...units]);
  if (saved.get(key) === text) return;
  saved.set(key, text);
  void AsyncStorage.setItem(key, text).catch((e: unknown) => { saved.delete(key); noteExpected('study files: passages', e); });
}

export function readStudyUnits(raw: string | null): Map<string, string[]> {
  try { return new Map(JSON.parse(raw ?? '[]') as [string, string[]][]); } catch { return new Map(); }
}

/** The saved text without these passages, whose offline content a person removed; null when it says nothing of them. */
export function studyUnitsWithout(raw: string | null, gone: (unitId: string) => boolean): string | null {
  const units = readStudyUnits(raw);
  const left = [...units].filter(([unitId]) => !gone(unitId));
  // What was removed may be wanted again: the prefetcher's next list is written, the same as before or not.
  saved.clear();
  return left.length === units.size ? null : JSON.stringify(left);
}
