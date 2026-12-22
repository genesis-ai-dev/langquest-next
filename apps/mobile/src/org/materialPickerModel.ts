// New language's Reference material, one row for each kind (decision 146,
// amended 2026-11-30): which kinds show, in what order, with what is ticked.
// What a row says and finds is reference/kindFoldModel.ts. No rendering.
import { FOLD_KINDS } from '../reference/kindFoldModel';
import type { MaterialChoice } from './newLanguage';

/** An offer with whether it is ticked. */
export type TickedChoice = MaterialChoice & { on: boolean };

/** One kind's row: everything offered of it, in the order offered. */
interface MaterialGroup { kind: MaterialChoice['kind']; rows: TickedChoice[] }

/** The offers by kind, in the order the rows show; a kind with nothing offered has no row. */
export function materialGroups(items: readonly MaterialChoice[], on: (key: string) => boolean): MaterialGroup[] {
  return FOLD_KINDS.flatMap((kind) => {
    const rows = items.filter((x) => x.kind === kind).map((x) => ({ ...x, on: on(x.key) }));
    return rows.length ? [{ kind, rows }] : [];
  });
}
