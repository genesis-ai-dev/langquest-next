// What is kept on this phone, and how it is said (sync/offline.tsx).
import type { OfflineSummary, UnitOffline } from '@langquest-next/core';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { noStudyCounts, studyCounts, studyKnown, studyRevision, type StudyTypeCounts } from '../study/studyFiles';
import { bibleTextCounts, bibleTextKnown, bibleTextRevision } from './bibleTextCounts';
import { referenceCounts, referenceKnown, referenceRevision } from './referenceCounts';

/**
 * A passage's audio counts with its reference material folded in: its study
 * guide's files, its key words' recordings, pictures and films (`study`, by
 * type in `studyBy`), its chapters of reference audio (`ref`,
 * referenceCounts.ts) and its Bible text (`text`, bibleTextCounts.ts). Ready
 * means all of it is here. `studyUnknown`, `refUnknown`, `textUnknown`: its
 * guide has not been looked up, or its reference audio or Bible text not
 * worked out, yet, so the device cannot say they are here: not ready, still
 * checking (decisions.md 166).
 */
export type KeptOffline = UnitOffline & {
  studyHere: number; studyTotal: number; studyUnknown: boolean;
  /** `studyHere` and `studyTotal` by the type of the download's list each file comes with. */
  studyBy: StudyTypeCounts;
  refHere: number; refTotal: number; refUnknown: boolean;
  textHere: number; textTotal: number; textUnknown: boolean;
  /** Study files the guide names that their source refused (not there): left out of `studyTotal`, and named instead. */
  studyRefused?: number;
  /** Chapters of reference audio that cannot come, left out of `refTotal` and named instead: no room kept for them, or not downloadable now. */
  refFull?: number;
  refUnavailable?: number;
  /** Bible text that cannot come now (Bible Brain's, offline or refused), left out of `textTotal` and named instead. */
  textUnavailable?: number;
};

/** What a passage kept by nobody counts of its reference material: none of it. */
const NO_MATERIAL = { studyHere: 0, studyTotal: 0, studyUnknown: false, refHere: 0, refTotal: 0, refUnknown: false, textHere: 0, textTotal: 0, textUnknown: false } as const;
export const noMaterial = (): Omit<KeptOffline, keyof UnitOffline> => ({ ...NO_MATERIAL, studyBy: noStudyCounts() });

export const materialUnknown = (u: KeptOffline): boolean => u.studyUnknown || u.refUnknown || u.textUnknown;

/**
 * Every kept passage takes its reference material along: its study guide's files and its reference audio
 * (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended 2026-11-23). A file that cannot come (a
 * study file its source refused, reference audio there is no room for or that cannot be downloaded now) cannot keep
 * the passage from being ready, and is named instead, as a recording nobody has sent yet is (decisions.md 61).
 */
export function withStudy(u: UnitOffline, unitId: string): KeptOffline {
  if (!u.reason) return { ...u, ...noMaterial() };
  const { here, total, refused, by } = studyCounts(unitId);
  const studyUnknown = !studyKnown(unitId);
  const ref = referenceCounts(unitId);
  const refUnknown = !referenceKnown(unitId);
  const text = bibleTextCounts(unitId);
  const textUnknown = !bibleTextKnown(unitId);
  return {
    ...u, studyHere: here, studyTotal: total, studyUnknown, studyBy: by, ...(refused ? { studyRefused: refused } : {}),
    refHere: ref.here, refTotal: ref.total, refUnknown, ...(ref.full ? { refFull: ref.full } : {}), ...(ref.unavailable ? { refUnavailable: ref.unavailable } : {}),
    textHere: text.here, textTotal: text.total, textUnknown, ...(text.unavailable ? { textUnavailable: text.unavailable } : {}),
    // Its Bible text too since 2026-12-16 (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md).
    ready: u.ready && !studyUnknown && here === total && !refUnknown && ref.here === ref.total && !textUnknown && text.here === text.total
  };
}

/**
 * Counts for every kept passage, for marks on long lists. A passage missing
 * from the map is not kept. Shared by every row drawn from the same inputs.
 * Worked out from the language's own counts (useKeptOffline.ts), which come
 * from the phone's table after changes, not on every draw (decisions.md 143).
 */
export function keptOfflineMap(counted: ReadonlyMap<string, UnitOffline> | null): Map<string, KeptOffline> {
  if (!counted) return NOTHING_COUNTED;
  const rev = `${studyRevision()} ${referenceRevision()} ${bibleTextRevision()}`;
  const last = keptCache;
  if (last && last.counted === counted && last.rev === rev) return last.map;
  const map = new Map<string, KeptOffline>();
  for (const [id, u] of counted) map.set(id, withStudy(u, id));
  keptCache = { counted, rev, map };
  return map;
}

const NOTHING_COUNTED = new Map<string, KeptOffline>();
let keptCache: { counted: ReadonlyMap<string, UnitOffline>; rev: string; map: Map<string, KeptOffline> } | null = null;

/**
 * Where one passage's reference material stands, as a value that changes only
 * when it does: its button follows this (`useReferenceOf`), not every file that
 * arrives for any passage.
 */
export function referenceStanding(unitId: string): string {
  const study = studyCounts(unitId);
  const ref = referenceCounts(unitId);
  const text = bibleTextCounts(unitId);
  return [
    study.here, study.total, study.refused, studyKnown(unitId), ref.here, ref.total, ref.full, ref.unavailable, referenceKnown(unitId),
    text.here, text.total, text.unavailable, bibleTextKnown(unitId)
  ].join(' ');
}

/** The whole scope: audio from core, with passages counted ready only once their study files are here too. */
export type OfflineOverview = OfflineSummary & { studyToFetch: number };

/** Words for a Map row's screen reader label. */
export function offlineWords(u: KeptOffline | undefined): string {
  if (!u?.reason) return t('offline.audioNotKept');
  if (u.ready) return t('offline.onDevice');
  // Its recordings are here and its reference material not worked out yet: nothing is coming down, the device is still checking.
  return (u.studyUnknown || u.refUnknown) && u.toFetch === 0 ? t('offline.summary.checking') : t('offline.downloading');
}

/** Settings' one line. */
export function offlineLine(s: OfflineOverview | null): string {
  if (!s) return t('offline.summary.checking');
  if (s.kept === 0) return t('offline.summary.noneKept');
  if (s.ready === s.kept) return t('offline.summary.allReady', { count: s.kept });
  const size = s.bytesToFetch ? formatBytes(s.bytesToFetch) : null;
  const studyFiles = s.studyToFetch ? t('offline.summary.studyFiles', { count: s.studyToFetch }) : null;
  const counts = { ready: s.ready, count: s.kept };
  if (size && studyFiles) return t('offline.summary.someReadyAudioStudy', { ...counts, size, studyFiles });
  if (size) return t('offline.summary.someReadyAudio', { ...counts, size });
  if (studyFiles) return t('offline.summary.someReadyStudy', { ...counts, studyFiles });
  return t('offline.summary.someReady', counts);
}

/** Whole sentences, one after another. */
export function sentences(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
