// How much room each kept passage takes on this device, for Sync and offline's list of them (sync/KeptList.tsx): its
// recordings, its reference audio and its study files. Bible text is not counted: it is kept in the phone's database
// with the library's other documents, not as a file of its own. Worked out only while the list shows.
import { useEffect, useMemo, useState } from 'react';
import { File } from 'expo-file-system';
import type { Ctx } from '../shell/ctx';
import { noteExpected } from '../diagnostics/report';
import { audioHash, ensureIndex } from '../sources/offline';
import { guideFilesOfUnit } from './guideFilesAhead';
import { studyFolder } from './studyFiles';
import { useSlowly } from '../ui/useSlowly';
import { keptSizes, type KeptSizes } from '../sync/keptListModel';
import { referenceState } from '../sync/referenceCounts';
import { useKeptCount } from '../sync/useKeptOffline';
import { useReferenceRevision } from '../sync/useOfflineSummary';

/** How far behind files that arrive the sizes may run: adding them up reads every kept passage's files. */
const FOLLOW_MS = 3000;
/** A study file kept by its address, apart from the hashes the other files go by. */
const BY_ADDRESS = 'study:';

/** Each study file kept by address, sized once a run: its name is its address's, so the same name is the same file. */
const studySizes = new Map<string, number>();
function studySize(name: string): number {
  let size = studySizes.get(name);
  if (size === undefined) {
    const uri = studyFolder.present.get(name);
    try { size = uri ? new File(uri).size ?? 0 : 0; } catch { size = 0; }
    studySizes.set(name, size);
  }
  return size;
}

/** What of a passage's reference material is a file on this device: reference audio and study files by hash, and those kept by address. */
function materialHere(unitId: string, has: (hash: string) => boolean): string[] {
  const audio = (referenceState().wanted.get(unitId) ?? []).map(audioHash);
  const hashes = [...audio, ...guideFilesOfUnit(unitId)].filter((h): h is string => h !== undefined && has(h));
  const names = (studyFolder.wanted().get(unitId) ?? []).map(studyFolder.nameOf).filter((name) => studyFolder.present.has(name));
  return [...hashes, ...names.map((name) => BY_ADDRESS + name)];
}

/** The kept passages' sizes; null until first added up. */
export function useKeptSizes(ctx: Ctx, unitIds: readonly string[]): KeptSizes | null {
  const { filesHere, store } = ctx.language.blobs;
  const counted = useKeptCount(ctx);
  const material = useReferenceRevision();
  const key = unitIds.join('\n');
  // A new object at each change that can move a size.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the values are the news, not read here
  const news = useSlowly(useMemo(() => ({}), [counted, material, key]), FOLLOW_MS);
  const [sizes, setSizes] = useState<KeptSizes | null>(null);
  useEffect(() => {
    if (!store) return;
    let left = false;
    const units = key ? key.split('\n') : [];
    void (async () => {
      const [audio] = await Promise.all([filesHere(units), ensureIndex()]);
      if (left || !audio) return;
      const filesOf = (unitId: string) => [...(audio.get(unitId) ?? []), ...materialHere(unitId, (h) => store.has(h))];
      setSizes(keptSizes(units, filesOf, (file) => (file.startsWith(BY_ADDRESS) ? studySize(file.slice(BY_ADDRESS.length)) : store.sizeOf(file) ?? 0)));
    })().catch((e: unknown) => noteExpected('offline: kept sizes', e));
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `news` says when to add up again, and brings the passages of its moment
  }, [news, filesHere, store]);
  return sizes;
}
