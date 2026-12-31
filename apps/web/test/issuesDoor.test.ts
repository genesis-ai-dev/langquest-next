import { describe, expect, it } from 'vitest';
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

  it('lets in the deploy key to read, comment and change, as Deploys', async () => {
    const { d, calls, checked } = deps();
    d.deployKey = KEY;
    expect((await handleIssues(deploy(KEY, { op: 'get', issue: 'LAN-1' }), d)).status).toBe(200);
    expect((await handleIssues(deploy(KEY, { op: 'comment', issue: 'LAN-1', body: 'Deploy ios ok' }), d)).status).toBe(200);
    expect(calls.map((c) => c.name)).toEqual(['ops_claude_issue', 'ops_issue_comment_add']);
    expect(JSON.stringify(calls[1]!.args)).toContain('Deploys');
    expect(checked).toEqual([]);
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
