import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { reportError } from '../diagnostics/report';
import { isRecording } from '../recording/recorderState';
import type { Ctx } from '../shell/ctx';
import { updateKept } from './backupPhone.native';
import { copySoon } from './copySoonModel';

/**
 * Android's copy on the memory card follows the work as it is saved (copySoonModel.ts), besides each
 * time the app leaves the screen (useBackupUpkeep.ts). It hears a save as the count of changes waiting
 * goes up, as it also does when a language opens with work the last copy missed. Mounted beside the
 * screens (NearbyWhileOpen.native.tsx).
 */
export function useCopySoon(ctx: Ctx): void {
  const { actorId } = ctx.session;
  const { syncStatus } = ctx.language;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const soon = copySoon({
      update: () => { void updateKept(actorId, true).catch((e: unknown) => reportError('backup: folder', e)); },
      away: () => AppState.currentState !== 'active',
      busy: isRecording
    });
    let waiting = 0;
    const heard = () => {
      const { pending } = syncStatus.get();
      if (pending > waiting) soon.saved();
      waiting = pending;
    };
    heard();
    const off = syncStatus.subscribe(heard);
    return () => { off(); soon.stop(); };
  }, [actorId, syncStatus]);
}
