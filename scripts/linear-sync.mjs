// Moves Linear issues through Deploying, Live and Outage as a push to main
// ships (decisions.md 53). Issues are the ones named in commit messages
// (`LAN-12`), and those that a merged pull request says it fixes: its branch,
// its title, or "Fixes LAN-12" in its text (server/pulls.ts linksOf, the rule
// of the ops dashboard). "Part of LAN-12" moves nothing. The state lives in the issue itself, as three kinds of comment,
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
// The team's key (LAN) is scripts/linear-client.mjs's; the issues are the database's, through the door for the jobs.
import { TEAM_KEY } from './linear-client.mjs';
import { changeOf, fieldsOf, ISSUE_STATES, issueUrl, issuesDoor } from './issues-door.mjs';

// What the EAS workflow (apps/mobile/.eas/workflows/deploy-to-testers.yml)
// builds from. Keep in step with its `paths` filter.
const APP = ['apps/mobile/**', 'packages/**', 'package.json', 'package-lock.json'];
const APP_NOT = ['apps/mobile/.eas/**', '**/*.md'];

const TERMINAL = ['Canceled', 'Duplicate'];

/** Issue IDs named in a commit message, upper-cased, in order, without repeats. "Part of LAN-12" leaves LAN-12 open. */
export function issueIds(message, key = TEAM_KEY) {
  const list = `${key}-\\d+\\b(?:(?:\\s*,\\s*|\\s+and\\s+|\\s*,\\s*and\\s+|\\s*&\\s*)${key}-\\d+\\b)*`;
  const rest = message.replace(new RegExp(`\\bpart of\\b:?\\s+${list}`, 'gi'), ' ');
  const found = rest.match(new RegExp(`\\b${key}-\\d+\\b`, 'gi')) ?? [];
  return [...new Set(found.map((id) => id.toUpperCase()))];
}

/** The pull requests that a push merged, by the names GitHub gives such a commit. */
export function mergedPulls(commits) {
  const found = commits.map(({ message }) => /^Merge pull request #(\d+) from /.exec(message) ?? /^[^\n]*\(#(\d+)\)\s*(?:\n|$)/.exec(message));
  return [...new Set(found.filter(Boolean).map((m) => Number(m[1])))];
}

/**
 * The issues that those pull requests fix. An issue that only the text of a pull request names stayed open for days
 * (LAN-537, LAN-746). One that cannot be read is a warning: the comparison of the night finds what did not move
 * (docs/dashboard-truth.md).
 */
export async function fixedByPulls(numbers, read) {
  const { linksOf } = await import('../server/pulls.ts');
  const out = new Set();
  for (const n of numbers) {
    try {
      const pull = await read(n);
      if (isRevert(pull.title)) continue;
      for (const l of linksOf(pull)) if (['branch', 'title', 'fixes'].includes(l.how)) out.add(`${TEAM_KEY}-${l.issue}`);
    } catch (e) {
      console.log(`::warning::Pull request ${n} was not read (${e.message}): an issue that only its text names does not move now.`);
    }
  }
  return [...out];
}

/** One pull request of the public repository. The token only lifts GitHub's limit on calls. */
async function readPull(n) {
  const token = process.env.GITHUB_TOKEN;
  const res = await fetch(`https://api.github.com/repos/genesis-ai-dev/langquest-next/pulls/${n}`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'langquest-next-issues', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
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

/** The push landed. `commits` is [{ sha, message }]; `files` the paths it changed; `fixed` what its pull requests say they fix. */
export async function deploying(api, commits, files, fixed = []) {
  const head = commits[commits.length - 1];
  const lanes = lanesFor(files);
  const out = [];
  const reverted = new Set();
  const named = new Set(fixed);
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
 * Makes the changes to the issues, and returns one sentence for each, for the admin: what changed, or that
 * the change was refused. Never throws, so a refusal never loses Claude's answer. A status change leaves a comment on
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
      if (!issue) { said.push(`I could not ${what}: there is no issue ${id}.`); continue; }
      if (c.status) {
        const name = Object.keys(issue.states).find((n) => n.toLowerCase() === c.status.toLowerCase());
        if (!name) { said.push(`I could not ${what}: the team has no status ${c.status}.`); continue; }
        if (issue.state === name) { said.push(`${id} is ${name} already.`); continue; }
        await api.setState(issue, name);
        await api.comment(issue.id, `Set to ${name} by Claude, as an admin asked on the ops dashboard.${run ? `\n\n${run}` : ''}`);
        said.push(`I set ${id} to ${name}.`);
      } else if (c.priority !== undefined) {
        await api.update(issue.id, { priority: c.priority });
        said.push(`I set the priority of ${id} to ${PRIORITY[c.priority]}.`);
      } else if (c.title) {
        await api.update(issue.id, { title: c.title });
        said.push(`I renamed ${id}.`);
      } else {
        await api.comment(issue.id, c.comment);
        said.push(`I added a comment to ${id}.`);
      }
    } catch (e) {
      console.log(`::warning::${id}: the issues door refused a change (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
      said.push(`I could not ${what}. Do it yourself on the Issues page of the ops dashboard.`);
    }
  }
  return said;
}

// --- The issues -------------------------------------------------------------
// The team's issues live in the database since they left Linear (docs/issues-plan.md): every call goes through the
// app Worker's door for the jobs (scripts/issues-door.mjs). An issue's id is its name, LAN-12.

/** The calls above on the issues door. `door` is issuesDoor()'s answer (or a fake). */
export function issuesApi(door) {
  const states = Object.fromEntries(ISSUE_STATES.map((s) => [s, s]));
  const shape = (i) => ({ id: i.issue, identifier: i.issue, state: i.state, states, comments: (i.comments ?? []).map((c) => c.body) });
  return {
    async getIssue(id) {
      const i = await door.get(id);
      return i ? shape(i) : null;
    },
    async listDeploying() {
      return (await door.list({ states: ['Deploying'], comments: true, limit: 50 })).map(shape);
    },
    async comments(issueId) {
      return ((await door.get(issueId))?.comments ?? []).map((c) => c.body);
    },
    async comment(issueId, body) {
      if (!(await door.comment(issueId, body))) throw new Error(`${issueId}: no such issue`);
    },
    /** Changes an issue's fields (priority, title), and fails when there is no such issue. */
    async update(issueId, input) {
      if (!(await door.update(issueId, changeOf(input)))) throw new Error(`${issueId}: no such issue`);
    },
    async setState(issue, name) {
      if (!issue.states[name]) throw new Error(`${issue.identifier}: the team has no state named ${name}`);
      if (!(await door.update(issue.id, { state: name }))) throw new Error(`${issue.identifier}: no such issue`);
    },
    /** Every issue of the team that is not closed, with its words, labels and the links on it (scripts/merge-issues.mjs). */
    async openIssues() {
      return (await door.list({ open: true, full: true, links: true, limit: 2000 })).map((i) => ({
        identifier: i.issue, title: i.title, description: i.description ?? '', createdAt: i.createdAt, state: i.state, labels: i.labels ?? [], links: i.links ?? []
      }));
    },
    /** The label `name`, as fieldsOf takes it: labels need no making here. */
    async teamLabel(name) {
      return { teamId: TEAM_KEY, labelId: name };
    },
    /** The open issue of the team with this title (any case), or null. */
    async openByTitle(title) {
      const [i] = await door.list({ title, open: true, limit: 1 });
      return i ? { identifier: i.issue, url: issueUrl(i.issue) } : null;
    },
    /** A new issue: its name and page. */
    async create(input) {
      const made = await door.create(fieldsOf(input));
      return { identifier: made.issue, url: issueUrl(made.issue) };
    },
    /** A link on the issue (a pull request), shown on its page. */
    async link(issueId, url, title) {
      await door.link(issueId, url, title);
    }
  };
}

/** Prints instead of changing the issues; an issue is whatever the IDs say. */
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

/** Whether `later` holds `earlier`. A checkout without the history (`allCommits`) says no, and only the exact push counts. */
function isAncestor(earlier, later) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', earlier, later], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * A store or update job on EAS checks out the newest commit alone. Without the commits before it, no earlier
 * push is ever found in it, and an issue whose own report was lost stayed in Deploying for good (LAN-551).
 * So a job that has one commit gets the others: the commits only, no files, from the public repository.
 */
export function allCommits(run = git, from = 'https://github.com/genesis-ai-dev/langquest-next') {
  try {
    if (run('rev-parse', '--is-shallow-repository').trim() !== 'true') return false;
    run('fetch', '--quiet', '--unshallow', '--filter=tree:0', from, run('rev-parse', 'HEAD').trim());
    return true;
  } catch (e) {
    console.log(`::warning::The commits before this one did not come, so an issue that waits on an earlier push goes on waiting: ${e.message}`);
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
  // A lane reports from EAS's workflow, which has no GitHub token: it gets in with the deploy key (ISSUES_DEPLOY_KEY).
  const lane = command === 'lane' && process.env.ISSUES_DEPLOY_KEY ? process.env.ISSUES_DEPLOY_KEY : null;
  if (command === 'lane' && !lane && !process.env.ACTIONS_ID_TOKEN_REQUEST_URL && !opt['dry-run']) {
    console.log('::warning::No ISSUES_DEPLOY_KEY: the issues do not hear how this lane went. Set it on EAS (docs/issues-plan.md).');
    return;
  }
  const api = opt['dry-run'] ? dryApi() : issuesApi(issuesDoor({ workflow: 'linear-sync.yml', as: 'Deploys', ...(lane ? { deployKey: lane } : {}) }));
  let lines;
  if (command === 'deploying') {
    const { commits, files } = pushed(opt.from, opt.to ?? 'HEAD');
    lines = await deploying(api, commits, files, await fixedByPulls(mergedPulls(commits), readPull));
  } else if (command === 'lane') {
    const { name, sha, status } = opt;
    if (!name || !sha || !['ok', 'failed'].includes(status)) {
      console.error('usage: lane --name <lane> --sha <sha> --status ok|failed [--url <url>]');
      process.exit(2);
    }
    allCommits();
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
