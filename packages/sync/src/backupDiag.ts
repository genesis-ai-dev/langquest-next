import type { DiagSpec } from './diagnostics';

/**
 * Backups' field diagnostics (docs/diagnostics.md, docs/backups.md): a phone's kind, held in the
 * backup entry as nearby's is, so the web carries none of it; a recorder takes it with
 * `Diagnostics.allow`. Counts and fixed words only (decision 39): never a name, a path, a
 * password, a key or what the backup holds, and nothing that says the phone wears a disguise.
 *
 * `event`: `save` (a file), `folder` (a kept folder updated) or `restore`. `outcome` says
 * how it ended. Numbers: `ms` it took and `kdfMs` of it deriving the password's key; `bytes`
 * written or read, `parts`, `pieces`; what it held, `recordings`, `changes`, `people`; a folder's
 * `wrote`, `kept` and `removed` pieces; a restore's `own`, `teammates`, `rejected`, `already`,
 * `waiting`, `refused`, `files`, `filesAlready` and `damaged`. A save or a folder also says how many of
 * its changes it holds `unsigned`, which only their author can deliver through the web app, and with
 * any, how the `signing` went (backupSign.ts; `ok` when what is left is never signed).
 */
export const BACKUP_DIAG_SCHEMA = {
  backup: {
    n: ['ms', 'kdfMs', 'bytes', 'parts', 'pieces', 'recordings', 'changes', 'people', 'wrote', 'kept', 'removed',
      'own', 'teammates', 'rejected', 'already', 'waiting', 'refused', 'files', 'filesAlready', 'damaged', 'unsigned'],
    t: {
      event: ['save', 'folder', 'restore'],
      outcome: ['ok', 'nothing', 'wrong-password', 'no-key', 'not-a-backup', 'newer', 'unfinished', 'damaged', 'someone-else', 'no-room', 'phone-full', 'gone', 'other-backup', 'restore-first', 'key-gone', 'cancelled', 'failed'],
      signing: ['ok', 'no-key', 'no-certificate', 'failed'],
      error: 'token'
    }
  }
} as const satisfies Record<string, DiagSpec>;
