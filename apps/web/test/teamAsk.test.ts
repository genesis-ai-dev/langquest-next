import { describe, expect, it, vi } from 'vitest';
import { agentIssuesToAdd } from '../../../scripts/user-issues-text.mjs';
import { parseTeamAsk, sendToTeam, teamAskDescription, type TeamAskDeps } from '../worker/teamAsk';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.mjs', () => import('../../../scripts/testFlow'));

/** "Send to the fix team" in the chat of the map (worker/teamAsk.ts, docs/stage-map.md). */
const BY = '0857d1bc-0000-4000-8000-000000000001';
const ASK = { kind: 'team-ask' as const, title: 'Show the age of each issue', text: 'Show how old the oldest issue is.\nOn each stage.' };

function deps(over: Partial<TeamAskDeps> = {}): TeamAskDeps & { done: unknown[][] } {
  const done: unknown[][] = [];
  return {
    done,
    staffIssue: async (by, op, p) => { done.push([op, p, by]); return op === 'new' ? { issue: 'LAN-700' } : { issue: 'LAN-700', state: 'Backlog' }; },
    instructNamed: async (issue, text, by) => { done.push(['note', issue, text, by]); return 'n1'; },
    startRun: async (workflow) => { done.push(['run', workflow]); return 'started'; },
    record: async (row) => { done.push(['log', row.action, row.target, row.detail]); },
    ...over
  };
}

describe('a request for the fix team', () => {
  it('takes a title and a text, and nothing else', () => {
    expect(parseTeamAsk({ kind: 'team-ask', title: ' Show  the age ', text: ' On each stage. ', issue: 'LAN-1' })).toEqual({ kind: 'team-ask', title: 'Show the age', text: 'On each stage.' });
    for (const bad of [{ title: 'x' }, { text: 'x' }, { title: ' ', text: 'x' }, { title: 'x', text: 7 }, { title: 'x'.repeat(121), text: 'x' }, { title: 'x', text: 'x'.repeat(2001) }]) expect(parseTeamAsk(bad)).toBeNull();
  });

  it('is an issue, then an instruction, then the label, then a run at once', async () => {
    const d = deps();
    expect(await sendToTeam(d, BY, ASK)).toEqual({ ok: true, result: 'LAN-700', run: 'started' });
    expect(d.done).toEqual([
      ['new', { title: ASK.title, description: teamAskDescription(ASK.text), priority: 0, labels: [], assignee: null }, BY],
      ['log', 'issue_new', 'new issue', 'LAN-700'],
      ['note', 'LAN-700', ASK.text, BY],
      ['change', { issue: 'LAN-700', labelsAdd: ['Found by Claude'] }, BY],
      ['run', 'user-issues.yml'],
      ['log', 'user_issue_note', 'LAN-700', 'note:n1:run:started']
    ]);
    expect(teamAskDescription(ASK.text)).toContain('> Show how old the oldest issue is.\n> On each stage.');
    // The watch then gives the issue a card.
    expect(agentIssuesToAdd([{ identifier: 'LAN-700', title: ASK.title, state: 'Backlog', stateType: 'backlog', labels: ['Found by Claude'], createdAt: '2026-12-23T21:00:00Z' }], [])).toHaveLength(1);
  });

  it('never gives the issue to the team without the instruction, since a person must say yes to the change', async () => {
    const d = deps({ instructNamed: async () => { throw new Error('down'); } });
    await expect(sendToTeam(d, BY, ASK)).rejects.toThrow('down');
    expect(d.done.map(([what]) => what)).toEqual(['new', 'log']);
  });

  it('is kept when the run cannot start now', async () => {
    expect(await sendToTeam(deps({ startRun: async () => { throw new Error('down'); } }), BY, ASK)).toEqual({ ok: true, result: 'LAN-700', run: 'error' });
  });
});
