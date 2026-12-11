// Writes the roles screen asks for by name (screens/config.tsx draws roles;
// decision 105): a role as defined, and a new role's id. The other
// configuration screens' writes are their features' own
// (flows/flowCommands.ts, reference/materialCommands.ts,
// keyTerms/termCommands.ts).
import { randomUUID } from 'expo-crypto';
import type { EventPayloads } from '@langquest-next/core';
import type { OrgHandle } from '../sync/useOrg';

/** Save a role as defined (new, or a new version of an existing one). */
export function defineRole(org: Pick<OrgHandle, 'append'>, role: EventPayloads['v1.RoleDefined']): Promise<void> {
  return org.append('v1.RoleDefined', role);
}

/** A new role's id. */
export const newRoleId = (): string => `role-${randomUUID()}`;
