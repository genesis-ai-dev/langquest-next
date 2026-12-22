import { isClosedState, ISSUE_PREFIX } from '../scripts/watch-model.mjs';

/**
 * The team's issues for the server: the app Worker's dashboard actions and its tutorial work, and the server jobs
 * (docs/issues-plan.md, migration 20261221235500_issue_doors.sql). Each call goes to the database's doors with the
 * service role; no key of another service is needed. An issue is named LAN-123, as it was in Linear, and its page
 * is the ops dashboard's Issues page.
 */

/** A call the doors refused or could not make, by a fixed code: `refused` (SQLSTATE class 22), `not_found`, or `db`. */
export class IssueError extends Error {
  constructor(readonly code: string) {
    super(`issues ${code}`);
    this.name = 'IssueError';
  }
}

/** An issue's state, as ops.user_issues keeps it (migration 20261124200000_user_issue_states_now.sql). */
export interface IssueState {
  issue: string; state: string; closed: boolean; closedAt: string | null; fixedBy: number | null;
  /** Its title without the watch's "User issue: ", for the ops dashboard's card (migration 20261214170000_user_issue_titles_follow_linear.sql). */
  title?: string | null;
}

/** An issue as the Releases page's line of merges shows it: its title, when it was reported, and its state. */
export interface IssueInfo { issue: string; title: string; createdAt: string; state: string; closed: boolean }

/** An issue's page on the ops dashboard. */
export const issuePage = (issue: string) => `https://app.langquest.org/ops-dashboard#g/issues/${encodeURIComponent(issue.toUpperCase())}`;

/** A pull request of this repository linked to an issue (scripts/user-issues-text.mjs PR_URL). */
const PR_LINK = /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/pull\/([0-9]{1,8})/;
/** An issue's title as the ops dashboard keeps it: without the watch's "User issue: ", at most 200 characters, or null. */
export function issueTitle(title: string | null | undefined): string | null {
  const t = String(title ?? '').replace(ISSUE_PREFIX, '').trim().slice(0, 200);
  return t || null;
}

/** The doors' database call: the RPC's answer, or an IssueError. */
export type IssueRpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** A supabase-js client's rpc as an IssueRpc. */
export function issueRpc(client: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> }): IssueRpc {
  return async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new IssueError(error.code?.startsWith('22') ? 'refused' : 'db');
    return data;
  };
}

interface Row { issue: string; title: string; state: string; stateType: string; closed: boolean; createdAt: string; closedAt: string | null; links?: string[] }

/** The team's issues on the database, written by `actor` (a job's or a dashboard action's name) unless a call names someone. */
export function dbIssues(rpc: IssueRpc, actor = 'Server') {
  const ids = (identifiers: string[]) => [...new Set(identifiers.filter((id) => /^LAN-[1-9][0-9]{0,8}$/i.test(id)).map((id) => id.toUpperCase()))].slice(0, 500);
  const list = async (identifiers: string[], links = false) => {
    const issues = ids(identifiers);
    return issues.length ? ((await rpc('ops_issue_list', { p: { issues, links, limit: issues.length } })) as Row[] | null) ?? [] : [];
  };
  return {
    /**
     * Issues by their names (LAN-12): each one's state, whether that state closes it (isClosedState,
     * scripts/watch-model.mjs: done, canceled or a duplicate; not Outage), when it closed, and its newest pull request.
     */
    async states(identifiers: string[]): Promise<IssueState[]> {
      return (await list(identifiers, true)).map((i) => {
        const prs = (i.links ?? []).map((u) => Number(PR_LINK.exec(u)?.[1])).filter((n) => n > 0);
        return {
          issue: i.issue, state: i.state, closed: isClosedState({ name: i.state, type: i.stateType }), closedAt: i.closedAt,
          fixedBy: prs.length ? Math.max(...prs) : null, title: issueTitle(i.title)
        };
      });
    },
    /** Issues by their names: each one's title, when it was made, and its state. */
    async info(identifiers: string[]): Promise<IssueInfo[]> {
      return (await list(identifiers)).map((i) => ({ issue: i.issue, title: i.title.slice(0, 300), createdAt: i.createdAt, state: i.state, closed: isClosedState({ name: i.state, type: i.stateType }) }));
    },
    /** Closes an issue: as done (Live) or as needing no fix (Canceled). Returns the state's name. */
    async close(identifier: string, as: 'completed' | 'canceled', by = actor): Promise<string> {
      const state = as === 'completed' ? 'Live' : 'Canceled';
      const done = await rpc('ops_issue_update', { p_issue: identifier, p: { state }, p_actor: by });
      if (!done) throw new IssueError('not_found');
      return state;
    },
    /** A new issue in the Backlog; its name (LAN-580) and its page. */
    async create(title: string, description: string, by = actor): Promise<{ identifier: string; url: string }> {
      const made = (await rpc('ops_issue_new', { p: { title: title.slice(0, 1000), description, creator: by } })) as { issue: string } | null;
      if (!made?.issue) throw new IssueError('db');
      return { identifier: made.issue, url: issuePage(made.issue) };
    },
    /** A comment on an issue. */
    async comment(identifier: string, body: string, by = actor): Promise<void> {
      if (!(await rpc('ops_issue_comment_add', { p_issue: identifier, p_author: by, p_body: body }))) throw new IssueError('not_found');
    }
  };
}
