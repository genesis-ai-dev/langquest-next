import type { WaitingWork } from '@langquest-next/sync';
import type { Ctx } from '../shell/ctx';
import { isOffline, waitingHere } from './uploadsModel';
import { useSyncStatus } from './useSyncStatus';
import { useWaitingElsewhere } from './useWaitingElsewhere';

/** What waits to upload on this device as people count their work, whether it is offline, and whether a file is going up this moment (decisions.md 166). */
export function useUploadState(ctx: Ctx): { work: WaitingWork; offline: boolean; moving: boolean } {
  const status = useSyncStatus();
  const work = waitingHere(status, useWaitingElsewhere(ctx));
  const offline = isOffline(ctx.language.online);
  return { work, offline, moving: !offline && status.uploading.size > 0 };
}
