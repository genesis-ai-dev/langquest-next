// The watch's questions and changes to the team's issues (scripts/user-issues.mjs runs the steps), which live in
// the database since they left Linear (docs/issues-plan.md), through the door for the jobs (scripts/issues-door.mjs).
// Plain Node with no packages, as every file the watch copies before Claude runs. The calls keep the shapes they had
// with Linear, so the steps did not change: an issue's id is its name (LAN-12).
import { changeOf, fieldsOf, ISSUE_STATE_KINDS, issueUrl } from './issues-door.mjs';
import { FOUND_LABEL, ISSUE_LABEL } from './watch-model.mjs';
import { keysIn } from './user-issues-text.mjs';

// ---- The issues -------------------------------------------------------------------------------------

/** Issues handed to Claude: every open one, and any changed in this many days. */
export const LINEAR_DAYS = 90;
const LINEAR_MAX = 300;
const DESCRIPTION_MAX = 600;

/** Statuses only linear-sync.mjs sets, from a deploy (lower case). */
export const SYNC_STATUSES = ['deploying', 'verifying', 'outage'];

const kindOf = (i) => ({ name: i.state, type: i.stateType });
const missing = (id) => new Error(`no issue ${id}`);

/** The watch's calls to the issues, on the door for the jobs. `door` is issuesDoor()'s answer (or a fake). */
export function watchIssues(door) {
  return {
    /** The User issue label, as fieldsOf takes it: labels need no making here. */
    async team() {
      return { teamId: 'LAN', labelId: ISSUE_LABEL };
    },
    /** Every open issue of the team, and every one changed since `since`, newest first, with the kinds each names. */
    async issues(since) {
      return (await door.list({ openOrSince: since, full: true, limit: LINEAR_MAX })).map((i) => ({
        identifier: i.issue, title: i.title, url: issueUrl(i.issue), createdAt: i.createdAt, state: i.state, stateType: i.stateType,
        priority: i.priority, labels: i.labels ?? [], keys: keysIn(i.description), description: String(i.description ?? '').slice(0, DESCRIPTION_MAX)
      }));
    },
    /**
     * The team's open issues that other agents filed: the nightly tests' (scripts/nightly-report.mjs PREFIX) and the
     * ones labelled FOUND_LABEL (Ask Claude's answers), the oldest first, at most 100, with their first 20 comments.
     */
    async agentIssues() {
      const open = (await door.list({ open: true, limit: 2000 }))
        .filter((i) => i.title.startsWith('Nightly: ') || (i.labels ?? []).includes(FOUND_LABEL))
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).slice(0, 100);
      if (!open.length) return [];
      const comments = new Map((await door.list({ issues: open.map((i) => i.issue), comments: true, limit: open.length })).map((i) => [i.issue, i.comments ?? []]));
      return open.map((i) => ({ identifier: i.issue, title: i.title, url: issueUrl(i.issue), createdAt: i.createdAt, state: i.state, stateType: i.stateType, labels: i.labels ?? [],
        comments: (comments.get(i.issue) ?? []).slice(0, 20).map((c) => String(c.body ?? '').slice(0, 300)) }));
    },
    /** The watch's issues by their names (LAN-12): state, when closed, and the links on each (pull requests). */
    async states(identifiers) {
      const issues = identifiers.filter((id) => /^LAN-[1-9][0-9]{0,8}$/.test(id)).slice(0, 100);
      if (!issues.length) return [];
      return (await door.list({ issues, links: true, limit: issues.length })).map((i) => ({
        identifier: i.issue, title: i.title, priority: i.priority, state: kindOf(i),
        completedAt: i.stateType === 'completed' ? i.closedAt : null, canceledAt: ['canceled', 'duplicate'].includes(i.stateType) ? i.closedAt : null,
        attachments: (i.links ?? []).map((url) => ({ url }))
      }));
    },
    /**
     * Moves an issue to the team's state of this name (Canceled, Duplicate, In Progress...), any case, or, for a
     * word the team has no state of (Done, Closed, Won't fix), to its state of that kind (statusFor). Returns the
     * state's name.
     */
    async setState(issueId, name) {
      const state = statusFor(ISSUE_STATE_KINDS, name);
      if (!state) throw new Error(`no state named ${name}`);
      if (!(await door.update(issueId, { state: state.name }))) throw missing(issueId);
      return state.name;
    },
    /** Changes an issue's fields (priority, title, text, state), and fails when there is no such issue. */
    async update(issueId, input) {
      if (!(await door.update(issueId, changeOf(input)))) throw missing(issueId);
    },
    /** Marks an issue a duplicate of another of the team's issues (LAN-12): the relation, then the state Duplicate. */
    async duplicate(issueId, of) {
      if (!(await door.get(of))) throw missing(of);
      await door.relate(issueId, of, 'duplicate');
      await this.setState(issueId, 'Duplicate').catch(() => {});
    },
    /** The open issue of the team with this title (any case), or null. */
    async openByTitle(title) {
      const [i] = await door.list({ title, open: true, limit: 1 });
      return i ? { identifier: i.issue, url: issueUrl(i.issue) } : null;
    },
    /** Ties two issues together, so that each names the other. */
    async relate(issueId, other) {
      await door.relate(issueId, other, 'related');
    },
    /** Opens a closed issue again: the team's first not-started state (Todo). Returns the state's name. */
    async reopen(issueId) {
      if (!(await door.update(issueId, { state: 'Todo' }))) throw missing(issueId);
      return 'Todo';
    },
    /** One issue by its name (LAN-12), or null when there is none. */
    async issue(identifier) {
      const i = await door.get(identifier);
      return i ? { id: i.issue, identifier: i.issue, url: issueUrl(i.issue), state: kindOf(i) } : null;
    },
    /** One issue's title and text, for Claude to write a draft fix from. */
    async full(identifier) {
      const i = await door.get(identifier);
      return i ? { id: i.issue, identifier: i.issue, url: issueUrl(i.issue), title: i.title, description: i.description ?? '' } : null;
    },
    /** The links on an issue (its pull requests among them), as addresses. */
    async links(identifier) {
      return ((await door.get(identifier))?.links ?? []).map((l) => (typeof l === 'string' ? l : l.url));
    },
    /** A link on an issue (a draft fix's pull request), shown with its title. */
    async attach(issueId, url, title) {
      await door.link(issueId, url, title);
    },
    async create(input) {
      const made = await door.create(fieldsOf(input));
      return { id: made.issue, identifier: made.issue, url: issueUrl(made.issue) };
    },
    /** The words of an issue's comments. */
    async comments(identifier) {
      const [i] = await door.list({ issues: [identifier], comments: true, limit: 1 });
      return (i?.comments ?? []).map((c) => String(c.body ?? ''));
    },
    async comment(issueId, body) {
      if (!(await door.comment(issueId, body))) throw missing(issueId);
    }
  };
}

/** The kind of state a word means, when the team has no state of that name (LAN has Live, not Done). */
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
