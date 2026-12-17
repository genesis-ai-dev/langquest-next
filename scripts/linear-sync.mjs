// Moves Linear issues through Deploying, Live and Outage as a push to main
// ships (decisions.md 53). Issues are the ones named in commit messages
// (`LAN-12`). The state lives in the issue itself, as three kinds of comment,
// so no store is needed and the issue shows progress as it happens:
//
//   Deploying abc1234 · lanes: ios, android
//   Lane ios ok · abc1234
//   Lane ios failed · abc1234 · https://...
//
//   deploying --from <sha> --to <sha>   push landed: every named issue moves
//                                       to Deploying, listing the lanes the
//                                       changed files reach. No lane: Live.
//   lane --name <lane> --sha <sha> --status ok|failed [--url <url>]
//                                       a lane reports. All lanes ok: Live.
//                                       Any failed: Outage.
//
// Add --dry-run to print what would change without calling Linear.
// LINEAR_API_KEY is required otherwise; missing, the script fails rather
// than skipping, as a deploy that could not report is never silent.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// The team and the call to Linear are scripts/linear-client.mjs's, which every script that tells Linear shares.
import { linearGql, TEAM_KEY } from './linear-client.mjs';

// What the EAS workflow (apps/mobile/.eas/workflows/deploy-to-testers.yml)
// builds from. Keep in step with its `paths` filter.
const APP = ['apps/mobile/**', 'packages/**', 'package.json', 'package-lock.json'];
const APP_NOT = ['apps/mobile/.eas/**', '**/*.md'];

const TERMINAL = ['Canceled', 'Duplicate'];

/** Issue IDs named in a commit message, upper-cased, in order, without repeats. */
export function issueIds(message, key = TEAM_KEY) {
  const found = message.match(new RegExp(`\\b${key}-\\d+\\b`, 'gi')) ?? [];
  return [...new Set(found.map((id) => id.toUpperCase()))];
}

/** A revert names the issue it undoes; that work is no longer live. */
export function isRevert(message) {
  return /^revert\b/i.test(message.trim());
}

/**
 * The deploy lanes a set of changed files reaches. Empty: nothing ships.
 * Only the app lanes report: Cloudflare and Supabase deploy through their own
 * integrations and cannot tell us, so a change to them alone is not tracked.
 */
export function lanesFor(files) {
  const list = files.map((file) => file.trim()).filter(Boolean);
  const app = list.some((file) => globMatch(APP, file) && !globMatch(APP_NOT, file));
  return app ? ['ios', 'android'] : [];
}

function globMatch(patterns, file) {
  return patterns.some((pattern) => {
    let source = '';
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === '*' && pattern[i + 1] === '*') {
        source += '.*';
        i++;
      } else if (c === '*') source += '[^/]*';
      else source += /[\\.^$+{}()|[\]?]/.test(c) ? `\\${c}` : c;
    }
    return new RegExp(`^${source}$`).test(file);
  });
}

/** Whether an issue in `from` may move to `to`. Never reopens or skips back. */
export function mayMove(from, to) {
  if (TERMINAL.includes(from) || from === to) return false;
  if (to === 'Outage') return from === 'Deploying' || from === 'Live';
  return true; // Deploying and Live are reachable from any open state, Outage included
}

const short = (sha) => sha.slice(0, 7);

export const deployingComment = (sha, lanes) =>
  `Deploying ${short(sha)} · lanes: ${lanes.join(', ')}`;
export const laneComment = (name, status, sha, url) =>
  [`Lane ${name} ${status}`, short(sha), url].filter(Boolean).join(' · ');

/** From an issue's comments: the lanes a push waits on, and how each reported. */
export function progress(comments, sha) {
  const at = short(sha);
  let lanes = null;
  const reported = {};
  for (const body of comments) {
    const deploy = body.match(/^Deploying (\w+) · lanes: (.+)$/m);
    if (deploy && deploy[1] === at) lanes = deploy[2].split(', ');
    const lane = body.match(/^Lane (\w+) (ok|failed) · (\w+)/m);
    if (lane && lane[3] === at) reported[lane[1]] = lane[2];
  }
  return { lanes, reported };
}

/** What a report decides: still waiting, live, or outage. */
export function verdict({ lanes, reported }) {
  if (!lanes) return 'unknown';
  if (Object.values(reported).includes('failed')) return 'Outage'; // any lane, or a gate such as checks
  if (lanes.every((lane) => reported[lane] === 'ok')) return 'Live';
  return 'waiting';
}

/** Move one issue, and say so. `api` is the Linear client (or a fake). */
export async function move(api, issue, target, comment) {
  if (comment) await api.comment(issue.id, comment);
  if (!mayMove(issue.state, target)) return `${issue.identifier} stays ${issue.state}`;
  await api.setState(issue, target);
  return `${issue.identifier} ${issue.state} → ${target}`;
}

/** The push landed. `commits` is [{ sha, message }]; `files` the paths it changed. */
export async function deploying(api, commits, files) {
  const head = commits[commits.length - 1];
  const lanes = lanesFor(files);
  const out = [];
  const reverted = new Set();
  const named = new Set();
  for (const { message } of commits) {
    for (const id of issueIds(message)) (isRevert(message) ? reverted : named).add(id);
  }
  for (const id of reverted) {
    const issue = await api.getIssue(id);
    if (issue) out.push(await move(api, issue, 'Outage', `Reverted in ${short(head.sha)}`));
  }
  for (const id of named) {
    if (reverted.has(id)) continue;
    const issue = await api.getIssue(id);
    if (!issue) {
      out.push(`${id} not found`);
      continue;
    }
    if (lanes.length === 0) {
      out.push(await move(api, issue, 'Live', `Live ${short(head.sha)} · no deploy lane touched`));
    } else {
      out.push(await move(api, issue, 'Deploying', deployingComment(head.sha, lanes)));
    }
  }
  return out;
}

/** The push an issue waits on: the commit of its last "Deploying" comment. */
export function waitingOn(comments) {
  let at = null;
  for (const body of comments) {
    const deploy = body.match(/^Deploying (\w+) · lanes: /m);
    if (deploy) at = deploy[1];
  }
  return at;
}

/**
 * A lane reports for the push `sha`. A lane that shipped `sha` also shipped
 * every push before it: an issue that waits on an earlier push whose own build
 * failed (an iOS build in error) hears the later ok, when `contains(earlier,
 * sha)` says `sha` holds it. A failure says nothing about an earlier push.
 */
export async function reportLane(api, { name, sha, status, url }, contains = () => false) {
  const out = [];
  for (const issue of await api.listDeploying()) {
    let at = sha;
    if (!progress(issue.comments, sha).lanes) {
      const earlier = waitingOn(issue.comments);
      if (status !== 'ok' || !earlier || !contains(earlier, sha)) continue;
      at = earlier;
    }
    const body = at === sha ? laneComment(name, status, sha, url) : `${laneComment(name, status, at, url)} · in ${short(sha)}`;
    await api.comment(issue.id, body);
    // Read after writing: of two lanes finishing together, the later sees both.
    const decided = verdict(progress([...issue.comments, body, ...(await api.comments(issue.id))], at));
    if (decided === 'Live' || decided === 'Outage') out.push(await move(api, issue, decided));
    else out.push(`${issue.identifier} waiting`);
  }
  if (out.length === 0) out.push(`no Deploying issue is waiting on ${short(sha)}`);
  return out;
}

// --- Changes in Linear an admin asks for on the ops dashboard ---------------
// (docs/decisions/2026-11-24-dashboard-claude-changes-linear-from-any-card.md)
// An admin writes to Claude on a card ("LAN-158 is fixed now", "drop this one,
// the user can start again"). Claude reads what the admin means and names the
// changes; it has no Linear key. The step after it, which has the key, makes
// them. Deploying, Verifying and Outage stay with the deploy (above).

/** At most this many changes from one answer, and their words' lengths. */
export const ASKED = { max: 5, title: 120, comment: 1000 };
/** Statuses only the deploy sets (lower case). */
const DEPLOY_STATUSES = ['deploying', 'verifying', 'outage'];
const ISSUE_ID = new RegExp(`^${TEAM_KEY}-[0-9]{1,6}$`);
const words = (v, max) => {
  const t = String(v ?? '').replace(/\r\n?/g, '\n').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * Claude's `linear` list, checked: each entry names an `issue` (LAN-12) and one change, a `status` by the
 * team's name for it, a `priority` (0 none, 1 urgent, 2 high, 3 medium, 4 low), a `title` or a `comment`.
 * Anything else is dropped.
 */
export function askedChanges(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!c || typeof c !== 'object') continue;
    const issue = String(c.issue ?? '').trim().toUpperCase();
    if (!ISSUE_ID.test(issue)) continue;
    if (typeof c.status === 'string' && c.status.trim()) {
      if (!DEPLOY_STATUSES.includes(c.status.trim().toLowerCase())) out.push({ issue, status: words(c.status, 40) });
    } else if (Number.isInteger(c.priority) && c.priority >= 0 && c.priority <= 4) out.push({ issue, priority: c.priority });
    else if (typeof c.title === 'string' && c.title.trim()) out.push({ issue, title: words(c.title.replace(/\s+/g, ' '), ASKED.title) });
    else if (typeof c.comment === 'string' && c.comment.trim()) out.push({ issue, comment: words(c.comment, ASKED.comment) });
  }
  return out.slice(0, ASKED.max);
}

const PRIORITY = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

/**
 * Makes the changes in Linear, and returns one sentence for each, for the admin: what Linear did, or that
 * it refused. Never throws, so a refusal never loses Claude's answer. A status change leaves a comment on
 * the issue that says an admin asked for it, with the run.
 */
export async function makeAsked(api, changes, run = '') {
  const said = [];
  for (const c of changes) {
    const id = c.issue;
    const what = c.status ? `set ${id} to ${c.status}` : c.priority !== undefined ? `set the priority of ${id} to ${PRIORITY[c.priority]}`
      : c.title ? `rename ${id}` : `add a comment to ${id}`;
    try {
      const issue = await api.getIssue(id);
      if (!issue) { said.push(`I could not ${what}: Linear has no ${id}.`); continue; }
      if (c.status) {
        const name = Object.keys(issue.states).find((n) => n.toLowerCase() === c.status.toLowerCase());
        if (!name) { said.push(`I could not ${what}: the team has no status ${c.status}.`); continue; }
        if (issue.state === name) { said.push(`${id} is ${name} in Linear already.`); continue; }
        await api.setState(issue, name);
        await api.comment(issue.id, `Set to ${name} by Claude, as an admin asked on the ops dashboard.${run ? `\n\n${run}` : ''}`);
        said.push(`I set ${id} to ${name} in Linear.`);
      } else if (c.priority !== undefined) {
        await api.update(issue.id, { priority: c.priority });
        said.push(`I set the priority of ${id} to ${PRIORITY[c.priority]} in Linear.`);
      } else if (c.title) {
        await api.update(issue.id, { title: c.title });
        said.push(`I renamed ${id} in Linear.`);
      } else {
        await api.comment(issue.id, c.comment);
        said.push(`I added a comment to ${id} in Linear.`);
      }
    } catch (e) {
      console.log(`::warning::${id}: Linear refused a change (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
      said.push(`I could not ${what} in Linear. Do it there yourself.`);
    }
  }
  return said;
}

// --- Linear -----------------------------------------------------------------

export function linearApi(key, fetchImpl = fetch) {
  const gql = linearGql(key, fetchImpl);
  const ISSUE = `id identifier state { name } team { states { nodes { id name } } }
    comments(first: 100) { nodes { body } }`;
  const shape = (node) => ({
    id: node.id,
    identifier: node.identifier,
    state: node.state.name,
    states: Object.fromEntries(node.team.states.nodes.map((s) => [s.name, s.id])),
    comments: node.comments.nodes.map((c) => c.body)
  });
  return {
    async getIssue(id) {
      try {
        return shape((await gql(`query($id: String!) { issue(id: $id) { ${ISSUE} } }`, { id })).issue);
      } catch (err) {
        if (/not found/i.test(String(err))) return null;
        throw err;
      }
    },
    async listDeploying() {
      const data = await gql(
        `query($key: String!) { issues(first: 50, filter: {
           team: { key: { eq: $key } }, state: { name: { eq: "Deploying" } } }) {
           nodes { ${ISSUE} } } }`,
        { key: TEAM_KEY }
      );
      return data.issues.nodes.map(shape);
    },
    async comments(issueId) {
      const data = await gql(
        `query($id: String!) { issue(id: $id) { comments(first: 100) { nodes { body } } } }`,
        { id: issueId }
      );
      return data.issue.comments.nodes.map((c) => c.body);
    },
    async comment(issueId, body) {
      await gql(`mutation($issueId: String!, $body: String!) {
        commentCreate(input: { issueId: $issueId, body: $body }) { success } }`, { issueId, body });
    },
    /** Changes an issue's fields (priority, title), and fails when Linear says it did not. */
    async update(issueId, input) {
      const done = await gql(`mutation($id: String!, $input: IssueUpdateInput!) {
        issueUpdate(id: $id, input: $input) { success } }`, { id: issueId, input });
      if (done.issueUpdate?.success !== true) throw new Error('Linear: the issue did not change');
    },
    async setState(issue, name) {
      const stateId = issue.states[name];
      if (!stateId) throw new Error(`${issue.identifier}: team has no status named ${name}`);
      await gql(`mutation($id: String!, $stateId: String!) {
        issueUpdate(id: $id, input: { stateId: $stateId }) { success } }`, { id: issue.id, stateId });
    },
    /**
     * Every issue of the team that is not done: not started, in the backlog or
     * started, with its words, labels and the links on it (scripts/merge-issues.mjs).
     */
    async openIssues() {
      const out = [];
      let after = null;
      for (let page = 0; page < 10; page++) {
        const data = await gql(
          `query($key: String!, $after: String) { issues(first: 100, after: $after, filter: {
             team: { key: { eq: $key } }, state: { type: { in: ["triage", "backlog", "unstarted", "started"] } } }) {
             nodes { identifier title description createdAt state { name } labels { nodes { name } } attachments { nodes { url } } }
             pageInfo { hasNextPage endCursor } } }`,
          { key: TEAM_KEY, after }
        );
        out.push(...data.issues.nodes.map((n) => ({
          identifier: n.identifier, title: n.title, description: n.description ?? '', createdAt: n.createdAt, state: n.state.name,
          labels: n.labels.nodes.map((l) => l.name), links: n.attachments.nodes.map((a) => a.url)
        })));
        if (!data.issues.pageInfo.hasNextPage) break;
        after = data.issues.pageInfo.endCursor;
      }
      return out;
    },
    /** The team's id and the id of its label `name`, made when missing (as the watch makes its own label). */
    async teamLabel(name, description) {
      const data = await gql(`query($key: String!, $label: String!) {
        teams(filter: { key: { eq: $key } }) { nodes { id } }
        issueLabels(filter: { name: { eq: $label } }) { nodes { id team { key } } } }`, { key: TEAM_KEY, label: name });
      const teamId = data.teams.nodes[0]?.id;
      if (!teamId) throw new Error(`Linear: no team ${TEAM_KEY}`);
      let labelId = data.issueLabels.nodes.find((l) => !l.team || l.team.key === TEAM_KEY)?.id;
      if (!labelId) {
        const made = await gql(`mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { issueLabel { id } } }`,
          { input: { teamId, name, color: '#9B51E0', description } });
        labelId = made.issueLabelCreate.issueLabel.id;
      }
      return { teamId, labelId };
    },
    /** The open issue of the team with this title, or null. */
    async openByTitle(title) {
      const data = await gql(`query($key: String!, $title: String!) { issues(first: 1, filter: {
        team: { key: { eq: $key } }, title: { eqIgnoreCase: $title }, state: { type: { nin: ["completed", "canceled"] } } }) {
        nodes { identifier url } } }`, { key: TEAM_KEY, title });
      return data.issues.nodes[0] ?? null;
    },
    /** A new issue: its identifier and link. */
    async create(input) {
      const data = await gql(`mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { identifier url } } }`, { input });
      return data.issueCreate.issue;
    },
    /** A link on the issue, as Linear's own pull request links: shown at the top of the issue. */
    async link(issueId, url, title) {
      await gql(`mutation($issueId: String!, $url: String!, $title: String) {
        attachmentLinkURL(issueId: $issueId, url: $url, title: $title) { success } }`, { issueId, url, title });
    }
  };
}

/** Prints instead of calling Linear; an issue is whatever the IDs say. */
export function dryApi() {
  const say = (...parts) => console.log('[dry-run]', ...parts);
  return {
    getIssue: async (id) => ({ id, identifier: id, state: 'In Progress', states: {}, comments: [] }),
    listDeploying: async () => [],
    comments: async () => [],
    comment: async (id, body) => say('comment on', id, '|', body),
    setState: async (issue, name) => say('move', issue.identifier, 'to', name),
    update: async (id, input) => say('update', id, JSON.stringify(input)),
    openIssues: async () => [],
    link: async (id, url) => say('link on', id, '|', url),
    teamLabel: async (name) => ({ teamId: 'team', labelId: name }),
    openByTitle: async () => null,
    create: async (input) => { say('create', input.title); return { identifier: 'LAN-0', url: '' }; }
  };
}

// --- CLI --------------------------------------------------------------------

function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const name = argv[i].slice(2);
    out[name] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

/** Whether `later` holds `earlier`. A checkout without the history says no, and only the exact push counts. */
function isAncestor(earlier, later) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', earlier, later], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const ZEROS = /^0+$/;

/** The commits and changed files of a push. No usable `from`: just the head. */
function pushed(from, to) {
  const range = from && !ZEROS.test(from) ? `${from}..${to}` : `-1 ${to}`;
  const log = git('log', '--reverse', '--format=%H%x1f%B%x1e', ...range.split(' '));
  const commits = log.split('\x1e').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [sha, message] = entry.split('\x1f');
    return { sha, message };
  });
  const files = from && !ZEROS.test(from)
    ? git('diff', '--name-only', from, to)
    : git('show', '--name-only', '--format=', to);
  return { commits, files: files.split('\n') };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const opt = flags(rest);
  const key = process.env.LINEAR_API_KEY;
  if (!opt['dry-run'] && !key) {
    console.error('::error::Add the LINEAR_API_KEY secret; Linear cannot be told about this deploy without it.');
    process.exit(1);
  }
  const api = opt['dry-run'] ? dryApi() : linearApi(key);
  let lines;
  if (command === 'deploying') {
    const { commits, files } = pushed(opt.from, opt.to ?? 'HEAD');
    lines = await deploying(api, commits, files);
  } else if (command === 'lane') {
    const { name, sha, status } = opt;
    if (!name || !sha || !['ok', 'failed'].includes(status)) {
      console.error('usage: lane --name <lane> --sha <sha> --status ok|failed [--url <url>]');
      process.exit(2);
    }
    lines = await reportLane(api, { name, sha, status, url: opt.url }, isAncestor);
  } else {
    console.error('usage: linear-sync.mjs deploying|lane ...');
    process.exit(2);
  }
  for (const line of lines) console.log(line);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
