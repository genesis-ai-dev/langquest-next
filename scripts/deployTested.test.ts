import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTIONS_APP, githubApi, WORKFLOW } from './ci-tested.mjs';
import { deployTested, REPO } from './deploy-tested.mjs';

/**
 * Deploy to testers runs the typecheck and unit tests only when GitHub cannot
 * show that guardrails passed the commit it ships (scripts/deploy-tested.mjs,
 * decisions.md 164 amended 2026-12-04). Saying "tested" wrongly would ship a
 * commit nobody tested, so it takes only the evidence a push to main takes:
 * a green gate from a merge queue or push run of the same commit. Anything
 * less, or no answer, runs them in the deploy as before.
 */

const SHA = 'f1fa8399485bc2547cf12c2d17f82643abf7a97a';
const gate = (suite: number, over: object = {}) =>
  ({ name: 'gate', status: 'completed', conclusion: 'success', app: { id: ACTIONS_APP }, check_suite: { id: suite }, details_url: `job/${suite}`, ...over });

/** GitHub's answers for one commit: its gate checks, and the run each check suite belongs to. */
function fakeGitHub(checkRuns: object[], runs: Record<number, object>) {
  const asked: string[] = [];
  const api = async (path: string) => {
    asked.push(path);
    if (path === `/repos/${REPO}/commits/${SHA}/check-runs?check_name=gate&filter=all&per_page=50`) return { check_runs: checkRuns };
    const suite = /\/actions\/runs\?check_suite_id=(\d+)$/.exec(path)?.[1];
    if (suite) return { workflow_runs: runs[Number(suite)] ? [runs[Number(suite)]] : [] };
    throw new Error(`GitHub answered 404 for ${path}`);
  };
  return { api, asked };
}
const run = (event: string, head = SHA) => ({ event, head_sha: head, path: WORKFLOW, html_url: 'run' });

describe('whether the deploy runs the typecheck and tests', () => {
  it('skips them when the merge queue passed this very commit', async () => {
    const { api } = fakeGitHub([gate(1)], { 1: run('merge_group') });
    expect(await deployTested(SHA, { api })).toEqual({ tested: true, why: 'guardrails passed f1fa83994 on GitHub (job/1)' });
  });

  it("runs them when only a pull request run's gate is green, or the gate failed, or there is none", async () => {
    for (const [checks, runs] of [
      [[gate(1)], { 1: run('pull_request') }],
      [[gate(1, { conclusion: 'failure' })], { 1: run('merge_group') }],
      [[gate(1)], { 1: run('merge_group', 'another') }],
      [[], {}]
    ] as const) {
      expect(await deployTested(SHA, { api: fakeGitHub([...checks], runs).api })).toEqual({
        tested: false, why: 'GitHub shows no green gate from a merge queue or push run of f1fa83994'
      });
    }
  });

  it('runs them when GitHub cannot be asked, or the commit is not a full id', async () => {
    const down = async () => { throw new Error('GitHub answered 403 for /repos'); };
    expect(await deployTested(SHA, { api: down })).toEqual({ tested: false, why: 'GitHub could not be asked about f1fa83994 (GitHub answered 403 for /repos)' });
    const { api, asked } = fakeGitHub([gate(1)], { 1: run('merge_group') });
    expect((await deployTested('f1fa839', { api })).tested).toBe(false);
    expect((await deployTested(undefined as never, { api })).tested).toBe(false);
    expect(asked).toEqual([]);
  });

  it('reads GitHub without a key when the job has none, as the repository is public', async () => {
    const headers: Record<string, string>[] = [];
    const fetch = (async (_url: string, init: { headers: Record<string, string> }) => {
      headers.push(init.headers);
      return { ok: true, status: 200, json: async () => ({}) };
    }) as never;
    await githubApi({}, fetch)('/x');
    await githubApi({ GITHUB_TOKEN: 't' }, fetch)('/x');
    expect(headers[0]).not.toHaveProperty('authorization');
    expect(headers[1]).toHaveProperty('authorization', 'Bearer t');
  });
});

describe('the deploy workflow', () => {
  const deploy = readFileSync('apps/mobile/.eas/workflows/deploy-to-testers.yml', 'utf8');
  const job = (name: string) => deploy.split(/\n(?=  \w+:\n)/).find((part) => part.startsWith(`  ${name}:\n`)) ?? '';

  it('asks GitHub first and installs nothing when it says yes, else runs the typecheck and tests as before', () => {
    const lines = job('checks').split('\n').map((l) => l.trim());
    const at = (line: string) => lines.indexOf(line);
    expect(at('set -eo pipefail')).toBeGreaterThan(-1);
    expect(at('if node scripts/deploy-tested.mjs --sha "$(git rev-parse HEAD)"; then exit 0; fi')).toBeGreaterThan(at('set -eo pipefail'));
    expect(at('npm ci --include=dev')).toBe(at('if node scripts/deploy-tested.mjs --sha "$(git rev-parse HEAD)"; then exit 0; fi') + 1);
    expect(at('npm run --silent typecheck')).toBe(at('npm ci --include=dev') + 1);
    expect(at('npx vitest run --reporter=dot')).toBe(at('npm run --silent typecheck') + 1);
    expect(job('checks')).not.toContain('eas/install_node_modules');
  });

  it('holds everything after it until it passes', () => {
    expect(job('fingerprint')).toMatch(/\n {4}needs: \[checks\]\n/);
    expect(job('checks')).not.toMatch(/\n {4}needs:/);
  });
});
