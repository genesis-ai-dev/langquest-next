// The events the material editors write by name (ORG-8, decision 105): the
// language's own material defined, its fields set, locked or opened, a
// question set's review questions, and a library item recommended to every
// language. The rules are model.ts's and materialModel.ts's.
import { randomUUID } from 'expo-crypto';
import {
  commands, newCommandId, recommendReference as recommendToEveryLanguage,
  type EventSpec, type LanguageState, type MaterialDoc
} from '@langquest-next/core';
import { appendOrgSpecs } from '../org/orgCommands';
import { indexesFor } from '../sync/indexes';
import type { OrgHandle } from '../sync/useOrg';
import { defineMaterialInput } from './materialModel';
import { questionSetToReviews } from './model';

/** Recommend a library item to every language (core `recommendReference`; nothing when it is already). */
export function recommendReference(org: Pick<OrgHandle, 'append' | 'state'>, itemId: string): Promise<void> {
  return appendOrgSpecs(org, recommendToEveryLanguage(org.state, itemId, true));
}

/** Turn a question set into review questions: the events, and the ones that undo them. Throws what the commands refuse. */
export function planQuestionSetReviews(state: LanguageState, actorId: string, itemId: string, doc: MaterialDoc): ReturnType<typeof questionSetToReviews> {
  return questionSetToReviews(state, { commandId: newCommandId(actorId, randomUUID()), itemId, doc });
}

type DefineMaterial = Parameters<typeof defineMaterialInput>[0];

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
