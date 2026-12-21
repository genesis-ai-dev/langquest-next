import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { useFocus } from '../nearby/useNearby.native';
import type { Ctx } from '../shell/ctx';
import { keptTrouble } from './backupModel';
import { backupOrgsHere, BACKUPS_BUILT, keptFolder, readRecords } from './backupPhone.native';

/**
 * Me's word that the kept copy could not be written (docs/backups.md): the card is out, or full. It
 * was said only inside the Backup fold, which nobody opens while they trust the copy to
 * update by itself. Refused work comes before it, and what waits to send after. Null when all is
 * well, or no copy is kept. Read when Me opens, is focused again, or the app comes back.
 */
export function useBackupTrouble(ctx: Ctx): string | null {
  const { actorId } = ctx.session;
  const [line, setLine] = useState<string | null>(null);
  const read = useCallback(() => {
    void (async () => {
      const kept = BACKUPS_BUILT && !!(await keptFolder(actorId))?.on && (await backupOrgsHere(actorId, null)).length > 0;
      setLine(kept ? keptTrouble(await readRecords(actorId), Platform.OS === 'android' ? 'card' : 'folder') : null);
    })().catch((e: unknown) => noteExpected('backup: trouble', e));
  }, [actorId]);
  useFocus(read);
  useEffect(() => {
    read();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') read(); });
    return () => sub.remove();
  }, [read]);
  return ctx.language.refused || ctx.language.refusedEvents > 0 ? null : line;
}
