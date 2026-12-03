// What waits to upload, as the sync icon, Sync's Uploads fold and Me's line say it
// (docs/decisions/2026-12-03-the-sync-cloud-alone-says-what-waits-to-upload.md). Pure. What Sync's Uploads fold lists is uploadListsModel.ts.
import type { WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';

/**
 * What waits to upload on this device, as people count their work
 * (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): the open language's passages and
 * things done (`work`, waitingWork.ts in the sync package), the organization's things done, and
 * the organization's other languages', whose work waits on this device until each is next open.
 * The sync icon, Sync's Uploads fold and Me's line all count this.
 */
export function waitingHere(s: { work: WaitingWork; orgWork: number }, elsewhere: readonly { work: WaitingWork }[] = []): WaitingWork {
  let { passages, teammates, other } = s.work;
  other += s.orgWork;
  for (const e of elsewhere) { passages += e.work.passages; teammates += e.work.teammates; other += e.work.other; }
  return { passages, teammates, other };
}

/** How much waits in all: the sync icon's number. */
export const workCount = (w: WaitingWork): number => w.passages + w.teammates + w.other;

/**
 * What waits, as Sync's Uploads fold and Me's sync line say it, adding up to the sync
 * icon's number: "3 passages waiting to upload", "2 changes waiting to upload" for things done
 * about no passage, or both, "3 passages and 1 other change waiting to upload". Passages held
 * here for teammates are among the passages, and said after: "(1 for teammates)", or "(for
 * teammates)" when every passage waiting is theirs.
 */
export function waitingWords(w: WaitingWork): string {
  const passages = w.passages + w.teammates;
  const words = passages > 0 && w.other > 0 ? t('uploads.barBoth', { count: w.other, passages: t('reports.counts.passages', { count: passages }) })
    : passages > 0 ? t('uploads.barPassages', { count: passages })
    : t('uploads.barChanges', { count: w.other });
  if (w.teammates === 0) return words;
  return w.teammates === passages ? t('uploads.allForTeammates', { words }) : t('uploads.forTeammates', { words, count: w.teammates });
}

/** A device is offline only when the language says so; unknown (null) is not offline. */
export function isOffline(online: boolean | null): boolean {
  return online === false;
}

/** The organization's other languages (decisions.md 166): pending streams of this person that are not the open language, the organization stream or another organization's. */
export function elsewhereStreams(streams: readonly { orgId: string; streamId: string }[], orgId: string, open: string | null, orgStream: string): string[] {
  return streams.filter((s) => s.orgId === orgId && s.streamId !== open && s.streamId !== orgStream).map((s) => s.streamId);
}
