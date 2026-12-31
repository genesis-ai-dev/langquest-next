// Other languages' reference material (reference/ReferenceLanguagePage.tsx).
import { followerItemId, type LibraryDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { useLibrary, useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { guideSets, originOf, setKeyOf } from './guideSets';
import { listedMedia, mediaCode, subscribedMedia } from './openMediaModel';
import { languageChoices } from './languageChoices';

/**
 * What the organization has and others share, as guide sets and the
 * languages to choose from; `keep` are listed even when nothing is in them,
 * and `named` (languages with book names, decision 193) say so.
 */
export function useReferenceLanguages(ctx: Ctx, keep: readonly string[], named: readonly string[] = []) {
  const lib = useLibrary(ctx);
  const shared = useSharedItems('material', lib.orgId);
  // Discover editions from their small catalog rows. Opening the picker
  // must not fetch a whole illustrated word list in every language.
  const listed: string[] = [];
  const needDoc = (media: ReturnType<typeof listedMedia>) => {
    if (!media) return true;
    listed.push(mediaCode(media.language));
    return false;
  };
  const own = lib.items('material').filter((it) => it.current && !it.archived &&
    needDoc(subscribedMedia(it.subscription)));
  const library = ctx.org.state?.library ?? {};
  const others = shared.rows.filter((s) => s.latest_hash && !library[followerItemId(library, s.org_id, s.item_id)] && needDoc(listedMedia(s)));
  const docs = useLibraryDocs(lib.orgId, [...own.map((it) => it.current), ...others.map((s) => s.latest_hash)], { deps: false });
  const keepKey = `${keep.join(',')}/${named.join(',')}`;
  const sets = guideSets(own.map((it) => ({ it, doc: docs.get(it.current) })), others.map((s) => ({ s, doc: docs.get(s.latest_hash) })));
  const setKeys = new Set(sets.map((s) => s.key));
  const rest: (LibraryDoc | null)[] = [
    ...own.map((it) => docs.get(it.current)).filter((d, i) => !setKeys.has(setKeyOf(originOf(own[i]!), d) ?? '')),
    ...others.map((s) => docs.get(s.latest_hash)).filter((d, i) => !setKeys.has(setKeyOf(others[i]!.org_id, d) ?? ''))
  ];
  // Documents arrive after their items: count those in, or a Bible that loads late is never counted.
  const signature = [sets.map((s) => `${s.key}:${s.members.length}`).join(), rest.length, rest.filter(Boolean).length, listed.join(','), keepKey].join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature says when they change
  const choices = useMemo(() => languageChoices(sets, rest, keep, named, listed), [signature]);
  return { sets, choices, loading: !shared.loaded };
}
