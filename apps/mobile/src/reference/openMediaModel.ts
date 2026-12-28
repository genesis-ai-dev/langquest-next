// The item id lets a phone skip unrelated languages before downloading
// their documents. Only an active subscription to a verified document
// takes part in fallback. Copies and other publishers stand on their own.
import type { LibraryDoc } from '@langquest-next/core';
import { sameLanguage } from './languageCodesModel';

type Media = { kind: string; language: string };
type Shared = { org_id: string; item_id: string };
type Sub = { sourceOrgId: string; sourceItemId: string; active: boolean };

export function mediaId(org?: string, id?: string): Media | null {
  const match = org === 'langquest' && id &&
    /^open-media\.(words|pictures|topics|read|speech)\.([a-z]{3}(?:-[a-z0-9]{2,8})*)$/.exec(id);
  return match ? { kind: match[1]!, language: match[2]! } : null;
}

export function listedMedia(s: Shared) {
  return mediaId(s.org_id, s.item_id);
}

// Candidate only. The actual document and its languoid decide eligibility.
export function mediaCode(language: string) {
  if (language === 'zhs' || language === 'zht') return 'cmn';
  return language.split('-')[0]!;
}

export function wantedMedia(m: Media | null, languages: readonly string[]) {
  return !m || m.language === 'zxx' || languages.some(l =>
    sameLanguage(l, m.language) || sameLanguage(l, mediaCode(m.language)));
}

export function verifiedMedia(m: Media | null, doc?: LibraryDoc | null) {
  if (!m || !doc || !('language' in doc) || doc.language !== m.language) return null;
  if (m.kind === 'words') return doc.format === 'material@1' && doc.kind === 'key_terms' ? m : null;
  if (m.kind === 'topics') return doc.format === 'dictionary@1' && doc.kind === 'articles' ? m : null;
  return doc.format === 'helps@1' && doc.kind === (m.kind === 'pictures' ? 'pictures' : 'notes') ? m : null;
}

export function subscribedMedia(sub?: Sub | null) {
  return sub?.active ? mediaId(sub.sourceOrgId, sub.sourceItemId) : null;
}

export function followedMedia(sub: Sub | null | undefined, doc?: LibraryDoc | null) {
  return verifiedMedia(subscribedMedia(sub), doc);
}

/** The person's language first among the team's actual choices, then
 * the team's languages. A script match is better than its umbrella code. */
export function mediaRank(language: string, order: readonly string[]) {
  if (language === 'zxx') return order.length * 2 + 1;
  for (const [i, l] of order.entries()) {
    if (sameLanguage(language, l)) return i * 2;
    if (sameLanguage(mediaCode(language), l)) return i * 2 + 1;
  }
  return order.length * 2;
}
