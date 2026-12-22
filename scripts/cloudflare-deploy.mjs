// Deploy one Worker's code and public vars. Secrets are not part of a
// deploy: `npm run secrets -- production` sets them on the Worker, where they stay
// across deploys, and wrangler refuses a deploy while one listed in
// secrets.required is missing. So no build needs a private key
// (docs/environments.md). On Workers Builds, Cloudflare's own token is used;
// locally, the langquest-email profile is.
//
//   node scripts/cloudflare-deploy.mjs apps/web/wrangler.jsonc
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Wrangler's auth arguments: none on Workers Builds, the local profile otherwise. */
export const authArgs = (workersCi = process.env.WORKERS_CI === '1') =>
  workersCi ? [] : ['--profile', 'langquest-email'];

/** Wrangler's config arguments; `--env=` is the file's top level, whatever CLOUDFLARE_ENV says in the shell. */
export const targetArgs = (config) => ['-c', config, '--env='];

/** Wrangler arguments for one deploy. */
export function deployArgs({ config, workersCi }) {
  return ['deploy', ...targetArgs(config), ...authArgs(workersCi)];
}

function main() {
  const [config, ...rest] = process.argv.slice(2);
  if (!config || rest.length) {
    console.error('usage: node scripts/cloudflare-deploy.mjs <wrangler.jsonc>');
    process.exit(2);
  }
  const args = deployArgs({ config, workersCi: process.env.WORKERS_CI === '1' });
  const status = spawnSync('npx', ['wrangler', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1;
  if (status !== 0) {
    console.error(`x deploy failed. If a required secret is missing: npm run secrets -- production`);
  }
  process.exit(status);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
