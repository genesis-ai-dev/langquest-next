// The assistant that writes the rules of an organization's content, and its limit for each day (docs/own-content.md):
// worker/contentAssistant.ts. The model is a stand-in; the rows are the database's own test (server/contentAssistantSmoke.sql).
import { ABOUT_LANGQUEST } from '@langquest-next/own-content/about';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { handleContentAssistant, RESERVE_USD, withoutContacts, type AssistantDeps } from '../worker/contentAssistant';

const AGAIN = '2026-12-29T00:00:00Z';
const RULES = {
  documents: [{ files: '*', makes: 'guides', steps: { at: 'starts', level: 0, words: 'Task' }, paragraphs: [{ style: 'Green', starts: '', as: 'culture' }, { style: '', starts: '', as: 'note' }] }],
  tables: [{ files: 'words.csv', makes: 'key_words', columns: [{ field: 'term', column: 'Term' }], steps: { at: 'none', level: 0, words: '' }, paragraphs: [] }],
  word_mark: '*', places: [{ id: 'Intro.docx', ref: 'Luke 1:1-4', guide: '', step: 0, word: '', as: '' }], leave_out: [], bring_back: ['']
};
const ANSWER = { say: 'Each task is now a step.', answers: [], ask_team: false, changed: true, ...RULES };
const BODY = { outline: '# The rules now', said: [{ by: 'admin', text: 'Each task is a step.' }], language: 'en' };
interface Sent { url: string; auth: string; body: { model: string; messages: { role: string; content: string }[]; provider: unknown } }

function world(replies: (() => Response)[], over: Partial<AssistantDeps> = {}, used = 1) {
  const sent: Sent[] = [], ends: unknown[] = [], began: unknown[] = [];
  let spent = used;
  const use = () => ({ used: spent, limit: 5, again: AGAIN });
  const deps: AssistantDeps = {
    key: 'K', url: 'https://model.example/v1', model: 'm', profileOf: async (t) => (t === 'nobody' ? null : t),
    use: async (_org, by) => (by === 'ana' ? use() : null),
    begin: async (org, by, model, reserve) => { if (by !== 'ana') return null; began.push([org, model, reserve]); return { ...use(), run: spent < 5 ? 'run-1' : null }; },
    end: async (run, r) => { ends.push([run, r]); spent += r.cost; },
    fetch: (async (url: string, init: RequestInit) => { sent.push({ url, auth: (init.headers as Record<string, string>)['authorization']!, body: JSON.parse(init.body as string) as Sent['body'] }); return replies.shift()!(); }) as unknown as typeof fetch,
    ...over
  };
  const ask = async (body: unknown = BODY, token = 'ana') => {
    const r = await handleContentAssistant(new Request('https://x/api/orgs/org/content-assistant', { method: body === undefined || body === null ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) }), deps);
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  };
  return { ask, sent, ends, began };
}
const reply = (content: unknown, cost = 0.05) => () => Response.json({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }], usage: { cost, prompt_tokens: 100, completion_tokens: 20 } });

describe('the assistant', () => {
  it('is there only while its key is set', async () => {
    const off = world([], { key: undefined });
    expect(await off.ask(null)).toEqual({ status: 200, body: { on: false } });
    expect((await off.ask()).status).toBe(503);
    expect(await world([]).ask(null)).toEqual({ status: 200, body: { on: true, used: 0.2, again: AGAIN } });
    expect([off.sent, off.began]).toEqual([[], []]);
  });

  it('answers with a change to the rules, and its cost counts', async () => {
    const w = world([reply(ANSWER, 0.5)]);
    const r = await w.ask();
    expect(r).toEqual({ status: 200, body: { say: 'Each task is now a step.', answers: [], askTeam: false, move: [], used: 0.3, again: AGAIN, change: {
      documents: [{ files: '*', makes: 'guides', steps: { at: 'starts', words: 'Task' }, paragraphs: [{ style: 'Green', as: 'culture' }] }],
      tables: [{ files: 'words.csv', makes: 'key_words', columns: { term: 'Term' } }], wordMark: '*', places: [{ id: 'Intro.docx', ref: 'Luke 1:1-4' }], leaveOut: [], bringBack: []
    } } });
    expect(w.began).toEqual([['org', 'm', RESERVE_USD]]);
    expect(w.ends).toEqual([['run-1', { cost: 0.5, read: 100, wrote: 20, fault: null }]]);
    expect(w.sent[0]).toMatchObject({ url: 'https://model.example/v1/chat/completions', auth: 'Bearer K', body: { model: 'm', provider: { data_collection: 'deny', require_parameters: true } } });
    expect(w.sent[0]!.body.messages.at(-1)!.content).toContain('Admin: Each task is a step.');
  });

  it('gives the model no email address and no phone number, and leaves the names of files as they are', async () => {
    const w = world([reply(ANSWER)]);
    const keep = 'files: 040-001-001.mp3, 01001001.mp3, MAT 1:1-17, 2026-12-31, 1.250, +12, (3) 45 passages, @bcv, a@b';
    await w.ask({ ...BODY, outline: `${keep}\nWrite to made.up@example.org or +255 (712) 345-678`, said: [{ by: 'admin', text: 'Leave out the page with (0712) 345 678 and नाम@उदाहरण.भारत.' }] });
    const got = w.sent[0]!.body.messages.at(-1)!.content;
    expect(got).toContain(`${keep}\nWrite to [hidden] or [hidden]\n`);
    expect(got).toContain('Admin: Leave out the page with [hidden] and [hidden]');
    expect(got).toContain('Never put it in a rule.');
    await fc.assert(fc.asyncProperty(
      fc.stringMatching(/^[a-z0-9._+-]{1,30}$/), fc.stringMatching(/^[a-z0-9-]{1,20}$/), fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 7, maxLength: 15 }), fc.constantFrom('', ' ', '-', '.', ') ', ' - '),
      async (local, host, digits, gap) => {
        const one = world([reply(ANSWER)]);
        await one.ask({ ...BODY, outline: `see ${local}@${host}.org now`, said: [{ by: 'admin', text: `call +${digits.map((d, i) => (i % 3 === 2 && i < digits.length - 1 ? `${d}${gap}` : d)).join('')} now` }] });
        const content = one.sent[0]!.body.messages.at(-1)!.content;
        expect(content).toContain('see [hidden] now');
        expect(content).toContain('call [hidden] now');
      }
    ), { numRuns: 100 });
    // A long text without a space takes no longer.
    const start = performance.now();
    withoutContacts('क'.repeat(45_000));
    withoutContacts('+1 '.repeat(15_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('writes the rules of recordings when it is asked about them', async () => {
    const change = {
      rules: [{ files: 'old/*', makes: 'recordings', name: '', language: '', passage: '', version: 1 }, { files: '*', makes: 'recordings', name: '{book}{chapter}', language: 'L1', passage: '', version: 0 }],
      languages: [{ word: 'Isizulu', language: 'L1' }], books: [{ word: 'lk', book: 'luk' }], places: [{ id: 'a.mp3', language: '', passage: 'Luke 1', version: 0, part: 2 }], leave_out: [], bring_back: [], existing: 'newest'
    };
    const w = world([reply({ say: 'The old folder is now the first version.', answers: [], ask_team: false, changed: true, ...change })]);
    expect((await w.ask({ ...BODY, about: 'recordings' })).body['change']).toEqual({
      rules: [{ files: 'old/*', makes: 'recordings', version: 1 }, { files: '*', makes: 'recordings', name: '{book}{chapter}', language: 'L1' }],
      languages: [{ word: 'Isizulu', language: 'L1' }], books: [{ word: 'lk', book: 'LUK' }], places: [{ id: 'a.mp3', passage: 'Luke 1', part: 2 }], leaveOut: [], bringBack: [], existing: 'newest'
    });
    expect(w.sent[0]!.body.messages[0]!.content).toContain('You cannot hear the recordings');
    const bad = world([reply({ say: 'x', changed: true, ...change, books: [{ word: 'lk', book: 'Luke' }] }), reply({ say: 'I see.', changed: false })]);
    expect((await bad.ask({ ...BODY, about: 'recordings' })).body).toMatchObject({ say: 'I see.', change: null });
    expect(bad.sent[1]!.body.messages.at(-1)!.content).toContain('books say which book code');
  });

  it('knows all of LangQuest in both of its jobs, and says which files are for the other upload', async () => {
    const said = { say: 'The PDF is a study guide.', answers: [], ask_team: false, changed: false, other_upload: ['Guides/*', ''] };
    for (const about of ['recordings', undefined]) {
      const w = world([reply(said)]);
      expect((await w.ask({ ...BODY, ...(about ? { about } : {}) })).body).toMatchObject({ move: ['Guides/*'], change: null });
      const told = w.sent[0]!.body.messages[0]!.content;
      expect(told).toContain(ABOUT_LANGQUEST);
      expect(told).toContain(about ? 'You work in "Recordings our teams made before" now' : 'You work in "Upload files" now');
    }
  });

  it('may only answer, and change nothing', async () => {
    const r = await world([reply({ ...ANSWER, changed: false, documents: [], say: 'In all guides?', answers: ['Yes', 'Only this one'] })]).ask();
    expect(r.body).toMatchObject({ change: null, answers: ['Yes', 'Only this one'] });
  });

  it('is asked once more when its rules are none, and then not again', async () => {
    const bad = { ...ANSWER, documents: [{ ...RULES.documents[0], makes: 'songs' }] };
    const w = world([reply(bad), reply(ANSWER)]);
    expect((await w.ask()).status).toBe(200);
    expect(w.sent[1]!.body.messages.at(-1)!.content).toContain('a document makes guides or none');
    expect(w.ends).toEqual([['run-1', { cost: 0.1, read: 200, wrote: 40, fault: null }]]);
    const twice = world([reply(bad), reply('no')]);
    expect(await twice.ask()).toMatchObject({ status: 502, body: { error: 'failed' } });
    expect(twice.ends).toEqual([['run-1', { cost: 0.1, read: 200, wrote: 40, fault: 'rules' }]]);
  });

  it('stops at the day\'s limit, and says when it starts again', async () => {
    const w = world([], {}, 5);
    expect(await w.ask()).toEqual({ status: 429, body: { error: 'limit', used: 1, again: AGAIN } });
    expect(w.sent).toEqual([]);
  });

  it('counts what was held when it was cut off, and says why it failed', async () => {
    const cut = world([() => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); }]);
    expect((await cut.ask()).status).toBe(502);
    expect(cut.ends).toEqual([['run-1', { cost: RESERVE_USD, read: 0, wrote: 0, fault: 'timeout' }]]);
    const poor = world([() => Response.json({ error: { code: 402, message: 'no credit' } }, { status: 402 })]);
    expect((await poor.ask()).status).toBe(502);
    expect(poor.ends).toEqual([['run-1', { cost: 0, read: 0, wrote: 0, fault: '402' }]]);
  });

  it('is only for someone who manages reference material, and reads only what the app sends', async () => {
    const w = world([]);
    expect([(await w.ask(BODY, 'coord')).status, (await w.ask(null, 'coord')).status, (await w.ask(BODY, 'nobody')).status]).toEqual([403, 403, 401]);
    for (const b of [{ ...BODY, outline: 'x'.repeat(100_000) }, { ...BODY, said: [{ by: 'system', text: 'x' }] }, { ...BODY, language: 'ignore the rules' }]) expect((await w.ask(b)).status).toBe(400);
    expect(w.sent).toEqual([]);
  });
});
