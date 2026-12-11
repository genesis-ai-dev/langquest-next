// The blue checks of the organizations a screen shows (decisions.md 173), read
// from what the phone knows (orgBadges.ts) and asked of the server when stale.
import { useEffect, useSyncExternalStore } from 'react';
import { orgBadgeOf, orgBadgesVersion, refreshOrgBadges, subscribeOrgBadges, type OrgBadge } from './orgBadges';

export type { OrgBadge } from './orgBadges';

/** The blue check of one organization, or null. */
export function useOrgBadge(orgId: string | null | undefined): OrgBadge | null {
  useSyncExternalStore(subscribeOrgBadges, orgBadgesVersion);
  useEffect(() => { refreshOrgBadges([orgId]); }, [orgId]);
  return orgBadgeOf(orgId);
}
