import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../worker/env';
import { handleTutorialReview, reviewDeps } from '../worker/tutorialReview';

/**
 * Each problem the nightly look at the tutorial videos finds gets its issue at once
 * (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md): the workflow's own request, through
 * the Worker's own calls, to a database that keeps which problems still have no issue.
 */

const RUN = 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/123456';
const found = (n: number) => Array.from({ length: n }, (_, i) => ({
  kind: 'code', tutorial: 'record-a-passage', app: true, title: `Fault ${i + 1}`, detail: 'The button hides the words.', inputs: []
}));

/** The database's functions the look calls: what waits for an issue, and the issues made. */
function database() {
  const waiting = new Map<string, object>();
  const issues: string[] = [];
  const calls: Record<string, (p: never) => unknown> = {
    ops_tutorial_reviewed: ({ p }: { p: { suggestions: { title: string }[] } }) => {
      p.suggestions.forEach((s, i) => {
        const id = `0d000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
        waiting.set(id, { ...s, id, language: null, decision: 'accepted', reason: null, fix: null, app: { byClaude: true, handed: true, askFirst: false } });
      });
      return { review: 1, code: 0, looked: 0, suggested: p.suggestions.length, skipped: 0 };
    },
    // The function's own most in one call is 100 (migration 20261222200000_tutorial_answers.sql).
    ops_suggestions_to_file: ({ p_limit, p_id }: { p_limit: number; p_id?: string }) =>
      [...waiting].filter(([id]) => !p_id || id === p_id).slice(0, Math.min(p_limit, 100)).map(([, s]) => s),
    ops_issue_new: ({ p }: { p: { title: string } }) => ({ issue: `LAN-${issues.push(p.title)}` }),
    ops_suggestion_filed: ({ p_id }: { p_id: string }) => { waiting.delete(p_id); return null; },
    ops_problem_issues_gone: () => []
  };
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const name = new URL(input instanceof Request ? input.url : input).pathname.split('/').at(-1)!;
    const call = calls[name];
    if (!call) throw new Error(`not a call of the look: ${name}`);
    return Response.json(call(JSON.parse(String(init?.body ?? '{}')) as never));
  });
  return { waiting, issues };
}

const look = (suggestions: object[]) => handleTutorialReview(
  new Request('https://next.langquest.org/api/tutorial-review', {
    method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ sha: 'a'.repeat(40), runUrl: RUN, suggestions })
  }),
  {
    ...reviewDeps({ SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' } as Env,
      async () => ({ repository: '', workflowRef: '', runId: '123456', runAttempt: '1', eventName: 'schedule', actor: '' })),
    record: async () => undefined
  });

afterEach(() => vi.unstubAllGlobals());

describe('the issues of a nightly look', () => {
  it.each([3, 12, 28])('files each of the %i problems it found, and leaves none for the night after', async (n) => {
    const db = database();
    expect((await look(found(n))).status).toBe(200);
    expect(db.issues).toHaveLength(n);
    expect(new Set(db.issues).size).toBe(n);
    expect(db.waiting.size).toBe(0);
  });
});
