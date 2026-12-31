import { supabase } from './supabase';

/** Public publisher's current versions, without following anything as an admin. */
export function openMedia(orgId: string, languages: string[]) {
  return supabase.rpc('library_open_media', { p_org: orgId, p_languages: languages });
}

/** Store a library document under its hash; the server answers the hash it computed. */
export function putDocument(orgId: string, body: string) {
  return supabase.rpc('library_put_document', { p_org: orgId, p_body: body });
}

/** Store up to 200 documents in one request, each after what it depends on; their hashes, in order. */
export function putDocuments(orgId: string, bodies: string[]) {
  return supabase.rpc('library_put_documents', { p_org: orgId, p_bodies: bodies });
}

/** Documents by hash, at most a hundred at a time. */
export function getDocuments(orgId: string, hashes: string[]) {
  return supabase.rpc('library_get_documents', { p_org: orgId, p_hashes: hashes });
}

/**
 * How much each of these documents brings with it, by type (core `DocumentSize`), for those the server has
 * worked out: at most 2,000 hashes a call. One with no row is left out, and the phone works it out from the document.
 */
export function documentSizes(orgId: string, hashes: string[]) {
  return supabase.rpc('library_sizes', { p_org: orgId, p_hashes: hashes });
}

/** Take another organization's shared item into this one's library. */
export function adopt(orgId: string, sourceOrgId: string, sourceItemId: string, hash: string | null) {
  return supabase.rpc('library_adopt', { p_org: orgId, p_source_org: sourceOrgId, p_source_item: sourceItemId, p_hash: hash });
}

/** Items organizations share, by kind, optionally matching `query`. */
export function sharedItems(kind: string, query: string | null = null, limit = 200, offset = 0) {
  return supabase.rpc('library_shared_items', { p_kind: kind, p_query: query, p_limit: limit, p_offset: offset });
}

/** The most rows `library_shared_items` answers in one call. */
export const SHARED_PAGE = 200;
/** Pages read at most: 5,000 items of one kind is far more than the library shares. */
const SHARED_PAGES = 25;

/**
 * Every item organizations share of one kind, read a page at a time. One
 * call answers at most 200, and the library shares more than that of some
 * kinds (eBible's and Aquifer's open Bibles), so a single page left the rest
 * out by name. A failed page fails the whole read: a list cut short is never
 * kept as the whole.
 */
export async function allSharedItems(kind: string): Promise<{ data: unknown[] | null; error: { message: string; code?: string } | null }> {
  const out: unknown[] = [];
  for (let page = 0; page < SHARED_PAGES; page++) {
    const { data, error } = await sharedItems(kind, null, SHARED_PAGE, page * SHARED_PAGE);
    if (error) return { data: null, error: error.code ? { message: error.message, code: error.code } : { message: error.message } };
    const rows = (data ?? []) as unknown[];
    out.push(...rows);
    if (rows.length < SHARED_PAGE) break;
  }
  return { data: out, error: null };
}

/** Newer versions of the items this organization pinned. */
export function updates(orgId: string) {
  return supabase.rpc('library_updates', { p_org: orgId });
}

/** Which organizations use this one's templates. */
export function templateUsers(orgId: string) {
  return supabase.rpc('library_template_users', { p_org: orgId });
}
