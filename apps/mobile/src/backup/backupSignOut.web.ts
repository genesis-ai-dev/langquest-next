/**
 * What backups leave behind at a sign-out (backupSignOut.ts) on the web: nothing to drop. A
 * browser keeps no backup password and no folder key.
 */
export async function backupAfterSignOut(_actorId: string): Promise<void> {}
