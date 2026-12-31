import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleMapChat, MAP_CHAT_RULE, type MapChatDeps } from '../worker/mapChatDoor';
import { lineOf, MapTalk, questionOf, TALK, usualOf, withoutNames, type MapLine, type TalkStorage } from '../worker/mapTalk';

/** One question of the map's chat, between the page and the GitHub machine that answers it (worker/mapTalk.ts). */

const QUESTION = { ask: 'Add a check', map: { v: 3, stages: [], areas: [] }, live: { days: 7 } };

/** A Durable Object's storage in memory, with its alarm. */
function storage() {
  const kept = new Map<string, unknown>();
  const store: TalkStorage & { alarm: number; kept: Map<string, unknown> } = {
    kept, alarm: 0,
    get: async <T>(key: string) => kept.get(key) as T | undefined,
    list: async <T>({ prefix }: { prefix: string }) => new Map([...kept].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b))) as Map<string, T>,
    put: async (entries) => { for (const [k, v] of Object.entries(entries)) kept.set(k, structuredClone(v)); },
    deleteAll: async () => { kept.clear(); },
    setAlarm: async (at) => { store.alarm = at; }
  };
  return store;
}

async function asked(usual: number | null = null) {
  const clock = { now: 1000 };
  const store = storage();
  const talk = new MapTalk(store, () => clock.now);
  await talk.ask('me', QUESTION, usual);
  return { clock, store, talk };
}

/** The lines as the page reads them, until the stream ends. */
const read = async (stream: ReadableStream<Uint8Array> | null) => (await new Response(stream).text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as MapLine & { n: number });

describe('a question on the map', () => {
  it('goes to Claude without the names in what the person typed, now and earlier', async () => {
    const given: string[][] = [];
    const words = async (texts: string[]) => { given.push(texts); return texts.map((t) => t.replaceAll('Kwayuzo', '[hidden]')); };
    const map = 'THE MAP NOW is a draft, "Fewer steps".\nfix 12 34 56 78\n\nTHE PERSON HAS SELECTED: nothing';
    expect((await withoutNames({ ...QUESTION, ask: `EARLIER IN THIS TALK:\nPerson: ask Kwayuzo\n\n${map}\n\nTHE PERSON SAYS:\ngive it to Kwayuzo` }, words)).ask)
      .toBe(`EARLIER IN THIS TALK:\nPerson: ask [hidden]\n\n${map}\n\nTHE PERSON SAYS:\ngive it to [hidden]`);
    expect(given.flat().join('')).not.toContain('12 34 56 78');
    // The page writes the two places this looks for.
    const page = readFileSync(join(import.meta.dirname, '..', '..', 'admin', 'map', 'chat.ts'), 'utf8');
    for (const mark of ['`THE MAP NOW is ${', '\\n\\nTHE PERSON SAYS:\\n${text}`']) expect(page).toContain(mark);
    // Made another way, it goes through whole.
    expect((await withoutNames({ ...QUESTION, ask: 'Kwayuzo asks' }, words)).ask).toBe('[hidden] asks');
    await expect(withoutNames(QUESTION, async () => { throw new Error('down'); })).rejects.toThrow('down');
  });

  it('goes to one run only, and its answer to the page while it comes', async () => {
    const { clock, talk } = await asked(41_000);
    const page = read(talk.follow('me', 0));
    clock.now = 8000;
    expect(await talk.take('run 1')).toEqual(QUESTION);
    expect(await talk.take('run 2')).toBeNull();
    expect(await talk.write('run 2', 0, [{ text: 'Not mine' }])).toEqual({ stop: true });
    expect(await talk.write('run 1', 0, [{ state: 'claude' }, { now: 'writes' }, { text: 'I add ' }])).toEqual({ stop: false });
    // The same call a second time, with one line more: only that line is new.
    await talk.write('run 1', 0, [{ state: 'claude' }, { now: 'writes' }, { text: 'I add ' }, { text: 'it.' }]);
    clock.now = 30_000;
    await talk.write('run 1', 4, [{ use: 'change_map', input: { steps: [] } }, { done: true }, { text: 'After the end' }]);
    expect((await page).map(({ n: _n, ...line }) => line)).toEqual([
      { state: 'sent', at: 1000, usual: 41_000 }, { state: 'machine', at: 8000 }, { state: 'claude', at: 8000 }, { now: 'writes' }, { text: 'I add ' }, { text: 'it.' },
      { use: 'change_map', input: { steps: [] } }, { done: true, at: 30_000 }
    ]);
    expect(talk.took).toBe(29_000);
    expect(await talk.write('run 1', 7, [{ text: 'More' }])).toEqual({ stop: true });
  });

  it('gives a page that comes back only the lines it misses, also after the object slept', async () => {
    const { store, talk } = await asked();
    await talk.take('r');
    await talk.write('r', 0, [{ text: 'a' }, { text: 'b' }, { done: true }]);
    const woken = new MapTalk(store);
    await woken.load();
    expect((await read(woken.follow('me', 3))).map((l) => l.n)).toEqual([3, 4]);
  });

  it('shows itself only to the person who asked', async () => {
    const { talk } = await asked();
    expect(talk.follow('somebody else', 0)).toBeNull();
    await talk.stop('somebody else');
    expect(await talk.take('r')).toEqual(QUESTION);
  });

  it('ends when the person stops it, and that time does not count as usual', async () => {
    const { talk } = await asked();
    await talk.take('r');
    await talk.stop('me');
    expect((await read(talk.follow('me', 0))).at(-1)).toHaveProperty('done');
    expect(await talk.write('r', 0, [{ text: 'late' }])).toEqual({ stop: true });
    expect(talk.took).toBeNull();
  });

  it('says when no machine came, or when the machine went away, and forgets everything an hour later', async () => {
    const none = await asked();
    none.clock.now = 1000 + TALK.noMachineMs;
    await none.talk.alarm();
    expect((await read(none.talk.follow('me', 0))).at(-1)).toMatchObject({ error: expect.stringContaining('did not start a machine') as string });

    const { clock, store, talk } = await asked();
    clock.now = 5000;
    await talk.take('r');
    clock.now = 40_000;
    await talk.write('r', 0, []);
    clock.now = 5000 + TALK.silentMs;
    await talk.alarm();
    expect(store.alarm).toBe(40_000 + TALK.silentMs);
    clock.now = store.alarm;
    await talk.alarm();
    expect((await read(talk.follow('me', 0))).at(-1)).toMatchObject({ error: expect.stringContaining('stopped before the answer') as string });
    clock.now = store.alarm;
    await talk.alarm();
    expect(store.kept.size).toBe(0);
    expect(talk.follow('me', 0)).toBeNull();
  });

  it('takes only a question with a map, and only the lines it knows', () => {
    expect(questionOf({ ...QUESTION, more: 1 })).toEqual(QUESTION);
    for (const bad of [null, [], { ...QUESTION, ask: ' ' }, { ...QUESTION, map: {} }, { ...QUESTION, live: null }]) expect(questionOf(bad)).toBeNull();
    expect(lineOf({ state: 'machine' }, 5)).toBeNull();
    expect(lineOf({ now: 'dances' }, 5)).toBeNull();
    expect(lineOf({ use: 'delete_all', input: {} }, 5)).toBeNull();
    expect(lineOf({ use: 'ask_team', input: { title: 'x' } }, 5)).toEqual({ use: 'ask_team', input: { title: 'x' } });
    expect(lineOf({ error: 'x'.repeat(900), until: 'then' }, 5)).toEqual({ error: 'x'.repeat(300), until: 'then', at: 5 });
  });

  it('says the usual time of the last answers, and of the trial before there are three', () => {
    expect(usualOf([10, 20])).toBe(TALK.trialMs);
    expect(usualOf([50, 10, 20])).toBe(20);
  });
});

describe('the door of the GitHub machine', () => {
  const ID = '5a000000-0000-4000-8000-000000000001';
  const calls: unknown[] = [];
  const deps: MapChatDeps = {
    verify: async (token, rule) => { expect(rule).toBe(MAP_CHAT_RULE); return token === 'good' ? { runId: '77' } as Awaited<ReturnType<MapChatDeps['verify']>> : null; },
    take: async (id, run) => { calls.push(['take', id, run]); return QUESTION; },
    write: async (id, run, from, lines) => { calls.push(['write', id, run, from, lines]); return { stop: false }; }
  };
  const ask = (method: string, path = ID, token = 'good', body?: string) => handleMapChat(new Request(`https://next.langquest.org/api/map-chat/${path}`, { method, headers: { authorization: `Bearer ${token}` }, ...(body ? { body } : {}) }), deps);

  it('opens only for the workflow on main, and gives the run its question', async () => {
    expect(MAP_CHAT_RULE.workflowRef).toMatch(/\/\.github\/workflows\/map-chat\.yml@refs\/heads\/main$/);
    expect((await ask('GET', ID, 'bad')).status).toBe(401);
    expect((await ask('GET', 'usual')).status).toBe(404);
    expect((await ask('DELETE')).status).toBe(405);
    expect(calls).toEqual([]);
    expect(await (await ask('GET')).json()).toEqual(QUESTION);
    expect(calls).toEqual([['take', ID, '77']]);
  });

  it('takes more of the answer, and refuses what is none', async () => {
    calls.length = 0;
    expect(await (await ask('POST', ID, 'good', '{"from":2,"lines":[{"text":"a"}]}')).json()).toEqual({ stop: false });
    expect(calls).toEqual([['write', ID, '77', 2, [{ text: 'a' }]]]);
    for (const bad of ['no', '{"from":-1,"lines":[]}', '{"from":0}', 'null']) expect((await ask('POST', ID, 'good', bad)).status).toBe(400);
    expect((await ask('POST', ID, 'good', 'x'.repeat(TALK.mostBytes + 1))).status).toBe(413);
  });
});
