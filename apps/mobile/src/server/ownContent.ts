// An organization's saved rules for its own content (docs/own-content.md):
// how its files become guides, notes and key words, kept for its next files.
import type { ContentRules } from '@langquest-next/own-content/rules';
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
