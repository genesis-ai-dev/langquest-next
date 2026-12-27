/**
 * The UI test suite's fixture world (e2e/ui/fixture.ts, decision 95),
 * built fresh on the local server:
 *
 *   npm run ui:fixture -- --out world.json [--unwelcomed] [--second-org-features backup,nearby]
 *
 * Writes the world (ids, passages, accounts with their passwords and
 * sessions; never a service key) to --out, or prints it when there is none,
 * and says what it made. --unwelcomed leaves every account's Welcome unseen
 * (AUTH-056). --second-org-features turns features on for ORG2 alone, as staff
 * do with `npm run org-feature`: the phone flows of docs/ui-test-suite/18 and
 * 19 use them there, and ORG stays as every organization is, with them off.
 * Refuses any Supabase or Worker that is not on this machine.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildWorld, localServer, PASSAGE_KEYS } from '../e2e/ui/fixture';
import { grantFeatures, type OrgFeature } from '../e2e/ui/offline-phone';

async function main(argv: string[]) {
  const i = argv.indexOf('--out');
  const out = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && !out) throw new Error('--out needs a file name');
  const server = localServer();
  const world = await buildWorld({ welcomed: !argv.includes('--unwelcomed') });
  const f = argv.indexOf('--second-org-features');
  const features = f >= 0 ? (argv[f + 1] ?? '').split(',').filter(Boolean) as OrgFeature[] : [];
  if (f >= 0 && !features.length) throw new Error('--second-org-features needs names, as backup,nearby');
  await grantFeatures(world.org2Id, ...features);
  const json = JSON.stringify(world, null, 2);
  if (out) {
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    writeFileSync(out, json);
  } else {
    console.log(json);
  }
  const log = out ? console.log : console.error;
  log(`${world.orgName} (${world.orgId}) on ${server.url}, built in ${(world.buildMs / 1000).toFixed(1)} s`);
  log(`  Alpha ${world.languages.A.languageId} (ready, listed), Bravo ${world.languages.B.languageId} (not ready)`);
  log(`  ${world.org2Name} (${world.org2Id}): Charlie ${world.languages.C.languageId}${features.length ? `, with ${features.join(' and ')} on` : ''}`);
  log(`  Passages: ${PASSAGE_KEYS.map((k) => `${k} ${world.passages[k].ref}`).join(', ')}`);
  log(`  Accounts: ${Object.entries(world.accounts).map(([k, a]) => `${k} ${a.signInName ?? a.email}`).join(', ')}`);
  log(`  Welcome ${world.welcomed ? 'seen' : 'not yet seen'} by every account${out ? `; written to ${out}` : ''}`);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
