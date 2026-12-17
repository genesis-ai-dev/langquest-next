import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The batch run of verse timings (scripts/timings/runner.py) on a Bible whose book list names a
// chapter that the recording does not hold: Bible Brain answers 404 for that chapter's audio
// (LAN-517). The runner and fia-align's Bible Brain client are the real ones; the app's Worker and
// Bible Brain are local stand-ins, and the aligner (torch) is a stand-in that times any audio.
const here = __dirname;
const pkg = mkdtempSync(join(tmpdir(), 'timings-missing-'));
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
      '        self.client, self.bible_id, self.audio_fileset = client, bible_id, audio_fileset',
      '    def chapters(self, book):',
      '        for b in self.client.books(self.bible_id):',
      '            if b.get("book_id") == book:',
      '                return sorted(int(c) for c in b.get("chapters") or [])',
      '        raise dbp.NotAvailable(f"{self.bible_id} has no book {book}", 404)',
      '    def chapter(self, book, chapter):',
      '        self.client.download_row(self.audio_fileset, book, chapter)',
      '        return {"format": "timing@1", "book": book, "chapter": chapter, "source": "ctc",',
      '                "check": {"ok": True}, "audio": {"durationMs": 60000}}',
      '',
    ].join('\n'),
  );
});

type Call = { action: string; body: Record<string, unknown> };

/** Runs one job of the runner: `chapters` in the book list, `audio` the chapters the recording holds. */
async function runJob(chapters: number[], audio: number[]): Promise<{ code: number; stderr: string; calls: Call[] }> {
  const calls: Call[] = [];
  let claimed = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/token') return res.writeHead(200).end(JSON.stringify({ value: 'jwt' }));
    if (url.pathname === '/bb/bibles/BIBLEA') {
      return res.writeHead(200).end(JSON.stringify({ data: { books: [{ book_id: '1TH', testament: 'NT', chapters }], filesets: {} } }));
    }
    const dl = /^\/bb\/download\/AUDIOA\/1TH\/(\d+)$/.exec(url.pathname);
    if (dl) {
      if (!audio.includes(Number(dl[1]))) return res.writeHead(404).end('{}');
      return res.writeHead(200).end(JSON.stringify({ data: [{ path: 'https://media.invalid/a.mp3' }] }));
    }
    if (url.pathname === '/api/timing-jobs') {
      const action = [...url.searchParams.keys()][0] ?? '';
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        calls.push({ action, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {} });
        let answer: unknown = null;
        if (action === 'claim' && !claimed) {
          claimed = true;
          answer = { job_id: 'job-1', bible_id: 'BIBLEA', audio_fileset: 'AUDIOA', text_fileset: 'TEXTA', books: ['1TH'], saved: [] };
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
          'import sys; sys.path[:0]=[sys.argv[1], sys.argv[2]]; import runner; sys.argv=["runner","--gap","0","--max-jobs","1"]; sys.exit(runner.main())',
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
    return { ...run, calls };
  } finally {
    server.close();
  }
}

describe('the timings runner on a chapter that the recording does not hold', () => {
  it('saves the other chapters and ends the job without an error, with the skip in its progress line', async () => {
    const { code, stderr, calls } = await runJob([1, 2, 3], [1, 2]);
    expect(code, stderr).toBe(0);
    const saved = calls.filter((c) => c.action === 'save').flatMap((c) => c.body['results'] as { chapter: number }[]);
    expect(saved.map((d) => d.chapter)).toEqual([1, 2]);
    const finish = calls.filter((c) => c.action === 'finish');
    expect(finish).toHaveLength(1);
    expect(finish[0]!.body['error']).toBeNull();
    const last = calls.filter((c) => c.action === 'progress').at(-1)!.body;
    expect(last['done']).toBe(3);
    expect(last['total']).toBe(3);
    expect(String(last['note'])).toContain('1 not at the source (1TH 3)');
  }, 30_000);

  it('still ends with an error when the recording holds no chapter of the job', async () => {
    const { code, stderr, calls } = await runJob([1, 2, 3], []);
    expect(code, stderr).toBe(0);
    const finish = calls.filter((c) => c.action === 'finish');
    expect(finish).toHaveLength(1);
    expect(String(finish[0]!.body['error'])).toContain('no chapter could be timed');
  }, 30_000);
});
