// Deploy one Worker's code and public vars. Secrets are not part of a
// deploy: `npm run secrets -- production` sets them on the Worker, where they stay
// across deploys, and wrangler refuses a deploy while one listed in
// secrets.required is missing. So no build needs a private key
// (docs/environments.md). On Workers Builds, Cloudflare's own token is used;
// locally, the langquest-email profile is.
//
// The app's Worker goes live first, and then its job runner's image (about
// 200 MB) goes to Cloudflare's registry. When the registry does not answer in
// time, Workers Builds deploys again, or the jobs would keep the old image
// until the next merge (docs/cloudflare.md, "The job runner").
//
//   node scripts/cloudflare-deploy.mjs apps/web/wrangler.jsonc
import { spawn, spawnSync } from 'node:child_process';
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

/** How often Workers Builds runs one deploy, and the wait before each time after the first. */
export const TRIES = 3;
export const WAIT_MS = [20_000, 60_000];

/**
 * Whether a failed deploy failed only because the registry did not take the
 * image: Docker's words for a connection that timed out, broke or got a 5xx.
 * A refused key, a build error or a missing secret fails the same way again.
 */
export function registryFailed(output) {
  return output.split('\n').some((line) => /registry\.cloudflare\.com/.test(line)
    && /timeout|timed out|deadline exceeded|connection (reset|refused)|broken pipe|unexpected EOF|: EOF|\b5\d\d\b (Internal|Bad Gateway|Service|Gateway)|unexpected status[^:]*: 5\d\d/i.test(line));
}

/** Runs `deploy` until it passes, fails for another reason than the registry, or has run TRIES times; its last status. */
export async function deployWithTries(deploy, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let n = 1; ; n += 1) {
    const { status, output } = await deploy();
    if (status === 0 || n === TRIES || !registryFailed(output)) return status;
    console.error(`! Cloudflare's registry did not take the image (try ${n} of ${TRIES}). The Worker's code is live; the image goes again in ${WAIT_MS[n - 1] / 1000} s.`);
    await wait(WAIT_MS[n - 1]);
  }
}

/** Runs Wrangler, shows its output as it comes, and keeps it. */
const runKept = (args) => new Promise((done) => {
  const child = spawn('npx', ['wrangler', ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) from.on('data', (d) => { to.write(d); output += d; });
  child.on('error', (e) => done({ status: 1, output: String(e) }));
  child.on('close', (code) => done({ status: code ?? 1, output }));
});

async function main() {
  const [config, ...rest] = process.argv.slice(2);
  if (!config || rest.length) {
    console.error('usage: node scripts/cloudflare-deploy.mjs <wrangler.jsonc>');
    process.exit(2);
  }
  const workersCi = process.env.WORKERS_CI === '1';
  const args = deployArgs({ config, workersCi });
  // On a laptop a person sees the failure, and Wrangler may ask them something.
  const status = workersCi
    ? await deployWithTries(() => runKept(args))
    : spawnSync('npx', ['wrangler', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1;
  if (status !== 0) {
    console.error(`x deploy failed. If a required secret is missing: npm run secrets -- production`);
  }
  process.exit(status);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
