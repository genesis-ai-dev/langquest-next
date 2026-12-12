// The open language's choices of what downloads, for screens and for the
// passes that fetch ahead (sync/contentChoice.ts): the remembered choice, each
// kept passage's own, and what the admins offer (core `contentTypeOffered`:
// the organization's switch and the language's). A type the admins turned
// off is fetched for no passage, whatever a person chose before.
import { choiceIncludes, choiceOfUnit, CONTENT_TYPES, contentTypeOffered, NO_CHOICE, type ContentChoice, type ContentTypeId, type KeptChoices } from '@langquest-next/core';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { contentChoices, onContentChoice, rememberChoice } from './contentChoice';

export interface ContentChoiceNow {
  /** False until the phone's choices are read: until then every type follows its start. */
  ready: boolean;
  /** The choice the next list starts from. */
  remembered: ContentChoice;
  kept: KeptChoices | null;
  /** Do the admins offer this type to phones? */
  offered: (type: ContentTypeId) => boolean;
  /** Does this kept passage take this type, or this item of it, along? */
  includes: (unitId: string, type: ContentTypeId, itemId?: string) => boolean;
  remember: (choice: ContentChoice) => void;
}

export function useContentChoice(ctx: Ctx): ContentChoiceNow {
  const { orgId, languageId } = ctx.language;
  const now = useSyncExternalStore(onContentChoice, () => (orgId && languageId ? contentChoices(orgId, languageId) : null));
  const org = ctx.org.state;
  const state = ctx.language.state;
  // The language's state changes many times a second while it syncs; the switches seldom do. What reads them (the
  // passes that fetch ahead) is told only when one changes.
  const on = CONTENT_TYPES.filter((type) => contentTypeOffered(org, state, type.id)).map((type) => type.id).join(' ');
  const offered = useCallback((type: ContentTypeId) => on.split(' ').includes(type), [on]);
  const remember = useCallback((choice: ContentChoice) => { if (orgId && languageId) rememberChoice(orgId, languageId, choice); }, [orgId, languageId]);
  return useMemo(() => ({
    ready: now !== null,
    remembered: now?.choice ?? NO_CHOICE,
    kept: now?.kept ?? null,
    offered,
    includes: (unitId, type, itemId) => offered(type) && choiceIncludes(choiceOfUnit(now?.kept, now?.choice, unitId), type, itemId),
    remember
  }), [now, offered, remember]);
}
