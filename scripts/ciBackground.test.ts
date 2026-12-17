import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * A CI job's slow setup runs in the background and a later step waits for it
 * (scripts/ci-background.sh, decision 163): the wait ends as the setup did.
 * On 2026-12-17 a web export that had passed failed its wait with
 * "exit: : numeric argument required" (run 50099556083): the wait found the
 * file of the exit code made but not yet written.
 */

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ci-background-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const env = () => ({ ...process.env, RUNNER_TEMP: dir });
const helper = (...args: string[]) => spawnSync('bash', ['scripts/ci-background.sh', ...args], { env: env(), encoding: 'utf8' });

describe('a setup run in the background, then waited for', () => {
  it('ends the wait as the setup ended, with its output', () => {
    expect(helper('start', 'setup', 'bash', '-c', 'echo built; exit 3').status).toBe(0);
    const wait = helper('wait', 'setup');
    expect(wait.stdout).toContain('built');
    expect(wait.status).toBe(3);
  });

  it('ends the wait as a passing setup did', () => {
    helper('start', 'setup', 'true');
    expect(helper('wait', 'setup').status).toBe(0);
  });

  it('waits on while the file of the exit code is there but not yet written', async () => {
    writeFileSync(join(dir, 'setup.log'), 'built\n');
    writeFileSync(join(dir, 'setup.exit'), '');
    const wait = spawn('bash', ['scripts/ci-background.sh', 'wait', 'setup'], { env: env() });
    const ended = new Promise<number | null>((done) => wait.on('exit', done));
    let early: number | null | undefined;
    void ended.then((code) => { early ??= code; });
    await new Promise((r) => setTimeout(r, 2500));
    expect(early).toBeUndefined();
    writeFileSync(join(dir, 'setup.exit'), '0\n');
    expect(await ended).toBe(0);
  }, 15_000);
});
