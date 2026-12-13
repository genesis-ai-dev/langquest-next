// Writes to the organization's stream that screens ask for by name. Core
// builds each event (packages/core/src/orgCommands.ts), the same way for
// the admin API and the library seed; these append what it returns, which
// is nothing when nothing would change.
import * as core from '@langquest-next/core';
import type { License, OrgEventSpec } from '@langquest-next/core';
import type { OrgHandle } from '../sync/useOrg';
import type { OrgOp } from './orgAdmin';

type Org = Pick<OrgHandle, 'append' | 'state'>;

/** Append org event specs in order. */
export async function appendOrgSpecs(org: Pick<OrgHandle, 'append'>, specs: readonly OrgEventSpec[]): Promise<void> {
  for (const s of specs) await org.append(s.type, s.payload as never);
}

/** Link a language to a language-list entry: its code and languoid. */
export function linkLanguageCode(org: Org, languageId: string, picked: { code: string; id: string }): Promise<void> {
  return appendOrgSpecs(org, core.setLanguageCode(org.state, languageId, picked.code, picked.id));
}

/** Unlink a language from the language list; it keeps `code` (languoidRequestModel.ts: LangQuest declined its languoid). */
export function unlinkLanguageCode(org: Org, languageId: string, code: string): Promise<void> {
  return appendOrgSpecs(org, core.setLanguageCode(org.state, languageId, code, null));
}

/** Open the organization's license further. */
export function setOrgLicense(org: Org, license: License): Promise<void> {
  return appendOrgSpecs(org, core.setOrgLicense(org.state, license));
}

export function renameOrg(org: Org, name: string): Promise<void> {
  return appendOrgSpecs(org, core.renameOrg(org.state, name));
}

/** Remove the organization (true) or restore it (false). Nothing is deleted. */
export function setOrgRemoved(org: Org, removed: boolean): Promise<void> {
  return appendOrgSpecs(org, core.setOrgRemoved(org.state, removed));
}

/** Remove a language (true) or restore it (false). Nothing is deleted. */
export function setLanguageRemoved(org: Org, languageId: string, removed: boolean): Promise<void> {
  return appendOrgSpecs(org, core.setLanguageRemoved(org.state, languageId, removed));
}

export function renameLanguage(org: Org, languageId: string, name: string): Promise<void> {
  return appendOrgSpecs(org, core.renameLanguage(org.state, languageId, name));
}

/** Append membership operations in order (a change, or its undo). */
export async function appendOrgOps(org: Pick<OrgHandle, 'append'>, ops: readonly OrgOp[]): Promise<void> {
  for (const op of ops) await org.append(op.type, op.payload as never);
}
