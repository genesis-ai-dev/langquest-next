import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * What a run started from a laptop uploads to EAS (`eas workflow:run` without `--ref`, `eas build`):
 * every tracked file but the encrypted env files. `.easignore` replaces `.gitignore` for that upload,
 * and its bare `build/` once left out apps/mobile/src/build, which is source, so the carried build
 * started by hand on 2026-11-25 could not bundle (docs/environments.md, The carried build). Runs a
 * merge or the schedule starts clone the repo from GitHub and never read it. git reads `.easignore`
 * by the same rules as the `ignore` package eas-cli uses.
 */

const root = fileURLToPath(new URL('..', import.meta.url));

it('an upload to EAS leaves out no tracked file but the encrypted env files', () => {
  const r = spawnSync('git', ['ls-files', '--cached', '--ignored', '--exclude-from=.easignore'], { cwd: root, encoding: 'utf8' });
  expect(r.status).toBe(0);
  const left = r.stdout.split('\n').filter(Boolean);
  expect(left.filter((file) => !/(^|\/)\.env\.(development|production)$/.test(file))).toEqual([]);
  expect(left).toContain('apps/mobile/.env.production');
});

/**
 * Every path a .gitignore keeps out of git is kept out of the upload too, since `.easignore` replaces them (Carl,
 * 2026-12-16: the Worker's local state, apps/web/.wrangler, made a carried build's upload 4.3 GB, over EAS's 2 GB,
 * and an upload sent any key or certificate a laptop held). One path for each line of each .gitignore; a line added
 * to a .gitignore fails here until it has one, and a line in `.easignore` with it.
 */
const SAMPLES: Record<string, string> = {
  '.gitignore|node_modules/': 'apps/web/node_modules/x/index.js',
  '.gitignore|coverage/': 'coverage/index.html',
  '.gitignore|.vitest/': '.vitest/results.json',
  '.gitignore|.env': '.env',
  '.gitignore|.env.keys': '.env.keys',
  '.gitignore|.env*.local': 'apps/web/.env.development.local',
  '.gitignore|supabase/.branches': 'supabase/.branches/_current_branch',
  '.gitignore|supabase/.temp': 'supabase/.temp/cli-latest',
  '.gitignore|.DS_Store': 'docs/.DS_Store',
  '.gitignore|.wrangler/': 'apps/web/.wrangler/state/v3/r2/blobs/x',
  '.gitignore|.dev.vars': 'apps/web/.dev.vars',
  '.gitignore|.dev.vars.*': 'apps/web/.dev.vars.production',
  '.gitignore|apps/invite-email/worker-configuration.d.ts': 'apps/invite-email/worker-configuration.d.ts',
  '.gitignore|apps/web/dist/': 'apps/web/dist/index.html',
  '.gitignore|scripts/open-media/generated/public/': 'scripts/open-media/generated/public/v1/latest.json',
  '.gitignore|.glance/': '.glance/state.json',
  '.gitignore|apps/mobile/credentials.json': 'apps/mobile/credentials.json',
  '.gitignore|*.p12': 'apps/mobile/dist.p12',
  '.gitignore|*.mobileprovision': 'apps/mobile/app.mobileprovision',
  '.gitignore|.screenshots/': '.screenshots/a.png',
  '.gitignore|/.preview/': '.preview/a.html',
  '.gitignore|apps/web/.wrangler.dev.jsonc': 'apps/web/.wrangler.dev.jsonc',
  '.gitignore|apps/admin/.wrangler.dev.jsonc': 'apps/admin/.wrangler.dev.jsonc',
  '.gitignore|.stryker-tmp/': '.stryker-tmp/sandbox/x.ts',
  '.gitignore|/reports/': 'reports/mutation.html',
  '.gitignore|stryker.log': 'stryker.log',
  '.gitignore|.listening-demo/': '.listening-demo/a.wav',
  '.gitignore|apps/web/jobs/dist/': 'apps/web/jobs/dist/job.js',
  '.gitignore|/.old-sync/': '.old-sync/a.ts',
  '.gitignore|eval/key-terms/*/': 'eval/key-terms/run-1/out.json',
  '.gitignore|.cc-writes/': '.cc-writes/a.txt',
  '.gitignore|/.stuck/': '.stuck/facts.json',
  'apps/mobile/.gitignore|node_modules/': 'apps/mobile/node_modules/x/index.js',
  'apps/mobile/.gitignore|.expo/': 'apps/mobile/.expo/settings.json',
  'apps/mobile/.gitignore|dist/': 'apps/mobile/dist/index.html',
  'apps/mobile/.gitignore|web-build/': 'apps/mobile/web-build/index.html',
  'apps/mobile/.gitignore|/build/': 'apps/mobile/build/a.js',
  'apps/mobile/.gitignore|dist-sourcemaps/': 'apps/mobile/dist-sourcemaps/a.map',
  'apps/mobile/.gitignore|expo-env.d.ts': 'apps/mobile/expo-env.d.ts',
  'apps/mobile/.gitignore|.kotlin/': 'apps/mobile/.kotlin/sessions/a',
  'apps/mobile/.gitignore|*.orig.*': 'apps/mobile/src/a.orig.ts',
  'apps/mobile/.gitignore|*.jks': 'apps/mobile/upload.jks',
  'apps/mobile/.gitignore|*.p8': 'apps/mobile/AuthKey.p8',
  'apps/mobile/.gitignore|*.p12': 'apps/mobile/cert.p12',
  'apps/mobile/.gitignore|*.key': 'apps/mobile/server.key',
  'apps/mobile/.gitignore|*.mobileprovision': 'apps/mobile/b.mobileprovision',
  'apps/mobile/.gitignore|.metro-health-check*': 'apps/mobile/.metro-health-check-1',
  'apps/mobile/.gitignore|npm-debug.*': 'apps/mobile/npm-debug.log',
  'apps/mobile/.gitignore|yarn-debug.*': 'apps/mobile/yarn-debug.log',
  'apps/mobile/.gitignore|yarn-error.*': 'apps/mobile/yarn-error.log',
  'apps/mobile/.gitignore|.DS_Store': 'apps/mobile/src/.DS_Store',
  'apps/mobile/.gitignore|*.pem': 'apps/mobile/push.pem',
  'apps/mobile/.gitignore|.env*.local': 'apps/mobile/.env.development.local',
  'apps/mobile/.gitignore|*.tsbuildinfo': 'apps/mobile/tsconfig.tsbuildinfo',
  'apps/mobile/.gitignore|/ios': 'apps/mobile/ios/Podfile',
  'apps/mobile/.gitignore|/android': 'apps/mobile/android/build.gradle',
  'apps/mobile/.gitignore|.env': 'apps/mobile/.env',
  'apps/mobile/.gitignore|/modules/*/android/build': 'apps/mobile/modules/nearby-link/android/build/a.class',
  'apps/mobile/.gitignore|/modules/*/android/.cxx': 'apps/mobile/modules/nearby-link/android/.cxx/a.o',
  'apps/mobile/modules/backup-native/ios/.gitignore|.build/': 'apps/mobile/modules/backup-native/ios/.build/a.o',
  'apps/mobile/modules/nearby-link/ios/.gitignore|.build/': 'apps/mobile/modules/nearby-link/ios/.build/a.o',
  'apps/mobile/modules/nearby-link/ios/.gitignore|.swiftpm/': 'apps/mobile/modules/nearby-link/ios/.swiftpm/config',
  'apps/mobile/modules/nearby-link/ios/.gitignore|Package.resolved': 'apps/mobile/modules/nearby-link/ios/Package.resolved',
  'e2e/.gitignore|results/': 'e2e/results/run-1/video.webm',
  'e2e/.gitignore|fixtures/*.wav': 'e2e/fixtures/voice.wav',
  'e2e/.gitignore|*.local.ts': 'e2e/ui/a.local.ts',
  'e2e/.gitignore|*.local.config.ts': 'e2e/playwright.local.config.ts',
  'supabase/.gitignore|.branches': 'supabase/.branches/x',
  'supabase/.gitignore|.temp': 'supabase/.temp/x',
  'supabase/.gitignore|.env.keys': 'supabase/.env.keys',
  'supabase/.gitignore|.env.local': 'supabase/.env.local',
  'supabase/.gitignore|.env.*.local': 'supabase/.env.production.local',
  'tools/fia-align/.gitignore|build/': 'tools/fia-align/build/lib/fia_align/cli.py',
  'tools/fia-align/.gitignore|*.egg-info/': 'tools/fia-align/fia_align.egg-info/PKG-INFO',
  'tools/fia-align/.gitignore|__pycache__/': 'tools/fia-align/tests/__pycache__/conftest.cpython-312.pyc'
};

/** The paths that ignore rules (`git check-ignore --no-index`, which reads no file) keep out. */
const ignoredBy = (cwd: string, paths: readonly string[]): Set<string> => {
  const r = spawnSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd, input: paths.join('\n'), encoding: 'utf8' });
  expect([0, 1]).toContain(r.status);
  return new Set(r.stdout.split('\n').filter(Boolean));
};

it('an upload to EAS leaves out every path a .gitignore keeps out of git', () => {
  const files = spawnSync('git', ['ls-files', '.gitignore', '**/.gitignore'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  const lines = files.flatMap((file) => readFileSync(join(root, file), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => `${file}|${l}`));
  // Each line has its path, and each path its line.
  expect(lines.filter((l) => !(l in SAMPLES))).toEqual([]);
  expect(Object.keys(SAMPLES).filter((k) => !lines.includes(k))).toEqual([]);
  const paths = Object.values(SAMPLES);
  // Each path is one git keeps out, so it stands for its line.
  const git = ignoredBy(root, paths);
  expect(paths.filter((p) => !git.has(p))).toEqual([]);
  // And the upload keeps it out: `.easignore` read alone, as eas-cli reads it.
  const alone = mkdtempSync(join(tmpdir(), 'easignore-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: alone });
    writeFileSync(join(alone, '.gitignore'), readFileSync(join(root, '.easignore'), 'utf8'));
    const upload = ignoredBy(alone, paths);
    expect(paths.filter((p) => !upload.has(p))).toEqual([]);
  } finally {
    rmSync(alone, { recursive: true, force: true });
  }
});
