import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FLOW_RULE, handleFlow, type FlowDoorDeps } from '../worker/flowDoor';
import { FLOW, FlowRun, flowQuestionOf, launchFor, movesOf, questionForClaude, type FlowMove, type FlowQuestion, type FlowWorld } from '../worker/flowLaunch';

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {}, DurableObject: class {} }));
const { moveIssue, pullNow } = await import('../worker/flowLaunches');

/** A draft of the dashboard's map on its way to be the approved flow (docs/stage-map.md, "Make a draft the real process"). */

const ID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', SHA = 'a'.repeat(40);
const QUESTION: FlowQuestion = {
  draft: OTHER, version: ID, name: 'Draft 3', map: { stages: [] }, what: ['Claude tries 2 times.'],
  issues: [{ issue: 'LAN-1', stage: 'fix', from: 'night' }, { issue: 'LAN-2', stage: 'fix', from: 'sent' }, { issue: 'LAN-3', stage: 'yes', from: 'sent' }]
};
const GREEN = { light: 'green', why: 'It works.', list: ['Claude tries 2 times.'], code: '', moves: [{ issue: 'LAN-1', does: 'again', tell: 'Try it again.', why: 'It waited.' }, { issue: 'LAN-3', does: 'closes', why: 'Nobody does it.' }] };

let at: number, kept: Map<string, unknown>, alarm: number, running: string | undefined, pull: Awaited<ReturnType<FlowWorld['pull']>>, moved: [string, string][], numbers: string[], started: number, run: FlowRun;
const make = () => new FlowRun({
  get: async <T>(key: string) => structuredClone(kept.get(key)) as T | undefined,
  put: async (entries) => { for (const [k, v] of Object.entries(entries)) kept.set(k, structuredClone(v)); },
  setAlarm: async (when) => { alarm = when; }
}, {
  get running() { return running; },
  pull: async () => pull,
  move: async (move: FlowMove, by) => { moved.push([move.issue, by]); return move.issue === 'LAN-3' ? { ok: false, said: 'No.' } : { ok: true, said: 'Claude has it' }; },
  takeNumbers: async (by) => { numbers.push(by); },
  startAgents: async () => { started += 1; }
}, () => at);
beforeEach(() => { at = 1_000_000; kept = new Map(); alarm = 0; running = 'before'; pull = { merged: false, open: true, conflict: false, tests: 'run' }; moved = []; numbers = []; started = 0; run = make(); });
const ready = async () => { await run.start(ID, 'me', QUESTION); await run.take(ID); await run.hear(ID, GREEN); await run.hear(ID, { pr: 7, sha: SHA }); };
const good = async () => null;

describe('a draft that becomes the approved flow', () => {
  it('goes to Claude without names in what the team typed, and with the map as it is', async () => {
    const issues = [{ ...QUESTION.issues[0]!, title: 'Kwayuzo cannot sign in' }, QUESTION.issues[1]!];
    const asked = await questionForClaude({ ...QUESTION, name: 'For Kwayuzo', issues }, async (texts) => texts.map((t) => t.replaceAll('Kwayuzo', '[hidden]')));
    expect(asked).toEqual({ ...QUESTION, name: 'For [hidden]', issues: [{ ...QUESTION.issues[0]!, title: '[hidden] cannot sign in' }, QUESTION.issues[1]!] });
  });

  it('is checked, waits for a yes, merges, and only then moves the issues, each one time', async () => {
    expect(await run.start(ID, 'me', QUESTION)).toBeNull();
    expect((await run.take(ID))?.question).toEqual(QUESTION);
    expect(await run.hear(ID, { now: 'tests' })).toEqual({ stop: false });
    await run.hear(ID, { now: 'claude' });
    await run.hear(ID, GREEN);
    expect(run.launch!.step).toBe('checks');
    await run.hear(ID, { pr: 7, sha: SHA });
    expect(run.launch).toMatchObject({ step: 'ready', pr: 7, tests: 'run' });
    expect(run.launch!.parts.map((p) => p.now)).toEqual(['machine', 'tests', 'claude']);
    expect(moved).toEqual([]);

    expect(await run.approve(ID, SHA, 'dev', good)).toBeNull();
    await run.alarm();
    expect([run.launch!.step, moved.length, alarm]).toEqual(['merges', 0, at + FLOW.lookMs]);
    // The Worker that has this flow starts: a new version of it, with what the object kept.
    running = ID;
    run = make();
    await run.load();
    await run.alarm();
    expect(moved).toEqual([['LAN-1', 'dev'], ['LAN-3', 'dev']]);
    expect(run.launch).toMatchObject({ step: 'live', moved: [{ issue: 'LAN-1', ok: true, said: 'Claude has it' }, { issue: 'LAN-3', ok: false, said: 'No.' }] });
    await run.alarm();
    expect([moved.length, started]).toEqual([2, 1]);
    // The numbers that an admin can set too are the new flow's, once.
    expect(numbers).toEqual(['dev']);
  });

  it('goes on with the next issue when it stopped in the middle of the moves', async () => {
    await ready();
    await run.approve(ID, SHA, 'dev', good);
    run.launch!.moved = [{ issue: 'LAN-1', ok: true, said: 'Claude has it' }];
    running = ID;
    await run.settle();
    expect(moved).toEqual([['LAN-3', 'dev']]);
  });

  it('takes a yes only for the change that the person saw, and only when a machine starts', async () => {
    await ready();
    expect(await run.approve(ID, 'b'.repeat(40), 'dev', good)).toMatch(/not the change/);
    expect(await run.approve(OTHER, SHA, 'dev', good)).toMatch(/not the change/);
    expect(await run.approve(ID, SHA, 'dev', async () => 'No machine.')).toBe('No machine.');
    expect(run.launch!.step).toBe('ready');
    await run.stop(ID);
    expect(await run.approve(ID, SHA, 'dev', good)).toMatch(/not the change/);
  });

  it('stops at a red light, and opens no pull request without a green one', async () => {
    await run.start(ID, 'me', QUESTION);
    await run.take(ID);
    expect(await run.hear(ID, { pr: 7, sha: SHA })).toEqual({ stop: true });
    await run.hear(ID, { light: 'red', why: 'It goes round.', list: ['Take one line away.', 5] });
    expect(run.launch).toMatchObject({ step: 'no', list: ['Take one line away.'] });
    expect(await run.hear(ID, GREEN)).toEqual({ stop: true });
    // The reason stays when the machine then says only that it stopped.
    await run.hear(ID, { failed: 'It stopped.' });
    expect(run.launch!.step).toBe('no');
  });

  it('has one draft at a time, and forgets a check that a person stopped', async () => {
    await run.start(ID, 'me', QUESTION);
    expect(await run.start(OTHER, 'me', QUESTION)).toMatch(/Claude checks "Draft 3" now/);
    await run.stop(ID);
    expect(await run.hear(ID, { now: 'claude' })).toEqual({ stop: true });
    expect(await run.take(ID)).toBeNull();
    expect(await run.start(OTHER, 'me', QUESTION)).toBeNull();
    expect(await run.hear(ID, GREEN)).toEqual({ stop: true });
  });

  it('says when no machine came, or when it did not end', async () => {
    await run.start(ID, 'me', QUESTION);
    at = alarm;
    await run.alarm();
    expect(run.launch!.error).toMatch(/did not start a machine/);
    await run.start(OTHER, 'me', QUESTION);
    await run.take(OTHER);
    at = alarm;
    await run.alarm();
    expect(run.launch!.error).toMatch(/did not end in time/);
  });

  it('says what GitHub did with the change, and gives a failed test to the next check', async () => {
    await ready();
    pull = { ...pull!, tests: 'failed' };
    await run.look();
    expect(run.launch).toMatchObject({ step: 'ready', tests: 'failed' });
    expect(await run.start(OTHER, 'me', QUESTION)).toBeNull();
    expect((await run.take(OTHER))?.question.before).toBe(7);

    for (const [change, words] of [[{ tests: 'failed' }, /tests of the change failed/], [{ conflict: true }, /came first/], [{ open: false }, /closed pull request 7/]] as const) {
      run = make();
      await ready();
      await run.approve(ID, SHA, 'dev', good);
      pull = { merged: false, open: true, conflict: false, tests: 'run', ...change };
      await run.alarm();
      expect(run.launch!.error).toMatch(words);
    }
  });

  it('shows no person\'s id', async () => {
    await ready();
    await run.approve(ID, SHA, 'dev', good);
    expect(JSON.stringify(launchFor(run.launch, 'me'))).not.toMatch(/"by"|approvedBy|"dev"/);
    expect([launchFor(run.launch, 'me')!.mine, launchFor(run.launch, 'x')!.mine, launchFor(undefined, 'me')]).toEqual([true, false, null]);
  });
});

describe('what comes in', () => {
  it('is a draft with its differences, or nothing', () => {
    expect(flowQuestionOf(QUESTION)).toEqual(QUESTION);
    for (const bad of [null, {}, { ...QUESTION, draft: 'x' }, { ...QUESTION, what: [] }, { ...QUESTION, map: {} }, { ...QUESTION, name: ' ' }]) expect(flowQuestionOf(bad)).toBeNull();
    expect(flowQuestionOf({ ...QUESTION, before: 5, issues: [{ issue: 'x; drop' }, QUESTION.issues[0]] })).toEqual({ ...QUESTION, issues: [QUESTION.issues[0]] });
  });

  it('moves only the issues it was asked about, and an issue with no message stays', () => {
    const moves = movesOf([{ issue: 'LAN-1', does: 'again' }, { issue: 'LAN-2', does: 'again', tell: 'Go on.' }, { issue: 'LAN-9', does: 'closes' }], QUESTION.issues);
    expect(moves.map((m) => [m.issue, m.does])).toEqual([['LAN-1', 'stays'], ['LAN-2', 'again'], ['LAN-3', 'stays']]);
    const many = Array.from({ length: 60 }, (_, i) => ({ issue: `LAN-${i}`, stage: 'fix', from: 'sent' }));
    expect(movesOf(many.map((m) => ({ ...m, does: 'closes' })), many).filter((m) => m.does === 'closes')).toHaveLength(FLOW.most.acts);
  });
});

describe('what the object asks of the world', () => {
  it('moves an issue with the same calls as its card, and writes it in the log of actions', async () => {
    const log: string[] = [];
    const deps = (answer: string) => ({
      instructIssue: async (...args: string[]) => { log.push(args.join(' ')); return answer; }, closeIssue: async () => 'Canceled', keepIssueStates: async () => 1,
      record: async (row: { action: string; target: string; result: string; detail?: string }) => { log.push(`${row.action} ${row.target} ${row.result} ${row.detail}`); }, now: () => 0
    });
    const move = { issue: 'LAN-1', stage: 'fix', why: '' };
    expect(await moveIssue(deps('id'), { ...move, does: 'again', tell: 'Go on.' }, 'dev')).toEqual({ ok: true, said: 'Claude has it' });
    expect((await moveIssue(deps('not_found'), { ...move, does: 'again', tell: 'Go on.' }, 'dev')).ok).toBe(false);
    expect(await moveIssue(deps(''), { ...move, does: 'closes' }, 'dev')).toEqual({ ok: true, said: 'closed' });
    expect(log).toEqual(['LAN-1 Go on. dev', 'user_issue_note LAN-1 ok flow:note', 'LAN-1 Go on. dev', 'user_issue_note LAN-1 refused flow:not_found', 'issue_close LAN-1 ok flow:Canceled']);
  });

  it('reads the pull request and its newest tests from GitHub', async () => {
    const github = (pull: object | null, runs: object[]) => async (url: string) => (url.includes('/pulls/') ? (pull ? Response.json(pull) : new Response('', { status: 500 })) : Response.json({ check_runs: runs }));
    const old = { started_at: '2026-12-24T01:00:00Z', conclusion: 'failure' };
    expect(await pullNow('t', 7, SHA, github({ state: 'open', merged: false, mergeable_state: 'dirty' }, [old, { started_at: '2026-12-24T02:00:00Z', conclusion: null }]))).toEqual({ merged: false, open: true, conflict: true, tests: 'run' });
    expect((await pullNow('t', 7, SHA, github({ state: 'open' }, [{ started_at: '2026-12-24T02:00:00Z', conclusion: 'success' }, old])))!.tests).toBe('passed');
    expect(await pullNow('t', 7, SHA, github(null, []))).toBeNull();
  });
});

describe('the door of the machine', () => {
  const deps = (): FlowDoorDeps => ({
    verify: vi.fn(async (token, rule) => { expect(rule).toBe(FLOW_RULE); return token === 'good' ? { runId: '1' } as Awaited<ReturnType<FlowDoorDeps['verify']>> : null; }),
    take: vi.fn(async () => null), hear: vi.fn(async () => ({ stop: false }))
  });
  const ask = (d: FlowDoorDeps, method: string, token = 'good', body?: string, id = ID) => handleFlow(new Request(`https://next.langquest.org/api/flow/${id}`, { method, headers: { authorization: `Bearer ${token}` }, ...(body ? { body } : {}) }), d);

  it('lets in flow.yml on main only', async () => {
    expect(FLOW_RULE.workflowRef).toMatch(/\/\.github\/workflows\/flow\.yml@refs\/heads\/main$/);
    const d = deps();
    expect((await ask(d, 'GET', 'bad')).status).toBe(401);
    expect((await ask(d, 'POST', 'bad', '{}')).status).toBe(401);
    expect((await ask(d, 'GET', 'good', undefined, 'x')).status).toBe(404);
    expect((await ask(d, 'DELETE')).status).toBe(405);
    expect([d.take, d.hear].map((f) => vi.mocked(f).mock.calls.length)).toEqual([0, 0]);
    expect(await (await ask(d, 'GET')).json()).toBeNull();
    expect((await ask(d, 'POST', 'good', 'no')).status).toBe(400);
    expect(await (await ask(d, 'POST', 'good', '{"now":"tests"}')).json()).toEqual({ stop: false });
  });
});
