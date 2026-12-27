// A list of reference material as one row for each kind (reference/KindFold.tsx;
// decision 146, amended 2026-11-30 and 2026-12-22): the kinds, what a closed
// row says is on, its rows by language, and what a search inside a long one
// finds. New language's step 4, a ready language's Reference material and Get
// ready's question 2 all show it. No rendering.
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { matchesWords } from './helpItemsModel';
import { sameLanguage } from './languages';

/** The kinds in the order their rows show: Bibles, study guides, key words, notes. */
export const FOLD_KINDS = ['source', 'guide', 'words', 'note'] as const;
export type FoldKind = (typeof FOLD_KINDS)[number];

/** One thing in a kind's list. */
export interface KindRow {
  key: string;
  /** Its name, as the closed row says it when it is on. */
  label: string;
  /** Ticked, or switched on. */
  on: boolean;
  /** The line under its name, for the search inside. */
  sub?: string;
  /** The codes of the language it is in (its own and its languoid's); none when it gives none. */
  languages?: readonly string[];
}

/** A list this long or longer gets a search inside its row, as other long pickers do. */
export const FIND_FROM = 8;

/** "1 of 19": how many of the rows are on. */
export function onCount(rows: readonly KindRow[]): string {
  return t('org.newLanguage.material.count', { on: rows.filter((x) => x.on).length, total: rows.length });
}

/**
 * What a closed row says under its kind: the names that are on when there
 * are one or two, then how many of how many ("FIA's study guides in English ·
 * 1 of 2"); the count alone when none or more than two are ("0 of 19").
 */
export function foldSummary(rows: readonly KindRow[]): string {
  const on = rows.filter((x) => x.on);
  if (on.length === 0 || on.length > 2) return onCount(rows);
  return t('org.newLanguage.material.named', { on: on.length, total: rows.length, names: joinAnd(on.map((x) => x.label), false) });
}

/** The rows a search inside a row finds: every word typed, in the name or its line, ignoring case and accents. */
export function findRows<T extends KindRow>(rows: readonly T[], query: string): readonly T[] {
  return query.trim() ? rows.filter((x) => matchesWords(`${x.label} ${x.sub ?? ''}`, query)) : rows;
}

/** One language's rows inside a kind's row. */
export interface LanguagePart<T extends KindRow> { language: string; rows: T[] }

/**
 * A kind's rows by the team language each is in (Caleb, 2026-12-10: one
 * Korean Bible is not lost among a hundred English ones), in the order the
 * team's languages are listed, each part in the order offered. A row in none
 * of them goes under its own language, after them; one that gives no language
 * goes under English when the team reads it (as the offers count it), else
 * under the main language. Fewer than two parts means no parts: the rows
 * show as one list, as before.
 */
export function languageParts<T extends KindRow>(rows: readonly T[], languages: readonly string[]): LanguagePart<T>[] {
  const plain = languages.find((l) => sameLanguage('eng', l)) ?? languages[0] ?? 'eng';
  const order: string[] = [...languages];
  const by = new Map<string, T[]>();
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
    return list ? [{ language, rows: list }] : [];
  });
  return parts.length >= 2 ? parts : [];
}
