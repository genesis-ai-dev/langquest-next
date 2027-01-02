import { unitAncestry } from '@langquest-next/core';
import { useEffect, useInsertionEffect, useRef } from 'react';
import { indexesFor } from '../sync/indexes';
import type { LanguageHandle } from '../sync/useLanguage';
import { nearUnits } from './passagesInMemoryModel';

/**
 * Memory holds the record of the passage on screen, those next to it, and
 * the book and chapter it sits in (their source audio), so moving on is
 * instant; the rest of the language stays on the phone (decisions.md 143).
 * Asked again whenever the passage on screen changes, once the language
 * has loaded, and once it lists the passage: a language new to this phone
 * opens empty, and only a passage it lists is fetched before the rest
 * (decisions.md 147).
 */
export function usePassagesInMemory(language: LanguageHandle, unitId: string | undefined): void {
  const stateRef = useRef(language.state);
  useInsertionEffect(() => { stateRef.current = language.state; });
  const ready = language.state !== null;
  const listed = !!unitId && !!language.state?.units[unitId];
  const { loadUnits } = language;
  useEffect(() => {
    const state = stateRef.current;
    if (!unitId || !state) return;
    loadUnits([...new Set([...nearUnits(indexesFor(state).passages, unitId), ...unitAncestry(state, unitId)])]);
  }, [unitId, ready, listed, loadUnits]);
}
