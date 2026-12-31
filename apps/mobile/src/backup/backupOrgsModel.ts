// i18n-ignore-file: no words shown to people.
/** The organizations a backup holds: this person's, where staff turned backups on. In a file of its own for the web app, which only uploads backups. */
export function backupOrgs(features: Record<string, readonly string[]> | null): string[] {
  return features ? Object.entries(features).filter(([, f]) => f.includes('backup')).map(([org]) => org).sort() : [];
}
