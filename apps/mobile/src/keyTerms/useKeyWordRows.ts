// The rows of key words that mean the same thing, as a screen sees them
// (docs/decisions/2026-12-07-key-words-in-rows.md): with a language open, as
// that language does, its own words in a column of their own; else as the
// organization does. Used by a word's page, its sheet over the recorder and
// Add a key word (columnsModel.ts says what each derivation does).
import { keyTermsFor, languageName, sharedKeyTerms } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { placedWords, rowIndex, TEAM, type ColumnKey } from './columnsModel';
import { sharedLanguageLabel } from './sharedLanguageNames';

export function useKeyWordRows(ctx: Ctx, languageOpen: boolean) {
  const org = ctx.org.state;
  const state = languageOpen ? ctx.language.state : null;
  const words = useMemo(() => sharedKeyTerms(org?.sharedKeyTerms), [org]);
  const terms = useMemo(() => (state ? keyTermsFor(state) : []), [state]);
  const index = useMemo(() => rowIndex(org?.sharedKeyTerms, state?.sharedLinks), [org, state]);
  const placed = useMemo(() => placedWords(words, terms), [words, terms]);
  const team = state && ctx.language.languageId ? languageName(org, ctx.language.languageId) : '';
  const name = (key: ColumnKey) => (key === TEAM ? team : sharedLanguageLabel(org, key));
  return { words, terms, index, placed, name, team };
}

export type KeyWordRows = ReturnType<typeof useKeyWordRows>;
