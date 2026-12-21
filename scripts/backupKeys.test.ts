import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openServerWrap, parseBackupKeys, parseBackupSecrets, wrapForServer } from '@langquest-next/core/backup';
import { nodeBackupCrypto } from '@langquest-next/sync/src/testing';

import { APP_KEY, appBackupKeys, appended, appEnvFile, newBackupKey, publicEntries, secretEntries } from './backup-keys.mjs';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const counter = (start: number) => { let n = start; return (size: number) => Buffer.from(Array.from({ length: size }, () => (n = (n * 31 + 7) & 0xff))); };

/** The server's backup keys (docs/backups.md): the app's public list and the job's private one. */
describe('the server\'s backup keys', () => {
  it('make a pair the app and the job read, and a wrap made to one opens with the other', async () => {
    const key = newBackupKey(counter(1));
    expect(key.kid).toMatch(/^b[0-9a-f]{8}$/);
    const [pub] = parseBackupKeys(key.publicEntry);
    const secrets = parseBackupSecrets(key.secretEntry);
    expect(pub!.kid).toBe(key.kid);
    expect(secrets.map((s) => s.kid)).toEqual([key.kid]);
    // The kid is the start of the public half's hash, so a new key always has a new kid.
    expect(key.kid.slice(1)).toBe(createHash('sha256').update(Buffer.from(key.publicEntry.slice(key.publicEntry.indexOf(':') + 1), 'base64url')).digest('hex').slice(0, 8));
    const crypto = nodeBackupCrypto('keys');
    const dataKey = crypto.randomBytes(32);
    const wrap = await wrapForServer(crypto, dataKey, pub!, '0'.repeat(32));
    expect(await openServerWrap(crypto, wrap, secrets, '0'.repeat(32))).toEqual(dataKey);
    expect(newBackupKey(counter(2)).kid).not.toBe(key.kid);
  });

  it('grow by one new kid at a time, refuse a malformed entry without saying it, and read the app\'s list from its plain file', () => {
    const a = newBackupKey(counter(3));
    const b = newBackupKey(counter(4));
    expect(appended('', a.publicEntry, publicEntries)).toBe(a.publicEntry);
    expect(appended(a.publicEntry, b.publicEntry, publicEntries)).toBe(`${a.publicEntry},${b.publicEntry}`);
    expect(appended(a.secretEntry, b.secretEntry, secretEntries)).toBe(`${a.secretEntry},${b.secretEntry}`);
    expect(() => appended(a.publicEntry, a.publicEntry, publicEntries)).toThrow(/already listed/);
    // A secret is never in the message, nor taken as a public key.
    expect(() => secretEntries(`${a.secretEntry}x`)).toThrow('entry 1 of the secret list is not a backup key');
    expect(() => publicEntries(a.secretEntry)).toThrow(/not a backup key/);
    expect(appBackupKeys(`A=1\n${APP_KEY}="${a.publicEntry}"\n`)).toBe(a.publicEntry);
    expect(appBackupKeys('EXPO_PUBLIC_API_URL=x\n')).toBe('');
  });

  it('in each hosted app file, when set, are public keys only', () => {
    for (const env of ['production', 'preview']) expect(() => publicEntries(appBackupKeys(read(appEnvFile(env)))), env).not.toThrow();
  });

  it('are made by a script that hands the private keys only to env-update and through pipes, never to the terminal', () => {
    const script = read('scripts/backup-key.sh');
    expect(script).toMatch(/^KEY=BACKUP_SERVER_KEYS$/m);
    expect(script).toContain('node scripts/backup-keys.mjs make | scripts/env-update.sh "$env" "$KEY"');
    expect(script).toContain('npx dotenvx get "$KEY" -f ".env.$env" --strict\nelse');
    expect(script).not.toMatch(/--plain|\$KEY"\)|echo "\$\(npx/);
    const helper = read('scripts/backup-keys.mjs');
    expect(helper).not.toMatch(/console\.log/);
    expect(helper).toContain('writeFileSync(out, `${key.publicEntry}\\n`');
  });
});
