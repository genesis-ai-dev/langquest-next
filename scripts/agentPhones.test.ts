import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportOf, requestRefusal } from './agent-phones.mjs';
import { changeFiles, changeRefusal, decodeChange, encodeChange, PHONE_CHANGE_MAX } from './phone-change.mjs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const diff = (path: string, extra = '') => `diff --git a/${path} b/${path}\n${extra}index 1111111..2222222 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n`;

describe('a fix team\'s change in the phone tests', () => {
  it('takes the app\'s code and the phone flows only', () => {
    expect(changeRefusal(diff('apps/mobile/src/screens/Home.tsx'))).toBe(null);
    expect(changeRefusal(diff('packages/core/src/fold.ts') + diff('apps/mobile/test/maestro/flows/x.yaml'))).toBe(null);
    for (const path of ['package.json', 'scripts/phone-tests.mjs', '.github/workflows/phone-tests.yml', 'apps/mobile/app.json', 'apps/mobile/package.json', 'packages/core/package.json', 'apps/web/worker/index.ts', 'apps/mobile/src/../../../package.json']) {
      expect(changeRefusal(diff(path)), path).toMatch(/outside/);
    }
  });

  it('refuses a link, a program, an empty change and what is not a diff', () => {
    expect(changeRefusal(diff('apps/mobile/src/a.ts', 'new file mode 120000\n'))).toMatch(/mode/);
    expect(changeRefusal(diff('apps/mobile/src/a.sh', 'new file mode 100755\n'))).toMatch(/mode/);
    expect(changeRefusal('')).toMatch(/no change/);
    expect(changeRefusal('hello')).toMatch(/not a git diff/);
  });

  it('sees both names of a rename', () => {
    const d = 'diff --git a/apps/mobile/src/a.ts b/scripts/a.mjs\nsimilarity index 100%\nrename from apps/mobile/src/a.ts\nrename to scripts/a.mjs\n';
    expect(changeFiles(d).files).toContain('scripts/a.mjs');
    expect(changeRefusal(d)).toMatch(/outside/);
  });

  it('packs a change small enough for a dispatch, and back', () => {
    const d = diff('apps/mobile/src/a.ts');
    expect(decodeChange(encodeChange(d))).toBe(d);
    expect(encodeChange(d).length).toBeLessThan(PHONE_CHANGE_MAX);
  });
});

describe('the phone helper', () => {
  it('takes a check of android, ios or both, with tags', () => {
    expect(requestRefusal({ phones: 'both', flows: 'smoke' })).toBe(null);
    expect(requestRefusal({ phones: 'android' })).toBe(null);
    expect(requestRefusal({ phones: 'windows' })).toMatch(/phones/);
    expect(requestRefusal({ phones: 'ios', flows: 'a; rm -rf /' })).toMatch(/tags/);
    expect(requestRefusal(null)).toMatch(/send/);
  });

  it('gives the manager each phone\'s flows, its failures and their pictures', () => {
    const r = reportOf({ platforms: [{ label: 'Android emulator', passed: 3, failed: 1, notRun: ['a'], flows: [{ name: 'ok', passed: true }, { name: 'JRN-008', file: 'f.yaml', passed: false, error: 'not found', shot: 'android-JRN-008.png' }] }] }, '/srv/agent/phones/1/report/shots');
    expect(r).toEqual([{ phone: 'Android emulator', passed: 3, failed: 1, notRun: 1, failures: [{ flow: 'JRN-008', file: 'f.yaml', error: 'not found', picture: '/srv/agent/phones/1/report/shots/android-JRN-008.png' }] }]);
    expect(reportOf(null, '/x')).toEqual([]);
  });
});

describe('the workflows', () => {
  it('apply the change in each phone job after Node and before the install, with main\'s check, and file nothing for it', () => {
    const yml = read('.github/workflows/phone-tests.yml');
    const jobs = yml.slice(yml.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1);
    const byName = Object.fromEntries(jobs.map((b) => [b.match(/^([\w-]+):/)![1], b]));
    for (const job of ['android', 'ios-server', 'ios']) {
      const b = byName[job]!;
      const at = b.indexOf("name: The fix team's change");
      expect(at, job).toBeGreaterThan(b.indexOf('actions/setup-node@'));
      expect(at, job).toBeLessThan(b.indexOf('- run: npm ci'));
      expect(b, job).toContain('PHONE_CHANGE: ${{ inputs.change }}');
      expect(b, job).toContain('node scripts/phone-change.mjs apply');
      // Docker Hub's sign-in only for a run with no change: its code runs on that machine.
      if (b.includes('dockerhub-username')) expect(b, job).toContain('dockerhub-username: ${{ !inputs.change && secrets.DOCKERHUB_USERNAME || \'\' }}');
    }
    const report = byName['report']!;
    expect(report).toMatch(/name: Claude looks at each failed screen\n\s+if: .*&& !inputs\.change/);
    expect(report).toMatch(/name: Tell the issues\n\s+if: \$\{\{ !inputs\.change \}\}/);
    // The inputs reach a script only through env, never inside a run line.
    expect(yml).not.toMatch(/run:.*\$\{\{ inputs\.change/);
  });

  it('gives the fix job\'s token to the phone helper and the step before Claude alone, never to Claude', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const fix = yml.slice(yml.indexOf('\n  fix:\n'), yml.indexOf('\n  check:\n'));
    const steps = fix.split(/\n {6}- /);
    const withToken = steps.filter((s) => s.includes('github.token'));
    // The step before Claude reads the open pull requests for others-work.json (scripts/user-issues.mjs othersWork).
    expect(withToken.map((s) => s.split('\n')[0])).toEqual(['name: The issue, and what came with it', 'name: The phone helper']);
    expect(fix.indexOf('name: The issue, and what came with it')).toBeLessThan(fix.indexOf('agent-sandbox.mjs" run'));
    for (const s of steps.filter((x) => x.includes('agent-sandbox.mjs" run'))) expect(s).not.toContain('GH_TOKEN');
    expect(fix).toContain('sudo install -m 644 "$RUNNER_TEMP/watch/agent-phone.mjs" /srv/agent/tools/phone.mjs');
    expect(fix).toContain('/srv/agent/tools/phone.mjs start');
  });

  it('never leaves a folder in the checkout\'s .git that the step that saves the fix cannot write', () => {
    // LAN-385, 2026-12-14: the helper, as root, wrote objects into base.git, and the patch step's git add failed.
    const helper = read('scripts/agent-phones.mjs');
    const change = helper.slice(helper.indexOf('function managerChange'), helper.indexOf('async function findRun'));
    expect(change).toContain('GIT_OBJECT_DIRECTORY: objects');
    expect(change).toContain("GIT_ALTERNATE_OBJECT_DIRECTORIES: join(process.env.BASE_GIT, 'objects')");
    expect(change).toContain('rmSync(objects, { recursive: true, force: true })');
    const yml = read('.github/workflows/user-issues.yml');
    const fix = yml.slice(yml.indexOf('\n  fix:\n'), yml.indexOf('\n  check:\n'));
    const patch = fix.split(/\n {6}- /).find((s) => s.includes('fix-patch .user-issues')) ?? '';
    expect(patch.indexOf('sudo chown -R "$(id -u):$(id -g)" "$GIT_DIR"')).toBeGreaterThan(-1);
    expect(patch.indexOf('sudo chown')).toBeLessThan(patch.indexOf('fix-patch .user-issues'));
  });
});

describe('the issues read (scripts/agent-linear.mjs)', () => {
  it('takes get of one issue and list with the door\'s filters, never a change', async () => {
    const { askRefusal } = await import('./agent-linear.mjs');
    expect(askRefusal({ op: 'get', issue: 'LAN-385' })).toBe(null);
    expect(askRefusal({ op: 'get', issue: '385' })).toBe(null);
    expect(askRefusal({ op: 'list', filter: { open: true, titleStarts: 'Nightly: ', comments: true } })).toBe(null);
    expect(askRefusal({ op: 'list', filter: { state: 'Live' } })).toMatch(/only these filters/);
    expect(askRefusal({ op: 'get', issue: 'LAN-1; drop' })).toMatch(/LAN-12/);
    expect(askRefusal({ op: 'update', issue: 'LAN-1' })).toMatch(/only get and list/);
    expect(askRefusal({ op: 'comment', issue: 'LAN-1', body: 'x' })).toMatch(/only get and list/);
    expect(askRefusal(null)).toMatch(/send/);
  });

  it('takes emails, IP addresses and phone numbers out of every answer, and keeps ids and dates', async () => {
    const { maskAnswer } = await import('./agent-linear.mjs');
    const a = maskAnswer({ data: { issue: { identifier: 'LAN-385', createdAt: '2026-12-14T10:00:00Z', description: 'from ana@example.org at 10.2.3.4, call +1 604 555 0199', creator: { email: 'x@y.com', name: 'Dev' } } } });
    expect(a).toEqual({ data: { issue: { identifier: 'LAN-385', createdAt: '2026-12-14T10:00:00Z', description: 'from [email] at [ip], call [phone]', creator: { email: null, name: 'Dev' } } } });
  });

  it('keeps the job\'s OIDC token request in the issues read, as root, never in Claude\'s step', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const fix = yml.slice(yml.indexOf('\n  fix:\n'), yml.indexOf('\n  check:\n'));
    expect(fix).not.toContain('LINEAR_API_KEY');
    const steps = fix.split(/\n {6}- /);
    const kept = steps.filter((s) => s.includes('ACTIONS_ID_TOKEN_REQUEST_TOKEN'));
    expect(kept.map((s) => s.split('\n')[0])).toEqual(['name: The issues read']);
    expect(kept[0]).toContain('sudo --preserve-env=ACTIONS_ID_TOKEN_REQUEST_URL,ACTIONS_ID_TOKEN_REQUEST_TOKEN,RUNNER_TEMP');
  });
});
