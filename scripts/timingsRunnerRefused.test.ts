import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The batch run of verse timings (scripts/timings/runner.py) when Bible Brain refuses a runner's
// machine (LAN-517): one aligner got HTTP 403 for every Bible's own page (/bibles/{id}) for half an
// hour while the other aligners went on, and it ended every job it claimed as failed, about one in
// 3 s, until the queue was empty. The runner and fia-align's Bible Brain client are the real ones; the
// app's Worker (a queue of jobs) and Bible Brain are local stand-ins, and so is the aligner (torch),
// which reads the Bible's page when it starts, as fia-align's BibleBrainRun does.
const here = __dirname;
const pkg = mkdtempSync(join(tmpdir(), 'timings-refused-'));
afterAll(() => rmSync(pkg, { recursive: true, force: true }));

beforeAll(() => {
  mkdirSync(join(pkg, 'fia_align'));
  writeFileSync(join(pkg, 'fia_align', '__init__.py'), '');
  copyFileSync(join(here, '..', 'tools', 'fia-align', 'fia_align', 'dbp.py'), join(pkg, 'fia_align', 'dbp.py'));
  writeFileSync(join(pkg, 'fia_align', 'romanize.py'), 'class RomanizationError(Exception): pass\n');
  writeFileSync(
    join(pkg, 'fia_align', 'pipeline.py'),
    [
      'from . import dbp',
      'class AlignError(RuntimeError): pass',
      'class BibleBrainRun:',
      '    def __init__(self, client, bible_id, audio_fileset, text_fileset=None, versification="eng"):',
      '        self.client, self.bible_id, self.audio_fileset, self.text_fileset = client, bible_id.upper(), audio_fileset, text_fileset',
      '        self.fs = client.fileset(self.bible_id, audio_fileset)',
      '    def chapters(self, book):',
      '        for b in self.client.books(self.bible_id):',
      '            if b.get("book_id") == book:',
      '                return sorted(int(c) for c in b.get("chapters") or [])',
      '        raise dbp.NotAvailable(f"{self.bible_id} has no book {book}", 404)',
      '    def chapter(self, book, chapter):',
      '        self.client.text_rows(self.text_fileset, book, chapter)',
      '        self.client.download_row(self.audio_fileset, book, chapter)',
      '        return {"format": "timing@1", "book": book, "chapter": chapter, "source": "ctc",',
      '                "check": {"ok": True}, "audio": {"durationMs": 60000}}',
      '',
    ].join('\n'),
  );
});

type Call = { action: string; body: Record<string, unknown> };

/**
 * Runs the runner over a queue of one job for each Bible in `bibles`, while Bible Brain answers
 * `status` for the page of each Bible in `refused`. Gives the calls it made to the Worker.
 */
async function runQueue(bibles: string[], refused: string[], status = 403) {
  const calls: Call[] = [];
  const queue = [...bibles];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/token') return res.writeHead(200).end(JSON.stringify({ value: 'jwt' }));
    const page = /^\/bb\/bibles\/(\w+)$/.exec(url.pathname);
    if (page) {
      const id = page[1]!;
      if (refused.includes(id)) return res.writeHead(status).end('{}');
      const filesets = { 'dbp-prod': [{ id: `${id}N1DA`, type: 'audio', size: 'NT' }] };
      return res.writeHead(200).end(JSON.stringify({ data: { books: [{ book_id: 'MRK', testament: 'NT', chapters: [1, 2] }], filesets } }));
    }
    if (/^\/bb\/bibles\/filesets\/\w+\/\w+\/\d+$/.test(url.pathname)) {
      return res.writeHead(200).end(JSON.stringify({ data: [{ verse_start: 1, verse_end: 1, verse_text: 'words' }] }));
    }
    if (/^\/bb\/download\/\w+\/\w+\/\d+$/.test(url.pathname)) {
      return res.writeHead(200).end(JSON.stringify({ data: [{ path: 'https://media.invalid/whole.mp3' }] }));
    }
    if (url.pathname === '/api/timing-jobs') {
      const action = [...url.searchParams.keys()][0] ?? '';
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        calls.push({ action, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {} });
        let answer: unknown = null;
        const next = action === 'claim' ? queue.shift() : undefined;
        if (next) {
          answer = { job_id: `job-${next}`, bible_id: next, audio_fileset: `${next}N1DA`, text_fileset: `${next}N_ET`, books: ['MRK'], saved: [] };
        }
        res.writeHead(200).end(JSON.stringify({ [action]: answer }));
      });
      return;
    }
    res.writeHead(500).end('{}');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const run = await new Promise<{ code: number; stderr: string }>((ok) => {
      execFile(
        'python3',
        [
          '-I',
          '-c',
          'import sys; sys.path[:0]=[sys.argv[1], sys.argv[2]]; import runner; sys.argv=["runner","--gap","0"]; sys.exit(runner.main())',
          pkg,
          join(here, 'timings'),
        ],
        {
          env: {
            ...process.env,
            TIMING_JOBS_URL: `${base}/api/timing-jobs`,
            ACTIONS_ID_TOKEN_REQUEST_URL: `${base}/token?x=1`,
            ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'bearer',
            BIBLE_BRAIN_ACCESS_KEY: 'key',
            FIA_BIBLEBRAIN_BASE: `${base}/bb`,
          },
        },
        (err, _out, stderr) => ok({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stderr }),
      );
    });
    const of = (action: string) => calls.filter((c) => c.action === action);
    return {
      ...run,
      claims: bibles.length - queue.length,
      finished: Object.fromEntries(of('finish').map((c) => [String(c.body['job']), c.body['error'] ?? null])),
      released: of('release').map((c) => String(c.body['job'])),
      left: queue.length,
    };
  } finally {
    server.close();
  }
}

const ten = Array.from({ length: 10 }, (_, i) => `BIBLE${i}`);

describe('the timings runner when Bible Brain refuses its machine', () => {
  it('ends no job and stops after three Bibles in a row, so the queue keeps the other jobs', async () => {
    const r = await runQueue(ten, ten);
    expect(r.code, r.stderr).toBe(0);
    expect(r.finished).toEqual({});
    expect(r.released).toEqual([]);
    expect(r.claims).toBe(3);
    expect(r.left).toBe(7);
    expect(r.stderr).toContain('this runner stops');
  }, 30_000);

  it('leaves one refused Bible for another run and times the next Bibles', async () => {
    const r = await runQueue(['BIBLEA', 'BIBLEB', 'BIBLEC'], ['BIBLEA']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.finished).toEqual({ 'job-BIBLEB': null, 'job-BIBLEC': null });
    expect(r.released).toEqual([]);
    expect(r.left).toBe(0);
  }, 30_000);

  it('keeps going after two refused Bibles when the third answers', async () => {
    const r = await runQueue(['BIBLEA', 'BIBLEB', 'BIBLEC', 'BIBLED', 'BIBLEE'], ['BIBLEA', 'BIBLEB', 'BIBLED']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.finished).toEqual({ 'job-BIBLEC': null, 'job-BIBLEE': null });
    expect(r.left).toBe(0);
  }, 30_000);

  it('still ends a job with an error when Bible Brain has no such Bible', async () => {
    const r = await runQueue(['BIBLEA', 'BIBLEB'], ['BIBLEA'], 404);
    expect(r.code, r.stderr).toBe(0);
    expect(r.finished).toEqual({ 'job-BIBLEA': 'NotAvailable: Bible Brain GET /bibles/BIBLEA -> HTTP 404', 'job-BIBLEB': null });
  }, 30_000);
});
