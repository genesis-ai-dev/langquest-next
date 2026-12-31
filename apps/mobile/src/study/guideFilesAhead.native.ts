// Takes a team's own guide pictures and audio along for kept passages (2026-11-24 review, item 20).
// Guides the guide editor wrote name their files by hash (study@2); before this they came only when a
// screen showed them while online, and a passage said ready without them. The prefetcher
// (StudyPrefetch.tsx) hands over each kept passage's files; while online they are fetched into the
// blob store from the organization's guide files, two at a time; a passage is ready only once they
// are here (they count among its study files, `countStoredStudyFiles`); and a teammate's phone is
// asked for them first (nearby's `guideFilesWanted`).
//
// FIA's guides name their files by hash too, with FIA's address beside each, and LangQuest keeps
// the files (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md). A file
// this phone kept by that address before (studyFiles.ts) moves under its hash once its bytes
// hash to it, online or not, rather than coming again (`adoptKept`).
import { classifyTransferFailure, transferFailureCode } from '@langquest-next/sync';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { BlobStore, getBlobStore } from '../sync/blobs';
import { isStoredFormat, type StoredFile } from '../storage/storedFormat';
import { noteExpected } from '../diagnostics/report';
import { isRecording } from '../recording/recorderState';
import { noteLibraryFiles } from '../library/libraryOrigins';
import { fetchGuideFile, guideFileWaiting } from './guideFileFetch';
import { countStoredStudyFiles, keepUntilMoved, noStudyCounts, STUDY_NEWS_MS, studyFolder, type StudyType, type StudyTypeCounts } from './studyFiles';
import { failsEveryFile, guideFilesOf, offlineRetryMs } from './studyFilesModel';
import type { StudyGuide } from './guides';

/**
 * A guide file as the blob store names it, the address the guide gives beside it, if any, and the type of the
 * download's list it is taken for (a guide's when not said).
 */
export type GuideFile = StoredFile & { url?: string; type?: StudyType };

/** As many at a time as studyFiles.ts fetches addresses: a book's FIA guides name over a thousand files. */
const CONCURRENCY = 2;

/** Each language's last whole list of its kept passages' guide files, by hash: `guide-files:wants:<org>/<language>`. */
export const GUIDE_WANTS = 'guide-files:wants:';

let wanted = new Map<string, GuideFile[]>();
/** Files kept by address whose bytes are not what the guide names: not read again this run. */
const notTheSame = new Set<string>();
/** Every language's saved list, read once a run; null until read, or when it cannot be. */
let elsewhere: Set<string> | null = null;
void (async () => {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(GUIDE_WANTS));
  const out = new Set<string>();
  for (const [, raw] of await AsyncStorage.multiGet(keys)) {
    for (const h of JSON.parse(raw ?? '[]') as unknown[]) if (typeof h === 'string') out.add(h);
  }
  elsewhere = new Set([...out, ...(elsewhere ?? [])]);
})().catch((e: unknown) => noteExpected('guide files ahead: lists', e));
let orgId: string | null = null;
let online = false;
let store: BlobStore | null = null;
let running = false;
let again = false;
/**
 * A fetch failed for want of a connection or a sign-in (`failsEveryFile`): the pass takes no more, and goes
 * on after `offlineRetryMs` by itself. Before, every file failed within a second and none was asked for
 * again until the kept passages or their guides changed, which on a quiet language is never (2026-12-03);
 * and a phone whose app was locked asked for all 900 it still lacked, each refused at once (2026-12-04).
 */
let halted = false;
/** How many times in a row the pass stopped so; a file that comes sets it back to none. */
let stopsInARow = 0;
let resume: ReturnType<typeof setTimeout> | null = null;
/** Files whose last fetch stopped the pass: asked for after the rest. */
const haltedOn = new Set<string>();

/** A guide's files the blob store keeps (`guideFilesOf`), as the store names them, each with the address beside it. */
export function guideStoredFiles(guide: StudyGuide): GuideFile[] {
  return guideFilesOf(guide).flatMap((f) => (isStoredFormat(f.format) ? [{ hash: f.hash, format: f.format, ...(f.url ? { url: f.url } : {}) }] : []));
}

/**
 * The kept passages' guide files, by passage, and whether the device is online to fetch them.
 * `complete`: the list names every guide file this language's kept passages need, so it is saved
 * as the language's, for nearby in any language to keep (`guideFilesKeptAnywhere`).
 */
export function setGuideFilesWanted(
  next: Map<string, GuideFile[]>, isOnline: boolean, org: string | null, language?: { orgId: string; languageId: string } | null, complete = false
): void {
  wanted = next;
  online = isOnline;
  orgId = org;
  if (complete && language?.orgId && language.languageId) {
    const hashes = [...guideFilesWanted()].sort();
    if (elsewhere) for (const h of hashes) elsewhere.add(h);
    void AsyncStorage.setItem(`${GUIDE_WANTS}${language.orgId}/${language.languageId}`, JSON.stringify(hashes))
      .catch((e: unknown) => noteExpected('guide files ahead: lists', e));
  }
  if (store) void drain();
  else {
    void getBlobStore().then((s) => {
      store = s;
      s.onChange(heardStore);
      // Counts drawn before the store was open said none was here.
      studyFolder.changed();
      void drain();
    }).catch((e: unknown) => noteExpected('guide files ahead: store', e));
  }
}

/**
 * How many of the kept passages' guide files were here when the counts were last told. A file that lands by another way
 * than this pass's own fetch (a teammate's phone, a join) tells nobody: Genesis said 39 of 1,821 files after 928 came
 * from a teammate's phone, and stayed so until something else moved the counts (Carl, 2026-12-16). The sources pass
 * hears its chapters so (useSourceOffline.ts).
 */
let hereTold = -1;
let storeCheck: ReturnType<typeof setTimeout> | null = null;

/** The file store changed: at most once in `STUDY_NEWS_MS`, the guide files here are counted, and the counts told if that moved. */
function heardStore(): void {
  if (storeCheck) return;
  storeCheck = setTimeout(() => {
    storeCheck = null;
    let here = 0;
    for (const files of wanted.values()) for (const f of files) if (store?.has(f.hash)) here++;
    if (here === hereTold) return;
    hereTold = here;
    studyFolder.changed();
  }, STUDY_NEWS_MS);
}

/** How many of these kept passages' files named by hash are here, out of how many they want, by the type each is taken for: a file several of them want counts once. */
export function guideFileCounts(units: string | readonly string[]): StudyTypeCounts {
  const out = noStudyCounts();
  // Passages counted together: a file several of them name counts once.
  const counted = typeof units === 'string' ? null : new Set<string>();
  for (const unitId of typeof units === 'string' ? [units] : units) for (const f of wanted.get(unitId) ?? []) {
    if (counted?.has(f.hash)) continue;
    counted?.add(f.hash);
    const c = out[f.type ?? 'guides'];
    c.total++;
    if (store?.has(f.hash)) c.here++;
  }
  return out;
}

/**
 * The files this pass has still to fetch, by hash, so a passage says it is downloading while they come. The files
 * named by address said so and these did not: a book whose guide files LangQuest keeps read "Waiting to download" as
 * they came (2026-12-23). None between passes, nor while the device is offline.
 */
const coming = new Set<string>();
countStoredStudyFiles({
  counts: guideFileCounts,
  coming: (unitId) => online && coming.size > 0 && (wanted.get(unitId) ?? []).some((f) => coming.has(f.hash)),
  comingCount: () => (online ? coming.size : 0)
});

// A file kept by the guide's address is not cleared while it may yet move under its hash (`adoptKept`).
keepUntilMoved(function* () {
  for (const f of [...wanted.values()].flat()) {
    if (f.url && !store?.has(f.hash) && !notTheSame.has(studyFolder.nameOf(f.url))) yield f.url;
  }
});

/**
 * A kept passage's guide files by hash that are not on this phone, each with the type of the download's list it is
 * counted under: what a teammate's phone holding them could bring (2026-12-01).
 */
export function guideFilesLacking(unitId: string): { hash: string; type: StudyType }[] {
  const files = wanted.get(unitId) ?? [];
  return files.filter((f) => !store?.has(f.hash)).map((f) => ({ hash: f.hash, type: f.type ?? 'guides' }));
}

/** A kept passage's guide files by hash, here or not: what this phone offers a newcomer given that passage (2026-12-09). */
export function guideFilesOfUnit(unitId: string): string[] {
  return (wanted.get(unitId) ?? []).map((f) => f.hash);
}

/** A person removed these passages from this phone (offlineSpace/removeSpace.ts): their files are not fetched again before the prefetcher's next list. */
export function forgetGuideFiles(units: ReadonlySet<string>): void {
  wanted = new Map([...wanted].filter(([unitId]) => !units.has(unitId)));
}

/** Every kept passage's guide files by hash: a teammate's phone is asked for these first, and the only ones any phone takes (2026-12-09). */
export function guideFilesWanted(): ReadonlySet<string> {
  return new Set([...wanted.values()].flat().map((f) => f.hash));
}

/**
 * The guide files any language's kept passages need on this phone, as each last listed them whole,
 * and this language's now: nearby keeps these, and other library files are spare (2026-11-24
 * review, item 24). Null until the saved lists are read.
 */
export function guideFilesKeptAnywhere(): ReadonlySet<string> | null {
  return elsewhere ? new Set([...elsewhere, ...guideFilesWanted()]) : null;
}

/**
 * A file this phone kept by the guide's address (studyFiles.ts) moves into the blob store under the
 * hash the guide names, when its bytes hash to it: FIA's file, which LangQuest keeps the same bytes
 * of. Answers whether the file is here now. One whose bytes differ (FIA changed the file at that
 * address) is left where it is, and the copy comes.
 */
async function adoptKept(f: GuideFile, s: BlobStore): Promise<boolean> {
  if (s.has(f.hash)) return true;
  if (!f.url) return false;
  const dir = studyFolder.dir();
  const name = studyFolder.nameOf(f.url);
  if (!dir || !studyFolder.present.has(name) || notTheSame.has(name)) return false;
  try {
    const kept = new File(dir, name);
    const bytes = await kept.bytes();
    if ((await BlobStore.hashOf(bytes)) !== f.hash) { notTheSame.add(name); return false; }
    if (s.has(f.hash)) kept.delete();
    else {
      const dest = s.fileFor(f);
      if (dest.exists) kept.delete();
      else kept.moveSync(dest);
      s.markPresent(f.hash, bytes.byteLength, f.format);
    }
    studyFolder.present.delete(name);
    // The library's file: a teammate may be given it, as one fetched from the organization's guide files.
    noteLibraryFiles([f.hash]);
    return true;
  } catch (e) {
    noteExpected('guide files ahead: kept by address', e);
    return false;
  }
}

async function drain(): Promise<void> {
  if (running) { again = true; return; }
  if (!store) return;
  running = true;
  try {
    const s = store;
    // Once each, with the address a guide gives beside it if any does.
    const byHash = new Map<string, GuideFile>();
    for (const f of [...wanted.values()].flat()) {
      const had = byHash.get(f.hash);
      if (!had || (!had.url && f.url)) byHash.set(f.hash, f);
    }
    const due = [...byHash.values()].filter((f) => !s.has(f.hash));
    const todo = [...due.filter((f) => !haltedOn.has(f.hash)), ...due.filter((f) => haltedOn.has(f.hash))];
    if (online && orgId !== null && !isRecording()) for (const f of due) if (!guideFileWaiting(f.hash)) coming.add(f.hash);
    if (coming.size) studyFolder.changed();
    const worker = async () => {
      while (!halted) {
        const f = todo.shift();
        if (!f || isRecording()) return;
        // Kept by address already: moved, online or not.
        if (await adoptKept(f, s)) { coming.delete(f.hash); studyFolder.changed(); continue; }
        if (!online || orgId === null) continue;
        // Refused less than a minute ago for a reason of its own: not asked for, nor noted, again. Each change to
        // the language starts a pass, and on 2026-12-04 the passes of one minute noted 7,161 such refusals.
        if (guideFileWaiting(f.hash)) continue;
        try {
          await fetchGuideFile(orgId, f, s);
          haltedOn.delete(f.hash);
          stopsInARow = 0;
          coming.delete(f.hash);
          studyFolder.changed();
        } catch (e) {
          coming.delete(f.hash);
          // Not there yet: tried again the next time the wish list changes, after a minute's wait. No
          // connection or no sign-in: the pass stops, and goes on by itself (`offlineRetryMs`), this file after the rest.
          const failure = classifyTransferFailure(e);
          noteExpected('guide files ahead', e, transferFailureCode(e));
          if (failsEveryFile(failure)) {
            haltedOn.add(f.hash);
            halted = true;
          }
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } finally {
    running = false;
    if (coming.size) { coming.clear(); studyFolder.changed(); }
    const stopped = halted;
    if (halted) {
      halted = false;
      if (resume) clearTimeout(resume);
      resume = setTimeout(() => { resume = null; void drain(); }, offlineRetryMs(stopsInARow++));
    }
    // A list that changed meanwhile waits for that too, rather than meeting the same missing connection at once.
    if (again) { again = false; if (!stopped) void drain(); }
  }
}
