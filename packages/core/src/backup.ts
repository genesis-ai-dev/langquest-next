/**
 * The backup entry (docs/backups.md): a backup file's bytes, its seal and what a restore writes.
 * Absent from `index.ts`, as the nearby entry is: the web app opens no backup, and its bundle
 * carries every module an entry names. The Worker reads a header through it, and phones and the
 * server's job everything.
 */
export * from './backupFormat';
export * from './backupSeal';
export * from './backupRestore';
