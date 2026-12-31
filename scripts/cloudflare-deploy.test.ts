import { readFileSync } from 'node:fs';

import { JOBS } from '../apps/web/worker/jobsModel';
import { deployArgs, deployWithTries, TRIES, WAIT_MS } from './cloudflare-deploy.mjs';
import { parseJsonc, projectRef } from './env-files.mjs';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const CONFIGS = ['apps/invite-email/wrangler.jsonc', 'apps/web/wrangler.jsonc'];

describe('cloudflare deploy', () => {
  it('deploys code and vars only, so no build needs a key', () => {
    expect(deployArgs({ config: 'apps/web/wrangler.jsonc', workersCi: true }))
      .toEqual(['deploy', '-c', 'apps/web/wrangler.jsonc', '--env=']);
  });

  it('uses the local profile off Workers Builds', () => {
    expect(deployArgs({ config: 'c', workersCi: false })).toContain('--profile');
  });

  it('deploys again when the registry did not take the job image, and for no other failure', async () => {
    // Why: on 2026-12-26 four builds in a row ended here, with the Worker live and the jobs on the old image.
    const timedOut = 'failed commit on ref "layer-sha256:b4d5": failed to do request: Put "https://registry.cloudflare.com/v2/a/langquest-next-jobrunner/blobs/uploads/79e6?digest=sha256%3Ab4d5": net/http: timeout awaiting response headers\n✘ [ERROR] Docker command exited with code: 1';
    const run = async (outputs: (string | null)[]) => {
      const waits: number[] = [];
      let n = 0;
      const status = await deployWithTries(async () => { const output = outputs[n++]; return output === null ? { status: 0, output: '' } : { status: 1, output: output! }; }, async (ms: number) => { waits.push(ms); });
      return { status, n, waits };
    };
    expect(await run([null])).toEqual({ status: 0, n: 1, waits: [] });
    expect(await run([timedOut, null])).toEqual({ status: 0, n: 2, waits: [WAIT_MS[0]] });
    expect(await run([timedOut, timedOut, timedOut, null])).toEqual({ status: 1, n: TRIES, waits: WAIT_MS });
    for (const other of ['✘ [ERROR] The following required secrets have not been set: API_KEY', 'denied: requested access to registry.cloudflare.com/a is denied', '✘ [ERROR] Build failed: timeout is not defined']) {
      expect(await run([other, null]), other).toEqual({ status: 1, n: 1, waits: [] });
    }
  });

  it('has one hosted environment, so no Worker has settings for another (docs/decisions/2026-12-22-no-preview-environment.md)', () => {
    for (const file of [...CONFIGS, 'apps/admin/wrangler.jsonc']) expect(parseJsonc(read(file)).env, file).toBeUndefined();
    expect(Object.keys(JSON.parse(read('apps/mobile/eas.json')).build)).not.toContain('preview');
  });

  it('points the app\'s Worker at the production project supabase/config.toml names', () => {
    const ref = projectRef(read('supabase/config.toml'), 'production');
    expect(ref).toBeTruthy();
    expect(parseJsonc(read('apps/web/wrangler.jsonc')).vars.SUPABASE_URL).toBe(`https://${ref}.supabase.co`);
  });

  it('runs the ops dashboard beside the database, and uploads both big Workers minified', () => {
    // Why: each of its SQL statements is four trips to the database, so from across the world a page waited on trips.
    const admin = parseJsonc(read('apps/admin/wrangler.jsonc'));
    expect(admin.placement).toEqual({ region: 'aws:us-east-2' });
    for (const config of [admin, parseJsonc(read('apps/web/wrangler.jsonc'))]) {
      expect(config.minify, config.name).toBe(true);
      // With it on, wrangler uploads the source maps, so the logs' stacks still name our lines.
      expect(config.observability.enabled, config.name).toBe(true);
    }
  });

  it('serves the app\'s web export, which holds no Worker code, .dev.vars or source maps', () => {
    expect(parseJsonc(read('apps/web/wrangler.jsonc')).assets.directory).toBe('../mobile/dist');
  });

  it('points the admin page at the production project and the app Worker\'s account, with no secret in its vars', () => {
    const admin = parseJsonc(read('apps/admin/wrangler.jsonc'));
    const web = parseJsonc(read('apps/web/wrangler.jsonc'));
    const ref = projectRef(read('supabase/config.toml'), 'production');
    expect(admin.vars.SUPABASE_URL).toBe(`https://${ref}.supabase.co`);
    // Reached only through the app Worker's OPS binding (apps/web/worker/ops.ts), never at an address of its own.
    expect(admin.routes).toBeUndefined();
    expect(admin.workers_dev).toBe(false);
    expect(admin.vars.SUPABASE_PROJECTS.split(',')[0]).toMatch(new RegExp(`^${ref}:`));
    expect(admin.vars.SUPABASE_ANON_KEY).toBe(web.vars.SUPABASE_ANON_KEY);
    expect([admin.account_id, admin.vars.CLOUDFLARE_ACCOUNT_ID]).toEqual([web.account_id, web.account_id]);
    expect(admin.vars.CLOUDFLARE_WORKERS.split(',')).toEqual(expect.arrayContaining([web.name, admin.name]));
    expect(Object.keys(admin.vars).filter((k) => /TOKEN|SECRET|PASSWORD|DATABASE_URL|PROFILE_IDS|_KEY$/.test(k) && k !== 'SUPABASE_ANON_KEY')).toEqual([]);
    // The app the store and Expo sections read is the one the app's own config names.
    const app = JSON.parse(read('apps/mobile/app.json')).expo;
    const eas = JSON.parse(read('apps/mobile/eas.json'));
    expect(admin.vars.GOOGLE_PLAY_PACKAGE).toBe(app.android.package);
    expect(admin.vars.EXPO_PROJECT_ID).toBe(app.extra.eas.projectId);
    expect(admin.vars.APP_STORE_APP_ID).toBe(eas.submit.production.ios.ascAppId);
  });

  it('keeps every secret out of vars, where a deploy would publish it', () => {
    for (const file of CONFIGS) {
      const { vars = {}, secrets } = parseJsonc(read(file));
      for (const name of secrets?.required ?? []) expect(Object.keys(vars), file).not.toContain(name);
    }
  });

  // The job runner (docs/server-jobs.md, decisions.md 141).
  it('runs the job container, one instance per job, through the object that locks each', () => {
    const config = parseJsonc(read('apps/web/wrangler.jsonc'));
    expect(config.containers).toEqual([
      { class_name: 'JobRunner', image: './jobs/Dockerfile', instance_type: 'standard-1', max_instances: 10, constraints: { regions: ['ENAM'] }, rollout_active_grace_period: 5400 }
    ]);
    // Why: the limit stayed at 4 while the jobs grew to 8; on 2026-11-19 Cloudflare refused the upload run
    // after the midnight intake ("Maximum number of running container instances exceeded") and no video went up.
    expect(config.containers[0].max_instances).toBeGreaterThanOrEqual(Object.keys(JOBS).length);
    expect(config.durable_objects?.bindings).toContainEqual({ name: 'JOBS', class_name: 'JobRunner' });
    // Why: evening merges' rollouts cut off the 03:15 whole read again and again (2026-10-20);
    // the grace covers its 40 to 70 minutes on GitHub, plus the drain's 15 after SIGTERM.
    expect(config.containers[0].rollout_active_grace_period * 1000).toBeGreaterThan(75 * 60_000);
    // The job tick starts the jobs.
    expect(config.triggers.crons).toContain('*/5 * * * *');
    // The import tick (worker/index.ts IMPORT_TICK). Why: at ten minutes, imports worked about one minute in ten (2026-12-04).
    expect(config.triggers.crons).toContain('* * * * *');
    expect(config.vars.V2_IMPORT_ENABLED).toBe('true');
    expect(config.vars.API_URL).toBe(`https://${config.routes[0].pattern}`);
    const classes = (config.migrations as { new_sqlite_classes?: string[] }[]).flatMap((m) => m.new_sqlite_classes ?? []);
    expect(classes).toContain('JobRunner');
  });

  it('serves people at app. and keeps next. as the alias that machines still name (decision 210)', () => {
    // Why: the first route is API_URL, the webhook poke and the YouTube callback, which do not move with people;
    // and a phone that does not declare a host the Worker serves opens its links in the browser.
    const config = parseJsonc(read('apps/web/wrangler.jsonc'));
    const hosts = config.routes.map((r: { pattern: string }) => r.pattern);
    expect(hosts).toEqual(['next.langquest.org', 'app.langquest.org']);
    const links = JSON.parse(read('apps/mobile/appLinks.json')) as { hosts: string[] };
    const app = (JSON.parse(read('apps/mobile/app.json')) as { expo: { ios: { associatedDomains: string[] }; android: { intentFilters: { data: { host: string }[] }[] } } }).expo;
    for (const host of hosts) {
      expect(links.hosts, host).toContain(host);
      expect(app.ios.associatedDomains, host).toContain(`applinks:${host}`);
      expect(app.android.intentFilters[0]!.data.map((d) => d.host), host).toContain(host);
    }
    // Auth's own emails go to people's address, and either host may be sent back to.
    const auth = /^\[remotes\.production\.auth\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(read('supabase/config.toml'))?.[1] ?? '';
    expect(auth).toContain('site_url = "https://app.langquest.org"');
    for (const host of hosts) expect(auth).toContain(`"https://${host}/**"`);
  });

  it('names the app\'s Worker for the app, not the dashboard it once was (decision 144)', () => {
    // Why: the Worker serves the web app, /api and the job runner; its name,
    // and its container application's after it, are what the console shows.
    expect(parseJsonc(read('apps/web/wrangler.jsonc')).name).toBe('langquest-next');
  });

  it('builds the job image from bundles alone, never installing the dependency tree beside the key', () => {
    // Its instructions, without the comments that explain them.
    const dockerfile = read('apps/web/jobs/Dockerfile').split('\n').filter((l) => !l.startsWith('#')).join('\n');
    expect(dockerfile).not.toMatch(/\b(npm|npx|yarn|pnpm|corepack)\b/);
    // The system packages: psql, for the v2 import's people (server/v2.ts), and ffmpeg, for its MP3 and WebM (server/audioConvert.ts).
    // Why in steps: one layer of 189 MB met Docker's 30 s limit at Cloudflare's registry, four builds in a row (2026-12-26).
    const runs = dockerfile.match(/^RUN .*/gm)!.map((l) => l.replace(/^RUN --mount=type=cache,target=\/var\/lib\/apt\/lists apt-get update && apt-get install -y --no-install-recommends /, ''));
    expect(runs).toEqual(['postgresql-client', expect.stringMatching(/^lib/), 'libllvm15', 'libavcodec59', 'ffmpeg']);
    expect(dockerfile).toMatch(/^COPY dist\/ /m);
    // The bundles are built before every deploy and dev run, not committed.
    const scripts = (JSON.parse(read('apps/web/package.json')) as { scripts: Record<string, string> }).scripts;
    for (const name of ['dev', 'build']) expect(scripts[name], name).toContain('build-jobs.mjs');
    expect(read('.gitignore')).toContain('apps/web/jobs/dist/');
  });
});
