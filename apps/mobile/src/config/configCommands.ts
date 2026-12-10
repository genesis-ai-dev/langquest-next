// Writes the configuration screens ask for by name (roles, reference
// material, question sets): each builds its payload and appends or plans it.
import { randomUUID } from 'expo-crypto';
import { commands, newCommandId, recommendReference as recommendToEveryLanguage, type EventPayloads, type EventSpec, type LanguageState, type MaterialDoc } from '@langquest-next/core';
import { indexesFor } from '../sync/indexes';
import { copyFlowSpecs } from '../flows/model';
import { defineTermInput } from '../keyTerms/model';
import { defineMaterialInput } from '../reference/materialModel';
import type { OrgHandle } from '../sync/useOrg';
import { appendOrgSpecs } from '../org/orgCommands';
import { questionSetToReviews } from '../reference/model';

/** Save a role as defined (new, or a new version of an existing one). */
export function defineRole(org: Pick<OrgHandle, 'append'>, role: EventPayloads['v1.RoleDefined']): Promise<void> {
  return org.append('v1.RoleDefined', role);
}

/** Recommend a library item to every language (core `recommendReference`; nothing when it is already). */
export function recommendReference(org: Pick<OrgHandle, 'append' | 'state'>, itemId: string): Promise<void> {
  return appendOrgSpecs(org, recommendToEveryLanguage(org.state, itemId, true));
}

/** Turn a question set into review questions: the events, and the ones that undo them. Throws what the commands refuse. */
export function planQuestionSetReviews(state: LanguageState, actorId: string, itemId: string, doc: MaterialDoc): ReturnType<typeof questionSetToReviews> {
  return questionSetToReviews(state, { commandId: newCommandId(actorId, randomUUID()), itemId, doc });
}

type CopyFlow = Parameters<typeof copyFlowSpecs>[1];
type DefineMaterial = Parameters<typeof defineMaterialInput>[0];
type TermArgs = Parameters<typeof defineTermInput>;
type Adjust = Parameters<ReturnType<typeof commands>['adjustKeyTermRendering']>[0];

/** The events that copy a flow into the language; the command id is made here. */
export function copyFlowEvents(state: LanguageState, actorId: string, c: Omit<CopyFlow, 'commandId'>): EventSpec[] {
  return copyFlowSpecs(state, { ...c, commandId: newCommandId(actorId, randomUUID()) });
}

/** A new material's id: its kind and a fresh suffix. */
export const newMaterialId = (materialKind: string): string => `${materialKind}-${randomUUID()}`;

export function defineMaterialEvents(state: LanguageState, actorId: string, c: Omit<DefineMaterial, 'commandId'>): EventSpec[] {
  return commands(state, indexesFor(state)).defineMaterial(defineMaterialInput({ ...c, commandId: newCommandId(actorId, randomUUID()) }));
}

export function setMaterialFieldsEvents(state: LanguageState, actorId: string, materialId: string, fields: Parameters<ReturnType<typeof commands>['setMaterialFields']>[0]['fields']): EventSpec[] {
  return commands(state, indexesFor(state)).setMaterialFields({ commandId: newCommandId(actorId, randomUUID()), materialId, fields });
}

export function lockMaterialEvents(state: LanguageState, actorId: string, materialId: string, locked: boolean): EventSpec[] {
  return commands(state, indexesFor(state)).lockMaterial({ commandId: newCommandId(actorId, randomUUID()), materialId, locked });
}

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

/** A new role's id. */
export const newRoleId = (): string => `role-${randomUUID()}`;
