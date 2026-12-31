import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { startAgents, type AgentDeps } from '../worker/agentStarts';

/** A change starts the agent that has the next step (docs/dashboard-truth.md "What starts an agent"). The database says which: server/agentStartsSmoke.sql. */

const NOW = Date.parse('2026-12-31T12:00:00Z');
function deps(over: Partial<AgentDeps> = {}) {
  const calls: unknown[][] = [];
  const d: AgentDeps = {
    look: async () => { calls.push(['look']); return 0; },
    take: async (quarter, look) => { calls.push(['take', quarter, look]); return []; },
    start: async (workflow, inputs) => { calls.push(['start', workflow, inputs]); return 'started'; },
    said: async (id, result) => { calls.push(['said', id, result]); },
    now: () => NOW, ...over
  };
  return { d, calls };
}

describe('each minute', () => {
  it('starts what the database says, with GitHub\'s answer kept, and takes no look of its own', async () => {
    const { d, calls } = deps({ take: async () => [{ id: 7, workflow: 'user-issues.yml', why: ['message'] }, { id: 8, workflow: 'tutorial-review.yml', why: ['film'] }] });
    expect(await startAgents(d, false)).toEqual({ job: 'agent_starts', startedAt: NOW, ms: 0, outcome: 'ok', n: { look: 0, started: 2, refused: 0 } });
    // The review workflow has a nightly look too: a start is for its changes.
    expect(calls).toEqual([['start', 'user-issues.yml', undefined], ['said', 7, 'started'], ['start', 'tutorial-review.yml', { changes: 'true' }], ['said', 8, 'started']]);
  });
  it('says nothing of a minute with no work, and does not fail before the migration is there', async () => {
    expect(await startAgents(deps().d, false)).toBeNull();
    expect(await startAgents(deps({ take: async () => null }).d, true)).toBeNull();
  });
  it('says so when GitHub refuses, and keeps that answer: the database then waits five minutes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { d, calls } = deps({ take: async () => [{ id: 7, workflow: 'card-questions.yml', why: ['question'] }], start: async () => 'refused_401' });
    expect(await startAgents(d, false)).toMatchObject({ outcome: 'partial', n: { started: 0, refused: 1 } });
    expect(calls).toEqual([['said', 7, 'refused_401']]);
  });
  it('says so when the database does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await startAgents(deps({ take: () => Promise.reject(Object.assign(new Error('x'), { code: '57014' })) }).d, false)).toMatchObject({ outcome: 'error', errorClass: expect.any(String) });
  });
});

describe('at the quarter of an hour', () => {
  it('takes the watch\'s look first, and its answer goes into the question', async () => {
    const { d, calls } = deps({ look: async () => 3 });
    expect(await startAgents(d, true)).toMatchObject({ outcome: 'ok', n: { look: 3, started: 0 } });
    expect(calls).toEqual([['take', true, 3]]);
  });
  it('a look that failed stops no other start', async () => {
    const { d, calls } = deps({ look: () => Promise.reject(new Error('x')) });
    expect(await startAgents(d, true)).toMatchObject({ outcome: 'ok' });
    expect(calls).toEqual([['take', true, 0]]);
  });
});

it('the workflows that the Worker starts keep a slow clock of their own', () => {
  for (const [file, clock] of [['user-issues', '8 * * * *'], ['card-questions', '38 * * * *'], ['card-pictures', '37 */6 * * *'], ['tutorial-review', '50 * * * *']]) {
    const yml = readFileSync(`.github/workflows/${file}.yml`, 'utf8');
    expect(yml).toContain(`- cron: '${clock}'`);
    expect(yml).toContain('workflow_dispatch:');
    expect(yml).toContain('apps/web/worker/agentStarts.ts');
  }
});
