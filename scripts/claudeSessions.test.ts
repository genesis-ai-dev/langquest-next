import { describe, expect, it } from 'vitest';
import { sessionsOf, workflowName } from './claude-sessions.mjs';

/** The copy of each job's "Claude usage" notes into the database (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md). */

const JOB = { id: 61234, name: 'fix (LAN-508)', started_at: '2026-12-17T01:41:15Z', completed_at: '2026-12-17T01:46:27Z' };
const note = (r: Record<string, unknown>) => ({ title: 'Claude usage', message: JSON.stringify({ v: 1, ...r }) });

describe('the sessions of a job', () => {
  it('are its "Claude usage" notes with a count, in their order, with the job\'s place and times', () => {
    const got = sessionsOf({ run: 49952376299, attempt: 2, workflow: 'user-issues', job: JOB }, [
      { title: 'Warning', message: 'a warning' },
      note({ agent: 'fix team', task: 'LAN-508', tokens: 2066723, exact: true, usd: 1.2, turns: 30, minutes: 1.4, models: { opus: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, usd: 1.2 } } }),
      note({ agent: 'fix team: web researcher', task: 'LAN-508', tokens: 136963 }),
      note({ agent: 'fix team', tokens: null }),
      { title: 'Claude usage', message: 'not JSON' }
    ]);
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ job: 61234, n: 0, run: 49952376299, attempt: 2, workflow: 'user-issues', jobName: 'fix (LAN-508)', agent: 'fix team', task: 'LAN-508',
      startedAt: JOB.started_at, completedAt: JOB.completed_at, tokens: 2066723, usd: 1.2, turns: 30, exact: true, models: { opus: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, usd: 1.2 } } });
    expect(got[1]).toMatchObject({ n: 1, agent: 'fix team: web researcher', usd: null, turns: null });
  });

  it('keep the workflow\'s name without its file ending', () => {
    expect(workflowName('linear-sync.yml')).toBe('linear-sync');
  });
});
