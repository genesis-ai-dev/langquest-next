import { describe, expect, it } from 'vitest';
import { readingOf, sessionsOf, workflowName } from './claude-sessions.mjs';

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

describe('the plan reading of a claude-plan.yml job (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md)', () => {
  const PLAN_JOB = { id: 7, name: 'read', started_at: '2026-12-20T15:12:40Z', completed_at: '2026-12-20T15:13:08Z' };
  it('is the shares and times of its "Claude plan" note', () => {
    const message = JSON.stringify({ week: { used: 0.99, resetsAt: '2026-12-21T18:00:00.000Z' }, fiveHour: { used: 0, resetsAt: '2026-12-20T19:10:00.000Z' },
      status: 'allowed_warning', readAt: '2026-12-20T14:18:38.000Z' });
    expect(readingOf({ run: 5, job: PLAN_JOB }, [{ title: 'Claude usage', message: '{}' }, { title: 'Claude plan', message }])).toEqual({
      run: 5, readAt: '2026-12-20T14:18:38.000Z', fiveUsed: 0, fiveResets: '2026-12-20T19:10:00.000Z', weekUsed: 0.99,
      weekResets: '2026-12-21T18:00:00.000Z', status: 'allowed_warning', none: false });
  });
  it('is a reading with no numbers when Claude Code stopped, at the end of the job, without its words', () => {
    expect(readingOf({ run: 5, job: PLAN_JOB }, [{ title: 'Claude plan', message: 'No reading: Claude Code stopped (exit 1): no error given' }])).toEqual({
      run: 5, readAt: '2026-12-20T15:13:08.000Z', fiveUsed: null, fiveResets: null, weekUsed: null, weekResets: null, status: null, none: true });
  });
  it('is nothing for a job with no note, or a note with no numbers', () => {
    expect(readingOf({ run: 5, job: PLAN_JOB }, [])).toBeNull();
    expect(readingOf({ run: 5, job: PLAN_JOB }, [{ title: 'Claude plan', message: '{"week":null,"fiveHour":null}' }])).toBeNull();
  });
});
