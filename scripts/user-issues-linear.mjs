// The watch's questions and changes to Linear (scripts/user-issues.mjs runs the steps), on the call every
// script shares (scripts/linear-client.mjs). Plain Node with no packages, as every file the watch copies
// before Claude runs.
import { LinearError, linearGql, TEAM_KEY } from './linear-client.mjs';
import { FOUND_LABEL, ISSUE_LABEL } from './watch-model.mjs';
import { keysIn } from './user-issues-text.mjs';

// ---- Linear -----------------------------------------------------------------------------------------

/** Linear issues handed to Claude: every open one, and any changed in this many days. */
export const LINEAR_DAYS = 90;
const LINEAR_MAX = 300;
const DESCRIPTION_MAX = 600;

/** Statuses only linear-sync.mjs sets, from a deploy (lower case). */
export const SYNC_STATUSES = ['deploying', 'verifying', 'outage'];

/** The watch's calls to Linear, on the call every script shares (scripts/linear-client.mjs). */
export function linearClient(key, fetchImpl = fetch) {
  const gql = linearGql(key, fetchImpl);
  return {
    /** The team's id and the User issue label's, made when missing. */
    async team() {
      const data = await gql(`query($key: String!, $label: String!) {
        teams(filter: { key: { eq: $key } }) { nodes { id } }
        issueLabels(filter: { name: { eq: $label } }) { nodes { id team { key } } } }`, { key: TEAM_KEY, label: ISSUE_LABEL });
      const teamId = data.teams.nodes[0]?.id;
      if (!teamId) throw new LinearError(`Linear: no team ${TEAM_KEY}`);
      let labelId = data.issueLabels.nodes.find((l) => !l.team || l.team.key === TEAM_KEY)?.id;
      if (!labelId) {
        const made = await gql(`mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { issueLabel { id } } }`, {
          input: { teamId, name: ISSUE_LABEL, color: '#EB5757', description: 'Filed by the watch for user issues (docs/diagnostics.md)' }
        });
        labelId = made.issueLabelCreate.issueLabel.id;
      }
      return { teamId, labelId };
    },
    /** Every open issue of the team, and every one changed since `since`, newest first, with the kinds each names. */
    async issues(since) {
      const out = [];
      let after = null;
      do {
        const data = await gql(`query($key: String!, $since: DateTimeOrDuration!, $after: String) {
          issues(first: 100, after: $after, orderBy: updatedAt, filter: { team: { key: { eq: $key } },
            or: [{ state: { type: { nin: ["completed", "canceled"] } } }, { updatedAt: { gt: $since } }] }) {
            nodes { identifier title url description createdAt state { name type } labels { nodes { name } } }
            pageInfo { hasNextPage endCursor } } }`, { key: TEAM_KEY, since, after });
        for (const i of data.issues.nodes) {
          out.push({
            identifier: i.identifier, title: i.title, url: i.url, createdAt: i.createdAt, state: i.state.name, stateType: i.state.type,
            labels: i.labels.nodes.map((l) => l.name), keys: keysIn(i.description), description: String(i.description ?? '').slice(0, DESCRIPTION_MAX)
          });
        }
        after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
      } while (after && out.length < LINEAR_MAX);
      return out;
    },
    /**
     * The team's open issues that other agents filed: the nightly tests' (scripts/nightly-report.mjs PREFIX) and the
     * ones labelled FOUND_LABEL (Ask Claude's answers), the oldest first. One read, for the watch to add those it does
     * not know yet (user-issues-text.mjs agentIssuesToAdd).
     */
    async agentIssues() {
      const data = await gql(`query($key: String!, $label: String!) {
        issues(first: 100, orderBy: createdAt, filter: { team: { key: { eq: $key } }, state: { type: { nin: ["completed", "canceled"] } },
          or: [{ title: { startsWith: "Nightly: " } }, { labels: { some: { name: { eq: $label } } } }] }) {
          nodes { identifier title url createdAt state { name type } labels { nodes { name } } comments(first: 20, orderBy: createdAt) { nodes { body createdAt } } } } }`, { key: TEAM_KEY, label: FOUND_LABEL });
      // The comments, oldest first, only for a nightly failure's turns (user-issues-text.mjs failedTwice).
      return data.issues.nodes.map((i) => ({ identifier: i.identifier, title: i.title, url: i.url, createdAt: i.createdAt, state: i.state.name, stateType: i.state.type, labels: i.labels.nodes.map((l) => l.name),
        comments: [...(i.comments?.nodes ?? [])].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((c) => String(c.body ?? '').slice(0, 300)) }));
    },
    /** The watch's issues by their ids (LAN-12): state, when closed, and the links on each (pull requests). */
    async states(identifiers) {
      const numbers = identifiers.map((id) => Number(id.split('-')[1])).filter((n) => Number.isInteger(n) && n > 0);
      if (!numbers.length) return [];
      const data = await gql(`query($key: String!, $numbers: [Float!]) {
        issues(first: 100, filter: { team: { key: { eq: $key } }, number: { in: $numbers } }) {
          nodes { identifier title priority state { name type } completedAt canceledAt attachments { nodes { url } } } } }`, { key: TEAM_KEY, numbers: numbers.slice(0, 100) });
      return data.issues.nodes.map((i) => ({ identifier: i.identifier, title: i.title, priority: i.priority, state: i.state, completedAt: i.completedAt, canceledAt: i.canceledAt, attachments: i.attachments.nodes }));
    },
    /**
     * Moves an issue to the team's status of this name (Canceled, Duplicate, In Progress...), any case, or, for a
     * word the team has no status of (Done, Closed, Won't fix), to its status of that kind (statusFor). Returns the
     * status's name.
     */
    async setState(issueId, name) {
      const data = await gql(`query($key: String!) { workflowStates(filter: { team: { key: { eq: $key } } }) { nodes { id name type position } } }`, { key: TEAM_KEY });
      const state = statusFor(data.workflowStates.nodes, name);
      if (!state) throw new LinearError(`Linear: no status named ${name} in ${TEAM_KEY}`);
      await this.update(issueId, { stateId: state.id });
      return state.name;
    },
    /** Changes an issue's fields (priority, title, status), and fails when Linear says it did not. */
    async update(issueId, input) {
      const done = await gql(`mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`, { id: issueId, input });
      if (done.issueUpdate?.success !== true) throw new LinearError('Linear: the issue did not change');
    },
    /** Marks an issue a duplicate of another of the team's issues (LAN-12): the relation, then the status Duplicate when the team has it. */
    async duplicate(issueId, of) {
      const other = await gql(`query($id: String!) { issue(id: $id) { id } }`, { id: of });
      if (!other.issue) throw new LinearError(`Linear: no issue ${of}`);
      await gql(`mutation($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }`, { input: { issueId, relatedIssueId: other.issue.id, type: 'duplicate' } });
      await this.setState(issueId, 'Duplicate').catch(() => {});
    },
    /** Opens a closed issue again: the team's first not-started state (Todo). Returns the state's name. */
    async reopen(issueId) {
      const data = await gql(`query($key: String!) { workflowStates(filter: { team: { key: { eq: $key } }, type: { eq: "unstarted" } }) { nodes { id name position } } }`, { key: TEAM_KEY });
      const state = [...data.workflowStates.nodes].sort((a, b) => a.position - b.position)[0];
      if (!state) throw new LinearError(`Linear: no not-started state in ${TEAM_KEY}`);
      await gql(`mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`, { id: issueId, input: { stateId: state.id } });
      return state.name ?? 'Todo';
    },
    /** One issue by its id (LAN-12), or null when Linear has none. */
    async issue(identifier) {
      try {
        const data = await gql(`query($id: String!) { issue(id: $id) { id identifier url state { name type } } }`, { id: identifier });
        return data.issue ? { id: data.issue.id, identifier: data.issue.identifier, url: data.issue.url, state: data.issue.state } : null;
      } catch (e) {
        if (e instanceof LinearError && /not found|ENTITY_NOT_FOUND|INVALID_INPUT/i.test(e.message)) return null;
        throw e;
      }
    },
    /** One issue's title and description, for Claude to write a draft fix from. */
    async full(identifier) {
      const data = await gql(`query($id: String!) { issue(id: $id) { id identifier url title description } }`, { id: identifier });
      return data.issue;
    },
    /** The links on an issue (its pull requests among them), as URLs. */
    async links(identifier) {
      const data = await gql(`query($id: String!) { issue(id: $id) { attachments { nodes { url } } } }`, { id: identifier });
      return (data.issue?.attachments?.nodes ?? []).map((a) => a.url);
    },
    /** A link on an issue (a draft fix's pull request), shown with its title. */
    async attach(issueId, url, title) {
      await gql(`mutation($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success } }`, { input: { issueId, url, title } });
    },
    async create(input) {
      const data = await gql(`mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id identifier url } } }`, { input });
      return data.issueCreate.issue;
    },
    async comment(issueId, body) {
      await gql(`mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`, { input: { issueId, body } });
    }
  };
}

/** The kind of Linear status a word means, when the team has no status of that name (LAN has Live, not Done). */
const STATUS_KINDS = [[/^(done|closed?|complete[d]?|resolved|fixed|finished)$/, 'completed'], [/^(cancell?ed|won'?t ?fix|wontfix|not a bug|invalid|rejected)$/, 'canceled'],
  [/^(to ?do|open|re-?opened)$/, 'unstarted']];
/**
 * The team's status for a word: the one of that name, any case; else, for a word that means a kind of status
 * (Done, Closed, Won't fix, Todo), the first status of that kind, never one the sync sets (Deploying, Verifying, Outage).
 */
export function statusFor(states, name) {
  const word = String(name ?? '').trim().toLowerCase();
  const named = states.find((n) => n.name.toLowerCase() === word);
  if (named) return named;
  const kind = STATUS_KINDS.find(([re]) => re.test(word))?.[1];
  return kind ? [...states].filter((n) => n.type === kind && !SYNC_STATUSES.includes(n.name.toLowerCase())).sort((a, b) => a.position - b.position)[0] ?? null : null;
}
