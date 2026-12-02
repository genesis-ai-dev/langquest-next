import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lockFailureCode } from '../src/shell/orientationModel';

/** As Expo's CodedError arrives from a store build: the code from a renamed class. */
function codedError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

describe('a failed portrait lock on Android (LAN-360)', () => {
  it('says no activity was there, and in which app state', () => {
    const e = codedError('The current activity is no longer available', 'ERR_XY9');
    expect(lockFailureCode(e, 'background')).toBe('lock_no_activity_background');
    expect(lockFailureCode(e, 'active')).toBe('lock_no_activity_active');
  });

  it('says Android refused the lock when an activity was there', () => {
    expect(lockFailureCode(codedError('Could not apply the lock', 'ERR_XY9'), 'active')).toBe('lock_refused_active');
  });

  it('gives a fixed code where the native code is only a renamed class', () => {
    const e = codedError('The current activity is no longer available', 'ERR_XY9');
    expect(lockFailureCode(e, 'active')).not.toContain('XY9');
    expect(lockFailureCode(codedError('Could not apply the lock', 'ERR_AB1'), 'active')).not.toContain('AB1');
  });

  it('keeps the code to the alphabet diagnostics accept, whatever the state', () => {
    for (const state of [null, undefined, '', 'Not A State!', 'unknown']) {
      const code = lockFailureCode(new Error('x'), state);
      expect(code).toBe('lock_refused_unknown');
      expect(code).toMatch(/^[A-Za-z0-9_]{1,40}$/);
    }
    expect(lockFailureCode('no activity', 'inactive')).toBe('lock_no_activity_inactive');
    expect(lockFailureCode({}, 'active')).toBe('lock_refused_active');
  });

  // The web's first visit has a few hundred bytes to spare (scripts/export-web.mjs): a browser never
  // locks, so the lock, its failure codes and the native module stay out of it.
  it('leaves the lock and its codes out of the web app', () => {
    const web = readFileSync(join(__dirname, '../src/shell/orientation.web.ts'), 'utf8');
    expect(web).toContain('export function lockPhonesToPortrait(): void {}');
    expect(web).not.toMatch(/\bimport\b|\brequire\(/);
  });
});
