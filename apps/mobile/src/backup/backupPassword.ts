import { checkPassword, lockWays, setPasswordHere, type Checked } from '../server/lock';

/**
 * The password a backup is sealed with (docs/backups.md, decision 168 as amended), as Backup's
 * sheet asks for it: checked on the phone against the person's password wrap, or set here where
 * they have none. The lock itself is the server folder's (decisions.md 105).
 */

/** Has this person a password wrap here, or only a pattern, or nothing? */
export async function hasPasswordHere(actorId: string): Promise<boolean> {
  return (await lockWays(actorId)).includes('password');
}

export function checkBackupPassword(actorId: string, password: string): Promise<Checked> {
  return checkPassword(actorId, password);
}

/** `forAccount`: the account has no password either, so this one becomes it when the phone is next online. */
export function setBackupPassword(actorId: string, address: string, password: string, forAccount: boolean): Promise<Checked> {
  return setPasswordHere(actorId, address, password, forAccount);
}
