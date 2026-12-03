// The language's key marks, by passage (keyMarksModel.ts): read from the key
// word changes, which every phone holds whole, and each passage's newest
// version on its line, so the book list and My Work need no passage's record.
import type { KeyWordFlag } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { keyMarksByPassage } from './keyMarksModel';

const NONE: ReadonlyMap<string, readonly KeyWordFlag[]> = new Map();

/** Passage -> its key marks, one for each key word whose word changed after its newest version. */
export function useKeyMarks(ctx: Ctx): ReadonlyMap<string, readonly KeyWordFlag[]> {
  const state = ctx.language.state;
  const lines = ctx.language.lines;
  return useMemo(() => {
    if (!state?.keyTermChanges) return NONE;
    return keyMarksByPassage(state, (u) => lines.get(u).latest);
  }, [state, lines]);
}
