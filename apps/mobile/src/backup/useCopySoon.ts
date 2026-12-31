import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { reportError } from '../diagnostics/report';
import { isRecording } from '../recording/recorderState';
import { onSavedHere } from '../sync/savedHere';
import { updateKept } from './backupPhone';
import { copySoon } from './copySoonModel';

/**
 * Android's copy on the memory card follows the work as it is saved (copySoonModel.ts), besides each
 * time the app leaves the screen: part of backups' upkeep (useBackupUpkeep.ts), whatever language is
 * open, so one left with a save still to copy is copied all the same.
 */
export function useCopySoon({ actorId, signedIn }: { actorId: string; signedIn: boolean }): void {
  useEffect(() => {
    if (!signedIn || Platform.OS !== 'android') return;
    const soon = copySoon({
      update: () => { void updateKept(actorId, true).catch((e: unknown) => reportError('backup: folder', e)); },
      away: () => AppState.currentState !== 'active',
      busy: isRecording
    });
    const off = onSavedHere(soon.saved);
    return () => { off(); soon.stop(); };
  }, [actorId, signedIn]);
}
