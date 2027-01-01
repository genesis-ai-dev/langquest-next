import { describe, expect, it } from 'vitest';
import { checksOf, conflictOf, linksOf, mergesAfter, readPulls, rewriteFrom, rowOf, sweepPulls, type Known, type Pull, type PullDeps, type PullRow } from '../../../server/pulls';
import { actOnHint, githubReader, handleGithubEvents, hintOf, HOOK_RANGES, inRanges, pullsRun, type Hint } from '../worker/pulls';

/** The pull requests that the ops dashboard keeps: GitHub's webhook, and the read of each minute (docs/dashboard-truth.md "Pull requests in the database"). */

const T = '2026-12-31T12:00:00Z', NOW = Date.parse(T);
const pull = (number: number, more: Partial<Pull> = {}): Pull => ({
  number, title: `Change ${number}`, html_url: `https://github.com/x/y/pull/${number}`, state: 'open', draft: false, body: '', created_at: '2026-12-30T00:00:00Z', updated_at: '2026-12-31T10:00:00Z',
  merged_at: null, closed_at: null, base: { ref: 'main' }, head: { ref: `claude/thread-${number}`, sha: `sha${number}` }, auto_merge: null, ...more
});

describe('what a pull request says of itself', () => {
  it('ties it to the issues it fixes, and keeps a mention apart', () => {
    const links = (title: string, body: string, ref = 'claude/x') => linksOf({ title, body, head: { ref, sha: 's' } }).map((l) => `${l.how} ${l.issue}`);
    expect(links('LAN-731: A note', 'It keeps LAN-317\'s rule.', 'user-issue/lan-731')).toEqual(['branch 731', 'named 317']);
    expect(links('Films (LAN-603)', 'Fixes LAN-364 and LAN-21. (LAN-22 is already in.)')).toEqual(['title 603', 'fixes 364', 'fixes 21', 'named 22']);
    expect(links('x', '**Also fixes** [LAN-694](https://a.b/LAN-9), LAN-696, and LAN-697: they failed together. LAN-5 did not.')).toEqual(['fixes 694', 'fixes 696', 'fixes 697', 'named 5']);
    expect(links('x', 'Part of LAN-57. It fixes the words of LAN-58.')).toEqual(['part 57', 'named 58']);
    expect(links('x', '<!-- agent-team: LAN-1 --> nothing')).toEqual([]);
  });

  it('reads the two promises of the fix team, and no quote of them', () => {
    expect(mergesAfter('a\n<!-- agent-team: merges after 2027-01-01T09:00:00.000Z -->')).toBe('2027-01-01T09:00:00.000Z');
    expect(mergesAfter('a\nb\nc\n<!-- agent-team: merges after 2027-01-01T09:00:00.000Z -->')).toBeNull();
    expect(mergesAfter('<!-- agent-team: merges after soon -->')).toBeNull();
    const checked = '<!-- agent-team: checked 2026-12-31T08:00:00.000Z 0123abc repair -->', again = '<!-- agent-team: again 1 2026-12-31T08:00:00.000Z -->';
    expect(rewriteFrom(`${checked}\n${again}`)).toBe('2026-12-31T08:00:00.000Z');
    expect(rewriteFrom(checked)).toBeNull();
    expect(rewriteFrom(`${checked}\n${again}\n> **Then:** Claude wrote it again.`)).toBeNull();
    // A merged one promises nothing any more.
    expect(rowOf(pull(1, { state: 'closed', merged_at: T, body: `${checked}\n${again}`, auto_merge: {} }))).toMatchObject({ state: 'merged', rewriteFrom: null, mergesAt: null, autoMerge: false });
  });

  it('says a conflict only when GitHub worked it out', () => {
    expect([pull(1, { mergeable: null, mergeable_state: 'unknown' }), pull(1, { mergeable: false, mergeable_state: 'dirty' }), pull(1, { mergeable: true, mergeable_state: 'blocked' })].map(conflictOf)).toEqual([null, true, false]);
  });

  it('says what the checks do, and since when', () => {
    const run = (name: string, conclusion: string | null, from: string, to: string | null = null) => ({ name, status: conclusion ? 'completed' : 'in_progress', conclusion, started_at: from, completed_at: to, app: { slug: 'github-actions' } });
    const events = [{ event: 'auto_merge_enabled', created_at: '2026-12-31T09:00:00Z' }, { event: 'added_to_merge_queue', created_at: '2026-12-31T10:30:00Z' }];
    expect(checksOf([run('unit', 'success', '2026-12-31T09:01:00Z', '2026-12-31T09:05:00Z'), run('gate', null, '2026-12-31T09:02:00Z')], events)).toEqual({ checks: 'running', checksAt: '2026-12-31T09:01:00Z', autoMergeAt: '2026-12-31T09:00:00Z' });
    expect(checksOf([run('unit', 'failure', '2026-12-31T09:01:00Z', '2026-12-31T09:05:00Z')], [])).toEqual({ checks: 'failed', checksAt: '2026-12-31T09:05:00Z', autoMergeAt: null });
    expect(checksOf([run('gate', 'success', '2026-12-31T10:00:00Z', '2026-12-31T10:20:00Z'), { name: 'Supabase Preview', conclusion: 'failure', app: { slug: 'supabase' } }], events)).toMatchObject({ checks: 'passed', checksAt: '2026-12-31T10:30:00Z' });
  });
});

/** A GitHub and a database that remember what they were asked. */
function world(pulls: Pull[], known: Known, main = 'm2', events: Record<number, string[]> = {}) {
  const asked: string[] = [], kept: { swept?: boolean; told?: boolean; main?: string; readAt: string; pulls: PullRow[] }[] = [];
  const deps: PullDeps = {
    github: async <T,>(path: string) => {
      asked.push(path);
      const one = /^\/pulls\/(\d+)$/.exec(path)?.[1], state = /state=(open|closed)/.exec(path)?.[1];
      if (path === '/git/ref/heads/main') return { object: { sha: main } } as T;
      if (path.includes('/check-runs')) return { check_runs: [{ name: 'gate', status: 'completed', conclusion: 'success', completed_at: T }] } as T;
      const of = /^\/issues\/(\d+)\/events/.exec(path)?.[1];
      if (of) return ['auto_merge_enabled', ...(events[Number(of)] ?? [])].map((event) => ({ event, created_at: T })) as T;
      if (one) {
        const p = pulls.find((x) => x.number === Number(one));
        if (!p) throw new Error('HTTP 404');
        return { mergeable: true, ...p } as T;
      }
      return pulls.filter((p) => p.state === state).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)) as T;
    },
    known: async () => known,
    keep: async (p) => { kept.push(p); return []; },
    wait: async () => { asked.push('wait'); },
    now: () => NOW
  };
  return { deps, asked, kept };
}
const knownOf = (p: Pull, conflictMain = 'm2') => ({ number: p.number, updatedAt: '2026-12-31T10:00:00+00:00', head: p.head.sha, conflictMain });

describe('the read of all pull requests', () => {
  it('keeps every open one and what ended since, the first time', async () => {
    const { deps, kept } = world([pull(1), pull(2, { auto_merge: {} }), pull(3, { state: 'closed', merged_at: T, closed_at: T }), pull(4, { state: 'closed', updated_at: '2026-10-01T00:00:00Z' })], { sweptAt: null, pulls: [] });
    await sweepPulls(deps);
    expect(kept[0]).toMatchObject({ swept: true, main: 'm2', readAt: new Date(NOW).toISOString() });
    expect(kept[0]!.pulls.map((p) => [p.number, p.state, p.conflict, p.conflictMain, p.checks])).toEqual([[1, 'open', false, 'm2', undefined], [2, 'open', false, 'm2', 'passed'], [3, 'merged', undefined, undefined, undefined]]);
  });

  it('asks for nothing more, and writes nothing, when nothing changed', async () => {
    const { deps, asked, kept } = world([pull(1)], { sweptAt: '2026-12-31T11:59:00Z', pulls: [knownOf(pull(1))] });
    expect(await sweepPulls(deps)).toEqual({ read: 0, changes: [], failed: 0 });
    expect([asked.length, kept[0]!.pulls]).toEqual([3, []]);
  });

  it('asks for the conflicts again after main moved, and finds one that closed unseen', async () => {
    const gone = pull(2, { state: 'closed', closed_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
    const { deps, kept } = world([pull(1, { mergeable: false }), gone], { sweptAt: '2026-12-31T11:59:00Z', pulls: [knownOf(pull(1), 'm1'), knownOf(gone)] });
    await sweepPulls(deps, true);
    expect(kept[0]!.told).toBe(true);
    expect(kept[0]!.pulls.map((p) => [p.number, p.state, p.conflict])).toEqual([[1, 'open', true], [2, 'closed', undefined]]);
  });

  it('asks once more for a conflict that GitHub still works out, and then says nothing of it', async () => {
    const { deps, asked, kept } = world([pull(1, { mergeable: null })], { sweptAt: null, pulls: [] });
    await sweepPulls(deps);
    expect(asked.filter((a) => a === '/pulls/1' || a === 'wait')).toEqual(['/pulls/1', 'wait', '/pulls/1']);
    expect(kept[0]!.pulls[0]).not.toHaveProperty('conflict');
  });

  it('knows that one in the merge queue merges by itself, though GitHub says that its auto-merge is off', async () => {
    const known = { sweptAt: '2026-12-31T11:59:00Z', pulls: [1, 2, 3].map((n) => ({ ...knownOf(pull(n)), autoMerge: n < 3 })) };
    // 1 is in the queue; 2 fell out of it; 3 never had a merge started, so nobody asks about it.
    const { deps, asked, kept } = world([pull(1), pull(2), pull(3)], known, 'm2', { 1: ['added_to_merge_queue'], 2: ['added_to_merge_queue', 'removed_from_merge_queue'] });
    await sweepPulls(deps);
    expect(kept[0]!.pulls.map((p) => [p.number, p.autoMerge, p.checks])).toEqual([[1, true, 'passed'], [2, false, undefined]]);
    expect(asked.some((a) => a.startsWith('/issues/3/'))).toBe(false);
    // GitHub's message that the queue took it.
    const told = world([pull(1)], known, 'm2', { 1: ['added_to_merge_queue'] });
    await readPulls(told.deps, [1]);
    expect(told.kept[0]!.pulls[0]).toMatchObject({ autoMerge: true, checks: 'passed' });
  });

  it('keeps nothing when a list did not answer', async () => {
    const { deps, kept } = world([], { sweptAt: null, pulls: [] });
    await expect(sweepPulls({ ...deps, github: async () => { throw new Error('GitHub: HTTP 502'); } })).rejects.toThrow('502');
    expect(kept).toEqual([]);
  });
});

describe('the read that a message asks for', () => {
  it('reads that pull request alone, and again when the answer is from before the change', async () => {
    const { deps, asked, kept } = world([pull(7, { updated_at: '2026-12-31T11:00:00Z' })], { sweptAt: T, pulls: [] });
    await readPulls(deps, [7, 7], '2026-12-31T11:00:05Z');
    expect(asked).toEqual(['/git/ref/heads/main', '/pulls/7', 'wait', '/pulls/7', '/issues/7/events?per_page=100']);
    expect(kept).toMatchObject([{ told: true, pulls: [{ number: 7, conflict: false }] }]);
    expect(kept[0]).not.toHaveProperty('swept');
  });

  it('finds the pull request of a commit in the database', async () => {
    const { deps, kept } = world([pull(8)], { sweptAt: T, pulls: [] });
    await actOnHint(deps, { head: 'sha8' }, async (head) => (head === 'sha8' ? [8] : []));
    await actOnHint(deps, 'all', async () => []);
    expect(kept.map((k) => [k.pulls.map((p) => p.number), k.swept === true])).toEqual([[[8], false], [[8], true]]);
  });
});

describe('the door for GitHub\'s messages', () => {
  const REPO = { full_name: 'genesis-ai-dev/langquest-next' };
  const send = async (event: string, body: unknown, from = '140.82.115.9', method = 'POST') => {
    const acts: Hint[] = [];
    const res = await handleGithubEvents(new Request('https://app.langquest.org/api/github-events', { method, headers: { 'cf-connecting-ip': from, 'x-github-event': event }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }),
      { ranges: async () => ['203.0.113.0/24'], act: (hint) => { acts.push(hint); } });
    return [res.status, ...acts];
  };

  it('lets in GitHub alone, about this repository alone', async () => {
    const body = { repository: REPO, pull_request: { number: 5, updated_at: T } };
    expect(await send('pull_request', body)).toEqual([202, { pulls: [5], atLeast: T }]);
    // An address that GitHub added since the list was written, and one that is not GitHub's.
    expect(await send('pull_request', body, '203.0.113.7')).toEqual([202, { pulls: [5], atLeast: T }]);
    expect(await send('pull_request', body, '198.51.100.7')).toEqual([403]);
    expect(await send('pull_request', body, '')).toEqual([403]);
    expect(await send('pull_request', { ...body, repository: { full_name: 'someone/else' } })).toEqual([403]);
    expect(await send('pull_request', 'payload=%7B%7D')).toEqual([400]);
    expect(await send('pull_request', undefined, '140.82.115.9', 'GET')).toEqual([405]);
    expect(await send('ping', { repository: REPO, zen: 'x' })).toEqual([202]);
  });

  it('knows GitHub\'s addresses', () => {
    expect(['192.30.252.1', '185.199.111.255', '140.82.112.1', '143.55.79.1', '2606:50c0:8000::153', '2a0a:a447::1'].map((a) => inRanges(a, HOOK_RANGES))).toEqual(Array(6).fill(true));
    expect(['192.30.251.255', '185.199.112.1', '140.82.128.1', '143.55.80.0', '2606:50c1::1', '1.2.3', '::1::2', '999.1.1.1', 'x'].map((a) => inRanges(a, HOOK_RANGES))).toEqual(Array(9).fill(false));
  });

  it('takes from a message only which pull request to read', () => {
    const run = (more: object) => ({ action: 'completed', workflow_run: { name: 'guardrails', event: 'pull_request', head_branch: 'x', head_sha: 'a'.repeat(40), pull_requests: [], ...more } });
    expect(hintOf('push', { ref: 'refs/heads/main' })).toBe('all');
    expect(hintOf('push', { ref: 'refs/heads/other' })).toBeNull();
    expect(hintOf('workflow_run', run({ pull_requests: [{ number: 3 }] }))).toEqual({ pulls: [3] });
    expect(hintOf('workflow_run', run({ event: 'merge_group', head_branch: 'gh-readonly-queue/main/pr-1768-abc' }))).toEqual({ pulls: [1768] });
    expect(hintOf('workflow_run', run({}))).toEqual({ head: 'a'.repeat(40) });
    expect(hintOf('workflow_run', { ...run({}), action: 'requested' })).toBeNull();
    expect(hintOf('workflow_run', run({ name: 'user-issues' }))).toBeNull();
    expect(hintOf('pull_request', { pull_request: { number: '5; drop' } })).toBeNull();
    expect(hintOf('star', {})).toBeNull();
  });
});

describe('GitHub and the job run', () => {
  it('reads without the token when GitHub refuses the token', async () => {
    const auth: (string | null)[] = [];
    const read = githubReader('t', async (_url, init) => { const a = new Headers(init.headers).get('authorization'); auth.push(a); return a ? new Response('', { status: 403 }) : Response.json({ ok: 1 }); });
    expect(await read('/pulls/1')).toEqual({ ok: 1 });
    expect(auth).toEqual(['Bearer t', null]);
    await expect(githubReader(undefined, async () => new Response('', { status: 404 }))('/pulls/1?x=1')).rejects.toMatchObject({ name: 'github_404', message: 'GitHub /pulls/1: HTTP 404' });
  });

  it('leaves a job run when something changed or failed, and else each five minutes', () => {
    const none = { read: 0, changes: [], failed: 0 };
    expect(pullsRun(0, 5, none, null, false)).toBeNull();
    expect(pullsRun(0, 5, none, null, true)).toMatchObject({ job: 'github_pulls', outcome: 'ok', ms: 5 });
    expect(pullsRun(0, 5, { ...none, failed: 2 }, null, false)).toMatchObject({ outcome: 'partial', n: { unread: 2 } });
    expect(pullsRun(0, 5, null, new Error('x'), false)).toMatchObject({ outcome: 'error' });
  });
});
