// New language's Reference material, one row for each kind (decision 146,
// amended 2026-11-30): which kinds show, in what order, what each closed row
// says is ticked, and what a search inside a long one finds. No rendering.
import { t } from '../i18n';
import { joinAnd } from '../admin/adminModel';
import { matchesWords } from '../reference/helpItemsModel';
import { sameLanguage } from '../reference/languages';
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

/** One language's rows inside a kind's row, and the ticked ones among them. */
export interface LanguagePart { language: string; rows: MaterialChoice[]; ticked: MaterialChoice[] }

/**
 * A kind's rows by the team language each is in (Caleb, 2026-12-10: one
 * Korean Bible is not lost among a hundred English ones), in the order the
 * team's languages are listed, each part in the order offered. A row in none
 * of them goes under its own language, after them; one that gives no language
 * goes under English when the team reads it (as the offers count it), else
 * under the main language. Fewer than two parts means no parts: the rows
 * show as one list, as before.
 */
export function languageParts(rows: readonly MaterialChoice[], languages: readonly string[], on: (key: string) => boolean): LanguagePart[] {
  const plain = languages.find((l) => sameLanguage('eng', l)) ?? languages[0] ?? 'eng';
  const order: string[] = [...languages];
  const by = new Map<string, MaterialChoice[]>();
  for (const row of rows) {
    const codes = row.languages ?? [];
    const language = codes.length
      ? languages.find((l) => codes.some((c) => sameLanguage(l, c))) ?? codes[0]!
      : plain;
    if (!order.includes(language)) order.push(language);
    by.set(language, [...(by.get(language) ?? []), row]);
  }
  const parts = order.flatMap((language) => {
    const list = by.get(language);
    return list ? [{ language, rows: list, ticked: list.filter((x) => on(x.key)) }] : [];
  });
  return parts.length >= 2 ? parts : [];
}

/** What a language's heading says after its name: how many of how many are ticked ("1 of 19"). */
export function partSummary(p: LanguagePart): string {
  return t('org.newLanguage.material.count', { on: p.ticked.length, total: p.rows.length });
}
