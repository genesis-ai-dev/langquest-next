// The folders an outline language's map lists (MAP-6), each with its lessons,
// in the template's order. Changing them is outlineEditModel.ts.
import { unitLabel, unitOrder, unitParent, unitPrefixOf, type LanguageState } from '@langquest-next/core';
import { indexesFor } from '../sync/indexes';
import type { Entry } from './mapModel';

/** One folder on an outline language's map, with its lessons. `unitId` is null for lessons in no folder. */
export interface MapFolder {
  unitId: string | null;
  /** The template's id for it (`unitId` without the template's prefix); null for lessons in no folder. */
  nodeId: string | null;
  name: string;
  entries: Entry[];
}

/**
 * An outline language's folders, each with its lessons, in the template's
 * order: the folders that hold lessons (MAP-6), and the folders with nothing
 * in them yet, so a folder just made shows and can be filled. A folder that
 * holds only folders is not listed: its folders are.
 */
export function mapFolders(state: LanguageState, entries: readonly Entry[]): MapFolder[] {
  const prefix = state.template?.value.unitPrefix ?? null;
  const byParent = new Map<string | null, Entry[]>();
  for (const e of entries) {
    const parent = unitParent(state, e.unitId);
    const list = byParent.get(parent);
    if (list) list.push(e);
    else byParent.set(parent, [e]);
  }
  const hasChild = new Set<string>();
  for (const id of Object.keys(state.units)) { const parent = unitParent(state, id); if (parent && state.hiddenUnits[id]?.value !== true) hasChild.add(parent); }
  const empty = indexesFor(state).containers.filter((id) => {
    const u = state.units[id];
    return u?.kind === 'folder' && !hasChild.has(id) && state.hiddenUnits[id]?.value !== true && (prefix === null || unitPrefixOf(id) === prefix);
  });
  const orderOf = (unitId: string | null, list: readonly Entry[]) =>
    (unitId ? unitOrder(state, unitId) : undefined) ?? unitOrder(state, list[0]?.unitId ?? '') ?? '';
  const folders = [
    ...[...byParent.entries()].map(([unitId, list]) => ({ unitId, list })),
    ...empty.filter((id) => !byParent.has(id)).map((unitId) => ({ unitId, list: [] as Entry[] }))
  ];
  return folders
    .map(({ unitId, list }) => ({
      unitId,
      nodeId: unitId && prefix && unitId.startsWith(`${prefix}/`) ? unitId.slice(prefix.length + 1) : null,
      name: unitId ? unitLabel(state, unitId) ?? unitId : '',
      entries: list,
      order: orderOf(unitId, list)
    }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map(({ order: _order, ...f }) => f);
}
