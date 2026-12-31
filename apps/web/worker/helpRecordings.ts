import { REPOSITORY } from '../../../server/tutorialFeedback';
import type { BlobBucket } from './blobs';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';
import { r2Bucket } from './r2';

/**
 * The door of the weekly job that records help mode's new words (.github/workflows/help-recordings.yml,
 * scripts/help-recordings.ts, docs/localization.md "Help audio"):
 *
 *   GET  /api/help-recordings/<language>/index.json   the list of a language, as the store has it now
 *   PUT  /api/help-recordings/<language>/<hash>.m4a   one recording
 *   PUT  /api/help-recordings/<language>/index.json   { lines: [hash] }   the list, which is what phones read
 *   POST /api/help-recordings                         how far the run is (ops.help_recording_runs), for the dashboard
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token GitHub gives the job (githubOidc.ts). It
 * reaches nothing but `help-audio/` in the bucket. People read the same files through helpAudio.ts, without sign-in.
 */
export const HELP_RECORDINGS_PATH = '/api/help-recordings';
export const HELP_RECORDINGS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/help-recordings',
  workflowRef: `${REPOSITORY}/.github/workflows/help-recordings.yml@refs/heads/main`
};
const LANGUAGE = '[a-z]{2,3}(?:-[A-Z][a-z]{3})?';
const FILE = new RegExp(`^${HELP_RECORDINGS_PATH}/(${LANGUAGE})/(index\\.json|[0-9a-f]{16}\\.m4a)$`);
const HASH = /^[0-9a-f]{16}$/;
/** The longest help text is about a minute: 250 KB. */
const MAX_FILE = 2 * 1024 * 1024;
const MAX_JSON = 512 * 1024;
const MAX_LINES = 20_000;
/** At most this many files are looked for before a list names them; the job lists at most 800 new ones at a time. */
const MAX_NEW = 900;

export interface HelpLanguageRun { language: string; lines: number; missing: number; made: number; failed: number; bytes: number; examples: [string, string][] }
export interface HelpRun { startedAt: string; finishedAt: string | null; usd: number; problem: string | null; languages: HelpLanguageRun[] }

export interface HelpRecordingsDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  bucket: BlobBucket;
  put(run: HelpRun & { run: number; attempt: number }): Promise<void>;
}

/** What the database refuses in words: half a letter, and the letter zero. */
const UNSTORED = /[\p{Cs}\0]/u;
class Refused extends Error {}
const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

function number(v: unknown, what: string, max: number, whole = true): number {
  if (typeof v !== 'number' || !(v >= 0 && v <= max) || (whole && !Number.isInteger(v))) throw new Refused(`${what}: a number from 0 to ${max}`);
  return v;
}
function time(v: unknown, what: string): string {
  if (typeof v !== 'string' || v.length > 40 || !Number.isFinite(Date.parse(v))) throw new Refused(`${what}: a time`);
  return new Date(v).toISOString();
}
function text(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string' || !v.trim() || UNSTORED.test(v)) throw new Refused(`${what}: words`);
  return v.length > max ? `${v.slice(0, max - 1).replace(/\p{Cs}$/u, '')}…` : v;
}

/** How far a run is, as the workflow sends it, checked field by field. */
export function parseHelpRun(body: unknown): HelpRun {
  if (!isObj(body)) throw new Refused('an object: startedAt, finishedAt, usd, problem, languages');
  const list = body['languages'];
  if (!Array.isArray(list) || list.length > 100) throw new Refused('languages: at most 100');
  return {
    startedAt: time(body['startedAt'], 'startedAt'),
    finishedAt: body['finishedAt'] == null ? null : time(body['finishedAt'], 'finishedAt'),
    usd: number(body['usd'], 'usd', 10_000, false),
    problem: body['problem'] == null ? null : text(body['problem'], 'problem', 400),
    languages: list.map((l: unknown, i): HelpLanguageRun => {
      const at = `languages[${i}]`;
      if (!isObj(l) || typeof l['language'] !== 'string' || !new RegExp(`^${LANGUAGE}$`).test(l['language'])) throw new Refused(`${at}: a language`);
      const examples = l['examples'];
      if (!Array.isArray(examples) || examples.length > 50) throw new Refused(`${at}.examples: at most 50`);
      return {
        language: l['language'],
        lines: number(l['lines'], `${at}.lines`, MAX_LINES), missing: number(l['missing'], `${at}.missing`, MAX_LINES),
        made: number(l['made'], `${at}.made`, MAX_LINES), failed: number(l['failed'], `${at}.failed`, MAX_LINES),
        bytes: number(l['bytes'], `${at}.bytes`, 10 ** 11),
        examples: examples.map((e: unknown): [string, string] => {
          if (!Array.isArray(e) || typeof e[0] !== 'string' || !HASH.test(e[0])) throw new Refused(`${at}.examples: [the file's name, its words]`);
          return [e[0], text(e[1], `${at}.examples`, 160)];
        })
      };
    })
  };
}

/** A body of at most `max` bytes. */
async function bytesOf(request: Request, max: number): Promise<Uint8Array> {
  const too = () => new Refused(`at most ${max / 1024} KB`);
  if (Number(request.headers.get('content-length') ?? 0) > max) throw too();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > max) throw too();
  return bytes;
}
function parsed(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Refused('not JSON');
  }
}
const linesIn = (body: unknown): string[] => (isObj(body) && Array.isArray(body['lines']) ? body['lines'].filter((h): h is string => typeof h === 'string' && HASH.test(h)) : []);

async function putList(bucket: BlobBucket, language: string, bytes: Uint8Array): Promise<Response> {
  const body = parsed(bytes);
  const asked = isObj(body) ? body['lines'] : null;
  const lines = [...new Set(linesIn(body))].sort();
  if (!Array.isArray(asked) || asked.length > MAX_LINES || lines.length !== asked.length) throw new Refused('lines: the name of each recording, once');
  const name = `help-audio/${language}/index.json`;
  const old = await bucket.get(name);
  const had = new Set(old ? linesIn(await new Response(old.body).json()) : []);
  // Phones read this list: a wrong one would silence help in a whole language.
  if (!lines.length || lines.length < had.size / 2) return json(409, { error: `The list would drop from ${had.size} recordings to ${lines.length}: not taken.` });
  const fresh = lines.filter((h) => !had.has(h));
  if (fresh.length > MAX_NEW) throw new Refused(`at most ${MAX_NEW} new recordings in one list`);
  let absent = 0;
  for (let i = 0; i < fresh.length; i += 6) absent += (await Promise.all(fresh.slice(i, i + 6).map((h) => bucket.head(`help-audio/${language}/${h}.m4a`)))).filter((o) => !o).length;
  if (absent) return json(409, { error: `${absent} recordings of the list are not in the store.` });
  const out = new TextEncoder().encode(JSON.stringify({ lines }));
  await bucket.put(name, out, out.length, hex(await crypto.subtle.digest('SHA-256', out)), 'application/json');
  return json(200, { lines: lines.length, new: fresh.length });
}

export async function handleHelpRecordings(request: Request, deps: HelpRecordingsDeps): Promise<Response> {
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, HELP_RECORDINGS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${HELP_RECORDINGS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const { pathname } = new URL(request.url);
  try {
    if (pathname === HELP_RECORDINGS_PATH) {
      if (request.method !== 'POST') return json(405, { error: 'POST how far the run is.' });
      await deps.put({ run: Number(run.runId), attempt: Number(run.runAttempt) || 1, ...parseHelpRun(parsed(await bytesOf(request, MAX_JSON))) });
      return json(200, { kept: true });
    }
    const match = FILE.exec(pathname);
    if (!match) return json(404, { error: 'No such recording.' });
    const [, language, file] = match as unknown as [string, string, string];
    if (request.method === 'GET' && file === 'index.json') {
      const list = await deps.bucket.get(`help-audio/${language}/index.json`);
      return list ? new Response(list.body, { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } }) : json(404, { error: 'No recordings in this language yet.' });
    }
    if (request.method !== 'PUT') return json(405, { error: 'PUT a recording or a list.' });
    if (file === 'index.json') return await putList(deps.bucket, language, await bytesOf(request, MAX_JSON));
    const bytes = await bytesOf(request, MAX_FILE);
    // An MPEG-4 file says "ftyp" after its first length.
    if (bytes.length < 500 || String.fromCharCode(...bytes.slice(4, 8)) !== 'ftyp') throw new Refused('an .m4a file');
    await deps.bucket.put(`help-audio/${language}/${file}`, bytes, bytes.length, hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), 'audio/mp4');
    return json(200, { kept: true });
  } catch (e) {
    if (e instanceof Refused) return json(400, { error: e.message });
    throw e;
  }
}

/** The door's store and its database call with the service role (index.ts). */
export function helpRecordingsDeps(env: Env, verify: HelpRecordingsDeps['verify']): HelpRecordingsDeps {
  return {
    verify,
    bucket: r2Bucket(env.BLOBS),
    put: async (run) => {
      const { error } = await serviceClient(env).rpc('ops_help_recording_run_put', { p: run });
      if (error) throw new Error(`ops_help_recording_run_put: ${error.message}`);
    }
  };
}
