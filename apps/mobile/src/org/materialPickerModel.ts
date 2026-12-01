// New language's Reference material, one row for each kind (decision 146,
// amended 2026-11-30): which kinds show, in what order, what each closed row
// says is ticked, and what a search inside a long one finds. No rendering.
import { t } from '../i18n';
import { joinAnd } from '../admin/adminModel';
import { matchesWords } from '../reference/helpItemsModel';
import type { MaterialChoice } from './newLanguage';

export type MaterialKind = MaterialChoice['kind'];

/** The kinds in the order their rows show: Bibles, study guides, key words, notes. */
export const MATERIAL_KINDS: readonly MaterialKind[] = ['source', 'guide', 'words', 'note'];

/** A list this long or longer gets a search inside its row, as other long pickers do. */
export const FIND_FROM = 8;

/** One kind's row: everything offered of it, in the order offered, and the ticked ones among them. */
export interface MaterialGroup { kind: MaterialKind; rows: MaterialChoice[]; ticked: MaterialChoice[] }

/** The offers by kind, in the order the rows show; a kind with nothing offered has no row. */
export function materialGroups(items: readonly MaterialChoice[], on: (key: string) => boolean): MaterialGroup[] {
  return MATERIAL_KINDS.flatMap((kind) => {
    const rows = items.filter((x) => x.kind === kind);
    return rows.length ? [{ kind, rows, ticked: rows.filter((x) => on(x.key)) }] : [];
  });
}

/**
 * What a closed row says under its kind: the ticked names when there are one
 * or two, then how many of how many ("FIA's study guides in English · 1 of 2");
 * the count alone when none or more than two are ticked ("0 of 19").
 */
export function groupSummary(g: MaterialGroup): string {
  const count = { on: g.ticked.length, total: g.rows.length };
  if (g.ticked.length === 0 || g.ticked.length > 2) return t('org.newLanguage.material.count', count);
  return t('org.newLanguage.material.named', { ...count, names: joinAnd(g.ticked.map((x) => x.label), false) });
}

/** The rows a search inside a row finds: every word typed, in the name or its line, ignoring case and accents. */
export function findRows(rows: readonly MaterialChoice[], query: string): MaterialChoice[] {
  return rows.filter((x) => matchesWords(`${x.label} ${x.sub}`, query));
}
