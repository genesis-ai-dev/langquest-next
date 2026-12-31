import { useEffect } from 'react';
import { tellSaves } from './savedHere';
import type { LanguageHandle } from './useLanguage';

/** The open language says when work was saved on this phone (savedHere.ts). */
export function useTellSavedHere({ syncStatus }: LanguageHandle): void {
  useEffect(() => tellSaves(syncStatus), [syncStatus]);
}
