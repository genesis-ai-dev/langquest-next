import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The batch run of verse timings (scripts/timings/runner.py) on Bibles where Bible Brain lacks part of
// what its book list names (LAN-517): a chapter's audio answers 404, the text and the audio hold
// different books, or a chapter's audio file is cut short. The runner and fia-align's Bible Brain
// client are the real ones; the app's Worker and Bible Brain are local stand-ins, and the aligner
// (torch) is a stand-in that times any audio, refuses a file cut short as the real one does
// (viterbi's AudioTooShort), and fails on a broken file as a real error of the run.
const here = __dirname;
const pkg = mkdtempSync(join(tmpdir(), 'timings-gaps-'));
afterAll(() => rmSync(pkg, { recursive: true, force: true }));

beforeAll(() => {
  mkdirSync(join(pkg, 'fia_align'));
  writeFileSync(join(pkg, 'fia_align', '__init__.py'), '');
  copyFileSync(join(here, '..', 'tools', 'fia-align', 'fia_align', 'dbp.py'), join(pkg, 'fia_align', 'dbp.py'));
  writeFileSync(join(pkg, 'fia_align', 'romanize.py'), 'class RomanizationError(Exception): pass\n');
  writeFileSync(join(pkg, 'fia_align', 'viterbi.py'), 'class AudioTooShort(ValueError): pass\n');
  writeFileSync(
    join(pkg, 'fia_align', 'pipeline.py'),
    [
      'from . import dbp',
      'from .viterbi import AudioTooShort',
      'class AlignError(RuntimeError): pass',
      'class BibleBrainRun:',
      '    def __init__(self, client, bible_id, audio_fileset, text_fileset=None, versification="eng"):',
      '        self.client, self.bible_id, self.audio_fileset, self.text_fileset = client, bible_id, audio_fileset, text_fileset',
      '    def chapters(self, book):',
      '        for b in self.client.books(self.bible_id):',
      '            if b.get("book_id") == book:',
      '                return sorted(int(c) for c in b.get("chapters") or [])',
      '        raise dbp.NotAvailable(f"{self.bible_id} has no book {book}", 404)',
      '    def chapter(self, book, chapter):',
      '        self.client.text_rows(self.text_fileset, book, chapter)',
      '        row = self.client.download_row(self.audio_fileset, book, chapter)',
      '        if row["path"].endswith("/short.mp3"):',
      '            raise AudioTooShort("audio too short for text: 3000 frames < 7000 tokens + 400 repeats")',
      '        if row["path"].endswith("/broken.mp3"):',
      '            raise AlignError("the audio could not be decoded")',
      '        return {"format": "timing@1", "book": book, "chapter": chapter, "source": "ctc",',
      '                "check": {"ok": True}, "audio": {"durationMs": 60000}}',
      '',
    ].join('\n'),
  );
});

type Call = { action: string; body: Record<string, unknown> };
interface Source {
  /** The chapters of each book in Bible Brain's book list. */
  books: Record<string, number[]>;
  /** The chapters each book's text holds; every listed one when left out. */
  text?: Record<string, number[]>;
  /** The chapters each book's audio holds; every listed one when left out. */
  audio?: Record<string, number[]>;
  /** Chapters ("MAT 13") whose audio file is cut short. */
  short?: string[];
  /** Chapters whose audio file is broken. */
  broken?: string[];
}

const holds = (side: Record<string, number[]> | undefined, s: Source, book: string, ch: number) =>
  (side ?? s.books)[book]?.includes(ch) ?? false;

/** Runs one job of the runner over every book of `s`; gives the calls it made to the Worker. */
async function runJob(s: Source): Promise<{ code: number; stderr: string; calls: Call[] }> {
  const calls: Call[] = [];
  let claimed = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/token') return res.writeHead(200).end(JSON.stringify({ value: 'jwt' }));
    if (url.pathname === '/bb/bibles/BIBLEA') {
      const books = Object.entries(s.books).map(([book_id, chapters]) => ({ book_id, testament: 'NT', chapters }));
      return res.writeHead(200).end(JSON.stringify({ data: { books, filesets: {} } }));
    }
    const text = /^\/bb\/bibles\/filesets\/TEXTA\/(\w+)\/(\d+)$/.exec(url.pathname);
    if (text) {
      if (!holds(s.text, s, text[1]!, Number(text[2]))) return res.writeHead(404).end('{}');
      return res.writeHead(200).end(JSON.stringify({ data: [{ verse_start: 1, verse_end: 1, verse_text: 'words' }] }));
    }
    const dl = /^\/bb\/download\/AUDIOA\/(\w+)\/(\d+)$/.exec(url.pathname);
    if (dl) {
      if (!holds(s.audio, s, dl[1]!, Number(dl[2]))) return res.writeHead(404).end('{}');
      const name = `${dl[1]} ${dl[2]}`;
      const file = s.short?.includes(name) ? 'short' : s.broken?.includes(name) ? 'broken' : 'whole';
      return res.writeHead(200).end(JSON.stringify({ data: [{ path: `https://media.invalid/${file}.mp3` }] }));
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
          answer = { job_id: 'job-1', bible_id: 'BIBLEA', audio_fileset: 'AUDIOA', text_fileset: 'TEXTA', books: Object.keys(s.books), saved: [] };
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

function outcome(calls: Call[]) {
  const finish = calls.filter((c) => c.action === 'finish');
  expect(finish).toHaveLength(1);
  const last = calls.filter((c) => c.action === 'progress').at(-1)!.body;
  return {
    error: finish[0]!.body['error'] as string | null,
    saved: calls.filter((c) => c.action === 'save').flatMap((c) => (c.body['results'] as { book: string; chapter: number }[]).map((d) => `${d.book} ${d.chapter}`)),
    done: last['done'],
    total: last['total'],
    note: String(last['note']),
  };
}

describe('the timings runner where Bible Brain lacks part of a Bible', () => {
  it('ends the job without an error when a chapter of the book list has no audio, and counts the chapter in the progress line', async () => {
    const { code, stderr, calls } = await runJob({ books: { '1TH': [1, 2, 3] }, audio: { '1TH': [1, 2] } });
    expect(code, stderr).toBe(0);
    const o = outcome(calls);
    expect(o.error).toBeNull();
    expect(o.saved).toEqual(['1TH 1', '1TH 2']);
    expect([o.done, o.total]).toEqual([3, 3]);
    expect(o.note).toContain('1 not at the source (1TH 3)');
  }, 30_000);

  it('ends the job without an error when the text and the audio hold different books', async () => {
    const { code, stderr, calls } = await runJob({
      books: { MRK: [1, 2], ACT: [1, 2, 3] },
      text: { ACT: [1, 2, 3] },
      audio: { MRK: [1, 2] },
    });
    expect(code, stderr).toBe(0);
    const o = outcome(calls);
    expect(o.error).toBeNull();
    expect(o.saved).toEqual([]);
    expect([o.done, o.total]).toEqual([5, 5]);
    expect(o.note).toContain('2 not at the source (MRK, ACT)');
  }, 30_000);

  it('ends the job without an error when the audio file of a chapter is cut short at the source', async () => {
    const { code, stderr, calls } = await runJob({ books: { MAT: [12, 13, 14] }, short: ['MAT 13'] });
    expect(code, stderr).toBe(0);
    const o = outcome(calls);
    expect(o.error).toBeNull();
    expect(o.saved).toEqual(['MAT 12', 'MAT 14']);
    expect(o.note).toContain('1 with audio too short at the source (MAT 13)');
  }, 30_000);

  it('still ends the job with an error for a chapter that failed for another reason', async () => {
    const { code, stderr, calls } = await runJob({ books: { MAT: [1, 2, 3] }, audio: { MAT: [1, 2] }, broken: ['MAT 2'] });
    expect(code, stderr).toBe(0);
    const o = outcome(calls);
    expect(o.error).toBe('1 chapters failed: MAT 2: the audio could not be decoded');
    expect(o.note).toContain('1 not at the source (MAT 3)');
  }, 30_000);

  it('still ends the job with an error when chapters were there and none could be timed', async () => {
    const { code, stderr, calls } = await runJob({ books: { MAT: [1, 2] }, short: ['MAT 1', 'MAT 2'] });
    expect(code, stderr).toBe(0);
    expect(outcome(calls).error).toBe('no chapter could be timed (MAT 1: audio too short at the source)');
  }, 30_000);
});
