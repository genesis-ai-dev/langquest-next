import { describe, expect, it } from 'vitest';
import {
  commentRow, copyLinear, FILE_MAX_BYTES, freshReport, ISSUES_PAGE, issueRow, linearFiles, MORE, SINCE_MARGIN_MS, uploadPaths,
  type CommentRow, type CopyDeps, type FileGot, type IssueRow, type LinearComment, type LinearIssue
} from '../../../server/issuesCopyModel';

/**
 * The copy of the Linear issues into the database (server/issuesCopyModel.ts,
 * docs/issues-plan.md step 1), against a Linear and a database that are maps
 * here. Made-up issues and names only.
 */

const page = <T>(nodes: T[], next: string | null = null) => ({ pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes });

function issue(number: number, over: Partial<LinearIssue> = {}): LinearIssue {
  return {
    id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`, identifier: `LAN-${number}`, number, title: `Issue ${number}`,
    description: '', priority: 2, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
    state: { name: 'Backlog', type: 'backlog' }, labels: { nodes: [] },
    attachments: page([]), relations: page([]), inverseRelations: page([]), history: page([]), ...over
  };
}

function comment(id: string, number: number | null, body = 'A comment'): LinearComment {
  return { id, body, createdAt: '2026-12-01T11:00:00.000Z', updatedAt: '2026-12-01T11:00:00.000Z', issue: number === null ? null : { number }, user: { name: 'Sam Staff' } };
}

interface World {
  issuePages: Record<string, ReturnType<typeof page<LinearIssue>>>;
  commentPages: Record<string, ReturnType<typeof page<LinearComment>>>;
  more?: Record<string, ReturnType<typeof page<unknown>>>;
  /** Linear refuses an issues page bigger than this as too complex. */
  maxFirst?: number;
  since?: string | null;
  files?: Record<string, FileGot | Error>;
  wanted?: string[];
}

function fake(w: World) {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  const issues: IssueRow[] = [];
  const comments: CommentRow[] = [];
  const files: Record<string, FileGot> = {};
  const done: { since: string; n: Record<string, number> }[] = [];
  let stopAfter = Infinity;
  const deps: CopyDeps = {
    async gql<T>(query: string, variables: Record<string, unknown>) {
      calls.push({ query, variables });
      const after = String(variables['after'] ?? '');
      if (query.includes('IssuesCopy')) {
        if (w.maxFirst && (variables['first'] as number) > w.maxFirst) throw Object.assign(new Error('Linear INVALID_INPUT: Query too complex'), { code: 'INVALID_INPUT' });
        return { issues: w.issuePages[after] ?? page([]) } as T;
      }
      if (query.includes('CommentsCopy')) return { comments: w.commentPages[after] ?? page([]) } as T;
      const list = /issue\(id: \$id\) \{ (\w+)\(/.exec(query)![1]!;
      return { issue: { [list]: w.more?.[`${variables['id']}:${list}:${after}`] ?? page([]) } } as T;
    },
    async file(path) {
      const got = w.files?.[path];
      if (!got) throw new Error('fetch failed');
      if (got instanceof Error) throw got;
      return got;
    },
    db: {
      since: async () => w.since ?? null,
      issues: async (rows) => { issues.push(...rows); return rows.length; },
      comments: async (rows) => {
        const known = new Set(issues.map((i) => i.number));
        const kept = rows.filter((c) => known.has(c.issue));
        comments.push(...kept);
        return kept.length;
      },
      filesWanted: async (limit) => (w.wanted ?? []).filter((p) => !(p in files)).slice(0, limit),
      putFile: async (path, got) => { files[path] = got; },
      done: async (since, n) => { done.push({ since, n }); }
    },
    stopping: () => calls.length >= stopAfter,
    now: () => Date.parse('2026-12-21T23:25:00.000Z')
  };
  return { deps, calls, issues, comments, files, done, stopAfterCalls: (n: number) => { stopAfter = n; } };
}

describe('the copy of the Linear issues', () => {
  it('reads every page of the team\'s issues, then its comments, and moves where the next run starts', async () => {
    const f = fake({
      issuePages: { '': page([issue(1), issue(2)], 'c1'), c1: page([issue(3)]) },
      commentPages: { '': page([comment('c-1', 1), comment('c-3', 3)]) }
    });
    const r = freshReport();
    await copyLinear(f.deps, r);
    expect(f.issues.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(f.comments.map((c) => c.id)).toEqual(['c-1', 'c-3']);
    // Why: the first run has no start, so it reads everything; every later run reads what changed since.
    const first = f.calls[0]!.variables;
    expect(first).toMatchObject({ first: ISSUES_PAGE, after: null, filter: { team: { key: { eq: 'LAN' } } } });
    expect(first['filter']).not.toHaveProperty('updatedAt');
    expect(f.calls[1]!.variables['after']).toBe('c1');
    expect(f.calls[2]!.variables).toMatchObject({ first: MORE, filter: { issue: { team: { key: { eq: 'LAN' } } } } });
    expect(f.done).toEqual([{ since: new Date(Date.parse('2026-12-21T23:25:00.000Z') - SINCE_MARGIN_MS).toISOString(), n: expect.objectContaining({ issues: 3, comments: 2, whole: 1 }) }]);
    expect(r).toMatchObject({ issues: 3, comments: 2, whole: 1, calls: 3 });
  });

  it('reads only what changed since the last whole run', async () => {
    const f = fake({ since: '2026-12-21T22:45:00.000Z', issuePages: { '': page([issue(7)]) }, commentPages: {} });
    await copyLinear(f.deps, freshReport());
    expect(f.calls[0]!.variables['filter']).toEqual({ team: { key: { eq: 'LAN' } }, updatedAt: { gte: '2026-12-21T22:45:00.000Z' } });
    expect(f.calls[1]!.variables['filter']).toEqual({ issue: { team: { key: { eq: 'LAN' } } }, updatedAt: { gte: '2026-12-21T22:45:00.000Z' } });
  });

  it('asks again at half the size when Linear calls a page too complex', async () => {
    // Why: a query must stay under Linear's 10,000 points, and an issue's history can cost more than the estimate.
    const f = fake({ maxFirst: 3, issuePages: { '': page([issue(1), issue(2)]) }, commentPages: {} });
    const r = freshReport();
    await copyLinear(f.deps, r);
    expect(f.calls.filter((c) => c.query.includes('IssuesCopy')).map((c) => c.variables['first'])).toEqual([10, 5, 2]);
    expect(r).toMatchObject({ smaller: 2, issues: 2, whole: 1 });
  });

  it('brings the rest of a long history before the issue goes to the database', async () => {
    const long = issue(4, {
      history: page([{ id: 'h1', createdAt: '2026-11-02T00:00:00.000Z', toState: { name: 'Todo' } }], 'h-next')
    });
    const f = fake({
      issuePages: { '': page([long]) }, commentPages: {},
      more: { [`${long.id}:history:h-next`]: page([{ id: 'h2', createdAt: '2026-11-03T00:00:00.000Z', fromState: { name: 'Todo' }, toState: { name: 'Live' }, actor: { name: 'Sam Staff' } }]) }
    });
    await copyLinear(f.deps, freshReport());
    expect(f.issues[0]!.events.map((e) => [e.id, e.from_state, e.to_state, e.actor])).toEqual([['h1', null, 'Todo', null], ['h2', 'Todo', 'Live', 'Sam Staff']]);
    expect(f.calls.find((c) => c.query.includes('IssueMore'))!.variables).toEqual({ id: long.id, first: MORE, after: 'h-next' });
  });

  it('keeps where the next run starts when the run stopped early, so nothing it did not read is passed over', async () => {
    const f = fake({ issuePages: { '': page([issue(1)], 'c1'), c1: page([issue(2)]) }, commentPages: {} });
    f.stopAfterCalls(1);
    const r = freshReport();
    await copyLinear(f.deps, r);
    expect(f.issues.map((i) => i.number)).toEqual([1]);
    expect(f.done).toEqual([]);
    expect(r.whole).toBe(0);
  });

  it('counts the comments on an issue it does not have yet as waiting for the next run', async () => {
    const f = fake({ issuePages: { '': page([issue(1)]) }, commentPages: { '': page([comment('c-1', 1), comment('c-9', 9), comment('c-doc', null)]) } });
    const r = freshReport();
    await copyLinear(f.deps, r);
    expect(r).toMatchObject({ comments: 1, commentsWaiting: 1 });
  });

  it('reads the files the database still lacks, and tries again next run those Linear did not answer', async () => {
    const f = fake({
      issuePages: {}, commentPages: {},
      wanted: ['org/a/shot', 'org/b/film', 'org/c/old', 'org/d/later'],
      files: {
        'org/a/shot': { result: 'kept', type: 'image/png', bytes: new Uint8Array([1, 2, 3]) },
        'org/b/film': { result: 'too_big', type: 'video/quicktime', size: FILE_MAX_BYTES + 1 },
        'org/c/old': { result: 'gone' },
        'org/d/later': new Error('fetch failed')
      }
    });
    const r = freshReport();
    await copyLinear(f.deps, r);
    expect(Object.keys(f.files).sort()).toEqual(['org/a/shot', 'org/b/film', 'org/c/old']);
    expect(r).toMatchObject({ files: 1, filesTooBig: 1, filesGone: 1, filesFailed: 1, firstError: 'fetch_failed' });
  });
});

describe('an issue\'s row', () => {
  it('keeps its state, people by name, labels, links, both sides of its relations and its history', () => {
    const row = issueRow(issue(12, {
      title: 'Record button closes the app', description: 'See ![shot](https://uploads.linear.app/org/a/shot?signature=x)',
      state: { name: 'In Progress', type: 'started' }, priority: 1, assignee: { name: 'Sam Staff' }, creator: null, botActor: { name: 'GitHub' },
      parent: { identifier: 'LAN-3' }, labels: { nodes: [{ name: 'Bug' }, { name: 'User issue' }] },
      attachments: page([{ id: 'l1', url: 'https://github.com/genesis-ai-dev/langquest-next/pull/1', title: 'PR 1', sourceType: 'github', createdAt: '2026-12-02T00:00:00.000Z' }]),
      relations: page([{ id: 'r1', type: 'blocks', relatedIssue: { identifier: 'LAN-13' } }]),
      inverseRelations: page([{ id: 'r2', type: 'duplicate', issue: { identifier: 'LQ-40' } }])
    }));
    expect(row).toMatchObject({
      number: 12, title: 'Record button closes the app', state: 'In Progress', state_type: 'started', priority: 1,
      assignee: 'Sam Staff', creator: 'GitHub', parent: 'LAN-3', labels: ['Bug', 'User issue']
    });
    expect(row.links).toEqual([{ id: 'l1', url: 'https://github.com/genesis-ai-dev/langquest-next/pull/1', title: 'PR 1', subtitle: null, source: 'github', author: null, created_at: '2026-12-02T00:00:00.000Z' }]);
    expect(row.relations).toEqual([
      { id: 'r1', from_issue: 'LAN-12', to_issue: 'LAN-13', type: 'blocks' },
      { id: 'r2', from_issue: 'LQ-40', to_issue: 'LAN-12', type: 'duplicate' }
    ]);
  });

  it('leaves out a comment on no issue, and names a bot or an outside author', () => {
    expect(commentRow(comment('c', null))).toBeNull();
    expect(commentRow({ ...comment('c', 5), user: null, botActor: { name: 'Linear' } })).toMatchObject({ issue: 5, author: 'Linear' });
  });

  it('finds the files on uploads.linear.app a text names, without their signature', () => {
    expect(uploadPaths('![a](https://uploads.linear.app/org/a/shot?signature=x) and [b](https://uploads.linear.app/org/b/film) and again https://uploads.linear.app/org/a/shot'))
      .toEqual(['org/a/shot', 'org/b/film']);
  });
});

describe('reading a file from Linear', () => {
  const answering = (res: Response) => {
    const asked: { url: string; auth: string | undefined }[] = [];
    const fetcher = async (input: string, init?: RequestInit) => {
      asked.push({ url: input, auth: (init?.headers as Record<string, string> | undefined)?.['authorization'] });
      return res;
    };
    return { asked, fetcher };
  };

  it('sends the key, and keeps the file with its type', async () => {
    const l = answering(new Response(new Uint8Array([9, 8, 7]), { headers: { 'content-type': 'image/png; charset=binary' } }));
    const got = await linearFiles(l.fetcher, 'lin_api_x')('org/a/shot');
    // Why: Linear's files answer 401 without the key in the Authorization header.
    expect(l.asked).toEqual([{ url: 'https://uploads.linear.app/org/a/shot', auth: 'lin_api_x' }]);
    expect(got).toEqual({ result: 'kept', type: 'image/png', bytes: new Uint8Array([9, 8, 7]) });
  });

  it('calls a file over the limit too big from its length, and one Linear lost gone', async () => {
    const big = answering(new Response('x', { headers: { 'content-type': 'video/mp4', 'content-length': String(FILE_MAX_BYTES + 1) } }));
    expect(await linearFiles(big.fetcher, 'k')('p')).toEqual({ result: 'too_big', type: 'video/mp4', size: FILE_MAX_BYTES + 1 });
    expect(await linearFiles(answering(new Response(new Uint8Array(5))).fetcher, 'k', 4)('p')).toEqual({ result: 'too_big', type: 'application/octet-stream', size: 5 });
    expect(await linearFiles(answering(new Response('', { status: 404 })).fetcher, 'k')('p')).toEqual({ result: 'gone' });
  });

  it('throws on any other answer, so the next run tries again', async () => {
    await expect(linearFiles(answering(new Response('', { status: 401 })).fetcher, 'k')('p')).rejects.toThrow('linear_file 401');
  });
});
