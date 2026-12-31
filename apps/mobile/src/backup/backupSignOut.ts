import { noteExpected } from '../diagnostics/report';
import { dropPendingPassword } from '../server/lock';
import { stopFolder } from './backupPhone';

/**
 * What backups leave behind at any sign-out (decisions.md 168 as amended, docs/backups.md):
 * nothing that opens a backup. A password set for backups and still waiting to become the
 * account's goes, and so does the kept folder's key: the folder stops, and the person turns it
 * on again, with their password, once signed in. The backups already saved stay where they are,
 * sealed. It never throws and never holds up the sign-out.
 */
export async function backupAfterSignOut(actorId: string): Promise<void> {
  await Promise.all([
    dropPendingPassword(actorId).catch((e: unknown) => noteExpected('backup sign-out: password', e)),
    stopFolder(actorId).catch((e: unknown) => noteExpected('backup sign-out: folder', e))
  ]);
}
