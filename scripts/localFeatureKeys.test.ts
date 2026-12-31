import { readdirSync, readFileSync } from 'node:fs';
import { newDataKey, openServerWrap, parseBackupKeys, parseBackupSecrets, wrapForServer } from '@langquest-next/core/backup';

import { nodeBackupCrypto } from '../packages/sync/src/testing/backupCrypto';
import { nearbySigner, parseCertKeys, subtleVerify } from '../apps/web/worker/nearbyKeys';
import { appBackupKeys } from './backup-keys.mjs';
import { LOCAL_BACKUP_PUBLIC, LOCAL_NEARBY_PUBLIC, localAppKeys, localWorkerKeys } from './local-feature-keys.mjs';

/**
 * The local stack's own nearby and backup keys (scripts/local-feature-keys.mjs). Anyone can work them out
 * from the repository, so the first thing held here is that nothing hosted ever trusts them: a
 * phone that sealed a backup to this one would hand its work to whoever finds the card.
 */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

describe('the local stack\'s keys', () => {
  it('are in no hosted environment: neither the app\'s lists, the Worker\'s, nor what EAS builds with', () => {
    const files = [
      ...readdirSync(new URL('../apps/mobile', import.meta.url)).filter((n) => n.startsWith('.env.') && !n.endsWith('.local') && !n.endsWith('.keys')).map((n) => `apps/mobile/${n}`),
      'apps/web/wrangler.jsonc', 'apps/mobile/eas.json', 'apps/mobile/app.json'
    ];
    expect(files).toContain('apps/mobile/.env.production');
    for (const file of files) for (const entry of [LOCAL_BACKUP_PUBLIC, LOCAL_NEARBY_PUBLIC]) {
      const [kid, key] = entry.split(':') as [string, string];
      expect(read(file).includes(key), `${file} trusts the local ${kid}`).toBe(false);
      expect(read(file).includes(`${kid}:`), `${file} names the local ${kid}`).toBe(false);
    }
    expect(appBackupKeys(read('apps/mobile/.env.production'))).not.toBe('');
  });

  it('are given to the phone test build and the local Worker, and to no other build', () => {
    const users = readdirSync(new URL('.', import.meta.url)).filter((n) => /\.(mjs|ts|sh)$/.test(n) && !n.endsWith('.test.ts') && read(`scripts/${n}`).includes('./local-feature-keys.mjs'));
    expect(users.sort()).toEqual(['maestro-build.mjs', 'web-dev-vars.ts']);
  });

  it('are two halves of one pair: the server opens what a phone sealed, and phones trust what the Worker signed', async () => {
    const worker = localWorkerKeys({});
    const app = localAppKeys({});
    const crypto = nodeBackupCrypto('local-keys');
    const dataKey = newDataKey(crypto);
    const [key] = parseBackupKeys(app.EXPO_PUBLIC_BACKUP_KEYS);
    const wrap = await wrapForServer(crypto, dataKey, key!, 'a'.repeat(32));
    expect(await openServerWrap(crypto, wrap, parseBackupSecrets(worker.BACKUP_SERVER_KEYS), 'a'.repeat(32))).toEqual(dataKey);

    const signer = await nearbySigner(worker.NEARBY_SIGNING_KEY, worker.NEARBY_CERT_KEYS);
    const message = new TextEncoder().encode('a certificate');
    const trusted = parseCertKeys(app.EXPO_PUBLIC_NEARBY_CERT_KEYS).get(signer!.kid);
    expect(await subtleVerify(trusted!, message, await signer!.sign(message))).toBe(true);
  });

  it('give way to a pair of your own, and never mix one half of it with theirs', () => {
    expect(localWorkerKeys({ BACKUP_SERVER_KEYS: 'mine' }).BACKUP_SERVER_KEYS).toBe('mine');
    expect(localWorkerKeys({ NEARBY_SIGNING_KEY: 'mine' })).toMatchObject({ NEARBY_SIGNING_KEY: 'mine', NEARBY_CERT_KEYS: undefined });
    expect(localWorkerKeys({ NEARBY_CERT_KEYS: 'mine' })).toMatchObject({ NEARBY_SIGNING_KEY: undefined, NEARBY_CERT_KEYS: 'mine' });
    expect(localAppKeys({ EXPO_PUBLIC_BACKUP_KEYS: 'mine' })).toEqual({ EXPO_PUBLIC_BACKUP_KEYS: 'mine', EXPO_PUBLIC_NEARBY_CERT_KEYS: LOCAL_NEARBY_PUBLIC });
  });
});
