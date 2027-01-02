import { useEffect, useInsertionEffect, useRef } from 'react';
import { leaveThisDevice } from '../account/accountAuth';
import { useUnsent } from '../account/useUnsent';
import { unsentAfterSaves } from '../account/unsentAfterSaves';
import type { Ctx } from '../shell/ctx';
import { HANDS_OVER } from '../sync/handOver';
import { setSignOutForLock } from './appLock';

/**
 * The app lock's Forgot? (decisions.md 253) leaves as Sign Out does, from the
 * open organization: unsent work is handed over and sent as them later
 * (decision 60), and the sign-in stays locked for their return (168).
 */
export function useAppLockSignOut(ctx: Ctx): void {
  const waiting = useUnsent(ctx);
  const latest = useRef({ ctx, handsOver: false });
  useInsertionEffect(() => { latest.current = { ctx, handsOver: HANDS_OVER && waiting.length > 0 }; });
  useEffect(() => {
    setSignOutForLock(async () => {
      const { ctx: now, handsOver } = latest.current;
      const { orgId, languageId, blobs } = now.language;
      // A change shown a moment ago may still be on its way to disk: it is handed over too (LAN-540).
      const late = !handsOver && await unsentAfterSaves({ actorId: now.session.actorId, org: now.org, language: now.language });
      await leaveThisDevice(now.session.actorId, handsOver || late, { orgId, languageId, unsent: blobs.unsent, orgUnsent: now.org.unsentFiles });
    });
    return () => setSignOutForLock(null);
  }, []);
}
