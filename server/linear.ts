import { LinearError as CallError, linearGql, TEAM_KEY } from '../scripts/linear-client.mjs';
import { isClosedState, ISSUE_PREFIX } from '../scripts/watch-model.mjs';
import type { Fetch } from './youtube';

/**
 * Filing an issue in Linear from a server job (decisions.md 186), as
 * scripts/nightly-report.mjs does from GitHub: in the LangQuest Next team
 * (TEAM_KEY), left unassigned for triage, with the call every script shares
 * (scripts/linear-client.mjs). The key is a Linear personal API key
 * (LINEAR_API_KEY in .env.production, given to the job by the app's Worker).
 */

/** A call Linear refused, by a fixed code. */
export class LinearError extends Error {
  constructor(readonly code: string) {
    super(`linear ${code}`);
    this.name = 'LinearError';
  }
}

/** An issue's status in Linear, as ops.user_issues keeps it (migration 20261124200000_user_issue_states_now.sql). */
export interface IssueState {
  issue: string; state: string; closed: boolean; closedAt: string | null; fixedBy: number | null;
  /**
   * Its title in Linear without the watch's "User issue: ", for the ops dashboard's card: the issue manager and the
   * team rename issues in Linear, and the card shows Linear's title (migration 20261214170000_user_issue_titles_follow_linear.sql).
   */
  title?: string | null;
}

/**
 * An issue as the Releases page's line of merges shows it
 * (docs/decisions/2026-11-26-release-timeline-on-the-releases-page.md): its
 * title, when it was reported, and its status.
 */
export interface IssueInfo { issue: string; title: string; createdAt: string; state: string; closed: boolean }

/** A pull request of this repository that Linear links to an issue (scripts/user-issues-text.mjs PR_URL). */
const PR_LINK = /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/pull\/([0-9]{1,8})/;
/** An issue's title as the ops dashboard keeps it: without the watch's "User issue: ", at most 200 characters, or null. */
export function issueTitle(title: string | null | undefined): string | null {
  const t = String(title ?? '').replace(ISSUE_PREFIX, '').trim().slice(0, 200);
  return t || null;
}

export function linearIssues(fetcher: Fetch, key: string) {
  const call = linearGql(key, fetcher);
  /** The call, its failure as one of this file's fixed codes: Linear's, in lower case, or the HTTP status. */
  async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    try {
      return await call<T>(query, variables);
    } catch (e) {
      if (e instanceof CallError) throw new LinearError(e.code?.toLowerCase().replace(/[^a-z0-9_]/g, '') || String(e.status));
      throw e;
    }
  }
  let teamId: string | undefined;
  const numbersOf = (identifiers: string[]) =>
    [...new Set(identifiers.map((id) => Number(id.split('-')[1])).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
  return {
    /**
     * The team's issues by their ids (LAN-12), at most 100: each one's status, whether that status closes it
     * (isClosedState, scripts/watch-model.mjs: done, canceled or a duplicate; not Outage), and when it closed.
     */
    async states(identifiers: string[]): Promise<IssueState[]> {
      const numbers = numbersOf(identifiers);
      if (!numbers.length) return [];
      const data = await gql<{ issues: { nodes: { identifier: string; title: string | null; state: { name: string; type: string }; completedAt: string | null; canceledAt: string | null; attachments: { nodes: { url: string }[] } }[] } }>(
        `query($key: String!, $numbers: [Float!]) { issues(first: 100, filter: { team: { key: { eq: $key } }, number: { in: $numbers } }) {
          nodes { identifier title state { name type } completedAt canceledAt attachments { nodes { url } } } } }`, { key: TEAM_KEY, numbers });
      return data.issues.nodes.map((i) => {
        const prs = i.attachments.nodes.map((a) => Number(PR_LINK.exec(a.url ?? '')?.[1])).filter((n) => n > 0);
        return {
          issue: i.identifier, state: i.state.name, closed: isClosedState(i.state), closedAt: i.completedAt ?? i.canceledAt ?? null, fixedBy: prs.length ? Math.max(...prs) : null,
          title: issueTitle(i.title)
        };
      });
    },
    /** The team's issues by their ids, at most 100: each one's title, when it was made, and its status. */
    async info(identifiers: string[]): Promise<IssueInfo[]> {
      const numbers = numbersOf(identifiers);
      if (!numbers.length) return [];
      const data = await gql<{ issues: { nodes: { identifier: string; title: string; createdAt: string; state: { name: string; type: string } }[] } }>(
        `query($key: String!, $numbers: [Float!]) { issues(first: 100, filter: { team: { key: { eq: $key } }, number: { in: $numbers } }) {
          nodes { identifier title createdAt state { name type } } } }`, { key: TEAM_KEY, numbers });
      return data.issues.nodes.map((i) => ({ issue: i.identifier, title: i.title.slice(0, 300), createdAt: i.createdAt, state: i.state.name, closed: isClosedState(i.state) }));
    },
    /**
     * Closes one of the team's issues: as done (the team's first status of the kind `completed`: Live) or as
     * needing no fix (the first `canceled` one that is not Outage). Returns the status's name.
     */
    async close(identifier: string, as: 'completed' | 'canceled'): Promise<string> {
      const data = await gql<{ issue: { id: string; team: { states: { nodes: { id: string; name: string; type: string; position: number }[] } } } | null }>(
        `query($id: String!) { issue(id: $id) { id team { states { nodes { id name type position } } } } }`, { id: identifier });
      if (!data.issue) throw new LinearError('not_found');
      const state = data.issue.team.states.nodes.filter((n) => n.type === as && n.name !== 'Outage').sort((a, b) => a.position - b.position)[0];
      if (!state) throw new LinearError('no_state');
      const done = await gql<{ issueUpdate: { success: boolean } }>(`mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`,
        { id: data.issue.id, input: { stateId: state.id } });
      if (!done.issueUpdate.success) throw new LinearError('not_changed');
      return state.name;
    },
    /** A new issue; its identifier (LAN-170) and address. */
    async create(title: string, description: string): Promise<{ identifier: string; url: string }> {
      teamId ??= (await gql<{ teams: { nodes: { id: string }[] } }>(`query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }`, { key: TEAM_KEY })).teams.nodes[0]?.id;
      if (!teamId) throw new LinearError('no_team');
      const data = await gql<{ issueCreate: { issue: { identifier: string; url: string } } }>(`mutation($input: IssueCreateInput!) {
        issueCreate(input: $input) { issue { identifier url } } }`, { input: { teamId, title, description } });
      return data.issueCreate.issue;
    }
  };
}
