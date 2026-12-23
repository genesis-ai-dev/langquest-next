// The words on Me (decision 71; the demo's simple Me). Pure, for tests.
import type { WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { waitingWords, workCount } from '../sync/uploadsModel';

/**
 * "Ready for offline": how many kept passages are on this device, in the
 * fewest words (the full picture is one tap away, on the Sync screen).
 * The simple screens say "device", not "phone" (demo ADR-040).
 */
export function offlineCount(s: { kept: number; ready: number } | null): string {
  if (!s) return t('map.me.checking');
  if (s.kept === 0) return t('map.me.noneKept');
  if (s.ready === s.kept) return t('map.me.kept', { count: s.kept });
  return t('map.me.ready', { count: s.kept, ready: formatNumber(s.ready) });
}

/**
 * Me's line for Sync and offline: what needs noticing first (refused, or work waiting to upload,
 * the sync icon's own count in the Uploads fold's words), else how ready this device is for
 * offline, or, where nothing is offered to keep (`offersOffline` false, a browser), that all is
 * uploaded. Live or offline with nothing waiting is the screen's to say, not Me's. On a phone that
 * shares nearby, recordings no teammate's phone holds come before what waits (useOnlyHereNote,
 * docs/nearby-sync-plan.md 15.5).
 */
export function meSyncLine(p: { refused: string | null; refusedEvents: number; work: WaitingWork; offline: { kept: number; ready: number } | null; offersOffline: boolean }): string {
  if (p.refused) return t('account.more.syncRefused');
  if (p.refusedEvents > 0) return t('account.sync.refusedCount', { n: p.refusedEvents });
  if (workCount(p.work) > 0) return waitingWords(p.work);
  // Not said before this device has counted: what waits may not be read yet either.
  if (!p.offersOffline && p.offline) return t('uploads.allUploaded');
  return offlineCount(p.offline);
}
