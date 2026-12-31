import { describe, expect, it } from 'vitest';
import { STAGE_MAP_SCRIPT, STAGE_MAP_VERSION } from '../src/generated/stageMapPage';
import { handle } from '../src/index';
import type { Env } from '../src/env';
import { SM_CSS, SM_LOGIC, SM_SCRIPT } from '../src/pageStageMap';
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

  it('gives the page\'s answer a row over the map, so that it covers no title and the map\'s bar does not cover it', () => {
    const rules = SM_CSS.split('}').filter((r) => /#out|#claude-limit/.test(r.split('{')[0] ?? ''));
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.join('}')).not.toMatch(/position:\s*(absolute|fixed|sticky)/);
    expect(rules.join('}')).toMatch(/position:\s*static/);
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

describe('a request to the fix team', () => {
  type Note = Record<string, unknown>;
  /** The function as the page has it, with the page's own helpers as small stand-ins. */
  const from = SM_SCRIPT.indexOf('function smTeamStatus');
  const statusOf = (notes: Note[]) => (new Function('userIssuesData', 'notesWithSends', 'liveWanted', 'liveHtml', 'startedFor', 'workGot', 'saidHtml', 'noteSaid', 'outLink', 'cardHref', 'esc',
    `const SENDS = new Map(), PR_URL = 'https://pr/'; ${SM_SCRIPT.slice(from, SM_SCRIPT.indexOf('\n}\n', from) + 3)} return smTeamStatus(700, '2026-12-23T21:00:00Z');`) as (...a: unknown[]) => { key: string; html: string; ended: boolean })(
    () => ({ notes: { 'LAN-700': notes } }), (n: unknown) => n, (n: Note) => n['state'] !== 'answered', (issue: string, n: Note) => `live ${issue} ${n['state'] as string}`, () => true,
    (words: string) => words, (t: string) => t, (n: Note) => n['answer'], (href: string, words: string) => `<a href="${href}">${words}</a>`, (group: string, id: string) => `#g/${group}/${id}`, (t: unknown) => String(t));

  it('shows the run while the team works, before the server has the request too', () => {
    expect(statusOf([])).toMatchObject({ html: 'live LAN-700 waiting', ended: false });
    expect(statusOf([{ state: 'working', at: 'x', runUrl: 'https://run/1' }])).toMatchObject({ html: 'live LAN-700 working', ended: false });
  });

  it('ends with the answer, the pull request, and the card where a person says yes', () => {
    const { html, ended } = statusOf([{ state: 'answered', at: 'x', answeredAt: 'y', answer: 'Each stage shows the age now.', pr: 1600 }, { state: 'waiting', at: 'z' }]);
    expect(ended).toBe(true);
    for (const part of ['Each stage shows the age now.', 'https://pr/1600', '#g/userissues/LAN-700']) expect(html).toContain(part);
  });
});
