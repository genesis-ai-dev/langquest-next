import { describe, expect, it } from 'vitest';
import { handleApi, type ApiDeps } from '../worker/api';
import type { BlobBucket } from '../worker/blobs';
import { handleHelpRecordings, HELP_RECORDINGS_RULE, type HelpRecordingsDeps, type HelpRun } from '../worker/helpRecordings';
import { routeClass } from '../worker/requestTally';

// The door of the weekly job that records help mode's new words (worker/helpRecordings.ts): only its workflow gets in,
// it reaches nothing but help-audio/, and a list that phones read never names a missing file nor loses half its lines.

const A = '0123456789abcdef', B = '1123456789abcdef', C = '2123456789abcdef', D = '3123456789abcdef';
const M4A = new Uint8Array(600).map((_, i) => ([0, 0, 0, 28, 0x66, 0x74, 0x79, 0x70][i] ?? 1));

function world(objects: Record<string, string | Uint8Array> = {}) {
  const store = new Map(Object.entries(objects)), runs: (HelpRun & { run: number })[] = [];
  const size = (v: string | Uint8Array) => v.length;
  const bucket: BlobBucket = {
    async get(key) { const v = store.get(key); return v === undefined ? null : { size: size(v), body: new Response(v as BodyInit).body! }; },
    async head(key) { const v = store.get(key); return v === undefined ? null : { size: size(v) }; },
    async put(key, body, length, sha256) {
      const bytes = body as Uint8Array<ArrayBuffer>;
      expect(Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex')).toBe(sha256);
      expect(bytes.length).toBe(length);
      store.set(key, key.endsWith('.json') ? new TextDecoder().decode(bytes) : bytes);
      return { size: length };
    },
    async delete() { throw new Error('nothing is deleted'); },
    async list() { throw new Error('nothing is listed'); }
  };
  const deps: HelpRecordingsDeps = {
    verify: async (token, rule) => (token === 'good' && rule === HELP_RECORDINGS_RULE ? { repository: 'r', workflowRef: rule.workflowRef, runId: '77', runAttempt: '2', eventName: 'schedule' } : null),
    bucket, put: async (r) => { runs.push(r); }
  };
  const ask = (method: string, path: string, body?: unknown, token = 'good') => handleHelpRecordings(new Request(`https://x/api/help-recordings${path}`, {
    method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: (body instanceof Uint8Array ? body : JSON.stringify(body)) as BodyInit })
  }), deps);
  return { deps, store, runs, ask };
}

describe('/api/help-recordings', () => {
  it('lets in only its workflow on main, and is counted with the jobs', async () => {
    const w = world();
    expect(HELP_RECORDINGS_RULE.workflowRef).toMatch(/\/help-recordings\.yml@refs\/heads\/main$/);
    for (const [method, path] of [['GET', '/fr/index.json'], ['PUT', `/fr/${A}.m4a`], ['PUT', '/fr/index.json'], ['POST', '']] as const) expect((await w.ask(method, path, method === 'GET' ? undefined : M4A, 'bad')).status).toBe(401);
    expect(w.store.size).toBe(0);
    expect(routeClass('PUT', `/api/help-recordings/fr/${A}.m4a`)).toBe('jobs');
    expect((await handleApi(new Request('https://x/api/help-recordings', { method: 'POST' }), { profileOf: async () => null } as unknown as ApiDeps)).status).toBe(503);
  });

  it('keeps a recording, then a list that names it', async () => {
    const w = world({ 'help-audio/fr/index.json': JSON.stringify({ lines: [A] }) });
    expect((await w.ask('PUT', '/fr/index.json', { lines: [A, B] })).status).toBe(409);
    expect((await w.ask('PUT', `/fr/${B}.m4a`, M4A)).status).toBe(200);
    expect(await (await w.ask('PUT', '/fr/index.json', { lines: [B, A] })).json()).toEqual({ lines: 2, new: 1 });
    expect(await (await w.ask('GET', '/fr/index.json')).json()).toEqual({ lines: [A, B] });
    // A language's first list.
    expect((await w.ask('GET', '/zh-Hans/index.json')).status).toBe(404);
    await w.ask('PUT', `/zh-Hans/${C}.m4a`, M4A);
    expect((await w.ask('PUT', '/zh-Hans/index.json', { lines: [C] })).status).toBe(200);
    expect([...w.store.keys()].every((k) => k.startsWith('help-audio/'))).toBe(true);
  });

  it('refuses a list that would silence help, a file that is no recording, and any other place in the store', async () => {
    const before = JSON.stringify({ lines: [A, B, C] });
    const w = world({ 'help-audio/fr/index.json': before, 'org-1/secret.m4a': 'x' });
    for (const lines of [[], [A]]) expect((await w.ask('PUT', '/fr/index.json', { lines })).status).toBe(409);
    for (const body of [{ lines: [A, A] }, { lines: [A, B, 'x'] }, { lines: A }, {}, M4A]) expect((await w.ask('PUT', '/fr/index.json', body)).status, JSON.stringify(body)).toBe(400);
    expect(w.store.get('help-audio/fr/index.json')).toBe(before);
    expect((await w.ask('PUT', '/fr/index.json', { lines: [A, B] })).status).toBe(200);
    for (const bytes of [new Uint8Array(600), M4A.slice(0, 100), new Uint8Array(3 * 1024 * 1024)]) expect((await w.ask('PUT', `/fr/${D}.m4a`, bytes)).status).toBe(400);
    for (const path of ['/fr/../../org-1/secret.m4a', '/org-1/secret.m4a', '/fr/x.m4a', `/${D}.m4a`]) expect((await w.ask('PUT', path, M4A)).status, path).toBe(404);
    expect(w.store.size).toBe(2);
  });

  it('keeps how far a run is under the run that GitHub names, and refuses what is not as it should be', async () => {
    const w = world();
    const language = { language: 'fr', lines: 3000, missing: 2, made: 1, failed: 1, bytes: 12000, examples: [[A, 'Touchez ici.']] };
    const run = { startedAt: '2027-01-03T08:20:00.000Z', finishedAt: null, usd: 0.25, problem: null, languages: [language] };
    expect((await w.ask('POST', '', { ...run, run: 1 })).status).toBe(200);
    expect(w.runs).toEqual([{ ...run, run: 77, attempt: 2 }]);
    const bad = [{ ...run, startedAt: 'soon' }, { ...run, usd: '1' }, { ...run, languages: {} }, { ...run, languages: [{ ...language, made: -1 }] }, { ...run, languages: [{ ...language, language: '../x' }] }, { ...run, languages: [{ ...language, examples: [['x', 'y']] }] }];
    for (const b of bad) expect((await w.ask('POST', '', b)).status, JSON.stringify(b)).toBe(400);
    expect(w.runs).toHaveLength(1);
    // Long words are cut, not refused: a run's record never fails for its examples.
    await w.ask('POST', '', { ...run, languages: [{ ...language, examples: [[A, 'x'.repeat(500)]] }] });
    expect(w.runs[1]!.languages[0]!.examples[0]![1]).toHaveLength(160);
  });
});
