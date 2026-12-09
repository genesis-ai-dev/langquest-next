import { supabase } from './supabase';

/** Whether a language is listed on Explore. */
export function languageListing(orgId: string, languageId: string) {
  return supabase.from('language_visibility').select('listed').eq('org_id', orgId).eq('language_id', languageId).maybeSingle();
}

export function setLanguageListing(orgId: string, languageId: string, listed: boolean) {
  return supabase.rpc('set_language_visibility', { p_org: orgId, p_language: languageId, p_listed: listed });
}

/** Languages and dialects in the world's language list (docs/languoids.md) matching `query`. */
export function searchLanguoids(query: string, limit: number) {
  return supabase.rpc('search_languoids', { search_query: query, result_limit: limit, levels: ['language', 'dialect'] });
}

/**
 * The languoids the language list files these ISO 639-3 codes under, with
 * each one's level (a step's language links to one, decision
 * 2026-12-08-a-steps-language-links-to-the-language-list).
 */
export function languoidsByCode(codes: readonly string[]) {
  return supabase.from('languoid_source').select('unique_identifier, languoid_id, languoid!inner(level, active)')
    .eq('name', 'iso639-3').eq('active', true).in('unique_identifier', [...codes]);
}

/**
 * The language list's names for these codes, ISO 639-3 ("cak"), glottocodes (a dialect with no ISO code, picked
 * from the list) or LangQuest's own codes for a language it added ("x-rasuwa-tamang"), with each languoid's level
 * (reference/listNamesModel.ts).
 */
export function languoidNamesByCode(codes: readonly string[]) {
  return supabase.from('languoid_source').select('unique_identifier, languoid!inner(name, level, active)')
    .in('name', ['iso639-3', 'glottolog', 'langquest']).eq('active', true).in('unique_identifier', [...codes]);
}

export function languoidName(id: string) {
  return supabase.from('languoid').select('name').eq('id', id).maybeSingle();
}

/** What each language in the organization calls a book. */
export function bookNames(orgId: string, book: string) {
  return supabase.rpc('language_book_names', { p_org: orgId, p_book: book });
}
