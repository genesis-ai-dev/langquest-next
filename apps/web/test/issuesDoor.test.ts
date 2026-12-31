import { describe, expect, it } from 'vitest';
import { issuesDoor } from '../../../scripts/issues-door.mjs';
import { deployingComment, issuesApi, laneComment, reportLane } from '../../../scripts/linear-sync.mjs';
import { claimedWorkflow } from '../worker/githubOidc';
import { handleIssues, ISSUE_WORKFLOWS, ISSUES_AUDIENCE, IssuesRefused, opCall, type IssuesDeps } from '../worker/issuesDoor';

/**
 * The door to the team's issues for the jobs on GitHub Actions (docs/issues-plan.md): only the workflows that file
 * and change issues get in, each with its own name on what it writes, and a refusal of the database's own goes back
 * to the job as words.
 */

/** A token's middle part as GitHub signs it; the signature is the fake verify's to judge. */
const token = (workflow: string) => `h.${btoa(JSON.stringify({ workflow_ref: `genesis-ai-dev/langquest-next/.github/workflows/${workflow}@refs/heads/main` })).replace(/=+$/, '')}.s`;

function deps(answer: unknown = { issue: 'LAN-580', number: 580 }) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const checked: string[] = [];
  const d: IssuesDeps = {
    verify: async (t, rule) => {
      checked.push(rule.workflowRef);
      expect(rule.audience).toBe(ISSUES_AUDIENCE);
      return t.endsWith('.s') && rule.workflowRef.includes(`/${claimedWorkflow(t)}@`) ? ({ runId: '1', workflowRef: rule.workflowRef } as never) : null;
    },
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (args['p_issue'] === 'LAN-404') throw new IssuesRefused('no state Nowhere');
      return answer;
    }
  };
  return { d, calls, checked };
}
const req = (auth: string | null, body: unknown, method = 'POST') =>
  new Request('https://next.langquest.org/api/issues', { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });

describe('who gets in', () => {
  it('lets in each workflow that files issues, checked against its own rule', async () => {
    for (const file of Object.keys(ISSUE_WORKFLOWS)) {
      const { d, checked } = deps();
      const res = await handleIssues(req(token(file), { op: 'get', issue: 'LAN-1' }), d);
      expect(res.status, file).toBe(200);
      expect(checked).toEqual([`genesis-ai-dev/langquest-next/.github/workflows/${file}@refs/heads/main`]);
    }
  });

  it('refuses no token, another workflow, a bad signature and a GET', async () => {
    const { d, calls, checked } = deps();
    expect((await handleIssues(req(null, { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    expect((await handleIssues(req(token('deploy.yml'), { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    expect((await handleIssues(req(token('user-issues.yml').replace(/\.s$/, '.forged'), { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    expect((await handleIssues(req('not-a-token', { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    expect((await handleIssues(req(token('user-issues.yml'), null, 'GET'), d)).status).toBe(405);
    expect(calls).toEqual([]);
    expect(checked).toHaveLength(1);
  });
});

describe('the store deploys on EAS, which have no GitHub token', () => {
  const KEY = 'k'.repeat(64);
  const deploy = (key: string, body: unknown) =>
    new Request('https://next.langquest.org/api/issues', { method: 'POST', headers: { authorization: `Deploy ${key}` }, body: JSON.stringify(body) });

  /** Issues as the database's doors answer them, whole, and what was written. */
  function team() {
    const row = (issue: string, state: string, comments: string[]) => ({
      issue, number: Number(issue.slice(4)), title: `Title of ${issue}`, state, labels: ['Bug'], assignee: 'a person', creator: 'a person',
      description: `Words of ${issue}`, links: [], comments: comments.map((body) => ({ author: 'a person', body, at: '2026-12-31T00:00:00Z' }))
    });
    const issues = [
      row('LAN-5', 'Deploying', ['The verse is gone after a restart.', deployingComment(SHA, ['ios', 'android']), `${laneComment('checks', 'ok', SHA, 'https://example.org/run/1')}\nMore words.`]),
      row('LAN-6', 'Backlog', ['Not started.']),
      row('LAN-7', 'Live', [deployingComment(SHA, ['ios'])])
    ];
    const { d } = deps();
    const writes: { name: string; args: Record<string, unknown> }[] = [];
    d.deployKey = KEY;
    d.rpc = async (name, args) => {
      const one = issues.find((i) => i.issue === args['p_issue']);
      const p = args['p'] as { states?: string[]; state?: string } | undefined;
      if (name === 'ops_claude_issues') return structuredClone(issues.filter((i) => !p?.states || p.states.includes(i.state)));
      if (name === 'ops_claude_issue') return one ? structuredClone(one) : null;
      writes.push({ name, args });
      if (!one) return null;
      if (name === 'ops_issue_comment_add') {
        one.comments.push({ author: String(args['p_author']), body: String(args['p_body']), at: '2026-12-31T00:00:01Z' });
        return 'c1';
      }
      if (p?.state) one.state = p.state;
      return structuredClone(one);
    };
    const call = async (body: unknown) => {
      const res = await handleIssues(deploy(KEY, body), d);
      return { status: res.status, body: await res.json() as { result?: unknown; error?: string } };
    };
    return { d, issues, writes, call, stateOf: (issue: string) => issues.find((i) => i.issue === issue)!.state };
  }
  const SHA = 'abc1234def5678';

  it('reports each lane of a release with the script that EAS runs, until the issue is Live', async () => {
    const { d, writes, stateOf } = team();
    const fetchImpl = (async (url: string, init: RequestInit) => handleIssues(new Request(url, init), d)) as unknown as typeof fetch;
    const api = issuesApi(issuesDoor({ as: 'Deploys', deployKey: KEY, fetchImpl }));
    expect(await reportLane(api, { name: 'ios', sha: SHA, status: 'ok', url: undefined })).toEqual(['LAN-5 waiting']);
    expect(stateOf('LAN-5')).toBe('Deploying');
    const LATER = 'f'.repeat(40);
    expect(await reportLane(api, { name: 'android', sha: LATER, status: 'ok', url: undefined }, () => true)).toEqual(['LAN-5 Deploying → Live']);
    expect(stateOf('LAN-5')).toBe('Live');
    expect(writes.map((w) => w.args['p_body'] ?? w.args['p'])).toEqual(['Lane ios ok · abc1234', 'Lane android ok · abc1234 · in fffffff', { state: 'Live' }]);
  });

  it('lets two lanes that finish together both report, though the first makes the issue Live', async () => {
    const { d, writes } = team();
    const fetchImpl = (async (url: string, init: RequestInit) => handleIssues(new Request(url, init), d)) as unknown as typeof fetch;
    const api = issuesApi(issuesDoor({ as: 'Deploys', deployKey: KEY, fetchImpl }));
    const [issue] = await api.listDeploying();
    await api.setState(issue!, 'Live');
    await api.comment('LAN-5', laneComment('android', 'ok', SHA));
    await api.setState(issue!, 'Live');
    expect(await api.comments('LAN-5')).toEqual([]);
    expect(writes).toHaveLength(1);
  });

  it('answers only the state and the release lines of the issues that wait, whatever the filter', async () => {
    const { call } = team();
    const waiting = { issue: 'LAN-5', state: 'Deploying', comments: [{ body: 'Deploying abc1234 · lanes: ios, android' }, { body: 'Lane checks ok · abc1234' }] };
    expect((await call({ op: 'list', filter: { full: true, comments: true, links: true, limit: 2000 } })).body).toEqual({ result: [waiting] });
    expect((await call({ op: 'get', issue: 'LAN-5' })).body).toEqual({ result: waiting });
    expect((await call({ op: 'get', issue: 'LAN-6' })).body).toEqual({ result: null });
    expect((await call({ op: 'get', issue: 'LAN-7' })).body).toEqual({ result: null });
  });

  it('refuses any other words, change or name with the deploy key, and leaves an issue that does not wait', async () => {
    const { call, writes, stateOf } = team();
    for (const change of [{ title: 'X' }, { top: 'X' }, { state: 'Canceled' }, { state: 'Live', title: 'X' }, { labelsAdd: ['X'] }, { priority: 1 }, {}]) {
      expect((await call({ op: 'update', issue: 'LAN-5', change })).status, JSON.stringify(change)).toBe(403);
    }
    for (const body of ['Any words', 'Lane ios ok · abc1234\nAny words', 'Lane ios ok · abc1234 · https://example.org', 'Lane checks failed · abc1234']) {
      expect((await call({ op: 'comment', issue: 'LAN-5', body })).status, body).toBe(403);
    }
    for (const issue of ['LAN-6', 'LAN-7', 'LAN-404']) {
      expect((await call({ op: 'update', issue, change: { state: 'Outage' } })).body).toEqual({ result: { changed: false } });
      expect((await call({ op: 'comment', issue, body: 'Lane ios ok · abc1234' })).body).toEqual({ result: { changed: false } });
    }
    expect(writes).toEqual([]);
    expect([stateOf('LAN-6'), stateOf('LAN-7')]).toEqual(['Backlog', 'Live']);
    expect((await call({ op: 'comment', as: 'Someone else', issue: 'LAN-5', body: 'Lane ios ok · abc1234' })).body).toEqual({ result: { changed: true } });
    expect(writes.map((w) => w.args['p_author'])).toEqual(['Deploys']);
  });

  it('refuses a new issue with the deploy key, a wrong key, and any key where the Worker has none or a short one', async () => {
    const { d, calls } = deps();
    d.deployKey = KEY;
    expect((await handleIssues(deploy(KEY, { op: 'new', issue: { title: 'X' } }), d)).status).toBe(403);
    expect((await handleIssues(deploy('x'.repeat(64), { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    d.deployKey = undefined;
    expect((await handleIssues(deploy(KEY, { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    d.deployKey = 'short';
    expect((await handleIssues(deploy('short', { op: 'get', issue: 'LAN-1' }), d)).status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe('what a job may ask', () => {
  it('names the workflow as who wrote it, unless the job names someone', () => {
    expect(opCall({ op: 'new', issue: { title: 'X' } }, 'Merges')).toEqual({ name: 'ops_issue_new', args: { p: { title: 'X', creator: 'Merges' } } });
    expect(opCall({ op: 'new', as: 'Claude (research)', issue: { title: 'X', creator: 'Someone else' } }, 'Merges'))
      .toEqual({ name: 'ops_issue_new', args: { p: { title: 'X', creator: 'Claude (research)' } } });
    expect(opCall({ op: 'update', issue: 'lan-5', change: { state: 'Live' } }, 'Merges'))
      .toEqual({ name: 'ops_claude_issue_update', args: { p_issue: 'LAN-5', p: { state: 'Live' }, p_actor: 'Merges' } });
    expect(opCall({ op: 'comment', issue: '5', body: 'Merged.' }, 'Merges'))
      .toEqual({ name: 'ops_issue_comment_add', args: { p_issue: '5', p_author: 'Merges', p_body: 'Merged.' } });
    expect(opCall({ op: 'list', filter: { open: true } }, 'Merges')).toEqual({ name: 'ops_claude_issues', args: { p: { open: true } } });
  });

  it('refuses what is not an issue, a link that is not https, and an op it does not know', () => {
    for (const body of [null, {}, { op: 'get' }, { op: 'get', issue: 'LQ-5' }, { op: 'update', issue: 'LAN-5' }, { op: 'comment', issue: 'LAN-5', body: '  ' },
      { op: 'link', issue: 'LAN-5', url: 'javascript:alert(1)' }, { op: 'drop', issue: 'LAN-5' }]) {
      expect('refuse' in opCall(body, 'Merges'), JSON.stringify(body)).toBe(true);
    }
  });

  it('answers the database\'s answer, and its refusal as words', async () => {
    const { d, calls } = deps();
    const ok = await handleIssues(req(token('user-issues.yml'), { op: 'new', issue: { title: 'Record button closes the app' } }), d);
    expect(await ok.json()).toEqual({ result: { issue: 'LAN-580', number: 580 } });
    expect(calls[0]).toEqual({ name: 'ops_issue_new', args: { p: { title: 'Record button closes the app', creator: 'Claude (user issues)' } } });
    const refused = await handleIssues(req(token('user-issues.yml'), { op: 'update', issue: 'LAN-404', change: { state: 'Nowhere' } }), d);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'no state Nowhere' });
    expect((await handleIssues(req(token('user-issues.yml'), '{not json'), d)).status).toBe(400);
    expect((await handleIssues(req(token('user-issues.yml'), { op: 'comment', issue: 'LAN-1', body: 'x'.repeat(9_000_000) }), d)).status).toBe(413);
    expect(opCall({ op: 'file', name: 'shot.png', type: 'image/png', base64: 'iVBORw==' }, 'Nightly phone tests'))
      .toEqual({ name: 'ops_issue_file_add', args: { p_name: 'shot.png', p_type: 'image/png', p_base64: 'iVBORw==' } });
    expect('refuse' in opCall({ op: 'file', name: 'x', base64: 'not base64!' }, 'x')).toBe(true);
  });
});
