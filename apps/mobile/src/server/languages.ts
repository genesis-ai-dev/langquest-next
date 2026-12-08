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

export function languoidName(id: string) {
  return supabase.from('languoid').select('name').eq('id', id).maybeSingle();
}

/** What each language in the organization calls a book. */
export function bookNames(orgId: string, book: string) {
  return supabase.rpc('language_book_names', { p_org: orgId, p_book: book });
}

/**
 * A language the language list lacks, sent to LangQuest to add
 * (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
 */
export function sendLanguoidRequest(orgId: string, languageId: string, r: { name: string; otherNames: string[]; place: string; country: string | null }) {
  return supabase.rpc('languoid_request_send', {
    p_org: orgId, p_language: languageId, p_name: r.name, p_other_names: r.otherNames, p_place: r.place, p_country: r.country
  });
}

export function withdrawLanguoidRequest(orgId: string, languageId: string) {
  return supabase.rpc('languoid_request_withdraw', { p_org: orgId, p_language: languageId });
}

/** Each language's latest request in the organization. */
export function languoidRequests(orgId: string) {
  return supabase.rpc('languoid_requests_of', { p_org: orgId });
}
