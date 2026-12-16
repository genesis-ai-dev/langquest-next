// Switch Organization's rows: the organizations this account belongs to, as
// the server lists them (my_organizations_v2), and Restore for a removed one
// that is not open here (docs/decisions/2026-12-03-an-admin-removes-an-organization.md).
import { removeOrganization, restoreOrganization } from '../server/account';
import { RpcError } from '../session/authOutcome';

export type OrgRow = {
  org_id: string; name: string;
  /** Who removed it and when (ISO), when it is removed (`v1.OrgRemoved`); absent in lists saved before. */
  removed?: { by: string; byName: string | null; at: string } | null;
  /** May this account restore it (an Organization Admin)? */
  mayRestore?: boolean;
};

export type ServerOrgRow = { org_id: string; name: string; removed_by?: string | null; removed_by_name?: string | null; removed_at?: string | null; may_restore?: boolean | null };

/** A row as the server sends it, in the app's shape. */
export function orgRowOf(r: ServerOrgRow): OrgRow {
  return {
    org_id: r.org_id, name: r.name,
    removed: r.removed_by && r.removed_at ? { by: r.removed_by, byName: r.removed_by_name ?? null, at: r.removed_at } : null,
    mayRestore: !!r.may_restore
  };
}

/** Restore a removed organization from Switch Organization. Throws the server's refusal. */
export async function restoreOrg(orgId: string): Promise<void> {
  const { error } = await restoreOrganization(orgId);
  if (error) throw new RpcError(error);
}

/** Remove an organization from Switch Organization's bin. Throws the server's refusal. */
export async function removeOrg(orgId: string): Promise<void> {
  const { error } = await removeOrganization(orgId);
  if (error) throw new RpcError(error);
}
