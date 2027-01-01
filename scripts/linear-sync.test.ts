import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allCommits,
  askedChanges,
  deploying,
  fixedByPulls,
  isRevert,
  issueIds,
  lanesFor,
  mayMove,
  mergedPulls,
  progress,
  reportLane,
  makeAsked,
  verdict
} from './linear-sync.mjs';

// The sync exists so an issue's status says where its change really is. These
// tests hold the rules that keep it honest: an issue is never Live before every
// lane it touched has shipped, a failed lane is never hidden, and a late or
// repeated report cannot reopen finished work.

type Issue = { id: string; identifier: string; state: string; comments: string[] };

function fakeLinear(issues: Issue[]) {
  const api = {
    moves: [] as string[],
    getIssue: async (id: string) => issues.find((i) => i.identifier === id) ?? null,
    listDeploying: async () => issues.filter((i) => i.state === 'Deploying'),
    comments: async (id: string) => issues.find((i) => i.id === id)!.comments,
    comment: async (id: string, body: string) => {
      issues.find((i) => i.id === id)!.comments.push(body);
    },
    setState: async (issue: Issue, name: string) => {
      issues.find((i) => i.id === issue.id)!.state = name;
      api.moves.push(`${issue.identifier}:${name}`);
    }
  };
  return api;
}
const issue = (identifier: string, state = 'In Progress'): Issue => ({
  id: identifier,
  identifier,
  state,
  comments: []
});
const SHA = 'abc1234def5678';

describe('issue ids in commit messages', () => {
  it('finds each team id once, in any case', () => {
    expect(issueIds('Fix sync (lan-3), refs LAN-12 and LAN-3')).toEqual(['LAN-3', 'LAN-12']);
  });

  it('ignores another team, so the older app’s LQ ids never move this board', () => {
    expect(issueIds('LQ-49 and LAN-7, also XLAN-9')).toEqual(['LAN-7']);
  });

  it('leaves an issue open that the work is only a part of', () => {
    expect(issueIds('Send less at once\n\nPart of LAN-12 and LAN-13. Fixes LAN-14.')).toEqual(['LAN-14']);
    expect(issueIds('Part of LAN-12, LAN-13, and LAN-15\nLAN-16')).toEqual(['LAN-16']);
  });

  it('knows a revert, which must not read as shipped work', () => {
    expect(isRevert('Revert "Send a new account to no-org (LAN-4)"')).toBe(true);
    expect(isRevert('Send a new account to no-org (LAN-4)')).toBe(false);
  });
});

describe('lanes a push reaches', () => {
  it('ships nothing for docs alone', () => {
    expect(lanesFor(['docs/decisions.md', 'README.md', 'apps/mobile/README.md'])).toEqual([]);
  });

  it('reaches both stores for app code and the packages it builds from', () => {
    expect(lanesFor(['apps/mobile/src/screens/work.tsx'])).toEqual(['ios', 'android']);
    expect(lanesFor(['packages/core/src/reducer.ts'])).toEqual(['ios', 'android']);
  });

  it('does not rebuild the app for its own workflow file', () => {
    expect(lanesFor(['apps/mobile/.eas/workflows/deploy-to-testers.yml'])).toEqual([]);
  });

  it('does not track what Cloudflare or Supabase deploy on their own', () => {
    expect(lanesFor(['apps/invite-email/src/index.ts', 'apps/web/src/main.tsx', 'supabase/migrations/1.sql'])).toEqual([]);
  });
});

describe('transitions never go backward or reopen', () => {
  it('refuses to touch canceled or duplicate work', () => {
    expect(mayMove('Canceled', 'Deploying')).toBe(false);
    expect(mayMove('Duplicate', 'Live')).toBe(false);
  });

  it('allows Outage only for work that was shipping or shipped', () => {
    expect(mayMove('Deploying', 'Outage')).toBe(true);
    expect(mayMove('Live', 'Outage')).toBe(true);
    expect(mayMove('In Progress', 'Outage')).toBe(false);
  });

  it('lets a fix push take an Outage issue back to Deploying', () => {
    expect(mayMove('Outage', 'Deploying')).toBe(true);
  });
});

describe('a push, lane by lane', () => {
  const commits = [{ sha: SHA, message: 'Handle empty org (LAN-5)' }];

  it('moves a named issue to Deploying and lists the lanes it waits on', async () => {
    const api = fakeLinear([issue('LAN-5')]);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);
    expect(api.moves).toEqual(['LAN-5:Deploying']);
    const [comment] = await api.comments('LAN-5');
    expect(progress([comment], SHA).lanes).toEqual(['ios', 'android']);
  });

  it('is Live only when every lane has reported ok', async () => {
    const issues = [issue('LAN-5')];
    const api = fakeLinear(issues);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);

    await reportLane(api, { name: 'ios', sha: SHA, status: 'ok' });
    expect(issues[0].state).toBe('Deploying');

    await reportLane(api, { name: 'android', sha: SHA, status: 'ok' });
    expect(issues[0].state).toBe('Live');
  });

  it('is Live when a later push that holds the waited push ships the lane its own build never did', async () => {
    const issues = [issue('LAN-5')];
    const api = fakeLinear(issues);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);
    await reportLane(api, { name: 'android', sha: SHA, status: 'ok' });
    const LATER = 'f'.repeat(40);
    // A checkout that cannot tell says no: still waiting.
    await reportLane(api, { name: 'ios', sha: LATER, status: 'ok' });
    expect(issues[0].state).toBe('Deploying');
    // A failure of the later push says nothing about the earlier one.
    await reportLane(api, { name: 'ios', sha: LATER, status: 'failed' }, () => true);
    expect(issues[0].state).toBe('Deploying');
    await reportLane(api, { name: 'ios', sha: LATER, status: 'ok' }, (earlier, later) => SHA.startsWith(earlier) && later === LATER);
    expect(issues[0].state).toBe('Live');
    expect(issues[0].comments.at(-1)).toBe(`Lane ios ok · ${SHA.slice(0, 7)} · in fffffff`);
  });

  it('sees an earlier push from a checkout of the newest commit alone, which is what a store job has', () => {
    const at = mkdtempSync(join(tmpdir(), 'commits-'));
    const git = (cwd: string) => (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const all = join(at, 'all');
      const one = join(at, 'one');
      git(at)('init', '-q', all);
      for (const m of ['first', 'second', 'third']) git(all)('commit', '-q', '--allow-empty', '-m', m);
      const first = git(all)('rev-parse', 'HEAD~2').trim();
      git(at)('clone', '-q', '--depth', '1', `file://${all}`, one);
      const holds = () => { try { git(one)('merge-base', '--is-ancestor', first, 'HEAD'); return true; } catch { return false; } };
      expect(holds()).toBe(false);
      expect(allCommits(git(one), `file://${all}`)).toBe(true);
      expect(holds()).toBe(true);
      // A checkout with every commit asks for nothing.
      expect(allCommits(git(all), 'file:///nowhere')).toBe(false);
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  });

  it('goes to Outage on a failed lane without waiting for the others', async () => {
    const issues = [issue('LAN-5')];
    const api = fakeLinear(issues);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);
    await reportLane(api, { name: 'ios', sha: SHA, status: 'failed', url: 'https://eas/run/1' });
    expect(issues[0].state).toBe('Outage');
    expect(issues[0].comments.join('\n')).toContain('https://eas/run/1');
  });

  it('goes to Outage when a gate that is not a lane fails, such as the checks', async () => {
    const issues = [issue('LAN-5')];
    const api = fakeLinear(issues);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);
    await reportLane(api, { name: 'checks', sha: SHA, status: 'failed' });
    expect(issues[0].state).toBe('Outage');
  });

  it('ignores a report for a push the issue is not waiting on', async () => {
    const issues = [issue('LAN-5')];
    const api = fakeLinear(issues);
    await deploying(api, commits, ['apps/mobile/src/a.ts']);
    await reportLane(api, { name: 'ios', sha: 'ffff000aaaa', status: 'failed' });
    expect(issues[0].state).toBe('Deploying');
  });

  it('goes straight to Live when no lane was touched', async () => {
    const api = fakeLinear([issue('LAN-6')]);
    await deploying(api, [{ sha: SHA, message: 'Note the flags plan (LAN-6)' }], ['docs/decisions.md']);
    expect(api.moves).toEqual(['LAN-6:Live']);
  });

  it('puts a reverted issue in Outage and does not also mark it Deploying', async () => {
    const api = fakeLinear([issue('LAN-5', 'Live')]);
    await deploying(
      api,
      [{ sha: SHA, message: 'Revert "Handle empty org (LAN-5)"' }],
      ['apps/mobile/src/a.ts']
    );
    expect(api.moves).toEqual(['LAN-5:Outage']);
  });

  it('leaves a canceled issue alone even if a commit names it', async () => {
    const api = fakeLinear([issue('LAN-9', 'Canceled')]);
    await deploying(api, [{ sha: SHA, message: 'Oops (LAN-9)' }], ['apps/mobile/src/a.ts']);
    expect(api.moves).toEqual([]);
  });

  it('skips an id that is not an issue instead of failing the deploy', async () => {
    const api = fakeLinear([]);
    await expect(
      deploying(api, [{ sha: SHA, message: 'Typo (LAN-999)' }], ['apps/mobile/src/a.ts'])
    ).resolves.toEqual(['LAN-999 not found']);
  });
});

describe('what a merged pull request says it fixes', () => {
  const commits = [
    { sha: 'a', message: 'Keep what was read' },
    { sha: 'b', message: 'Merge pull request #1784 from genesis-ai-dev/claude/one\n\nA title' },
    { sha: 'c', message: 'Another way to merge (#1785)\n\nIts text' },
    { sha: 'd', message: 'Speaks of (#12) in its title and goes on' }
  ];

  it('finds the pull requests of a push', () => {
    expect(mergedPulls(commits)).toEqual([1784, 1785]);
  });

  it('moves an issue that only the text of its pull request names (LAN-537, LAN-746)', async () => {
    const pulls: Record<number, { title: string; body: string | null; head: { ref: string } }> = {
      1: { title: 'Steps 1 and 4', body: 'Fixes LAN-746: nothing was kept.\n\nPart of LAN-7. As LAN-8 did.', head: { ref: 'claude/x' } },
      2: { title: 'A pencil', body: null, head: { ref: 'user-issue/lan-9' } },
      3: { title: 'Revert "A pencil (LAN-9)"', body: 'Reverts #2', head: { ref: 'revert-2-user-issue/lan-10' } }
    };
    const fixed = await fixedByPulls([1, 2, 3], async (n: number) => pulls[n]);
    expect(fixed).toEqual(['LAN-746', 'LAN-9']);
    const api = fakeLinear([issue('LAN-746', 'Backlog'), issue('LAN-9')]);
    await deploying(api, [{ sha: SHA, message: 'Merge pull request #1 from genesis-ai-dev/claude/x' }], ['apps/admin/src/a.ts'], fixed);
    expect(api.moves).toEqual(['LAN-746:Live', 'LAN-9:Live']);
  });

  it('goes on without one that GitHub does not give', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(fixedByPulls([1, 2], async (n: number) => {
      if (n === 1) throw new Error('HTTP 502');
      return { title: 'LAN-4', body: null, head: { ref: 'x' } };
    })).resolves.toEqual(['LAN-4']);
    expect(log.mock.calls.join()).toContain('Pull request 1 was not read (HTTP 502)');
    log.mockRestore();
  });
});

describe('verdict', () => {
  it('waits while a lane has not reported, and is unknown without a Deploying comment', () => {
    expect(verdict({ lanes: ['ios', 'android'], reported: { ios: 'ok' } })).toBe('waiting');
    expect(verdict({ lanes: null, reported: {} })).toBe('unknown');
  });
});

// An admin tells Claude on the ops dashboard what to change in Linear
// (docs/decisions/2026-11-24-dashboard-claude-changes-linear-from-any-card.md).
// Claude reads the meaning and names the changes; these rules decide what is made.
describe('changes in Linear an admin asks for', () => {
  const STATES = { Backlog: 's1', Todo: 's2', Live: 's3', Canceled: 's4', Deploying: 's5' };
  const issue = () => ({ id: 'u1', identifier: 'LAN-256', state: 'Backlog', states: STATES, comments: [] as string[], fields: {} as Record<string, unknown> });
  const fake = (issues: ReturnType<typeof issue>[]) => ({
    getIssue: async (id: string) => issues.find((i) => i.identifier === id) ?? null,
    setState: async (i: ReturnType<typeof issue>, name: string) => { i.state = name; },
    update: async (id: string, input: Record<string, unknown>) => { Object.assign(issues.find((i) => i.id === id)!.fields, input); },
    comment: async (id: string, body: string) => { issues.find((i) => i.id === id)!.comments.push(body); }
  });

  it('keeps only one known change for each entry, never a deploy status', () => {
    expect(askedChanges([
      { issue: 'lan-256', status: 'canceled' },
      { issue: 'LAN-256', status: 'Deploying' },
      { issue: 'LAN-256', status: 'Outage' },
      { issue: 'LAN-256', priority: 2 },
      { issue: 'LAN-256', priority: 7 },
      { issue: 'OTHER-1', status: 'Live' },
      { issue: 'LAN-256', title: '  New   title ' },
      { issue: 'LAN-256', comment: 'x'.repeat(1200) },
      null
    ])).toEqual([
      { issue: 'LAN-256', status: 'canceled' },
      { issue: 'LAN-256', priority: 2 },
      { issue: 'LAN-256', title: 'New title' },
      { issue: 'LAN-256', comment: 'x'.repeat(999) + '…' }
    ]);
    expect(askedChanges(Array(9).fill({ issue: 'LAN-1', priority: 1 }))).toHaveLength(5);
    expect(askedChanges('close it')).toEqual([]);
  });

  it('sets the status by the team\'s name, with a comment that says an admin asked', async () => {
    const i = issue();
    const said = await makeAsked(fake([i]), [{ issue: 'LAN-256', status: 'canceled' }], 'https://run');
    expect(said).toEqual(['I set LAN-256 to Canceled.']);
    expect(i.state).toBe('Canceled');
    expect(i.comments).toEqual(['Set to Canceled by Claude, as an admin asked on the ops dashboard.\n\nhttps://run']);
  });

  it('sets the priority and title, and adds a comment', async () => {
    const i = issue();
    const said = await makeAsked(fake([i]), [{ issue: 'LAN-256', priority: 1 }, { issue: 'LAN-256', title: 'T' }, { issue: 'LAN-256', comment: 'C' }]);
    expect(said).toEqual(['I set the priority of LAN-256 to Urgent.', 'I renamed LAN-256.', 'I added a comment to LAN-256.']);
    expect(i.fields).toEqual({ priority: 1, title: 'T' });
    expect(i.comments).toEqual(['C']);
  });

  it('says what Linear did not do, and never throws', async () => {
    const i = { ...issue(), state: 'Canceled' };
    expect(await makeAsked(fake([i]), [{ issue: 'LAN-256', status: 'Canceled' }])).toEqual(['LAN-256 is Canceled already.']);
    expect(await makeAsked(fake([issue()]), [{ issue: 'LAN-256', status: 'Done' }])).toEqual(['I could not set LAN-256 to Done: the team has no status Done.']);
    expect(await makeAsked(fake([]), [{ issue: 'LAN-9', status: 'Live' }])).toEqual(['I could not set LAN-9 to Live: there is no issue LAN-9.']);
    const refusing = { ...fake([issue()]), setState: async () => { throw new Error('Linear: no'); } };
    expect(await makeAsked(refusing, [{ issue: 'LAN-256', status: 'Live' }])).toEqual(['I could not set LAN-256 to Live. Do it yourself on the Issues page of the ops dashboard.']);
  });
});
