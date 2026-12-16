// The flow events the review-flows screen writes by name (FLOW-1..4,
// decision 105): copying a flow into a language under a new command id.
// The rules are flows/model.ts's.
import { randomUUID } from 'expo-crypto';
import { newCommandId, type EventSpec, type LanguageState } from '@langquest-next/core';
import { copyFlowSpecs } from './model';

type CopyFlow = Parameters<typeof copyFlowSpecs>[1];

/** The events that copy a flow into the language; the command id is made here. */
export function copyFlowEvents(state: LanguageState, actorId: string, c: Omit<CopyFlow, 'commandId'>): EventSpec[] {
  return copyFlowSpecs(state, { ...c, commandId: newCommandId(actorId, randomUUID()) });
}
