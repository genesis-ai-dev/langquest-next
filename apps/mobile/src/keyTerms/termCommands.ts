// The key-term events the key-term pages write by name (TERM-1..6, decision
// 105): a new term, a take tied to terms, a spoken example, and a rendering
// adjusted. The rules are model.ts's.
import { randomUUID } from 'expo-crypto';
import { commands, newCommandId, type EventSpec, type LanguageState } from '@langquest-next/core';
import { indexesFor } from '../sync/indexes';
import { defineTermInput } from './model';

type TermArgs = Parameters<typeof defineTermInput>;

type Adjust = Parameters<ReturnType<typeof commands>['adjustKeyTermRendering']>[0];

/** A new key term: its concept, first rendering and first adjustment, under a fresh term id. */
export function defineKeyTermEvents(state: LanguageState, actorId: string, draft: TermArgs[1], unitId: TermArgs[2]): EventSpec[] {
  return commands(state, indexesFor(state)).defineKeyTerm(defineTermInput(state, draft, unitId, { commandId: newCommandId(actorId, randomUUID()), termId: `kt-${randomUUID()}` }));
}

export function linkKeyTermEvents(state: LanguageState, actorId: string, takeId: string, termIds: string[]): EventSpec[] {
  return commands(state, indexesFor(state)).linkKeyTerms({ commandId: newCommandId(actorId, randomUUID()), takeId, termIds });
}

/** A spoken example of a key term, from a recording already in the blob store (decision 207). */
export function addKeyTermAudioEvents(state: LanguageState, actorId: string, termId: string, blobHash: string, durationMs: number, wayId: string, duringTakeId?: string): EventSpec[] {
  return commands(state, indexesFor(state)).addKeyTermAudio({ commandId: newCommandId(actorId, randomUUID()), termId, blobHash, durationMs, wayId, ...(duringTakeId ? { duringTakeId } : {}) });
}

export function adjustKeyTermEvents(state: LanguageState, actorId: string, c: Omit<Adjust, 'commandId'>): EventSpec[] {
  return commands(state, indexesFor(state)).adjustKeyTermRendering({ ...c, commandId: newCommandId(actorId, randomUUID()) } as Adjust);
}
