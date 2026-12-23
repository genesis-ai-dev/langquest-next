import type { Ctx } from '../shell/ctx';
import { useAccountActions } from './useAccount';
import { unsentWork } from './model';
import { useSyncStatus } from '../sync/useSyncStatus';

/** What this session could still upload from this phone; sign-out and deletion wait for it. */
export function useUnsent(ctx: Ctx): string[] {
  const status = useSyncStatus();
  const accountQueued = useAccountActions(ctx.session.actorId).filter((a) => a.status === 'queued').length;
  return unsentWork({
    refused: ctx.language.refused, pending: status.pending, uploads: status.pendingUp, work: status.work,
    orgPending: status.orgPending, orgWork: status.orgWork, accountQueued
  });
}
