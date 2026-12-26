// What Sync and offline's list of kept passages says (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md,
// amended 2026-12-26): which passages this device keeps, in the language's order, and how much room each takes.
// No React, no I/O: test/keptListModel.test.ts.
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { joined } from './syncScreenModel';

/** How much room kept passages take on this device. */
export interface KeptSizes {
  /** Each passage's files here, in bytes: a file several passages use counts in each. */
  byUnit: ReadonlyMap<string, number>;
  /** Every file once. */
  total: number;
  /** Does a file count in more than one passage, so that the passages' sizes come to more than the total? */
  shared: boolean;
}

/** The sizes of these passages' files, from each one's files (`filesOf`, any name that is a file's own) and how large a file is (`sizeOf`). */
export function keptSizes(unitIds: readonly string[], filesOf: (unitId: string) => Iterable<string>, sizeOf: (file: string) => number): KeptSizes {
  const sizes = new Map<string, number>();
  const byUnit = new Map<string, number>();
  let total = 0;
  let sum = 0;
  for (const unitId of unitIds) {
    let bytes = 0;
    for (const file of new Set(filesOf(unitId))) {
      let size = sizes.get(file);
      if (size === undefined) {
        size = sizeOf(file);
        sizes.set(file, size);
        total += size;
      }
      bytes += size;
    }
    byUnit.set(unitId, bytes);
    sum += bytes;
  }
  return { byUnit, total, shared: sum > total };
}

/**
 * The passages to list: those kept, and those let go while the list is open (`seen`), which stay in their place with
 * their button, so a tap can be taken back and no row moves under a thumb. In the language's order; one the language
 * no longer has (`order` undefined) has no name to show and is left out.
 */
export function keptRows(kept: Iterable<string>, seen: Iterable<string>, order: (unitId: string) => string | undefined): string[] {
  return [...new Set([...kept, ...seen])]
    .flatMap((unitId) => { const at = order(unitId); return at === undefined ? [] : [{ unitId, at }]; })
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((r) => r.unitId);
}

/**
 * What a row says under the passage's name: how much of it is on this device and how much audio is still to download.
 * Whether that is all of it is its download button's to say (offline.tsx), beside it. `counted` null: let go since the
 * list opened. `bytes` undefined: not added up yet.
 */
export function keptRowWords(counted: { ready: boolean; bytesToFetch: number } | null, bytes: number | undefined): string {
  if (!counted) return t('offline.toast.notKept');
  if (bytes === undefined) return t('offline.summary.checking');
  const here = bytes > 0 ? t('offline.kept.size', { size: formatBytes(bytes) }) : counted.ready ? t('offline.kept.noFiles') : t('offline.notHere.title');
  return joined(here, counted.bytesToFetch > 0 ? t('offline.summary.sizeLeft', { size: formatBytes(counted.bytesToFetch) }) : null);
}
