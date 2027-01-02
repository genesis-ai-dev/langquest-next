import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The phone tests leave a fix's raise of the web app's size limit out (scripts/phone-change.mjs), so the build of their
 * test server may not hold the limit: it stopped them before the first flow (LAN-781).
 */
const root = fileURLToPath(new URL('..', import.meta.url));
let dir = '';

/** What the real ui-web.sh and export-web.sh give the web export as NO_WEB_BUDGET. The export is a stand-in that says it and stops. */
function budgetLeftOut(env: Record<string, string>): string {
  try {
    execFileSync('bash', [join(dir, 'e2e/ui-web.sh'), '8787'], { env: { PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, ...env }, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    return /NO_WEB_BUDGET=\[(.*)\]/.exec((e as { stdout: string }).stdout)?.[1] ?? 'the export did not start';
  }
  return 'the export did not stop';
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ui-web-'));
  mkdirSync(join(dir, 'e2e'));
  mkdirSync(join(dir, 'bin'));
  for (const f of ['ui-web.sh', 'export-web.sh']) copyFileSync(join(root, 'e2e', f), join(dir, 'e2e', f));
  writeFileSync(join(dir, 'e2e/env.sh'), 'export EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421\n');
  writeFileSync(join(dir, 'bin/npm'), '#!/bin/bash\necho "NO_WEB_BUDGET=[${NO_WEB_BUDGET:-}]"\nexit 3\n');
  chmodSync(join(dir, 'bin/npm'), 0o755);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the web app\'s size limit in the build that e2e/ui-web.sh serves', () => {
  it('is not held on GitHub, where the phone tests run a fix without its raise', () => {
    expect(budgetLeftOut({ CI: 'true', GITHUB_ACTIONS: 'true' })).toBe('1');
  });

  it('is held on any other machine, the fix team\'s too', () => {
    expect(budgetLeftOut({})).toBe('');
    expect(budgetLeftOut({ CI: '1', AGENT_STACK: '1' })).toBe('');
  });

  it('is held on GitHub by web-smoke\'s production export', () => {
    const yml = readFileSync(join(root, '.github/workflows/guardrails.yml'), 'utf8');
    const smoke = yml.slice(yml.indexOf('\n  web-smoke:\n'), yml.indexOf('\n  ui-web:\n'));
    expect(smoke).toContain('npm run export:web -w mobile -- production');
    expect(smoke).not.toContain('NO_WEB_BUDGET');
  });
});
