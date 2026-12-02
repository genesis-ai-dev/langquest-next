import { useSyncExternalStore } from 'react';
import { nearbyTransferFor, onNearbySave } from './nearbySave.native';
import { transferMoving } from './nearbySaveModel';

/**
 * Whether files are coming from a teammate's phone now, in this language (2026-11-30): a session of the quiet room under
 * way that has brought at least one. A book still waiting for its files then says they are coming, not that it waits.
 */
export function useTeammateMoving(orgId: string, languageId: string): boolean {
  return useSyncExternalStore(onNearbySave, () => transferMoving(nearbyTransferFor(orgId, languageId)));
}
