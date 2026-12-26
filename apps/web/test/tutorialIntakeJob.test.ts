import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { filmName, heldFilmName, heldStillName } from '../../../server/tutorialIntakeModel';

/**
 * The intake job as the job container runs it (server/tutorialIntake.ts, its own process), against one local server
 * that is GitHub's release, the Worker's storage and the database at once, and drops connections as asked (LAN-544).
 */
const root = path.resolve(import.meta.dirname, '../../..');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const FILM = 'a film of the night '.repeat(500);
const HELD = 'a film the check held '.repeat(500);
const STILL = 'a wrong still '.repeat(100);

/** How a connection is lost: before the answer's headers, or in the middle of its body. */
type Drop = 'headers' | 'body';
type Run = { p_outcome: string; p_error_class: string | null; p_n: Record<string, number> };

let server: Server | undefined;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

/** `drops`: for a release file, how each of its next downloads is lost; when the list is used up it downloads whole. */
async function world(drops: Record<string, Drop[]>) {
  const films = [{ tutorial: 'record-a-passage', sha256: sha(FILM), bytes: FILM.length, seconds: 90, title: 'Record', description: 'What the video says.',
    playlist: 'Translators', position: 3, look: sha('look') }];
  const files: Record<string, string> = {
    'manifest-es.json': JSON.stringify({ language: 'es', films }),
    'status-es.json': JSON.stringify({ language: 'es', videos: [{ tutorial: 'key-words', heldFilm: { sha256: sha(HELD), bytes: HELD.length, stills: [
      { t: 9, says: '', picture: `${sha(STILL)}.jpg`, bytes: STILL.length, problems: ['Wrong.'], boxes: [null] }
    ] } }] }),
    [filmName('es', 'record-a-passage', sha(FILM))]: FILM,
    [heldFilmName('es', 'key-words', sha(HELD))]: HELD,
    [heldStillName('es', sha(STILL))]: STILL
  };
  const stored = new Set<string>();
  const asked: string[] = [];
  const runs: Run[] = [];
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = req.url!;
    if (url.startsWith('/release')) {
      const name = url.slice(url.lastIndexOf('/') + 1);
      if (!url.startsWith('/release-es/') || files[name] === undefined) return void res.writeHead(404).end();
      asked.push(name);
      const drop = drops[name]?.shift();
      if (drop === 'headers') return void req.socket.destroy();
      res.writeHead(200, { 'content-length': files[name].length });
      if (!drop) return void res.end(files[name]);
      res.write(files[name].slice(0, 100));
      return void setTimeout(() => res.destroy(), 20);
    }
    if (url.startsWith('/api/')) {
      if (req.method === 'PUT') stored.add(url);
      return void res.writeHead(req.method === 'PUT' || stored.has(url) ? 200 : 404).end();
    }
    if (url.endsWith('/diag_job_ingest')) runs.push(JSON.parse(Buffer.concat(chunks).toString()) as Run);
    res.writeHead(200, { 'content-type': 'application/json' }).end('true');
  };
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  /** One run of the job, to its end: the row it wrote in diag.job_runs. */
  const run = async (): Promise<Run> => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/tutorialIntake.ts'], {
      cwd: root, stdio: 'ignore',
      env: { PATH: process.env['PATH'], LANGQUEST_JOB: 'tutorial-intake', SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'test', API_URL: base, TUTORIALS_RELEASE: `${base}/release` }
    });
    await new Promise((resolve) => child.once('exit', resolve));
    return runs.at(-1)!;
  };
  return { run, stored, asked };
}

const heldFilm = heldFilmName('es', 'key-words', sha(HELD));
const still = heldStillName('es', sha(STILL));

describe('the intake job, when a connection to the release is lost', () => {
  it('brings the film and the picture in the same run, and records what was lost (LAN-544)', async () => {
    const w = await world({ [heldFilm]: ['body'], [still]: ['headers'] });
    expect(await w.run()).toMatchObject({
      p_outcome: 'ok', p_error_class: 'held_download:es:TypeError:UND_ERR_SOCKET', p_n: { films: 1, brought: 1, held: 2, failed: 0, lost: 2 }
    });
    expect(w.stored.size).toBe(3);
  }, 30_000);

  it('gives a file up after a second lost connection, names the step, goes on with the rest, and the next run brings it', async () => {
    const film = filmName('es', 'record-a-passage', sha(FILM));
    const w = await world({ [film]: ['body', 'body'] });
    expect(await w.run()).toMatchObject({
      p_outcome: 'partial', p_error_class: 'download:es:TypeError:UND_ERR_SOCKET', p_n: { films: 1, brought: 0, held: 2, failed: 1, lost: 1 }
    });
    expect(w.asked.filter((name) => name === film)).toHaveLength(2);
    expect(await w.run()).toMatchObject({ p_outcome: 'ok', p_error_class: null, p_n: { brought: 1, held: 0, failed: 0, lost: 0 } });
  }, 30_000);
});
