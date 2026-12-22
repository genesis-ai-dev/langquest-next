// The team's issues for the jobs on GitHub Actions (docs/issues-plan.md): the app Worker's door
// (apps/web/worker/issuesDoor.ts), with the job's GitHub OIDC token, which lets in the workflows that file and
// change issues, run from main. Plain Node with one import (gh.mjs), so a workflow can copy both beside its
// scripts before Claude runs and needs no `npm ci`. Types: issues-door.d.mts.
import { oidcToken } from './gh.mjs';

export const ISSUES_API = process.env.ISSUES_URL ?? 'https://next.langquest.org/api/issues';
export const ISSUES_AUDIENCE = 'https://next.langquest.org/api/issues';

/** An issue's page on the ops dashboard: what replaces Linear's link. */
export const issueUrl = (issue) => `https://app.langquest.org/ops-dashboard#g/issues/${encodeURIComponent(String(issue).toUpperCase())}`;

/** A call the door refused or could not answer: its HTTP status and the door's own words. */
export class IssuesError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'IssuesError';
    this.status = status;
  }
}

/**
 * The door's calls for `workflow` (its file name, for the error when there is no token here). `as` names who
 * a write is by (a person, or Claude in a role); without it the door uses the workflow's own name.
 */
export function issuesDoor({ workflow = 'its workflow', as = null, fetchImpl = fetch, env = process.env, token = null } = {}) {
  async function call(op, args) {
    const bearer = token ?? await oidcToken(ISSUES_AUDIENCE, { workflow, keepMs: 4 * 60_000, env, fetchImpl });
    const res = await fetchImpl(ISSUES_API, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: JSON.stringify({ op, ...(as ? { as } : {}), ...args })
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // The Worker's 5xx page: its status says enough.
    }
    if (!res.ok) throw new IssuesError(`the issues door answered ${res.status}${json?.error ? `: ${json.error}` : ''}`, res.status);
    return json?.result ?? null;
  }
  return {
    /** One issue whole (text, comments, links, relations), or null. */
    get: (issue) => call('get', { issue }),
    /** Issues by { issues, states, open, openOrSince, label, title, titleStarts, since, full, comments, links, limit }, the newest change first. */
    list: (filter = {}) => call('list', { filter }),
    /** A new issue: { title, description, state, priority, assignee, labels, parent }. Answers { issue, number }. */
    create: (issue) => call('new', { issue }),
    /** A change: { state, title, description, priority, assignee, labelsAdd, labelsRemove, parent }. Answers the issue. */
    update: (issue, change) => call('update', { issue, change }),
    comment: (issue, body) => call('comment', { issue, body }),
    link: (issue, url, title) => call('link', { issue, url, ...(title ? { title } : {}) }),
    relate: (from, to, type) => call('relate', { from, to, type }),
    /** Keeps a picture (bytes, at most 6 MB) for an issue's text, and answers the address to write in it: issue-file:<path>. */
    file: async (name, type, bytes) => `issue-file:${await call('file', { name, type, base64: Buffer.from(bytes).toString('base64') })}`
  };
}
