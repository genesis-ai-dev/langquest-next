// An organization's saved rules for its own content (docs/own-content.md):
// how its files become guides, notes and key words, kept for its next files.
import type { ContentRules, SourceList } from '@langquest-next/own-content';
import { supabase } from './supabase';

export interface SavedRules {
  id: string;
  name: string;
  rules: ContentRules;
  /** The library items they publish, by what these hold (`guides`, `notes`, `questions`, `words`). */
  items: Record<string, string>;
  lastCount: { files?: number; in?: number; changed?: number; out?: number; leftOut?: number };
  updatedAt: string;
  publishedAt: string | null;
}

/** The organization's saved rules, the newest first. */
export function savedRules(orgId: string) {
  return supabase.rpc('content_rules_for', { p_org: orgId });
}

export function saveRules(orgId: string, c: Pick<SavedRules, 'id' | 'name' | 'rules' | 'items' | 'lastCount'>, published: boolean) {
  return supabase.rpc('content_rules_save', {
    p_org: orgId, p_id: c.id, p_name: c.name, p_rules: c.rules, p_items: c.items, p_count: c.lastCount, p_published: published
  });
}

/** Set rules aside; what they published stays in the library. */
export function removeRules(orgId: string, id: string) {
  return supabase.rpc('content_rules_remove', { p_org: orgId, p_id: id });
}

/** What LangQuest made of a request: the rules, and the files they are for. */
export interface RequestWork { rules: ContentRules | null; files: { path: string; hash: string; bytes: number }[] }

export function contentRequests(orgId: string) {
  return supabase.rpc('content_requests_for', { p_org: orgId });
}

/** Send a request whose files are stored (sendFile). Asked again with the same id, it answers the same request. */
export function sendRequest(orgId: string, r: { id: string; what: string; files: { path: string; hash: string }[]; language: string; byEmail: boolean }) {
  return supabase.rpc('content_request_send', { p_org: orgId, p_id: r.id, p_what: r.what, p_files: r.files, p_language: r.language, p_email: r.byEmail });
}

export function requestWork(orgId: string, id: string) {
  return supabase.rpc('content_request_work', { p_org: orgId, p_id: id });
}

export function sayInRequest(orgId: string, id: string, body: string) {
  return supabase.rpc('content_request_say', { p_org: orgId, p_id: id, p_body: body });
}

/** End a request: `done` when what was made is published, else the admin takes it back. */
export function endRequest(orgId: string, id: string, done: boolean) {
  return supabase.rpc('content_request_end', { p_org: orgId, p_id: id, p_done: done });
}

/** The organization's own websites and APIs that it brings content from, the newest first. */
export function contentSources(orgId: string) {
  return supabase.rpc('content_sources_for', { p_org: orgId });
}

export function saveSource(orgId: string, s: { id: string; address: string; lists: SourceList[]; daily: boolean }) {
  return supabase.rpc('content_source_save', { p_org: orgId, p_id: s.id, p_address: s.address, p_lists: s.lists, p_daily: s.daily });
}

/** What it holds is published, by these saved rules: the bell stops saying that there is something new. */
export function sourcePublished(orgId: string, id: string, rulesId: string) {
  return supabase.rpc('content_source_published', { p_org: orgId, p_id: id, p_rules: rulesId });
}

/** Remove an address and its key; what it published stays in the library. */
export function removeSource(orgId: string, id: string) {
  return supabase.rpc('content_source_remove', { p_org: orgId, p_id: id });
}
