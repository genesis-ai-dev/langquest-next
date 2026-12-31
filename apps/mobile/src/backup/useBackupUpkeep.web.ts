/**
 * Backups' upkeep (useBackupUpkeep.ts) on the web: none. A browser saves no backup and keeps no
 * folder (decision 11), so there is nothing to keep up, and none of the phone's code is in the
 * web app's first visit.
 */
export function useBackupUpkeep(_props: { actorId: string; signedIn: boolean }): void {}
