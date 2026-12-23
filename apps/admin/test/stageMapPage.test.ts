import { describe, expect, it } from 'vitest';
import { STAGE_MAP_SCRIPT, STAGE_MAP_VERSION } from '../src/generated/stageMapPage';
import { handle } from '../src/index';
import type { Env } from '../src/env';
import { SM_LOGIC } from '../src/pageStageMap';
import { parseMapAction } from '../../web/worker/mapActions';

type Line = Record<string, unknown>;
type Open = (from: number) => Promise<ReadableStream<Uint8Array>>;
const logic = new Function(`${SM_LOGIC}; return { smSave, smAnswer };`)() as {
  smSave: (draft: { id: string; name: string }, v: object, after: string | null) => { version: { claude: boolean; what: string[] } };
  smAnswer: (open: Open, on: (line: Line) => void, fault: (t: string) => Error, wait: (ms: number) => Promise<void>) => Promise<void>;
};
const ID = '5a000000-0000-4000-8000-000000000001';
const bodyOf = (...parts: string[]) => new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
const get = (path: string) => handle(new Request(`https://app.langquest.org${path}`), { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_ANON_KEY: 'k' } as Env);

describe('the page of the map', () => {
  it('gives the map\'s script by its version, to keep, and the page for any other name', async () => {
    const res = await get(`/ops-dashboard/stage-map-${STAGE_MAP_VERSION}.js`);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await res.text()).toBe(STAGE_MAP_SCRIPT);
    expect((await get('/ops-dashboard/stage-map-0.js')).headers.get('content-type')).toContain('text/html');
  });

  it('writes no style in HTML, which the page\'s policy refuses', () => {
    expect(STAGE_MAP_SCRIPT).not.toMatch(/<[a-z][^<>`]*\sstyle=/);
  });

  it('sends a version of a draft that the Worker takes', () => {
    const sent = logic.smSave({ id: ID, name: 'Draft 1' }, { id: ID, by: 'Claude', at: 5, what: Array.from({ length: 30 }, () => 'x'.repeat(900)), map: { v: 3, stages: [], areas: [] } }, null);
    expect(sent.version).toMatchObject({ claude: true });
    expect(parseMapAction(sent)).toEqual(sent);
  });
});

describe('the chat', () => {
  const final = (text: string) => Object.assign(new Error(text), { final: true });
  /** Reads an answer whose connection gives these pieces, one list for each time the page asks. */
  const read = async (...tries: (string[] | Error)[]) => {
    const got: Line[] = [], from: number[] = [];
    await logic.smAnswer(async (n) => { from.push(n); const now = tries.shift() ?? new Error('down'); if (now instanceof Error) throw now; return bodyOf(...now); },
      (line) => got.push(line), final, async () => {});
    return { got, from };
  };
  const line = (n: number, what: Line) => `${JSON.stringify({ n, ...what })}\n`;

  it('reads the lines as they come, in any pieces, and ends with the last one', async () => {
    const whole = line(0, { state: 'sent' }) + '\n' + line(1, { text: 'Hé' }) + line(2, { text: 'llo' }) + line(3, { done: true });
    const bytes = new TextEncoder().encode(whole);
    const cut = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    const got: Line[] = [];
    await logic.smAnswer(async () => cut, (l) => got.push(l), final, async () => {});
    expect(got).toEqual([{ n: 0, state: 'sent' }, { n: 1, text: 'Hé' }, { n: 2, text: 'llo' }]);
  });

  it('goes on from the first line it misses when the connection breaks, and takes no line twice', async () => {
    const { got, from } = await read([line(0, { text: 'a' }), '{"n":1,"te'], new Error('down'), [line(0, { text: 'a' }), line(1, { text: 'b' }), line(2, { done: true })]);
    expect(got.map((l) => l['text'])).toEqual(['a', 'b']);
    expect(from).toEqual([0, 1, 1]);
  });

  it('says why there is no answer, and gives up when the dashboard stays away', async () => {
    await expect(read([line(0, { error: 'The GitHub machine stopped.' })])).rejects.toThrow('The GitHub machine stopped.');
    await expect(read([line(0, { error: 'Our Claude plan is used up for now.', until: '2026-12-24T01:00:00Z' })])).rejects.toThrow(/used up for now\. Claude can answer again .+\.$/);
    await expect(read(final('Sign in again.'))).rejects.toThrow('Sign in again.');
    await expect(read()).rejects.toThrow('down');
  });
});

describe('the way to the app\'s Worker', () => {
  const app = (answer: object) => ({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_ANON_KEY: 'k', APP_ACTIONS: answer }) as unknown as Env;
  it('lets nobody ask who is not signed in', async () => {
    const res = await handle(new Request('https://app.langquest.org/ops/api/mapchat', { method: 'POST', body: '{}' }), app({ mapAsk: () => { throw new Error('asked'); } }));
    expect(res.status).toBe(401);
  });
});
