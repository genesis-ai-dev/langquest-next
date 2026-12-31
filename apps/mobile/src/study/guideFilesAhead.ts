// The web keeps no study files (`STUDY_FILES_OFFLINE`): a team's guide files are fetched when a
// screen shows them, and nothing is taken along ahead. The phones' download ahead is
// guideFilesAhead.native.ts (2026-11-24 review, item 20).
import type { StoredFile } from '../storage/storedFile';
import type { StudyGuide } from './guides';
import type { StudyType } from './studyFiles';

/** A guide file as the blob store names it, and the address the guide gives beside it, if any. */
export type GuideFile = StoredFile & { url?: string; type?: StudyType };

/** Where the phones keep each language's list of these files (guideFilesAhead.native.ts). */
export const GUIDE_WANTS = 'guide-files:wants:';

export function forgetGuideFiles(_units: ReadonlySet<string>): void {}

export function guideStoredFiles(_guide: StudyGuide): GuideFile[] {
  return [];
}

export function setGuideFilesWanted(_next: Map<string, GuideFile[]>, _isOnline: boolean, _org: string | null, _language?: { orgId: string; languageId: string } | null, _complete = false): void {}

export function guideFilesOfUnit(_unitId: string): string[] {
  return [];
}

export function guideFilesWanted(): ReadonlySet<string> {
  return new Set();
}

export function guideFilesKeptAnywhere(): ReadonlySet<string> | null {
  return null;
}
