// The item id lets a phone skip unrelated languages before downloading
// their documents. The official catalog and active follows supply fallback.
// Copies and other publishers stand on their own.
import {
  followerItemId, isHash, libraryItems, openMediaOn,
  type LibraryDoc, type LibraryItemView, type OrgState
} from '@langquest-next/core';
import { sameCodes, sameLanguage } from './languageCodesModel';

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

export interface MediaRow { item_id: string; name: string; doc_hash: string }

/** The request contains edition codes only, in a stable order. */
export function editionCodes(languages: readonly string[]) {
  const codes = new Set(['eng', 'zxx']);
  for (const code of languages) for (const c of sameCodes(code)) {
    if (c === 'cmn') { codes.add('zhs'); codes.add('zht'); }
    codes.add(c);
  }
  return [...codes].slice(0, 64).sort();
}

export function defaultMedia(rows: readonly MediaRow[], languages: readonly string[]) {
  const order = [...languages, 'eng'];
  const selected = new Map<string, MediaRow>();
  for (const row of rows) {
    const m = mediaId('langquest', row?.item_id);
    if (!m || !isHash(row.doc_hash) || typeof row.name !== 'string' || !wantedMedia(m, order)) continue;
    const key = m.kind + '/' + mediaRank(m.language, order);
    if (!selected.has(key)) selected.set(key, row);
  }
  return [...selected.values()].sort((a, b) =>
    mediaRank(a.item_id.split('.')[2]!, order) - mediaRank(b.item_id.split('.')[2]!, order));
}

export function official(item: LibraryItemView) {
  const sub = item.subscription;
  return mediaId(sub?.sourceOrgId, sub?.sourceItemId);
}

type Library = Pick<OrgState, 'library' | 'recommendations' | 'contentTypes'>;

/** Read-only offers. A real follow, stopped follow, pin or archive wins.
 * A default has the id it will keep if the team later follows it. Never
 * put these views in the fold, the admin's editable library or the outbox. */
export function mediaShelf(org: Library | null | undefined, defaults: readonly MediaRow[] = []) {
  const library = org?.library ?? {};
  const enabled = openMediaOn(org);
  const items = libraryItems(library, 'material').filter(it => enabled || !official(it));
  const recommendations = { ...org?.recommendations };
  if (org && enabled) for (const row of defaults) {
    const itemId = followerItemId(library, 'langquest', row.item_id);
    const existing = library[itemId];
    if (existing) {
      const sub = existing.subscription?.value;
      if (!sub?.active || sub.sourceOrgId !== 'langquest' ||
          sub.sourceItemId !== row.item_id || existing.archived.value) continue;
    } else {
      items.push({
        itemId, current: row.doc_hash, name: row.name, description: '', kind: 'material',
        source: 'subscription', copiedFrom: null, shared: false, subscribable: false,
        archived: false, versions: [],
        subscription: { sourceOrgId: 'langquest', sourceOrgName: 'LangQuest',
          sourceItemId: row.item_id, active: true, autoUpdate: true }
      });
    }
    recommendations[itemId] ??= { value: true, hlc: '', eventId: '' };
  }
  return { items, recommendations };
}
