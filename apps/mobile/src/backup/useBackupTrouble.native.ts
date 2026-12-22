import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { useFocus } from '../nearby/useNearby.native';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { keptTrouble } from './backupModel';
import { backupOrgsHere, BACKUPS_BUILT, keptFolder, lookAtKept, readRecords } from './backupPhone.native';

/**
 * Me's word that the kept copy could not be written (docs/backups.md): the card is out, or full, its
 * folder was renamed or removed, or the copy stopped by itself. It
 * was said only inside the Backup fold, which nobody opens while they trust the copy to
 * update by itself. Refused work comes before it, and what waits to send after. Null when all is
 * well, or no copy is kept. Read when Me opens, is focused again, or the app comes back.
 */
export function useBackupTrouble(ctx: Ctx): string | null {
  const { actorId } = ctx.session;
  const [line, setLine] = useState<string | null>(null);
  const read = useCallback(() => {
    const say = async () => {
      const kept = BACKUPS_BUILT && (await backupOrgsHere(actorId, null)).length > 0 ? await keptFolder(actorId) : null;
      setLine(kept?.lost ? t('backup.line.stopped') : kept?.on ? keptTrouble(await readRecords(actorId), Platform.OS === 'android' ? 'card' : 'folder') : null);
      return !!kept?.on;
    };
    void (async () => {
      if (await say() && await lookAtKept(actorId)) await say();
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
