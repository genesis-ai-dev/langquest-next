import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// The runner of the batch run of verse timings talks to the app's Worker through Cloudflare, which
// answers HTTP 403 (code 1010) to urllib's own name, Python-urllib/3.x (LAN-508).
const stubs = mkdtempSync(join(tmpdir(), 'timings-runner-'));
afterAll(() => rmSync(stubs, { recursive: true, force: true }));

describe('the timings runner asking the app', () => {
  it('names itself, so the server does not refuse it as a browser signature', async () => {
    mkdirSync(join(stubs, 'fia_align'));
    writeFileSync(join(stubs, 'fia_align', '__init__.py'), '');
    writeFileSync(join(stubs, 'fia_align', 'dbp.py'), 'class BibleBrain:\n    def __init__(self, key): pass\n    def get(self, path, **q): return {}\nclass NotAvailable(Exception): pass\n');
    writeFileSync(join(stubs, 'fia_align', 'pipeline.py'), 'class AlignError(Exception): pass\nclass BibleBrainRun: pass\n');
    writeFileSync(join(stubs, 'fia_align', 'romanize.py'), 'class RomanizationError(Exception): pass\n');

    const seen: string[] = [];
    const server = createServer((req, res) => {
      const agent = String(req.headers['user-agent'] ?? '');
      seen.push(agent);
      if (agent.startsWith('Python-urllib')) {
        res.writeHead(403).end('error code: 1010');
      } else if (req.url?.startsWith('/token')) {
        res.writeHead(200).end(JSON.stringify({ value: 'jwt' }));
      } else {
        res.writeHead(200).end(JSON.stringify({ claim: null }));
      }
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const run = await new Promise<{ code: number; stderr: string }>((ok) => {
        execFile(
          'python3',
          ['-I', '-c', 'import sys; sys.path[:0]=[sys.argv[1], sys.argv[2]]; import runner; sys.argv=["runner"]; sys.exit(runner.main())', stubs, join(__dirname, 'timings')],
          {
            env: {
              ...process.env,
              TIMING_JOBS_URL: `${base}/api/timing-jobs`,
              ACTIONS_ID_TOKEN_REQUEST_URL: `${base}/token?x=1`,
              ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'bearer',
              BIBLE_BRAIN_ACCESS_KEY: 'key',
            },
          },
          (err, _out, stderr) => ok({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stderr }),
        );
      });
      expect(run.stderr).not.toContain('1010');
      expect(run.code).toBe(0);
      expect(seen.length).toBeGreaterThanOrEqual(2);
      expect(seen.every((a) => !a.startsWith('Python-urllib'))).toBe(true);
    } finally {
      server.close();
    }
  });
});
