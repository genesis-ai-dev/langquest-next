// Key marks: a version older than a change of a key word's word
// (docs/decisions/2026-12-02-key-word-change-flags.md; core keyTermChanges.ts).
// Which passages a change names when it is saved, and what the screens show
// of a mark. Pure: no React, so it is tested (test/keyMarksModel.test.ts).
import { keyWordFlags, usesWordBefore, type Hlc, type KeyWordFlag, type LanguageState } from '@langquest-next/core';
import type { TermWord } from './model';
import type { WordPassage } from './wordPageModel';

/**
 * The passages a word said instead of `replacedWordId` marks: those the key
 * word's page lists with a version, less those whose newest version marked
 * a word the change leaves alone. `uses` are the versions that marked the
 * key word (`termUsedIn`), with the word each marked; `latest` a passage's
 * newest version (its line).
 */
export function passagesToMark(
  state: Pick<LanguageState, 'keyTermChanges'>,
  c: {
    termId: string;
    replacedWordId: string;
    passages: readonly Pick<WordPassage, 'unitId'>[];
    uses: readonly { takeId: string; adjustmentId?: string }[];
    latest: (unitId: string) => { takeId: string } | undefined;
  }
): string[] {
  const markOf = new Map(c.uses.map((u) => [u.takeId, u]));
  const out: string[] = [];
  for (const p of c.passages) {
    const v = c.latest(p.unitId);
    if (!v) continue;
    if (usesWordBefore(state, { termId: c.termId, replacedWordId: c.replacedWordId, mark: markOf.get(v.takeId) ?? null })) out.push(p.unitId);
  }
  return out;
}

/** Every key mark of the language, by passage: each passage's newest version is on its line (decision 147). */
export function keyMarksByPassage(
  state: Pick<LanguageState, 'keyTermChanges'> | null,
  latest: (unitId: string) => { takeId: string; hlc: Hlc } | undefined
): Map<string, KeyWordFlag[]> {
  const out = new Map<string, KeyWordFlag[]>();
  if (!state?.keyTermChanges) return out;
  for (const f of keyWordFlags(state, { latest })) out.set(f.unitId, [...(out.get(f.unitId) ?? []), f]);
  return out;
}

/** How many passages each key word has a key mark in: the badge on the word in Key Words. */
export function keyMarksByTerm(byPassage: ReadonlyMap<string, readonly KeyWordFlag[]>): Map<string, number> {
  const out = new Map<string, number>();
  for (const flags of byPassage.values()) for (const f of flags) out.set(f.termId, (out.get(f.termId) ?? 0) + 1);
  return out;
}

/** A word as a key mark shows it: written, or only said (its voice). */
export interface MarkWord {
  id: string;
  rendering: string;
  voice?: string;
  /** Why the team said it, for the word said now. */
  note?: string;
}

/** The two words of a key mark from the key word's words (`termWords`); a word not found is left out. */
export function markWords(
  flag: Pick<KeyWordFlag, 'wordId' | 'replacedWordId'>,
  words: readonly Pick<TermWord, 'id' | 'rendering' | 'voice'>[],
  noteOf: (wordId: string) => string | undefined
): { before: MarkWord | null; now: MarkWord | null } {
  const find = (id: string): MarkWord | null => {
    const cmd = id.slice(id.indexOf(':') + 1);
    const w = words.find((x) => x.id === id) ?? words.find((x) => x.id.slice(x.id.indexOf(':') + 1) === cmd);
    if (!w) return null;
    const note = noteOf(id);
    return { id, rendering: w.rendering, ...(w.voice ? { voice: w.voice } : {}), ...(note ? { note } : {}) };
  };
  return { before: find(flag.replacedWordId), now: find(flag.wordId) };
}

/**
 * The word page's rows with a key mark, for the "Older word" filter: the
 * passage's newest version is older than a change of this key word.
 */
export function olderWordRows<T extends Pick<WordPassage, 'unitId'>>(rows: readonly T[], byPassage: ReadonlyMap<string, readonly KeyWordFlag[]>, termId: string): T[] {
  return rows.filter((r) => byPassage.get(r.unitId)?.some((f) => f.termId === termId));
}

/**
 * Which marked passages "Ask to record again" asks about: those with a key
 * mark for the word and no open request to record. `asked(unitId)` says
 * whether someone was already asked to record the passage.
 */
export function toAskAgain(rows: readonly Pick<WordPassage, 'unitId'>[], asked: (unitId: string) => boolean): string[] {
  return rows.map((r) => r.unitId).filter((u) => !asked(u));
}
