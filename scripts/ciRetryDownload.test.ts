import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * A build in CI whose download failed runs again (scripts/ci-retry-download.sh);
 * one that failed for any other reason does not, so a real failure is told
 * once and at once.
 */

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ci-retry-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs a command that says `says` and fails, `fails` times, then passes; how often it ran and how the script ended. */
function run(says: string, fails: number) {
  const count = join(dir, 'count');
  const command = 'echo x >> "$COUNT"; [ "$(wc -l < "$COUNT")" -gt "$FAILS" ] || { echo "$SAYS"; exit 7; }';
  const { status } = spawnSync('bash', ['scripts/ci-retry-download.sh', 'bash', '-c', command], {
    env: { ...process.env, CI_RETRY_WAIT: '0', COUNT: count, SAYS: says, FAILS: String(fails) }, encoding: 'utf8'
  });
  return { status, ran: existsSync(count) ? readFileSync(count, 'utf8').trim().split('\n').length : 0 };
}

describe('a build in CI whose download failed', () => {
  it.each([
    // From the logs of runs 48480291427 and 48573465273.
    "- Plugin Repositories (could not resolve plugin artifact 'org.gradle.toolchains.foojay-resolver-convention:1.0.0')",
    '> com.android.builder.sdk.InstallFailedException: Failed to install the following SDK components:',
    "> Could not GET 'https://repo.maven.apache.org/maven2/x.pom'. Received status code 503 from server: Service Unavailable"
  ])('runs again: %s', (says) => {
    expect(run(says, 1)).toEqual({ status: 0, ran: 2 });
  });

  it('gives up after three attempts, as the command failed', () => {
    expect(run('Failed to install the following SDK components:', 9)).toEqual({ status: 7, ran: 3 });
  });

  it('runs once when it passes', () => {
    expect(run('', 0)).toEqual({ status: 0, ran: 1 });
  });

  it('runs once when a test or the compiler failed it', () => {
    expect(run("Execution failed for task ':nearby-link:testDebugUnitTest'. There were failing tests.", 9)).toEqual({ status: 7, ran: 1 });
  });
});
