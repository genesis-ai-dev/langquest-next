import { orgLanguages, type OrgState } from '@langquest-next/core';
import { useCallback, useEffect, useMemo } from 'react';
import { openLanguage } from './languages';
import { TEXT } from '../storage/savedValue';
import { useSaved } from '../storage/useSaved';

/**
 * The language this person works in (MAP-7), and so the stream open:
 * the one a screen names, else the one remembered per account and
 * organization on this device, else the organization's first.
 */
export function useWorkingLanguage(org: OrgState | null, actorId: string, orgId: string, paramLanguage: string | undefined, readsAll = false) {
  const { value: savedLanguage, change } = useSaved(`language:${actorId}:${orgId}`, TEXT);
  const setLanguage = useCallback((id: string) => change(() => id), [change]);
  const languageId = useMemo(() => openLanguage(org, actorId, { param: paramLanguage, saved: savedLanguage }, readsAll),
    [org, actorId, paramLanguage, savedLanguage, readsAll]);
  // A screen about a language makes it the one this person works in.
  useEffect(() => { if (languageId && languageId === paramLanguage && languageId !== savedLanguage) setLanguage(languageId); }, [languageId, paramLanguage, savedLanguage, setLanguage]);
  const languages = useMemo(() => orgLanguages(org), [org]);
  return { languageId, setLanguage, languages };
}
