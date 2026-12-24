// The keys a local stack runs with when your shell gives it none of its own:
// the app Worker's nearby signing key (docs/nearby-sync-plan.md 5.12) and the
// server's backup key (docs/backups.md). Without them a local phone build
// offers neither Share nearby nor Backup, and no test could reach either.
//
// They are made here from fixed words in this public file, so they are no
// secret, and anything sealed or signed with them is open to everyone. They
// are for the local stack and its made-up accounts alone: no env file holds
// them, and scripts/localFeatureKeys.test.ts holds the hosted lists to that.
//
//   scripts/web-dev-vars.ts    gives the local Worker the private halves
//   scripts/maestro-build.mjs  gives the phone test build the public ones
//   npm run local-feature-keys prints the public halves as an env file, for a
//                              development build of your own
//                              (apps/mobile/.env.development.local)
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { newBackupKey } from './backup-keys.mjs';

/** Bytes that are the same in every checkout, so a build made on one machine works with another's Worker. */
function bytesFrom(words) {
  let drawn = 0;
  return (size) => {
    const out = Buffer.alloc(size);
    for (let at = 0; at < size; at += 32) createHash('sha256').update(`langquest local stack, not a secret: ${words} ${drawn++}`).digest().copy(out, at);
    return out;
  };
}

function nearbyKey() {
  const d = bytesFrom('nearby')(32);
  const secret = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), d]), format: 'der', type: 'pkcs8' });
  const { x } = createPublicKey(secret).export({ format: 'jwk' });
  const kid = 'k' + createHash('sha256').update(Buffer.from(x, 'base64url')).digest('hex').slice(0, 8);
  return { publicEntry: `${kid}:${x}`, jwk: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: d.toString('base64url'), x, kid }) };
}

const nearby = nearbyKey();
const backup = newBackupKey(bytesFrom('backup'));

export const LOCAL_NEARBY_PUBLIC = nearby.publicEntry;
export const LOCAL_BACKUP_PUBLIC = backup.publicEntry;

const set = (env, name) => env[name]?.trim() || undefined;

/** The Worker's halves: your shell's own pair where it gives either half of one, so the two never mix. */
export function localWorkerKeys(env = process.env) {
  const own = set(env, 'NEARBY_SIGNING_KEY') || set(env, 'NEARBY_CERT_KEYS');
  return {
    NEARBY_SIGNING_KEY: own ? set(env, 'NEARBY_SIGNING_KEY') : nearby.jwk,
    NEARBY_CERT_KEYS: own ? set(env, 'NEARBY_CERT_KEYS') : nearby.publicEntry,
    BACKUP_SERVER_KEYS: set(env, 'BACKUP_SERVER_KEYS') ?? backup.secretEntry
  };
}

/** The app's halves, for a build that talks only to a local stack: your shell's own where it gives one. */
export function localAppKeys(env = process.env) {
  return {
    EXPO_PUBLIC_NEARBY_CERT_KEYS: set(env, 'EXPO_PUBLIC_NEARBY_CERT_KEYS') ?? nearby.publicEntry,
    EXPO_PUBLIC_BACKUP_KEYS: set(env, 'EXPO_PUBLIC_BACKUP_KEYS') ?? backup.publicEntry
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  for (const [name, value] of Object.entries(localAppKeys({}))) console.log(`${name}="${value}"`);
}
