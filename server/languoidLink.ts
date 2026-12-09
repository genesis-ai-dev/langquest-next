/**
 * The languoid an imported item's words are in (docs/languoids.md, decision
 * 2026-12-07-imported-material-links-to-its-languoid): every importer
 * finds it here from the code its source writes, and puts it on the item's
 * document as `languoid` (core `LanguoidRef`). The world's language list is
 * the one place the app names languages from, so material from Bible
 * Aquifer, DBL or eBible.org points at the same row a team's own language
 * links to (`v1.LanguageCodeSet`).
 *
 * A source's code is looked up as an ISO 639-3 code (`languoid_source`,
 * name `iso639-3`) of a language or dialect. A few codes sources write are
 * not one: Glottolog files no macrolanguage, and gives "nep" to the
 * Eastern Pahari family, so a macrolanguage is looked up as the language
 * most people mean by it (as the app's `sameLanguage` reads it); and
 * Aquifer writes Mandarin by its script ("zht", "zhs").
 */
import type { LanguoidRef } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Codes sources write that the world's list files under another code. */
export const LANGUOID_CODES: Readonly<Record<string, string>> = {
  // Aquifer's Mandarin, by script: Traditional and Simplified characters.
  zht: 'cmn', zhs: 'cmn',
  // Macrolanguages, as the language most people mean by each.
  zho: 'cmn', nep: 'npi', swa: 'swh', ara: 'arb', fas: 'pes', msa: 'zsm',
  // Codes ISO 639-3 retired into another, which the world's list files the language under: Chungmboko (eBible's "cug") is Chung.
  cug: 'cnq'
};

/** The ISO 639-3 code the world's list files a source's code under ("zht" is "cmn"). */
export const languoidCode = (code: string): string => {
  const c = code.trim().toLowerCase();
  return LANGUOID_CODES[c] ?? c;
};

interface SourceRow { unique_identifier: string; languoid_id: string; languoid: { level: string; active: boolean } | { level: string; active: boolean }[] | null }

/**
 * The languoid of each code, by the code as given; a code the list has no
 * language or dialect for is not in the answer. One read of the database,
 * however many codes. Throws when the database does not answer, so the step
 * is tried again rather than publishing material with no link.
 */
export async function languoidsFor(sb: SupabaseClient, codes: readonly string[]): Promise<Map<string, LanguoidRef>> {
  const out = new Map<string, LanguoidRef>();
  const wanted = [...new Set(codes.filter(Boolean).map(languoidCode))];
  if (!wanted.length) return out;
  const { data, error } = await sb.from('languoid_source')
    .select('unique_identifier, languoid_id, languoid!inner(level, active)')
    .eq('name', 'iso639-3').eq('active', true).in('unique_identifier', wanted);
  if (error) throw new Error(`the language list did not answer: ${error.message}`);
  const found = new Map<string, LanguoidRef & { rank: number }>();
  for (const r of (data ?? []) as SourceRow[]) {
    const l = Array.isArray(r.languoid) ? r.languoid[0] : r.languoid;
    if (!l?.active || (l.level !== 'language' && l.level !== 'dialect')) continue;
    // A language before a dialect that shares its code.
    const rank = l.level === 'language' ? 0 : 1;
    const had = found.get(r.unique_identifier);
    if (!had || rank < had.rank) found.set(r.unique_identifier, { id: r.languoid_id, code: r.unique_identifier, rank });
  }
  for (const code of codes) {
    const hit = code ? found.get(languoidCode(code)) : undefined;
    if (hit) out.set(code, { id: hit.id, code: hit.code });
  }
  return out;
}

/** The languoid of one code; null when the list has none. */
export async function languoidOf(sb: SupabaseClient, code: string): Promise<LanguoidRef | null> {
  const found = await languoidsFor(sb, [code]);
  if (!found.has(code)) console.warn(`languoid: the language list has no language for "${code}"; the item is left unlinked`);
  return found.get(code) ?? null;
}

/** The document with its languoid, or as it was when there is none. */
export function withLanguoid<T extends object>(doc: T, languoid: LanguoidRef | null): T {
  return languoid ? { ...doc, languoid } : doc;
}
