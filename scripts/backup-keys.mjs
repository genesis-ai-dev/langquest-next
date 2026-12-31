// The server's backup keys (docs/backups.md): phones seal each backup's data key
// to the public halves, EXPO_PUBLIC_BACKUP_KEYS in apps/mobile/.env.<env>, and
// the job that opens an uploaded backup holds the private halves,
// BACKUP_SERVER_KEYS in the encrypted .env.<env>. Both are lists,
// `kid:base64url,...`: a rotation appends, so a backup sealed under an old key
// still opens, and a retired kid stays listed while backups made under it may
// exist (a card can sit in a drawer for years).
//
//   node scripts/backup-keys.mjs make <old secret list on stdin>     the new secret list on stdout; the public entry in $BACKUP_PUBLIC_OUT
//   node scripts/backup-keys.mjs append <environment> <kid:public>  the app's longer list on stdout
//
// scripts/backup-key.sh runs both. The private halves pass only through pipes.
import { createHash, createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APP_KEY = 'EXPO_PUBLIC_BACKUP_KEYS';
export const SECRET_KEY = 'BACKUP_SERVER_KEYS';
export const appEnvFile = (environment) => `apps/mobile/.env.${environment}`;

/** X25519's public key (32 bytes) and ML-KEM-768's encapsulation key (1184), base64url. */
const PUBLIC = /^b[0-9a-f]{8}:[A-Za-z0-9_-]{1622}$/;
/** X25519's secret (32 bytes) and ML-KEM-768's seed (64), base64url. */
const SECRET = /^b[0-9a-f]{8}:[A-Za-z0-9_-]{128}$/;

function entries(list, pattern, what) {
  const out = (list ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  // Never the entry itself in the message: it may be a secret.
  for (const [i, e] of out.entries()) if (!pattern.test(e)) throw new Error(`entry ${i + 1} of the ${what} is not a backup key`);
  const kids = out.map((e) => e.slice(0, e.indexOf(':')));
  if (new Set(kids).size !== kids.length) throw new Error(`the ${what} names a kid twice`);
  return out;
}

export const publicEntries = (list) => entries(list, PUBLIC, 'public list');
export const secretEntries = (list) => entries(list, SECRET, 'secret list');

/** A new key pair, its kid the start of its public half's hash, so a new key always has a new kid. */
export function newBackupKey(random = randomBytes) {
  const x = random(32);
  const seed = random(64);
  const xPublic = Buffer.from(createPublicKey(createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), x]), format: 'der', type: 'pkcs8' }))
    .export({ format: 'jwk' }).x, 'base64url');
  const ek = createPublicKey(createPrivateKey({ key: seed, format: 'raw-seed', asymmetricKeyType: 'ml-kem-768' })).export({ format: 'raw-public' });
  const pub = Buffer.concat([xPublic, ek]);
  const kid = 'b' + createHash('sha256').update(pub).digest('hex').slice(0, 8);
  return { kid, publicEntry: `${kid}:${pub.toString('base64url')}`, secretEntry: `${kid}:${Buffer.concat([x, seed]).toString('base64url')}` };
}

/** The list with one more entry; its kid must be new. */
export function appended(list, entry, parse) {
  const old = parse(list);
  parse(entry);
  const kid = entry.slice(0, entry.indexOf(':'));
  if (old.some((e) => e.startsWith(`${kid}:`))) throw new Error(`kid ${kid} is already listed`);
  return [...old, entry].join(',');
}

/** The app's list in one of its plain env files; '' when the file has none yet. */
export function appBackupKeys(envText) {
  const m = new RegExp(`^${APP_KEY}=(.*)$`, 'm').exec(envText);
  return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2') : '';
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [command, environment, entry] = process.argv.slice(2);
  if (command === 'make') {
    const out = process.env.BACKUP_PUBLIC_OUT;
    if (!out) throw new Error('set BACKUP_PUBLIC_OUT to the file the public entry goes to');
    const old = readFileSync(0, 'utf8').trim();
    const key = newBackupKey();
    writeFileSync(out, `${key.publicEntry}\n`, { mode: 0o600 });
    process.stdout.write(`${appended(old, key.secretEntry, secretEntries)}\n`);
  } else if (command === 'append' && environment && entry) {
    const root = fileURLToPath(new URL('..', import.meta.url));
    process.stdout.write(`${appended(appBackupKeys(readFileSync(`${root}/${appEnvFile(environment)}`, 'utf8')), entry, publicEntries)}\n`);
  } else {
    console.error('usage: node scripts/backup-keys.mjs make | append <environment> <kid:public>');
    process.exit(2);
  }
}
