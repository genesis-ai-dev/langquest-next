// The language list (docs/languoids.md): Glottolog's languages and dialects,
// global reference data the app searches online and never keeps. A language
// in an organization links to one with v1.LanguageCodeSet; until then it is
// unlinked (typed in offline, or not in Glottolog yet). Pure, so it can be
// tested; languoidPicker.tsx does the searching. Language names are
// Glottolog's data and are shown as they are; the words around them are the
// app's, in the language showing.
import type { LanguoidRef } from '@langquest-next/core';
import { t } from '../i18n';

/** One row of the SQL search_languoids. */
export interface LanguoidRow {
  id: string;
  name: string | null;
  level: string;
  parent_name: string | null;
  matched_alias_name: string | null;
  matched_alias_type: string | null;
  iso_code: string | null;
  glottocode: string | null;
  /** Someone asked LangQuest to add it and staff have not checked it yet (absent from older servers). */
  pending?: boolean | null;
}

/** A language someone may pick from the list. */
export interface LanguoidHit {
  id: string;
  name: string;
  dialect: boolean;
  parentName: string | null;
  /** The other name the search matched, when it was not the languoid's own. */
  alsoCalled: string | null;
  /** What a language linked to it goes by: its ISO 639-3 code, else its glottocode, else the code LangQuest gave it. */
  code: string;
  /** Asked for and not yet checked by LangQuest (languoidRequestModel.ts): anyone may link to it, marked pending. */
  pending?: boolean;
}

export function languoidHits(rows: readonly LanguoidRow[]): LanguoidHit[] {
  return rows.flatMap((r) => {
    const code = (r.iso_code ?? r.glottocode ?? '').toLowerCase();
    if (!r.name || !code) return [];
    // A code that matched says nothing a reader needs: the code is shown anyway.
    const other = r.matched_alias_name && r.matched_alias_type !== 'iso639-3' && r.matched_alias_type !== 'glottolog'
      && r.matched_alias_name.toLowerCase() !== r.name.toLowerCase() ? r.matched_alias_name : null;
    return [{ id: r.id, name: r.name, dialect: r.level === 'dialect', parentName: r.parent_name, alsoCalled: other, code, pending: r.pending === true }];
  });
}

/**
 * Glottolog's places for languages it cannot classify (its "pseudo
 * families"), which say nothing as a family: "Bookkeeping family" would.
 */
// i18n-ignore: Glottolog's own names for these, compared with its data and never shown
const NO_FAMILY = new Set(['Bookkeeping', 'Unclassifiable', 'Unattested']);

/** What a match says under its name: "DIK · Dinka family · also called Rek". */
export function hitLine(h: LanguoidHit): string {
  const parent = h.parentName && !NO_FAMILY.has(h.parentName) ? h.parentName : null;
  const where = parent ? (h.dialect ? t('languoid.dialectOf', { parent }) : t('languoid.family', { parent })) : h.dialect ? t('languoid.dialect') : null;
  return [h.code.toUpperCase(), where, h.alsoCalled ? t('languoid.alsoCalled', { name: h.alsoCalled }) : null].filter(Boolean).join(' · ');
}

/** How many matches one search shows, closest first; they scroll in a box of their own. */
export const LANGUOID_RESULTS = 50;

/** Lower case, without accents: how names are compared while typing. */
const fold = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * New language's name after a language is picked from the list (LAN-141).
 * The name field is also what the list is searched for, so a name that is
 * empty, the one the last pick filled in, or the start of the picked
 * language's name (typed to find it) becomes the picked language's name. A
 * name of the person's own ("New Testament in French") is kept.
 */
export function nameAfterPick(typed: string, filled: string | null, hit: Pick<LanguoidHit, 'name'>): string {
  const name = fold(typed);
  if (!name || (filled !== null && name === fold(filled))) return hit.name;
  return fold(hit.name).startsWith(name) ? hit.name : typed;
}

/**
 * What the language list is searched for in New language: the name typed,
 * or, while the name is the person's own with the last picked language's
 * name in it ("New Testament in French"), that language's name, so Change
 * lists it again instead of nothing (LAN-141).
 */
export function languoidQuery(name: string, filled: string | null): string {
  return filled !== null && fold(name) !== fold(filled) && fold(name).includes(fold(filled)) ? filled : name;
}

/** One row of the language list's `languoid_source`, with its languoid's level, as `languoidsByCode` reads it. */
export interface CodeRow {
  unique_identifier: string;
  languoid_id: string;
  languoid: { level: string; active: boolean } | { level: string; active: boolean }[] | null;
}

/**
 * Each code's languoid, from the rows read for the codes and the codes a
 * reader takes for them (`swa` is found as `swh`): a language before a
 * dialect, never a family, the code itself before another.
 */
export function linksFromRows(codes: readonly string[], rows: readonly CodeRow[], alike: (code: string) => string[]): Record<string, LanguoidRef> {
  const best = new Map<string, { ref: LanguoidRef; rank: number }>();
  for (const r of rows) {
    const l = Array.isArray(r.languoid) ? r.languoid[0] : r.languoid;
    if (!l?.active || (l.level !== 'language' && l.level !== 'dialect')) continue;
    const code = r.unique_identifier.toLowerCase();
    const rank = l.level === 'language' ? 0 : 1;
    const had = best.get(code);
    if (!had || rank < had.rank) best.set(code, { ref: { id: r.languoid_id, code }, rank });
  }
  const out: Record<string, LanguoidRef> = {};
  for (const code of codes) {
    const hit = alike(code).map((c) => best.get(c)).find(Boolean);
    if (hit) out[code] = hit.ref;
  }
  return out;
}
