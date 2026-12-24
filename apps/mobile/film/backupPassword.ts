// The filming build's stand-in for src/backup/backupPassword.ts (film/README.md): a browser keeps no lock to check a
// password against, so the film's phone takes the one that is typed. A backup it opens is really opened with it.
import type { Checked, Stretching } from '../src/server/lock';

const STEP_MS = 90;
const STEPS = 12;

export async function hasPasswordHere(_actorId: string): Promise<boolean> { return true; }

export async function checkBackupPassword(_actorId: string, password: string, progress?: Stretching): Promise<Checked> {
  for (let i = 1; i <= STEPS; i++) {
    await new Promise((r) => setTimeout(r, STEP_MS));
    progress?.(i, STEPS);
  }
  return password ? { kind: 'ok' } : { kind: 'wrong' };
}

export async function setBackupPassword(_actorId: string, _address: string, password: string, _forAccount: boolean, progress?: Stretching): Promise<Checked> {
  return checkBackupPassword(_actorId, password, progress);
}
