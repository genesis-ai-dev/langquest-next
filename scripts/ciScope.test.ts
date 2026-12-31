import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { changedFiles, eventRange, JOBS, ontoRelease, releaseScope, RULES, scopeFor, SHARED, workerServerFiles } from './ci-scope.mjs';
import { releaseBranch } from './server-calls.mjs';

/**
 * Which guardrails jobs a pull request needs, from the files that it
 * changes (scripts/ci-scope.mjs, decisions.md 150). Leaving a job out
 * wrongly lets a red change into main, so a file that no rule names, and
 * any shared code, runs every shared job. Only the nearby module and what it
 * compiles against compile its Kotlin (docs/nearby-sync-plan.md section 7).
 */

const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();

const needs = (...files: string[]) => JOBS.filter((job) => scopeFor(files)[job]);

describe('the jobs that changed files need', () => {
  it('a change to the decision log or the docs needs only checks', () => {
    expect(needs('docs/decisions.md', 'docs/decisions/2026-11-17-one-file-per-decision.md')).toEqual([]);
    expect(needs('docs/testing.md', 'PLAN.md', 'AGENTS.md', 'apps/mobile/README.md')).toEqual([]);
  });

  it('shared code, the database, dependencies and CI run every shared job, and compile no Kotlin or Swift', () => {
    expect(SHARED).toEqual(JOBS.filter((job) => job !== 'android-native' && job !== 'ios-native'));
    for (const file of [
      'packages/core/src/reducer.ts',
      'packages/sync/src/push.ts',
      'supabase/migrations/20261022000000_x.sql',
      'supabase/functions/push-delivery/index.ts',
      'package.json',
      'packages/core/package.json',
      'apps/web/package.json',
      '.github/workflows/guardrails.yml',
      '.githooks/pre-push',
      'vitest.config.ts',
      'scripts/ci-scope.mjs',
      'scripts/README.md',
      'library/flows/x.json',
    ])
      expect(needs(file), file).toEqual(SHARED);
  });

  it('a file that no rule names runs every shared job', () => {
    expect(needs('something-new/x.ts')).toEqual(SHARED);
    expect(scopeFor(['something-new/x.ts']).server).toContain('no rule names it');
  });

  it('the nearby module compiles its Kotlin, its Swift, or both for what they share, and keeps the browser jobs', () => {
    for (const file of [
      'apps/mobile/modules/nearby-link/android/src/main/java/expo/modules/nearbylink/Frames.kt',
      'apps/mobile/modules/nearby-link/android/src/main/AndroidManifest.xml',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native']);
    for (const file of ['apps/mobile/modules/nearby-link/ios/Frames.swift', 'apps/mobile/modules/nearby-link/NearbyLink.podspec'])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'ios-native']);
    for (const file of [
      'apps/mobile/modules/nearby-link/package.json',
      'apps/mobile/modules/nearby-link/README.md',
      'apps/mobile/modules/nearby-link/src/wire.ts',
      'apps/mobile/modules/nearby-link/test-vectors.json',
      'apps/mobile/modules/nearby-link/expo-module.config.json',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native', 'ios-native']);
  });

  it('the microphone module compiles its Kotlin or builds the iPhone app with its Swift, and its module config and the app\'s config run both', () => {
    // Before 2026-12-04 these compiled nothing on a pull request: the recording pipeline's native code met a compiler only in the store build.
    expect(needs('apps/mobile/modules/microphone-energy/android/src/main/java/x.kt')).toEqual(['web-smoke', 'ui-web', 'android-native']);
    expect(needs('apps/mobile/modules/microphone-energy/ios/Level.swift')).toEqual(['web-smoke', 'ui-web', 'ios-native']);
    for (const file of [
      'apps/mobile/modules/microphone-energy/expo-module.config.json',
      'apps/mobile/plugins/withAndroidAppIcons.js',
      'apps/mobile/app.json',
      'apps/mobile/app.config.js',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native', 'ios-native']);
    // The module's TypeScript is the app's: the browser jobs alone.
    expect(needs('apps/mobile/modules/microphone-energy/src/index.ts')).toEqual(['web-smoke', 'ui-web']);
  });

  it('the http-pings module compiles its Kotlin and keeps the browser jobs', () => {
    for (const file of [
      'apps/mobile/modules/http-pings/android/src/main/java/expo/modules/httppings/HttpPingsPackage.kt',
      'apps/mobile/modules/http-pings/android/build.gradle',
      'apps/mobile/modules/http-pings/expo-module.config.json',
      'apps/mobile/modules/http-pings/package.json',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native']);
  });

  it('the disguise-launcher module compiles its Kotlin and keeps the browser jobs', () => {
    for (const file of [
      'apps/mobile/modules/disguise-launcher/android/src/main/java/expo/modules/disguiselauncher/LauncherEntries.kt',
      'apps/mobile/modules/disguise-launcher/android/src/main/AndroidManifest.xml',
      'apps/mobile/modules/disguise-launcher/android/build.gradle',
      'apps/mobile/modules/disguise-launcher/expo-module.config.json',
      'apps/mobile/modules/disguise-launcher/package.json',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native']);
  });

  it('the backup module compiles the half that changed, or both for what they share', () => {
    const M = 'apps/mobile/modules/backup-native';
    for (const file of [`${M}/android/src/main/java/expo/modules/backupnative/Scrypt.kt`, `${M}/android/build.gradle`])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native']);
    for (const file of [`${M}/ios/Pure/Scrypt.swift`, `${M}/BackupNative.podspec`])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'ios-native']);
    for (const file of [`${M}/test-vectors.json`, `${M}/src/BackupNativeModule.ts`, `${M}/expo-module.config.json`])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'android-native', 'ios-native']);
  });

  it('what the ONNX Runtime pods come from compiles the whole iPhone app', () => {
    for (const file of [
      'apps/mobile/modules/microphone-energy/MicrophoneEnergy.podspec',
      'apps/mobile/modules/microphone-energy/vendor/onnxruntime-c.podspec.json',
      'apps/mobile/modules/microphone-energy/vendor/onnxruntime-objc/objectivec/ort_session.mm',
      'apps/mobile/plugins/withOnnxRuntimePods.js',
    ])
      expect(needs(file), file).toEqual(['web-smoke', 'ui-web', 'ios-native']);
  });

  it('the app\'s dependencies and the root lockfile run every job, Kotlin and Swift included', () => {
    expect(needs('apps/mobile/package.json')).toEqual(JOBS);
    expect(needs('package-lock.json')).toEqual(JOBS);
  });

  it('the app and the browser tests run the two browser jobs, the SQL smokes the server job', () => {
    expect(needs('apps/mobile/src/screens/home.tsx')).toEqual(['web-smoke', 'ui-web']);
    expect(needs('apps/web/worker/index.ts', 'e2e/ui/home.spec.ts')).toEqual(['web-smoke', 'ui-web']);
    expect(needs('server/inviteChecksSmoke.sql')).toEqual(['server']);
    expect(needs('server/inviteChecksSmoke.sql', 'apps/mobile/App.tsx')).toEqual(SHARED);
  });

  // A copy onto a release branch takes this test from main and keeps its own, older Worker (decisions.md 155).
  it.skipIf(releaseBranch(process.env, branch))('what the Worker imports from server/ also runs the browser jobs, which serve that Worker', () => {
    const imported = workerServerFiles() as string[];
    // apps/web/worker/jobs.ts imports server/jobRuns; cardQuestions.ts imports server/cardQuestions, which imports more.
    expect(imported).toEqual(expect.arrayContaining(['server/jobRuns.ts', 'server/cardQuestions.ts', 'server/issues.ts']));
    expect(imported).not.toContain('server/v2.ts');
    expect(imported.every((f) => f.startsWith('server/'))).toBe(true);
    expect(needs('server/jobRuns.ts')).toEqual(SHARED);
    expect(needs('server/v2.ts')).toEqual(['server']);
  });

  it('the v2 import runs the server job, where its pass test meets a real database', () => {
    expect(needs('packages/v2-import/src/target.ts', 'packages/v2-import/test/pass.integration.test.ts')).toEqual(['server']);
    expect(needs('eslint.config.mjs', 'apps/invite-email/src/index.ts')).toEqual([]);
  });

  it('the module and the app\'s dependencies are matched ahead of the dependency rule and the app rule', () => {
    const at = (file: string) => RULES.findIndex((r) => r.pattern.test(file));
    const dependencyRule = at('apps/web/package.json');
    const appRule = at('apps/mobile/src/x.ts');
    expect(at('apps/mobile/package.json')).toBeLessThan(dependencyRule);
    expect(at('package-lock.json')).toBeLessThan(dependencyRule);
    expect(at('apps/mobile/modules/nearby-link/package.json')).toBeLessThan(dependencyRule);
    expect(dependencyRule).toBeLessThan(appRule);
  });

  it('the ops dashboard and the side workflows need only checks', () => {
    for (const file of [
      'apps/admin/src/sources/nightly.ts',
      'apps/admin/test/nightly.test.ts',
      'apps/admin/wrangler.jsonc',
      'apps/admin/tsconfig.json',
      '.github/workflows/user-issues.yml',
      '.github/workflows/phone-tests.yml',
      '.github/workflows/card-questions.yml',
      'scripts/map-chat.mjs',
      'scripts/card-pictures.mjs',
    ])
      expect(needs(file), file).toEqual([]);
    // guardrails.yml and the actions it uses are what the shared jobs run, and every script, the agent team's and research team's too, keeps the shared jobs.
    for (const file of [
      '.github/workflows/guardrails.yml',
      '.github/actions/playwright/action.yml',
      'scripts/watch-model.mjs',
      'scripts/card-picture.mjs',
      'scripts/linear-client.mjs',
      'scripts/linear-sync.mjs',
      'scripts/nightly-report.mjs',
      'scripts/agent-team.sh',
      'scripts/agent-research.mjs',
      'scripts/research-team.mjs',
      'scripts/userIssues.test.ts',
      'scripts/merge-checks.mjs',
    ])
      expect(needs(file), file).toEqual(SHARED);
  });

  // A copy onto a release branch takes this test from main, with its own, older files (decisions.md 155).
  it.skipIf(releaseBranch(process.env, branch))('no shared or browser job reaches the ops dashboard', () => {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const isTracked = new Set(tracked);
    const quiet = new Set(tracked.filter((file) => needs(file).length === 0));
    // A file that a job beyond checks and unit runs must not import the ops dashboard. A unit test may: `unit` runs it, as it runs the dashboard's own.
    const code = tracked.filter((file) => /\.(ts|tsx|mts|mjs|js|cjs)$/.test(file) && !/\.test\.ts$/.test(file) && !quiet.has(file));
    const resolve = (from: string, spec: string) => {
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
      return ['', '.ts', '.tsx', '.mjs', '.js', '.cjs', '/index.ts'].map((end) => base + end).find((f) => isTracked.has(f));
    };
    const reached: string[] = [];
    for (const file of code) {
      for (const [, spec] of read(file).matchAll(/(?:from|import\(|require\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const found = resolve(file, spec);
        if (found && quiet.has(found) && found.startsWith('apps/admin/')) reached.push(`${file} -> ${found}`);
      }
    }
    expect(reached).toEqual([]);
    // Nor may guardrails.yml, its actions or the shell scripts run it.
    const runners = tracked.filter((file) => /^\.github\/workflows\/guardrails\.yml$|^\.github\/actions\/|\.sh$/.test(file));
    for (const file of runners) expect(read(file).includes('apps/admin/'), `${file} runs apps/admin`).toBe(false);
  });

  it('names the first file that needs each job', () => {
    expect(scopeFor(['docs/a.md', 'apps/mobile/src/x.tsx', 'apps/mobile/src/y.tsx'])).toEqual({
      server: null,
      'web-smoke': 'apps/mobile/src/x.tsx',
      'ui-web': 'apps/mobile/src/x.tsx',
      'android-native': null,
      'ios-native': null,
    });
  });
});

describe('a copy onto a release branch', () => {
  const pull = (ref: string) => ({ pull_request: { base: { ref }, head: { sha: 'abc' } } });

  it('is a pull request whose base is a release branch, and nothing else', () => {
    expect(ontoRelease('pull_request', pull('release/ios'))).toBe(true);
    expect(ontoRelease('pull_request', pull('release/android'))).toBe(true);
    for (const ref of ['main', 'claude/release/ios', 'releases']) expect(ontoRelease('pull_request', pull(ref)), ref).toBe(false);
    expect(ontoRelease('merge_group', { merge_group: {} })).toBe(false);
    expect(ontoRelease('schedule', {})).toBe(false);
  });

  it('runs the browser tests of the phone app\'s code, and none of what its branch never ships', () => {
    const jobs = (...files: string[]) => JOBS.filter((job) => releaseScope(scopeFor(files))[job]);
    expect(jobs('apps/mobile/src/screens/home.tsx')).toEqual(['ui-web']);
    expect(jobs('packages/core/src/reducer.ts', 'supabase/migrations/x.sql')).toEqual(['ui-web']);
    expect(jobs('apps/mobile/package.json', 'package-lock.json', 'apps/mobile/app.json')).toEqual(['ui-web']);
    expect(jobs('apps/mobile/modules/nearby-link/ios/Frames.swift')).toEqual(['ui-web']);
    expect(jobs('server/v2.ts', 'docs/testing.md')).toEqual([]);
  });

  it('that is still empty, waiting for Claude, runs none of them', () => {
    expect(releaseScope(scopeFor([]))).toEqual(Object.fromEntries(JOBS.map((job) => [job, null])));
  });
});

describe('the changed files', () => {
  it('are the change since the branch met main, not what main did since', () => {
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    expect(changedFiles(process.cwd(), base, base)).toEqual([]);
  });
});

describe('which files a run measures', () => {
  it('a pull request: its own change from where it meets its base', () => {
    expect(eventRange('pull_request', { pull_request: { base: { ref: 'main' }, head: { sha: 'abc' } } })).toEqual({ what: 'pull request', base: 'origin/main', head: 'abc' });
  });

  it('a merge queue entry: what it changes on main, the pull requests ahead of it included', () => {
    expect(eventRange('merge_group', { merge_group: { base_sha: 'b0', head_sha: 'h1', base_ref: 'refs/heads/main' } })).toEqual({ what: 'merge queue entry', base: 'b0', head: 'h1' });
  });

  it('a push, the nightly and a manual run measure nothing: every job runs', () => {
    for (const name of ['push', 'schedule', 'workflow_dispatch', undefined]) expect(eventRange(name, {})).toBeNull();
  });
});
