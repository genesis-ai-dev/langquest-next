#!/usr/bin/env node
// The watch for user issues, around Claude (.github/workflows/user-issues.yml,
// docs/diagnostics.md "The watch for user issues", decisions.md 202). Plain
// Node, no packages, so the workflow needs no `npm ci`.
//
//   node scripts/user-issues.mjs fetch <dir>   first tells the Worker which of its issues closed or opened again
//                                              in Linear (with the pull request that fixed each, when named);
//                                              then what is new (watch.json), with what came with it in
//                                              <dir>/evidence (each problem's screenshot and picture, its phones'
//                                              records), and the team's issues in Linear (linear.json); writes
//                                              look=<n> and grew=<n> to GITHUB_OUTPUT
//   node scripts/user-issues.mjs file <dir>    decisions.json, as Claude wrote it: a Linear issue for each new
//                                              problem, assigned to USER_ISSUES_ASSIGNEE when set (none today), and a comment on each
//                                              issue the team already had (reopened when it was closed) and on
//                                              each that more people hit since; then tells the Worker what was
//                                              done, so nothing is filed twice; writes fixes=<the new issues' ids,
//                                              then the issues an admin left an instruction on, as JSON> to
//                                              GITHUB_OUTPUT, at most FIX_MAX
//   node scripts/user-issues.mjs fix-context <dir> <issue>
//                                              the Linear issue Claude writes a draft fix for (issue.json), with
//                                              its pictures and phones' records in <dir>/evidence, and the ids and
//                                              words of what was sent in FIX_PRIVATE; with an admin's instructions
//                                              from the ops dashboard, also those, and the issue's draft fix applied
//                                              on the checkout (their ids in FIX_NOTES)
//   node scripts/user-issues.mjs fix-patch <dir>
//                                              after Claude: its change as a patch and its fix.json, checked, in <dir>/out;
//                                              none when they carry what FIX_PRIVATE names
//   node scripts/user-issues.mjs fix-paths <patch>
//                                              refuses a patch that changes what a draft fix may not
//   node scripts/user-issues.mjs fix-open <dir> <issue>
//                                              asks the gate (scripts/agent-team.mjs) what happens to the change,
//                                              then pushes it to user-issue/<issue>: as a pull request that merges
//                                              without a person, or as a draft that waits for a developer, linked
//                                              on the issue; or says on the issue why there is none; with an
//                                              admin's instructions, changes the draft fix that is there, or
//                                              merges it when the admin said so; tells the Worker what was done
//                                              (the record on the ops dashboard) and Claude's answer
//
// The Worker lets in this workflow on main, and nothing else, by the OpenID
// Connect token GitHub gives the job (apps/web/worker/userIssues.ts).
// LINEAR_API_KEY files in Linear. The repository is public and so are its
// Actions logs: this prints counts, kinds' keys and issue ids, never what a
// person wrote.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEAM_KEY } from './linear-sync.mjs';
import { ask as askGate, post as postGate, parseArgs as readArgs, LOGS_URL } from './prod-read.mjs';
import { oldPathsOf, pathsOf, runUrl } from './tutorial-review.mjs';
import { decisionLines, ENDED, gate, gateInput, github as githubAs, graphql, LABELS, MERGE_MARK, modeHere, PICTURES, pictureOf, planNext, planOf, PROBE_TEST, readsOf, REPAIR_MAX, saysAskFirst, saysMerge, toDraft, toWaiting, TRIES, triesOf, verdictOf, withTry } from './agent-team.mjs';

/** The steps to the screen of a display fix, as the manager writes them beside fix.json (never part of the change). */
export const PICTURE_SPEC = 'picture.spec.ts';

export { oldPathsOf, pathsOf };

export const API = process.env.USER_ISSUES_API ?? 'https://next.langquest.org/api/user-issues';
/** What the Worker expects the token to be for (apps/web/worker/userIssues.ts USER_ISSUES_RULE). */
export const AUDIENCE = 'https://next.langquest.org/api/user-issues';
/** server/userIssues.ts FAMILIES (scripts/userIssues.test.ts holds them equal). */
export const FAMILIES = ['error', 'sync', 'transfer', 'auth', 'expected', 'audio', 'fill', 'device', 'slow', 'snapshot', 'job', 'worker', 'feedback', 'ops'];
export const KEY = new RegExp(`^(${FAMILIES.join('|')}):[A-Za-z0-9 _.:()/#@-]{1,290}$`);
/** server/userIssues.ts ISSUE_LABEL and ISSUE_PREFIX. */
export const LABEL = 'User issue';
export const PREFIX = 'User issue: ';
/** How much of what Claude writes goes on; the rest is cut. */
export const LIMITS = { title: 100, summary: 4000, cause: 6000, comment: 3000, note: 300, keys: 20, line: 300 };
/** Linear issues handed to Claude: every open one, and any changed in this many days. */
export const LINEAR_DAYS = 90;
const LINEAR_MAX = 300;
const DESCRIPTION_MAX = 600;
const OPS = 'https://next.langquest.org/ops-dashboard';
const ISSUE_ID = new RegExp(`^${TEAM_KEY}-[0-9]{1,7}$`);
/** A pull request of this repository, as Linear links it. */
const PR_URL = /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/pull\/([0-9]{1,8})(?:[/?#].*)?$/;
const EMAIL = /[^\s@<>()[\]`,;:"']+@[^\s@<>()[\]`,;:"']+\.[A-Za-z]{2,}/g;

// ---- what goes into Linear -----------------------------------------------------------------------

/** No address ever goes into an issue, whoever wrote it. */
export const redact = (text) => String(text ?? '').replace(EMAIL, '[address]');

/**
 * Words for the card kept in their lines, so a lead line, numbered steps and a block of code stay
 * apart (apps/admin/src/pageIssues.ts saidHtml draws them): no spaces at a line's end, at most one empty line.
 */
const lines = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[ \u00a0]+$/gm, '').replace(/\n{3,}/g, '\n\n');

const cut = (text, max) => {
  const t = redact(text).trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** The kinds an issue says it is about: its "Kinds" lines, as issueDescription writes them. */
export function keysIn(description) {
  const keys = [];
  for (const m of String(description ?? '').matchAll(/^[-*] `([^`\n]{3,300})`$/gm)) if (KEY.test(m[1])) keys.push(m[1]);
  return [...new Set(keys)];
}

/** A time as the team reads it: Pacific (the team's own time zone). */
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const when = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? `${PACIFIC.format(new Date(iso))} PT` : '?');
const byCount = (o) => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the watch counted about one kind, in a few lines for a person. Written here, never by Claude. */
export function factsOf(kind) {
  if (kind.feedback) {
    const f = kind.feedback;
    const words = cut(f.body, 2000).split('\n').map((line) => `> ${line}`).join('\n');
    const media = [f.screenshot && 'a screenshot', f.picture && 'a picture', f.voiceMs !== null && f.voiceMs !== undefined && `a voice note (${Math.round(f.voiceMs / 1000)} s)`].filter(Boolean);
    return [
      `**Sent from help mode** on ${when(f.at)}${f.screen ? `, from the screen \`${f.screen}\`` : ''} · ${f.app ?? f.os ?? '?'}${f.uiLanguage ? ` · app language ${f.uiLanguage}` : ''}`,
      '',
      words || '> (no words)',
      ...(media.length ? ['', `With ${media.join(' and ')}: [ops dashboard](${OPS}), Feedback.`] : []),
      ...(kind.phoneFacts?.length ? ['', '**That phone in the half hour before**', '', ...kind.phoneFacts.map((l) => `- ${cut(l, 300)}`)] : [])
    ].join('\n');
  }
  if (kind.server?.line) {
    const l = kind.server.line;
    const level = { urgent: 'Act now', problem: 'Fix soon', watch: 'Watch' }[l.level] ?? l.level ?? '?';
    return [
      `**The ops dashboard shows: ${cut(l.title ?? kind.key, 120)}** · ${level} · in ${l.part ?? '?'} · [ops dashboard](${OPS})`,
      `> ${cut(l.text, 600)}`,
      ...(l.link ? [`Its page: ${l.link}`] : [])
    ].join('\n\n');
  }
  if (kind.server) {
    const s = kind.server;
    if (kind.family === 'worker') return `**The app's Worker answered ${s.answers5xxLastDay ?? kind.count} times with a server error** in the last day, on its \`${s.route ?? '?'}\` requests.`;
    return [
      `**The server job \`${s.job ?? kind.key}\` ${kind.key.endsWith(':stopped') ? 'stopped running' : `failed ${plural(s.streak ?? kind.count, 'time')} running`}** · runs ${s.every ? `every ${s.every}` : 'when asked'}, on ${s.runsOn ?? '?'}`,
      `Last run ${when(s.lastAt)} (${s.lastOutcome ?? '?'}${s.lastErrorClass ? `, ${s.lastErrorClass}` : ''}) · last good run ${when(s.lastOkAt)}`
    ].join('\n\n');
  }
  const apps = (kind.apps ?? []).map((a) => `${a.app} (${a.installs})`).join(', ');
  const fix = kind.before?.verdict === 'fixed' && kind.peopleAfterFix !== null && kind.peopleAfterFix !== undefined
    ? [`**Again after the fix** (${kind.before.fixedBy ? `PR ${kind.before.fixedBy}, merged` : 'issue closed'} ${when(kind.before.fixedAt)}): ${plural(kind.peopleAfterFix, 'person', 'people')} more than a day after it; the platforms and builds below are theirs.`]
    : [];
  return [
    `**\`${kind.key}\`** · ${plural(kind.people, 'person', 'people')} in 7 days (${kind.peopleDay} in the last day) · ${plural(kind.installs, 'install')} · ${plural(kind.count, 'time')}`,
    ...fix,
    `${byCount(kind.platforms).map(([p, n]) => `${p} ${n}`).join(', ') || '?'} · builds ${apps || '?'} · first ${when(kind.firstAt)}, last ${when(kind.lastAt)}`
  ].join('\n\n');
}

/** The part for agents: the kinds (how later runs find this issue), the phones, the stack, and what Claude found in the code. */
function agentNotes(kinds, cause, run) {
  const installs = [...new Set(kinds.flatMap((k) => (k.feedback ? [k.feedback.installId] : k.installIds ?? [])))].slice(0, 8);
  const stack = kinds.find((k) => k.stack)?.stack;
  return [
    '+++ Agent notes',
    '',
    'Kinds (the watch matches later records to this issue by these lines; keep them):',
    ...kinds.map((k) => `- \`${k.key}\``),
    ...(installs.length ? ['', 'Phones that hit it, for `npm run diag -- --hosted timeline <installId> --days 3`:', ...installs.map((i) => `- ${i}`)] : []),
    ...(stack ? ['', 'Newest stack (frames only):', '```', stack.slice(0, 3000), '```'] : []),
    ...(cause ? ['', cut(cause, LIMITS.cause)] : []),
    '',
    `Filed by the watch for user issues (docs/diagnostics.md): ${run}`,
    '',
    '+++'
  ].join('\n');
}

/** The heading that starts the watch's facts in an issue's description: what is above it is Claude's summary (describedBy). */
export const WATCH_SAW = '**What the watch saw**';
/** A new issue's description: Claude's summary, the watch's facts, then the agent notes. */
export function issueDescription(entry, kinds, run) {
  return [cut(entry.summary, LIMITS.summary), '', WATCH_SAW, '', kinds.map(factsOf).join('\n\n'), '', agentNotes(kinds, entry.cause, run)].join('\n');
}

/** A comment on an issue the team already had, for kinds it covers that were not on it yet. */
export function knownComment(entry, kinds, run) {
  return [cut(entry.comment, LIMITS.comment) || 'The watch for user issues saw this again.', '', kinds.map(factsOf).join('\n\n'), '', agentNotes(kinds, '', run)].join('\n');
}

/** A comment on an issue whose kinds more people hit since it was filed. */
export function grewComment(grown, state, run) {
  const lines = grown.map((g) =>
    `- \`${g.key}\`: ${plural(g.people, 'person', 'people')} in 7 days (${g.peopleBefore} when last counted) · ${plural(g.installs, 'install')} · ${plural(g.count, 'time')} · ${byCount(g.platforms).map(([p, n]) => `${p} ${n}`).join(', ') || '?'} · last ${when(g.lastAt)}`);
  const done = state && /^(completed|canceled)$/.test(state.type);
  return [`**More people are hitting this${done ? ` although it is ${state.name}` : ''}.**`, '', ...lines, '', `The watch for user issues: ${run}`].join('\n');
}

/** A closed issue the watch opened again, as the Worker keeps an issue's state (statesToSend). */
export const openState = (issue, state) => ({ issue, state: STATE_NAME.test(String(state ?? '')) ? state : 'Todo', closed: false, closedAt: null, fixedBy: null, fixedAt: null, title: null });
const STATE_NAME = /^[A-Za-z][A-Za-z0-9 ._()-]{0,59}$/;

/** The closed issues an admin's instruction waits on (the watch's notes), which this run did not open again yet. */
export function closedWithNotes(watch, opened = []) {
  const closed = new Set((Array.isArray(watch?.issues) ? watch.issues : []).filter((i) => isObj(i) && i.closed === true).map((i) => i.issue));
  const out = [];
  for (const n of Array.isArray(watch?.notes) ? watch.notes : []) {
    const id = text(n?.issue);
    if (ISSUE_ID.test(id) && closed.has(id) && !out.includes(id) && !opened.some((o) => o.issue === id)) out.push(id);
  }
  return out;
}

/** A comment on a closed issue an admin's instruction opened again. Never the instruction's words. */
export function noteReopenComment(run) {
  return ['**Open again.** An admin sent Claude an instruction on this issue from the ops dashboard, so the watch opened it again. Claude starts on the instruction now.', '', `The watch for user issues: ${run}`].join('\n');
}

/** A comment on an open issue whose failure came back: the watch kept its logs, and Claude starts on it. Never a log line: Linear is read by the whole team, the logs stay in the database. */
export function backComment(keys, at, run) {
  return [`**The failure came back** (${when(at)}).`, '', ...keys.map((k) => `- \`${k}\``), '',
    'The watch kept the logs of the moment with the issue, for 30 days. Claude starts on it at once, with those logs.', '', `The watch for user issues: ${run}`].join('\n');
}

// ---- Claude's decisions, checked -------------------------------------------------------------------

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : '');

/**
 * decisions.json as Claude wrote it, against what it was handed. Each kind it
 * was handed gets at most one verdict; a kind it invents, names twice or
 * leaves out is dropped and comes back next run. A new issue whose kinds are
 * all on an issue already (a run that filed but could not tell the Worker)
 * becomes a comment on that issue.
 */
export function checkDecisions(decisions, watch, linear) {
  const handed = new Map((watch.look ?? []).map((k) => [k.key, k]));
  const filedBy = new Map();
  for (const i of linear.issues ?? []) for (const k of i.keys ?? []) if (!filedBy.has(k)) filedBy.set(k, i.identifier);
  const taken = new Set();
  const out = { file: [], known: [], noise: [], fixed: [], dropped: [], undecided: [] };
  const take = (keys, where) => {
    const list = Array.isArray(keys) ? keys : [];
    const bad = list.find((k) => typeof k !== 'string' || !handed.has(k) || taken.has(k));
    if (!list.length || list.length > LIMITS.keys || bad !== undefined || new Set(list).size !== list.length) {
      out.dropped.push(`${where}: ${!list.length || list.length > LIMITS.keys ? `1 to ${LIMITS.keys} keys` : `${typeof bad === 'string' && KEY.test(bad) ? bad : 'a key'} was not handed over, or is named twice`}`);
      return null;
    }
    for (const k of list) taken.add(k);
    return list;
  };
  const d = isObj(decisions) ? decisions : {};
  (Array.isArray(d.file) ? d.file : []).forEach((f, n) => {
    const where = `file[${n}]`;
    if (!isObj(f) || !text(f.title).trim() || !text(f.summary).trim()) return out.dropped.push(`${where}: needs keys, a title and a summary`);
    const keys = take(f.keys, where);
    if (!keys) return;
    const already = [...new Set(keys.map((k) => filedBy.get(k)))];
    if (already.length === 1 && already[0]) {
      out.known.push({ keys, issue: already[0], comment: text(f.summary), ...linesOf(f) });
      return;
    }
    const priority = [1, 2, 3, 4].includes(f.priority) ? f.priority : 3;
    // The coordinator chooses the model and effort of the issue's manager (docs/agent-team.md).
    out.file.push({ keys, title: cut(text(f.title).replace(/\s+/g, ' ').replace(/^User issue:\s*/i, ''), LIMITS.title), priority, summary: text(f.summary), cause: text(f.cause), ...linesOf(f), steps: stepsOf(f.steps), manager: planOf(f.manager) });
  });
  (Array.isArray(d.known) ? d.known : []).forEach((k, n) => {
    const where = `known[${n}]`;
    if (!isObj(k) || !ISSUE_ID.test(text(k.issue))) return out.dropped.push(`${where}: needs keys and an issue (${TEAM_KEY}-12)`);
    const keys = take(k.keys, where);
    // A known issue's card words, when Claude writes them again (a problem that shows again after its close, with a new cause).
    if (keys) out.known.push({ keys, issue: k.issue, comment: text(k.comment), ...linesOf(k) });
  });
  (Array.isArray(d.fixed) ? d.fixed : []).forEach((x, n) => {
    const where = `fixed[${n}]`;
    if (!isObj(x) || !Number.isInteger(x.pr) || x.pr < 1 || x.pr > 100_000_000) return out.dropped.push(`${where}: needs keys and pr, the number of the pull request on main that fixed it`);
    const keys = take(x.keys, where);
    if (keys) out.fixed.push({ keys, pr: x.pr, title: cut(text(x.title).replace(/\s+/g, ' ').replace(/^User issue:\s*/i, ''), LIMITS.title) || null, note: cut(text(x.note), LIMITS.note) || null });
  });
  (Array.isArray(d.noise) ? d.noise : []).forEach((x, n) => {
    const where = `noise[${n}]`;
    if (!isObj(x)) return out.dropped.push(`${where}: an object with a key and a note`);
    const keys = take([x.key], where);
    if (keys) out.noise.push({ key: keys[0], note: cut(text(x.note), LIMITS.note) || null });
  });
  out.undecided = [...handed.keys()].filter((k) => !taken.has(k));
  return out;
}

/**
 * An issue in three lines for its card on the ops dashboard (decisions.md 202, amended 2026-11-18):
 * `context`, `problem`, `known` (what the records show and what they do not, 2026-11-21) and `solution`,
 * each one line, cut to its limit, addresses out. Null where Claude wrote none.
 */
export function linesOf(entry) {
  const line = (v) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  return { context: line(entry.context), problem: line(entry.problem), known: line(entry.known), solution: line(entry.solution) };
}

/** How many steps a diagram has, and the longest of a step's words (server/userIssues.ts DIAGRAM). */
export const DIAGRAM = { min: 2, max: 6, text: 90, where: 20 };
/**
 * An issue's small diagram for its card (docs/agent-team.md "An image on each card"): 2 to 6 steps of
 * { where, text, wrong }, each cut to its limit, addresses out. Null when Claude wrote none, or one
 * with no step that goes wrong.
 */
export function stepsOf(raw) {
  const line = (v, max) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), max);
  const steps = (Array.isArray(raw) ? raw : []).filter(isObj).map((s) => ({ where: line(s.where, DIAGRAM.where) || null, text: line(s.text, DIAGRAM.text), wrong: s.wrong === true }))
    .filter((s) => s.text).slice(0, DIAGRAM.max);
  return steps.length >= DIAGRAM.min && steps.some((s) => s.wrong) ? steps : null;
}

/**
 * What the Worker is told about a kind: its verdict, its issue, and the counts
 * it was judged at. A kind found fixed is counted from the fix: the people who
 * hit it since (none for one just found fixed), so it comes back only when
 * twice as many hit it after the fix.
 */
export function lookedOf(kind, verdict, issue, note = null, extra = {}) {
  return {
    key: kind.key, verdict, issue: issue?.identifier ?? null, issueUrl: issue?.url ?? null,
    people: verdict === 'fixed' ? kind.peopleAfterFix ?? 0 : kind.people, count: kind.count, note,
    title: extra.title ?? null, context: extra.context ?? null, problem: extra.problem ?? null, known: extra.known ?? null, solution: extra.solution ?? null,
    fixedBy: extra.fixedBy ?? null, fixedAt: extra.fixedAt ?? null
  };
}

// ---- closed in Linear, and the pull requests on main -------------------------------------------

/**
 * Closed for the watch: done (Live), canceled or a duplicate. Not Outage:
 * linear-sync moves an issue there when its deploy failed, so nothing is fixed.
 */
export const isClosed = (state) => state?.type === 'completed' || ((state?.type === 'canceled' || state?.type === 'duplicate') && state?.name !== 'Outage');

/**
 * The merges into main the checkout holds (`git log --merges`), newest first:
 * each pull request's number, when it merged, and its message (where a LAN id
 * the pull request names appears).
 */
export function mergesOf(log) {
  const out = [];
  for (const entry of String(log).split('\x1e')) {
    const [at, subject, body = ''] = entry.trim().split('\x1f');
    const pr = /^Merge pull request #([0-9]{1,8}) /.exec(subject ?? '')?.[1];
    if (pr && at && !Number.isNaN(Date.parse(at))) out.push({ pr: Number(pr), at: new Date(at).toISOString(), text: `${subject}\n${body}` });
  }
  return {
    /** When pull request `pr` merged into main, or null when this checkout does not hold it. */
    at: (pr) => out.find((m) => m.pr === pr)?.at ?? null,
    /** The newest merged pull request whose message names `issue` (LAN-12). */
    naming: (issue) => out.find((m) => new RegExp(`\\b${issue}\\b`).test(m.text))?.pr ?? null
  };
}

function gitMerges() {
  try {
    return mergesOf(execFileSync('git', ['log', '--merges', '--first-parent', '--format=%cI%x1f%s%x1f%b%x1e', 'HEAD'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  } catch {
    return mergesOf('');
  }
}

/**
 * Which of the watch's issues changed in Linear since it last read them: each
 * closed one with when it closed and the pull request that fixed it (the
 * newest one Linear links, else the newest merge into main that names it) and
 * when that merged; each open again; each whose state's name changed.
 */
export function statesToSend(known, issues, merges) {
  const byId = new Map(issues.map((i) => [i.identifier, i]));
  const out = [];
  for (const k of known) {
    const i = byId.get(k.issue);
    if (!i) continue;
    const closed = isClosed(i.state);
    if (closed === Boolean(k.closed) && i.state.name === k.state) continue;
    // Its title in Linear, for the ops dashboard: the team may rename it, and older rows have none.
    const title = cut(String(i.title ?? '').replace(PREFIX, ''), 200) || null;
    if (!closed) {
      out.push({ issue: k.issue, state: i.state.name, closed: false, closedAt: null, fixedBy: null, fixedAt: null, title });
      continue;
    }
    const linked = (i.attachments ?? []).map((a) => Number(PR_URL.exec(a.url ?? '')?.[1])).filter((n) => n > 0);
    const fixedBy = linked.length ? Math.max(...linked) : merges.naming(k.issue);
    const closedAt = i.completedAt ?? i.canceledAt ?? null;
    out.push({ issue: k.issue, state: i.state.name, closed: true, closedAt, fixedBy: fixedBy ?? null, fixedAt: (fixedBy && merges.at(fixedBy)) || closedAt, title });
  }
  return out;
}

/**
 * Each open issue's priority in Linear (0 none, 1 Urgent, 2 High, 3 Medium, 4 Low), for the order the fix
 * team takes them (docs/agent-team.md "Which issue Claude takes first"). Sent each run: a developer who
 * changes a priority in Linear changes the order at the next run.
 */
export function prioritiesToSend(known, issues) {
  const watched = new Set(known.map((k) => k.issue));
  const out = [];
  for (const i of issues) {
    if (!watched.has(i.identifier) || isClosed(i.state) || !Number.isInteger(i.priority) || i.priority < 0 || i.priority > 4) continue;
    if (out.some((o) => o.issue === i.identifier)) continue;
    out.push({ issue: i.identifier, priority: i.priority });
  }
  return out.slice(0, 100);
}

// ---- draft fixes (decisions.md 202, amended) ----------------------------------------------------
//
// Each new issue gets a draft pull request with Claude's fix, written in three jobs that trust
// each other less as they go (.github/workflows/user-issues.yml): Claude edits a checkout with
// no key and no shell; a job with no key applies the patch and runs the checks; a job that runs
// nothing of the patch pushes it and opens the pull request. Its checks run when a person marks
// it Ready for review, since what people wrote shaped the code.

/** At most this many new issues get a draft fix in one run; the rest are only filed. */
export const FIX_MAX = 3;
/**
 * What a draft fix may never change: how the repository builds, tests and deploys, its packages,
 * its secrets, its agents' instructions, and the watch itself; nor may it add a picture or a recording.
 */
export const FIX_REFUSED = [
  /^\.github\//, /^\.githooks\//, /(^|\/)\.env/, /(^|\/)package(-lock)?\.json$/, /(^|\/)\.npmrc$/,
  /^\.(agents|claude|hermes)\//, /^(AGENTS|CLAUDE)\.md$/, /^scripts\/(user-issues|agent-team|agent-research|research-team|linear-sync|tutorial-review)\.mjs$/, /^\.user-issues\//,
  /(^|\/)\.git(\/|$)/,
  // No pictures or recordings: a screenshot or voice note a person sent must never reach this public repository.
  /\.(jpe?g|png|webp|gif|heic|m4a|wav|mp3|mp4|mov)$/i
];
export const FIX_LIMITS = { files: 30, bytes: 300_000, summary: 3000, tests: 1000, noFix: 1000, answer: 1000 };
/** The checks the job with no key ran, as it may say them; anything else is "not run". */
const CHECK_RESULTS = ['passed', 'failed', 'none'];
const REPO = 'genesis-ai-dev/langquest-next';
const FIX_BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

/** The branch a draft fix goes on, and the issue of such a branch (null for any other). */
export const fixBranch = (issue) => `user-issue/${issue.toLowerCase()}`;
export const ISSUE_OF_BRANCH = (ref) => {
  const id = /^user-issue\/([a-z]{1,10}-[0-9]{1,7})$/.exec(String(ref ?? ''))?.[1]?.toUpperCase() ?? '';
  return ISSUE_ID.test(id) ? id : null;
};

// pathsOf and oldPathsOf are tutorial-review.mjs's, whose fix jobs read patches the same way.

/** Why a draft fix may not go on, or null: a path it may never change, or too much to review. */
export function fixRefusal(paths, bytes) {
  if (!paths.length) return 'it changes nothing';
  const odd = (p) => p.startsWith('/') || /["\\\x00-\x1f]/.test(p) || p.split('/').includes('..');
  const bad = paths.find((p) => odd(p) || FIX_REFUSED.some((r) => r.test(p)));
  if (bad !== undefined) return `it changes ${bad}, which a draft fix may not`;
  if (paths.length > FIX_LIMITS.files) return `it changes ${paths.length} files, more than ${FIX_LIMITS.files}`;
  if (bytes > FIX_LIMITS.bytes) return `it is ${Math.round(bytes / 1000)} KB, more than ${FIX_LIMITS.bytes / 1000}`;
  return null;
}

/**
 * fix.json as Claude wrote it: what the change does and how it is tested, or why there is no
 * fix. It goes into a public pull request, so addresses are taken out.
 */
/** At most this many changes to an issue in Linear from one instruction, and their words' lengths. */
export const LINEAR_CHANGES = { max: 5, comment: 1000, title: 120, status: 40 };
/** Statuses only linear-sync.mjs sets, from a deploy (lower case). */
const SYNC_STATUSES = ['deploying', 'verifying', 'outage'];
/**
 * The changes to the issue in Linear that the issue manager chose from an admin's instruction (`linear` in
 * fix.json): its status by the team's name for it, its priority (0 none, 1 urgent, 2 high, 3 medium, 4 low),
 * its title, a comment, or the issue it duplicates. Claude reads what the admin meant; no list of words
 * decides it. Only these kinds, on this issue only, and fixOpen makes them only in a run with an admin's
 * instruction. Anything else is dropped.
 */
export function linearChanges(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!isObj(c)) continue;
    if (typeof c.status === 'string' && c.status.trim()) {
      // The deploy's statuses belong to linear-sync.mjs, which sets them from what shipped.
      if (!SYNC_STATUSES.includes(c.status.trim().toLowerCase())) out.push({ status: cut(c.status.trim(), LINEAR_CHANGES.status) });
    }
    else if (Number.isInteger(c.priority) && c.priority >= 0 && c.priority <= 4) out.push({ priority: c.priority });
    else if (typeof c.title === 'string' && c.title.trim()) out.push({ title: cut(redact(c.title.trim()), LINEAR_CHANGES.title) });
    else if (typeof c.comment === 'string' && c.comment.trim()) out.push({ comment: cut(redact(lines(c.comment)), LINEAR_CHANGES.comment) });
    else if (typeof c.duplicateOf === 'string' && ISSUE_ID.test(c.duplicateOf)) out.push({ duplicateOf: c.duplicateOf });
  }
  return out.slice(0, LINEAR_CHANGES.max);
}

export function checkFix(raw) {
  const o = isObj(raw) ? raw : {};
  const noFix = cut(text(o.noFix), FIX_LIMITS.noFix);
  const summary = cut(text(o.summary), FIX_LIMITS.summary);
  // The manager's verdict and reasoning (scripts/agent-team.mjs verdictOf), addresses out.
  const v = verdictOf(o);
  const next = v.next ? { ...v.next, do: redact(v.next.do), steps: redact(v.next.steps) } : null;
  const team = { verdict: v.verdict, cause: redact(v.cause), proof: redact(v.proof), why: redact(v.why), twins: redact(v.twins), display: v.display, askFirst: v.askFirst, next };
  // `ended`: the manager wrote no fix.json, or one that does not read (fixPatch), so it gave no verdict (ENDED).
  // `linear`: the changes to the issue in Linear that Claude chose from an admin's instruction (linearChanges).
  const linear = linearChanges(o.linear);
  return { summary, tests: cut(text(o.tests), FIX_LIMITS.tests), noFix: noFix || (summary ? '' : 'Claude wrote no summary of a change.'), answer: cut(lines(text(o.answer)), FIX_LIMITS.answer), linear, ...team, card: cardOf(o.card), lesson: lessonOf(o.lesson), ended: o.ended === true };
}

/** The longest rule the manager may learn from an admin's answer (server/userIssues.ts LESSON_MAX). */
export const LESSON_MAX = 300;

/**
 * The one general rule the manager learned from an admin's instruction (`lesson` in fix.json; 2026-12-04): one
 * line, addresses out, cut to LESSON_MAX. Kept only in a run with an instruction (fixOpen), for later runs.
 */
export function lessonOf(raw) {
  const one = redact(text(raw)).replace(/\s+/g, ' ').trim();
  return one ? cut(one, LESSON_MAX) : null;
}

/** How many of each the manager starts with (migration 20261204180000 ops_agent_choices holds the same). */
export const CHOICES = { lessons: 40, answers: 12, handled: 12 };

/**
 * How the admins decide, for issue.json `choices` (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md):
 * the rules the manager learned from their answers, their last instructions on any issue with Claude's answers,
 * and the issues they closed on the dashboard with what the team had said. Words redacted. Null when there are none.
 */
export function choicesOf(raw) {
  const o = isObj(raw) ? raw : {};
  const list = (v, n) => (Array.isArray(v) ? v.filter(isObj).slice(0, n) : []);
  const word = (v, max) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), max) || null;
  const lessons = list(o.lessons, CHOICES.lessons).map((l) => ({ rule: word(l.text, LESSON_MAX), issue: ISSUE_ID.test(text(l.issue)) ? l.issue : null })).filter((l) => l.rule);
  const answers = list(o.answers, CHOICES.answers).map((a) => ({ issue: ISSUE_ID.test(text(a.issue)) ? a.issue : null, at: text(a.at) || null, admin: word(a.text, 600), claude: word(a.answer, 600) })).filter((a) => a.admin);
  const handled = list(o.handled, CHOICES.handled).filter((h) => ISSUE_ID.test(text(h.issue)))
    .map((h) => ({ issue: h.issue, at: text(h.at) || null, closedAs: text(h.closed).replace(/^state:/, '') || null, teamSaid: [text(h.verdict), text(h.reason)].filter(Boolean).join(', ') || null }));
  return lessons.length || answers.length || handled.length ? { lessons, answers, handled } : null;
}

/**
 * The issue's card as the manager writes it once it knows the cause (`card` in fix.json; 2026-12-04, LAN-381):
 * a title and the four lines in the order of a report (who saw what and where, what is wrong, the cause, the fix),
 * each cut to its limit, addresses out. It replaces the card the watch wrote before anyone read the code, on the
 * dashboard and in Linear. Null when the manager wrote none, or one without what is wrong and what fixes it.
 */
export function cardOf(raw) {
  if (!isObj(raw)) return null;
  const card = { title: cut(redact(text(raw.title)).replace(/\s+/g, ' ').trim(), LIMITS.title - PREFIX.length) || null, ...linesOf(raw) };
  return card.problem && card.solution ? card : null;
}

/** The card as the top of the issue's description in Linear: the same four lines, each under its name. */
export function cardText(card) {
  return [['Who and where', card.context], ['What is wrong', card.problem], ['The cause', card.known], ['The fix', card.solution]]
    .filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`).join('\n\n');
}

/**
 * The changes in Linear that put the manager's card on an issue the watch filed: the title, and the card in place
 * of the summary the watch wrote above its facts. An issue a person filed keeps the person's words (null).
 */
export function cardInLinear(issue, card) {
  const d = String(issue?.description ?? '');
  const at = d.indexOf(WATCH_SAW);
  if (!card || at < 0 || !String(issue?.title ?? '').startsWith(PREFIX)) return null;
  const out = { description: `${cardText(card)}\n\n${d.slice(at)}` };
  if (card.title && `${PREFIX}${card.title}` !== issue.title) out.title = `${PREFIX}${card.title}`;
  return out.description === d && !out.title ? null : out;
}

/** check.json from the job with no key: only its fixed words, since the patch's own code ran there. */
export function checkResults(raw) {
  const o = isObj(raw) ? raw : {};
  const one = (v) => (CHECK_RESULTS.includes(v) ? v : 'not run');
  return { typecheck: one(o.typecheck), tests: one(o.tests) };
}

const said = (r, what) => ({ passed: `${what} passed`, failed: `${what} **failed**`, none: `no ${what} near the change`, 'not run': `${what} did not run` })[r];

/**
 * The pull request's body: what happens to it and why (the gate's words), then Claude's words about
 * the code and the team's reasoning, never what people wrote (they stay in Linear).
 */
export function fixBody(issue, fix, checks, run, team = null) {
  const merge = team?.decision?.merge === true;
  return [
    ...(team?.decision ? [...decisionLines(team.decision), ''] : []),
    `A ${merge ? 'fix' : 'draft fix'} for [${issue.identifier}](${issue.url}), written by Claude for the watch for user issues (docs/agent-team.md, decisions.md 202). What people reported is on the issue in Linear.`,
    '',
    fix.summary,
    ...(fix.cause ? ['', `**Cause:** ${fix.cause}`] : []),
    ...(fix.proof ? ['', `**Proof:** ${fix.proof}`] : []),
    ...(fix.tests ? ['', `**Tests:** ${fix.tests}`] : []),
    ...(fix.twins ? ['', `**The same mistake in other places:** ${fix.twins}`] : []),
    '',
    `**In the workflow:** ${said(checks.typecheck, 'typecheck')}; ${said(checks.tests, 'tests')} ([run](${run})).`,
    ...(team?.vet ? ['', `**The reviewer** (a second Claude that read only this change): ${team.vet.why}`] : []),
    ...(merge ? [] : ['', 'CI runs when a person marks this pull request Ready for review. Read the change first: it was written from what people reported.'])
  ].join('\n');
}

/** What the issue is told: the fix, its checks and what happens next; or why there is none. */
export function fixComment(pr, checks, decision = null) {
  const next = decision?.merge
    ? 'It merges without a person when its checks pass (docs/agent-team.md). To stop it, make the pull request a draft.'
    : `${decision?.why ? `It waits for a developer. ${decision.why} ` : ''}Review it, then mark it Ready for review on GitHub to run CI and merge it.`;
  return [`**Claude wrote a ${decision?.merge ? 'fix' : 'draft fix'}:** [PR ${pr.number}](${pr.url}).`, '', `${said(checks.typecheck, 'Typecheck')}; ${said(checks.tests, 'tests')}.`, '', next].join('\n');
}
export function noFixComment(reason, run, next = null, now = Date.now()) {
  if (!next) return [`**Claude looked for a fix and wrote none.** ${reason}`, '', `The watch for user issues: ${run}`].join('\n');
  const at = new Date(now + next.inHours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  return [`**The cause is not proven yet. Claude goes on.** ${reason}`, '', `**Next (at about ${at} UTC):** ${next.do}`, ...(next.steps ? ['', `The plan: ${next.steps}`] : []), '', `The watch for user issues: ${run}`].join('\n');
}
export function branchComment(branch, run) {
  return [`**Claude wrote a draft fix**, on the branch \`${branch}\`, but GitHub did not let the workflow open its pull request.`, '', `[Open it](https://github.com/${REPO}/compare/main...${branch}?expand=1) as a draft, or turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" (\`npm run github:rules -- --apply\`).`, '', `The watch for user issues: ${run}`].join('\n');
}

/**
 * What Claude does next when it wrote a fix and GitHub did not let the workflow open its pull request: a new
 * try, whose fix takes the branch's place, and the workflow tries to open the pull request again.
 */
export const OPEN_AGAIN = { do: 'Claude tries again, and the workflow tries again to open the pull request of its fix.', steps: '', inHours: 6, probeAt: null, reads: [] };

/** Why a fix has no pull request: GitHub refused to open it (its answer), and when Claude tries again. */
export function refusedWhy(branch, status, message) {
  return `Claude wrote a fix, on the branch ${branch}. GitHub did not let the workflow open its pull request (${status}${message ? `: ${String(message).slice(0, 160)}` : ''}). Claude tries again in ${OPEN_AGAIN.inHours} hours.`;
}

export function updateComment(pr, checks, instructed = true) {
  return [`**Claude changed the draft fix** ([PR ${pr.number}](${pr.url})) ${instructed ? 'after an instruction from the ops dashboard' : 'in a new try'}.`, '', `${said(checks.typecheck, 'Typecheck')}; ${said(checks.tests, 'tests')}.`, '', 'Review it, then mark it Ready for review on GitHub to run CI and merge it.'].join('\n');
}

// ---- an admin's instructions (docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md) ----
//
// An issue's card on the ops dashboard has a box, "Tell Claude what to do". The watch hands what an
// admin wrote there to the same three jobs that write a draft fix: Claude starts from the draft fix
// the issue has, answers, and may change it. The answer goes back to the card through the Worker.

const NOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** As the Worker reads an address (server/userIssues.ts EMAIL): wider than `redact`. */
const ANY_ADDRESS = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** The ids in a list of instructions' ids, as the script wrote them; anything else is left out. */
/**
 * The agent team's record of an issue's fix for the Worker (server/userIssues.ts FixRecord): the gate's
 * decision, and the reasoning in Claude's words, each cut to what the Worker takes.
 */
export function fixRecord(issue, { decision, reason = null, why = null, pr = null }, fix = {}, plan = {}, vet = null, pictures = null) {
  const word = (v, max) => cut(String(v ?? '').replace(/\s+/g, ' '), max).replace(ANY_ADDRESS, '[address]') || null;
  return {
    // The screen without the change and, when there is a change, with it (base64 JPEG), as the picture job made them.
    ...(pictures?.before ? { before: pictures.before.toString('base64'), ...(pictures.after ? { after: pictures.after.toString('base64') } : {}) } : {}),
    issue, decision, reason, why: word(why, 600), pr, verdict: fix.ended ? null : fix.verdict ?? null, model: plan.model ?? null, effort: plan.effort ?? null,
    summary: word(fix.summary, 1000), cause: word(fix.cause, 600), proof: word(fix.proof, 400), review: word(vet?.why, 1000), twins: word(fix.twins, 1000),
    // The manager's card replaces the watch's first words on the dashboard (cardOf); a run with none keeps them.
    ...(fix.card && !fix.ended ? { card: fix.card } : {})
  };
}

/** The longest probe output kept: its last lines, where vitest says what passed and what failed (server/userIssues.ts PLAN_TEXT). */
export const PROBE_MAX = 6000;

/**
 * What the manager does next on an issue whose cause it did not prove yet, for the Worker (server/userIssues.ts
 * PlanRecord): `next: null` removes the plan, when the verdict is not `unconfirmed` and names no next step.
 * `probe` is what the manager's own test printed on main, in the local test world, its last PROBE_MAX characters.
 */
export function planRecord(issue, fix, probe = '', reason = null) {
  // A record that waits because the cause is not proven (also when the manager's job failed) always has a next step.
  const next = planNext(reason === 'unconfirmed' ? { ...fix, verdict: 'unconfirmed' } : fix);
  if (!next) return { issue, next: null };
  const out = String(probe ?? '').replace(new RegExp(ANY_ADDRESS.source, 'g'), '[address]').trim();
  const reads = readsOf(next.reads);
  return { issue, next: next.do, steps: next.steps || null, inHours: next.inHours, probe: out ? out.slice(-PROBE_MAX) : null, reads: reads.length ? reads : null };
}

/** The most rows of each read Claude gets in reads.json, and the longest a cell may be. */
export const READ_ROWS = 200;
export const READ_CELL = 500;

/**
 * Runs the reads the manager's last plan named, through the read gate, before Claude starts: this step holds the
 * job's OIDC token, which Claude's shell never gets (docs/production-reads.md, "The fix team's reads"). The gate
 * answers as agent_reader, read only. The answers go to Claude in <dir>/reads.json, never to the public job log,
 * which says only how many reads answered. `asker(read)` is the gate: a statement, or a log as `--logs <source>
 * name=value ...` (prod-read.mjs ask and post).
 */
export async function planReads(reads, asker = askRead) {
  const out = [];
  const cell = (v) => (typeof v === 'string' && v.length > READ_CELL ? v.slice(0, READ_CELL) + '…' : v);
  for (const sql of readsOf(reads)) {
    try {
      const a = await asker(sql);
      if (!a.ok) { out.push({ sql, error: cut(String(a.body?.error ?? `the gate answered ${a.status}`), 500) }); continue; }
      if (Array.isArray(a.body.lines)) {
        // A log: its newest lines.
        const lines = a.body.lines.slice(-READ_ROWS).map(cell);
        out.push({ sql, lines, cut: a.body.lines.length > READ_ROWS || a.body.truncated === true, login: a.body.login ?? null });
        continue;
      }
      const rows = (a.body.rows ?? []).slice(0, READ_ROWS).map((r) => r.map(cell));
      out.push({ sql, columns: a.body.columns ?? [], rows, cut: (a.body.rows ?? []).length > READ_ROWS || a.body.truncated === true, login: a.body.login ?? null });
    } catch (e) {
      out.push({ sql, error: cut(e instanceof Error ? e.message : String(e), 500) });
    }
  }
  return out;
}

/** One read of a plan through the gate: a statement, or a log (`--logs <source> name=value ...`). */
function askRead(read) {
  if (!read.startsWith('--logs ')) return askGate(read);
  return postGate(LOGS_URL, readArgs(read.split(' ')).logs);
}

/**
 * Which issues whose plan's time has come get a run of the fix jobs (docs/agent-team.md "When the cause is
 * not proven yet"): after the new issues and the instructions, before the research and the issues never
 * tried, the oldest time first, while FIX_MAX has room.
 */
export function dueToTake(due, fixes) {
  return researchToTake(due, fixes);
}

export const noteIdsOf = (raw) => (Array.isArray(raw?.ids) ? [...new Set(raw.ids.filter((i) => typeof i === 'string' && NOTE_ID.test(i)))].slice(0, 20) : []);

/**
 * Which issues with an admin's instruction get a run of the fix jobs: after the new issues, the
 * oldest instruction first, while FIX_MAX has room. Returns the issues to run and the ids of the
 * instructions those runs take; the rest wait for the next run.
 */
export function notesToTake(notes, fixes) {
  const out = { fixes: [...fixes], taken: [] };
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!isObj(n) || !ISSUE_ID.test(text(n.issue)) || out.fixes.includes(n.issue)) continue;
    const ids = noteIdsOf(n);
    if (!ids.length || out.fixes.length >= FIX_MAX) continue;
    out.fixes.push(n.issue);
    out.taken.push(...ids);
  }
  return out;
}

/**
 * Which issues the research recommends a fix for get a run of the fix jobs: after the new issues
 * and the issues with an instruction, the oldest first, while FIX_MAX has room. The rest wait.
 */
export function researchToTake(research, fixes) {
  const out = [];
  for (const id of Array.isArray(research) ? research : []) {
    if (typeof id !== 'string' || !ISSUE_ID.test(id) || fixes.includes(id) || out.includes(id)) continue;
    if (fixes.length + out.length >= FIX_MAX) break;
    out.push(id);
  }
  return out;
}

/**
 * Which open issues Claude never tried get a run of the fix jobs (docs/agent-team.md "Issues Claude
 * never tried"): last, after the new issues, the instructions and the research, the oldest first,
 * while FIX_MAX has room. The rest wait for a later run, in the same order.
 */
export function untriedToTake(untried, fixes) {
  return researchToTake(untried, fixes);
}

/** Linear's priority numbers as Linear names them. 0 is none, which the order counts as Medium. */
export const PRIORITY_NAMES = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

/**
 * Which issues that wait for the fix team get a run of the fix jobs (docs/agent-team.md "Which issue
 * Claude takes first"): the Worker's order (`ops_user_issue_order`), the most important first, after
 * the issues with an admin's instruction, while FIX_MAX has room. The rest wait for a later run, in the
 * same order. Returns the issues to run and, of them, the research's (`handed`).
 */
export function orderToTake(order, fixes) {
  const rows = (Array.isArray(order) ? order : []).filter((o) => isObj(o) && ISSUE_ID.test(text(o.issue)));
  const take = researchToTake(rows.map((o) => o.issue), fixes);
  const handed = take.filter((id) => rows.find((o) => o.issue === id)?.from === 'research');
  return { take, handed };
}

/** Why an issue has its place in the order, in a few words: "High · 12 people · 3 kinds · 40 times". */
export function whyInOrder(o) {
  const n = (v, one, many) => (Number(v) > 0 ? `${Number(v)} ${Number(v) === 1 ? one : many}` : '');
  return [o?.sent ? 'A person sent it' : '', o?.back ? 'The failure came back' : '', PRIORITY_NAMES[Number(o?.priority)] ?? PRIORITY_NAMES[0], n(o?.people, 'person', 'people'), n(o?.kinds, 'kind', 'kinds'), n(o?.places, 'place with the same mistake', 'places with the same mistake'), n(o?.times, 'time', 'times')].filter(Boolean).join(' · ');
}

/** The issues the job `follow` hands back to the fix team (its output `repairs`): ids only, at most REPAIR_MAX. */
export function repairsOf(raw) {
  let list = [];
  try {
    list = JSON.parse(String(raw ?? '[]'));
  } catch {
    return [];
  }
  return Array.isArray(list) ? [...new Set(list.filter((id) => typeof id === 'string' && ISSUE_ID.test(id)))].slice(0, REPAIR_MAX) : [];
}

/**
 * What the job `follow` wrote for an issue it hands back: the pull request, why it did not get into
 * main, and the failed jobs with the last lines of their logs. Null when there is none for the issue.
 */
export function repairOf(raw, id) {
  if (!isObj(raw) || raw.issue !== id || !Number.isInteger(raw.pr) || raw.pr < 1) return null;
  const failures = (Array.isArray(raw.failures) ? raw.failures : []).filter(isObj).slice(0, 3).map((f) => ({
    job: cut(text(f.job), 200), steps: (Array.isArray(f.steps) ? f.steps : []).map((st) => cut(text(st), 200)).slice(0, 5), log: cut(text(f.log), 12_000)
  }));
  return { pr: raw.pr, why: cut(text(raw.why), 600), failures };
}

/**
 * What the card shows under the admin's words: Claude's answer, or fixed words when it wrote none,
 * then what the workflow adds (why a change did not go on). At most the Worker's limit, no address.
 */
/**
 * Why a draft fix does not merge though the admin said "merge it", for the end of the answer on the card: '' when
 * the admin did not say it, or it merges. On LAN-220 the claimer said "merge it", Claude's answer said the fix merges
 * when its checks pass, and nothing merged: a claimed issue never merges by itself (decision of 2026-11-24).
 */
export function notMerging(notes) {
  if (notes?.saysMerge !== true || notes?.approved === true) return '';
  if (notes?.claimed === true) return 'A developer claimed this issue, so the draft fix does not merge by itself. Merge it on GitHub.';
  return 'The draft fix did not merge, because Claude did not find it ready to merge as it is. Read the answer above.';
}

/** Claude's answer without each sentence that says the fix merges: kept only when it does (notMerging). */
export function dropMergeClaims(answer) {
  return String(answer ?? '').split('\n').map((line) => line.split(/(?<=[.!?])\s+/).filter((x) => !/\b(merges?|merging|will merge)\b/i.test(x) || /\b(not|never|cannot|does not|did not)\b/i.test(x)).join(' '))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function noteAnswer(fix, result, extra = '') {
  const own = fix.answer || (result === 'changed' ? 'Claude changed the draft fix.' : result === 'answered' ? 'Claude changed nothing.' : '');
  const all = cut([own, redact(extra).replace(/\s+/g, ' ').trim()].filter(Boolean).join('\n\n'), FIX_LIMITS.answer);
  return ANY_ADDRESS.test(all) ? all.replace(/@/g, ' at ') : all;
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// ---- what Claude looks at besides the counts --------------------------------------------------------

// A problem sent from help mode can come with a screenshot and a picture, and every phone records
// how long its downloads, opens and syncs took (decisions.md 202, amended 2026-11-04). Before Claude
// judges or fixes, the step before it asks the Worker for both and keeps them in <dir>/evidence: on
// the runner only, never in a log, an artifact or a pull request.

/** At most this many phones' records in one run, and this many for a kind that is not a problem sent from help mode. */
export const EVIDENCE_PHONES = 12;
export const PHONES_PER_KIND = 2;
const FEEDBACK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTALL_ID = /^[A-Za-z0-9_.-]{1,64}$/;
const JPEG = [0xff, 0xd8, 0xff];

/** What to ask for: each problem's pictures and phone first, then a few phones of every other kind. */
export function evidencePlan(kinds) {
  const media = [];
  const phones = new Map();
  const phone = (installId, at) => {
    if (INSTALL_ID.test(installId ?? '') && !phones.has(installId) && phones.size < EVIDENCE_PHONES) phones.set(installId, at ?? null);
  };
  for (const k of kinds) {
    const f = k.feedback;
    if (!f) continue;
    if ((f.screenshot || f.picture) && FEEDBACK_ID.test(f.id ?? '')) media.push(f.id);
    phone(f.installId, f.at);
  }
  for (const k of kinds) if (!k.feedback) for (const i of (k.installIds ?? []).slice(0, PHONES_PER_KIND)) phone(i, k.lastAt);
  return { media, phones: [...phones].map(([installId, at]) => ({ installId, at })) };
}

const sum = (records, field) => records.reduce((n, r) => n + (Number(r.n?.[field]) || 0), 0);
const secs = (ms) => (ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
const mb = (bytes) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const FAILS = ['failOffline', 'failHttp4xx', 'failHttp5xx', 'failHash', 'failDisk', 'failOther', 'failAuth', 'failNotFound', 'failTooLarge', 'failBadDigest', 'failGone'];
const AUDIO = ['plays', 'playFail', 'playNotHere', 'streamFail', 'takes', 'startFail', 'stopFail', 'saveFail', 'encodeFail', 'interrupted'];

/**
 * A phone's records in the half hour before a time, in a few lines for a person: the phone, its
 * build, its downloads and uploads (how many, how big, how long each took), plays and recordings,
 * opens and syncs, its disk. Numbers from the records only: written here, never by Claude.
 */
export function phoneFacts(phone, at) {
  const end = Date.parse(at ?? '') || Date.parse(phone.to);
  const recent = (phone.records ?? []).filter((r) => {
    const t = Date.parse(r.at);
    return t <= end + 60_000 && t > end - 30 * 60_000;
  });
  const p = phone.phone ?? {};
  const lines = [`${[p.model, p.os && `${p.os}${p.osVersion ? ` ${p.osVersion}` : ''}`].filter(Boolean).join(', ') || 'phone ?'} · ${phone.build}`];
  const transfers = new Map();
  for (const r of recent.filter((r) => r.kind === 'transfer')) {
    const key = `${r.t?.dir === 'up' ? 'up' : 'down'} ${r.t?.src ?? '?'}`;
    transfers.set(key, [...(transfers.get(key) ?? []), r]);
  }
  for (const [key, rs] of transfers) {
    const [dir, src] = key.split(' ');
    const count = sum(rs, 'count');
    const failed = FAILS.reduce((n, f) => n + sum(rs, f), 0);
    const done = count - failed;
    const ms = sum(rs, 'ms');
    const max = Math.max(0, ...rs.map((r) => Number(r.n?.maxMs) || 0));
    lines.push(`${dir === 'up' ? 'Uploads' : 'Downloads'} (${src}): ${plural(count, 'file')}${done > 0 ? `, ${mb(sum(rs, 'bytes'))}` : ''}${count ? `, ${secs(ms / count)} each on average, slowest ${secs(max)}` : ''}${failed ? `, ${failed} failed (${FAILS.filter((f) => sum(rs, f)).map((f) => `${f} ${sum(rs, f)}`).join(', ')})` : ''}`);
  }
  const audio = recent.filter((r) => r.kind === 'audio');
  const counts = AUDIO.filter((f) => sum(audio, f)).map((f) => `${f} ${sum(audio, f)}`);
  if (counts.length) lines.push(`Audio: ${counts.join(', ')}`);
  // How long plays waited for their first sound (decisions.md 182, amended 2026-11-04).
  const waits = sum(audio, 'waits');
  if (waits) lines.push(`Plays waited for sound: ${secs(sum(audio, 'waitMs') / waits)} on average, longest ${secs(Math.max(0, ...audio.map((r) => Number(r.n?.maxWaitMs) || 0)))} (${plural(waits, 'play')})`);
  // Where the longest wait went (LAN-323): the server's link, the even-loudness copy, the player loading the file, and the app's own work holding the page.
  const longest = audio.reduce((best, r) => (Number(r.n?.maxWaitMs) || 0) > (Number(best?.n?.maxWaitMs) || 0) ? r : best, null);
  if (longest && longest.n?.maxWaitLoadMs !== undefined) {
    const n = longest.n;
    lines.push(`Longest wait, in parts: ${n.maxWaitStreamed ? 'streamed from the server' : 'file on the device'}, link ${secs(Number(n.maxWaitLinkMs) || 0)}, copy ${secs(Number(n.maxWaitCopyMs) || 0)}, player loading ${secs(Number(n.maxWaitLoadMs) || 0)}; the app's own work held the page at most ${secs(Number(n.maxWaitBusyMs) || 0)} at a time`);
  }
  const streamWaits = sum(audio, 'streamWaits');
  if (streamWaits) lines.push(`Streamed plays waited for sound: ${secs(sum(audio, 'streamWaitMs') / streamWaits)} on average (${plural(streamWaits, 'play')})`);
  for (const kind of ['open', 'sync', 'snapshot', 'checkpoint', 'fill']) {
    const rs = recent.filter((r) => r.kind === kind && Number.isFinite(Number(r.n?.ms)));
    if (rs.length) lines.push(`${kind[0].toUpperCase()}${kind.slice(1)}: ${plural(rs.length, 'time')}, slowest ${secs(Math.max(...rs.map((r) => Number(r.n.ms))))}`);
  }
  const errors = recent.filter((r) => r.kind === 'error' || r.kind === 'expected').length;
  if (errors) lines.push(`Errors: ${errors}`);
  const device = (phone.records ?? []).find((r) => r.kind === 'device' && Date.parse(r.at) <= end + 60_000);
  if (device) {
    const n = device.n ?? {};
    const parts = [n.freeDiskMb !== undefined && `${n.freeDiskMb} MB free${n.totalDiskMb ? ` of ${n.totalDiskMb} MB` : ''}`, n.blobsWanted !== undefined && `${n.blobsWanted} files wanted`,
      n.dbMb !== undefined && `database ${n.dbMb} MB`, n.uploadsWaiting && `${n.uploadsWaiting} uploads waiting`].filter(Boolean);
    if (parts.length) lines.push(`Disk, ${when(device.at)}: ${parts.join(', ')}`);
  }
  if (lines.length === 1) lines.push('No downloads, plays, opens, syncs or errors recorded in the half hour before it.');
  return lines;
}

/** The ids and words of what was sent, which a draft fix in this public repository must never carry. */
export function privateOf(description) {
  const text = String(description ?? '');
  const feedback = keysIn(text).filter((k) => k.startsWith('feedback:')).map((k) => k.slice('feedback:'.length)).filter((i) => FEEDBACK_ID.test(i));
  const installs = new Set();
  let inPhones = false;
  for (const line of text.split('\n')) {
    if (/Phones that hit it/.test(line)) { inPhones = true; continue; }
    const m = /^[-*] ([A-Za-z0-9_.-]{8,64})$/.exec(line.trim());
    if (inPhones && m) installs.add(m[1]);
    else if (inPhones && line.trim()) inPhones = false;
  }
  const words = quotedBySomeone(text).filter((l) => l.length >= 20);
  return { feedback, installs: [...installs], ids: [...new Set([...feedback, ...installs])], words };
}

/**
 * The quoted lines of a description ("> ..."), but not an ops dashboard line's own words, which the
 * dashboard's code wrote (factsOf: under "**The ops dashboard shows: ...**"): Claude's answer on such an
 * issue names the same build or job, and was dropped as if it carried what a person sent (LAN-312, 2026-11-22).
 */
export function quotedBySomeone(description) {
  const out = [];
  let ops = false;
  for (const line of String(description ?? '').split('\n')) {
    if (line.startsWith('>')) {
      // A bare ">" keeps a quote going: it is no header, so it does not end an ops line's quote.
      if (!ops && line.startsWith('> ')) out.push(line.slice(2).trim());
      continue;
    }
    if (line.trim()) ops = line.startsWith('**The ops dashboard shows: ');
  }
  return out;
}

/** Whether some text carries an id or six words in a row of what was sent (case and spacing aside). */
/** The changes in Linear whose words of Claude's (a title, a comment) carry nothing of what was sent. */
export function linearKept(changes, priv) {
  return (changes ?? []).filter((c) => !leaks([c.title, c.comment].filter(Boolean).join('\n'), priv));
}

export function leaks(text, priv) {
  const flat = (s) => String(s).toLowerCase().replace(/\s+/g, ' ');
  const t = flat(text);
  if ((priv.ids ?? []).some((id) => t.includes(id.toLowerCase()))) return true;
  for (const line of priv.words ?? []) {
    const w = flat(line).split(' ').filter(Boolean);
    for (let i = 0; i + 6 <= w.length; i += 1) {
      const run = w.slice(i, i + 6).join(' ');
      if (run.length >= 25 && t.includes(run)) return true;
    }
    if (w.length < 6 && t.includes(flat(line).trim())) return true;
  }
  return false;
}

// ---- Linear -----------------------------------------------------------------------------------------

/** A Linear call that failed, by its code and a short message: never what was sent. */
export class LinearError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LinearError';
  }
}

export function linearClient(key, fetchImpl = fetch) {
  async function gql(query, variables = {}) {
    const res = await fetchImpl('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: key },
      body: JSON.stringify({ query, variables })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.errors || !json.data) {
      const e = json.errors?.[0];
      throw new LinearError(`Linear ${e?.extensions?.code ?? res.status}: ${String(e?.message ?? '').slice(0, 200)}`);
    }
    return json.data;
  }
  return {
    /** The team's id and the User issue label's, made when missing. */
    async team() {
      const data = await gql(`query($key: String!, $label: String!) {
        teams(filter: { key: { eq: $key } }) { nodes { id } }
        issueLabels(filter: { name: { eq: $label } }) { nodes { id team { key } } } }`, { key: TEAM_KEY, label: LABEL });
      const teamId = data.teams.nodes[0]?.id;
      if (!teamId) throw new LinearError(`Linear: no team ${TEAM_KEY}`);
      let labelId = data.issueLabels.nodes.find((l) => !l.team || l.team.key === TEAM_KEY)?.id;
      if (!labelId) {
        const made = await gql(`mutation($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { issueLabel { id } } }`, {
          input: { teamId, name: LABEL, color: '#EB5757', description: 'Filed by the watch for user issues (docs/diagnostics.md)' }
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

// ---- the two steps ------------------------------------------------------------------------------

async function oidcToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !bearer) throw new Error('No GitHub OIDC token here: this runs only in user-issues.yml, with id-token: write.');
  const res = await fetch(`${url}&audience=${encodeURIComponent(AUDIENCE)}`, { headers: { authorization: `bearer ${bearer}` } });
  if (!res.ok) throw new Error(`GitHub OIDC token: HTTP ${res.status}`);
  return (await res.json()).value;
}

export async function call(method, body, query = '') {
  const res = await fetch(`${API}${query}`, {
    method,
    headers: { authorization: `Bearer ${await oidcToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const answer = await res.text();
  // The Worker's errors are fixed words; never a person's.
  if (!res.ok) throw new Error(`${method} ${API}: HTTP ${res.status} ${answer.slice(0, 300)}`);
  return JSON.parse(answer);
}

/** One thing to look at, or null when the Worker has none (404). */
async function ask(query) {
  try {
    return await call('GET', undefined, query);
  } catch (e) {
    if (/HTTP 404/.test(e instanceof Error ? e.message : '')) return null;
    throw e;
  }
}

/**
 * Asks the Worker for what the plan names and keeps it in <dir>/evidence, where Claude reads it:
 * the pictures as JPEG files, each phone's build and records as JSON. What could not be had is
 * left out and said in the log by its kind only. Returns where each went.
 */
export async function fetchEvidence(dir, plan, at = ask) {
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const media = {};
  for (const id of plan.media) {
    media[id] = { screenshot: null, picture: null };
    try {
      const m = await at(`?media=${id}`);
      for (const part of ['screenshot', 'picture']) {
        const bytes = m?.[part] ? Buffer.from(m[part], 'base64') : null;
        if (!bytes || bytes.length < 3 || JPEG.some((b, i) => bytes[i] !== b)) continue;
        const path = join(out, `${id}-${part}.jpg`);
        writeFileSync(path, bytes);
        media[id][part] = path;
      }
    } catch (e) {
      console.log(`evidence: no pictures for a problem sent from help mode (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    }
  }
  const phones = {};
  for (const { installId, at: time } of plan.phones) {
    try {
      const phone = await at(`?phone=${encodeURIComponent(installId)}${time ? `&at=${encodeURIComponent(time)}` : ''}`);
      if (!phone) continue;
      const path = join(out, `phone-${installId}.json`);
      writeFileSync(path, JSON.stringify(phone, null, 2));
      phones[installId] = { path, phone };
    } catch (e) {
      console.log(`evidence: no records for a phone (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    }
  }
  const pictures = Object.values(media).filter((m) => m.screenshot || m.picture).length;
  console.log(`evidence: pictures for ${pictures} of ${plan.media.length} problems, records for ${Object.keys(phones).length} of ${plan.phones.length} phones`);
  return { media, phones };
}

/** Each kind with where its pictures and phones' records are, and the phone's numbers for a problem sent from help mode. */
export function withEvidence(kinds, got) {
  return kinds.map((k) => {
    const installs = k.feedback ? [k.feedback.installId] : (k.installIds ?? []).slice(0, PHONES_PER_KIND);
    const phones = installs.filter((i) => got.phones[i]).map((i) => got.phones[i].path);
    const m = k.feedback ? got.media[k.feedback.id] : null;
    const evidence = { screenshot: m?.screenshot ?? null, picture: m?.picture ?? null, phones };
    const facts = k.feedback && got.phones[k.feedback.installId] ? phoneFacts(got.phones[k.feedback.installId].phone, k.feedback.at) : null;
    return { ...k, evidence, ...(facts ? { phoneFacts: facts } : {}) };
  });
}

// ---- the logs of the moment (docs/agent-team.md "The logs of the moment") ------------------------

/** How many kinds one run saves logs for (server/userIssues.ts SAVED_LOGS_MAX.kinds), and how many go in one POST (under 512 KB). */
export const LOGS_KINDS = 20;
export const LOGS_BATCH = 8;
/** How far back the reads of the moment look, in minutes; a kind's own search looks back the day the Worker logs keep. */
export const LOGS_MINUTES = 120;
export const LOGS_DAY = 1440;

/** The reads every kind of one run shares: the errors and warnings of every Worker, and Supabase's errors, of the last 2 hours. */
export const MOMENT_READS = [
  { source: 'worker-logs', level: 'error', minutes: LOGS_MINUTES, limit: 100 },
  { source: 'worker-logs', level: 'warn', minutes: LOGS_MINUTES, limit: 60 },
  { source: 'supabase-logs', query: 'postgres-errors', minutes: LOGS_MINUTES },
  { source: 'supabase-logs', query: 'http-errors', minutes: LOGS_MINUTES }
];

/** A word the Worker logs use for a kind, to search a day of them: a server job's name, a Worker route. Null for the rest. */
export function logsSearchOf(key) {
  const [family, first] = String(key ?? '').split(':');
  if (family === 'job' && /^[a-z0-9_]{2,60}$/i.test(first ?? '')) return first;
  if (family === 'worker' && /^[A-Za-z0-9_/.-]{2,80}$/.test(first ?? '')) return first;
  return null;
}

/**
 * Which kinds get their logs saved this run, and why: first the open issues whose failure is there again
 * (`back`, at most 10 a run, ops_user_issue_back), then the kinds the watch hands to Claude (`new`), while
 * LOGS_KINDS has room.
 */
export function logsPlan(watch) {
  const out = [];
  for (const b of Array.isArray(watch?.back) ? watch.back : []) {
    if (!isObj(b) || !KEY.test(text(b.key)) || out.some((o) => o.key === b.key)) continue;
    out.push({ key: b.key, why: 'back', issue: ISSUE_ID.test(text(b.issue)) ? b.issue : null, server: isObj(b.server) ? b.server : null });
  }
  for (const k of Array.isArray(watch?.look) ? watch.look : []) {
    if (!isObj(k) || !KEY.test(text(k.key)) || out.some((o) => o.key === k.key)) continue;
    // Handed again because it is there after its issue closed: the failure came back, and once Claude opens the
    // issue again the fix team takes it first, while its logs are fresh (ops_user_issue_order, 2026-11-26).
    const back = isObj(k.before) && k.before.verdict === 'fixed' && Boolean(k.before.closedAt) && ISSUE_ID.test(text(k.before.issue));
    out.push({ key: k.key, why: back ? 'back' : 'new', issue: back ? k.before.issue : null, server: isObj(k.server) ? k.server : null });
  }
  return out.slice(0, LOGS_KINDS);
}

/** A Workers Build line's key: its Worker's name (apps/admin/src/sources/cloudflare.ts worker-build-failed). */
export const BUILD_LINE = /^ops:worker-build-failed:([A-Za-z0-9_-]{1,63})$/;

/**
 * A failed Workers Build's own reads: the Worker's latest builds, then the log of the newest one when it failed.
 * The log says why (2026-11-26: "a build token that belongs to a user who has left your organization"), where no
 * Worker log does. `ask(read)` answers a saved read (savedRead). None for any other kind.
 */
export async function buildReads(key, ask) {
  const m = BUILD_LINE.exec(String(key ?? ''));
  if (!m) return [];
  const builds = await ask({ source: 'worker-builds', worker: m[1], limit: 5 });
  const newest = builds.lines.map((l) => String(l).split('\t')).find((c) => c[0] === m[1]);
  const id = newest && newest[2] === 'fail' && /^[0-9a-f-]{36}$/i.test(newest[5] ?? '') ? newest[5] : null;
  return id ? [builds, await ask({ source: 'worker-build-log', build: id })] : [builds];
}

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi;
const PHONE_NUMBER = /\+\d[\d ().-]{6,}\d/g;

/** A log line with personal data out once more (the log gate already did it for agent_reader; server/userIssues.ts maskLogLine does it a third time). */
export const maskLine = (line) => redact(String(line ?? ''))
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]')
  .replace(/\bbearer\s+[^\s"',}]+/gi, 'Bearer [hidden]')
  .replace(IPV4, '[ip]').replace(IPV6, '[ip]').replace(PHONE_NUMBER, '[number]');

/** A read as words a person reads in a saved log: `worker-logs level=error minutes=120`. */
export const askOf = (read) => Object.entries(read).map(([k, v]) => (k === 'source' ? v : `${k}=${v}`)).join(' ');

/** One answer of the log gate as a saved read: its lines masked, or the gate's error in `note`. */
export function savedRead(read, answer) {
  if (!answer?.ok || !Array.isArray(answer.body?.lines)) {
    return { source: read.source, ask: askOf(read), note: cut(`No lines: ${String(answer?.body?.error ?? `the gate answered ${answer?.status ?? '?'}`)}`, 300), lines: [] };
  }
  const lines = answer.body.lines.map(maskLine);
  const note = [answer.body.note, answer.body.truncated ? 'the newest only' : ''].filter(Boolean).join(' ');
  return { source: read.source, ask: askOf(read), note: note ? cut(note, 300) : null, lines };
}

/**
 * The saved logs of one kind: what the watch knows of its failure now (a server job's last run and error
 * class, an ops line's words: the error text), the reads every kind shares, and a day of the Worker logs that
 * name it.
 */
export function kindLogs(entry, shared, own) {
  const facts = entry.server ? [{ source: 'watch', ask: 'what the watch saw', note: null, lines: JSON.stringify(entry.server, null, 1).split('\n').map(maskLine) }] : [];
  return { key: entry.key, why: entry.why, logs: [...facts, ...shared, ...(Array.isArray(own) ? own : own ? [own] : [])] };
}

/**
 * Reads the logs of the moment through the log gate, as agent_reader, for each kind of logsPlan(watch), and
 * hands them to the Worker to keep with the kind (ops.user_issue_logs). The kinds Claude looks at now get
 * their file in <dir>/evidence. The job log says only counts and keys. `gate(url, read)` is prod-read.mjs post;
 * `send(batch)` the Worker's door.
 */
export async function saveLogs(dir, watch, { gate = postGate, send = (logs) => call('POST', { runUrl: runUrl(process.env), logs }, '?logs=1'), now = () => new Date() } = {}) {
  const plan = logsPlan(watch);
  if (!plan.length) return { watch, saved: 0, back: 0 };
  const ask = async (read) => {
    try {
      return savedRead(read, await gate(LOGS_URL, read));
    } catch (e) {
      return savedRead(read, { ok: false, status: 0, body: { error: e instanceof Error ? e.message : String(e) } });
    }
  };
  const shared = [];
  for (const read of MOMENT_READS) shared.push(await ask(read));
  const at = now().toISOString();
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const kept = [];
  for (const [n, entry] of plan.entries()) {
    const word = logsSearchOf(entry.key);
    const own = [...(word ? [await ask({ source: 'worker-logs', search: word, minutes: LOGS_DAY, limit: 100 })] : []), ...await buildReads(entry.key, ask)];
    const logs = kindLogs(entry, shared, own);
    const path = join(out, `logs-${n}.json`);
    writeFileSync(path, JSON.stringify({ ...logs, at }, null, 2));
    kept.push({ ...logs, path });
  }
  let saved = 0;
  for (let i = 0; i < kept.length; i += LOGS_BATCH) {
    try {
      const done = await send(kept.slice(i, i + LOGS_BATCH).map(({ path, ...l }) => l));
      saved += Number(done?.saved) || 0;
    } catch (e) {
      console.log(`::warning::logs not kept for ${kept.slice(i, i + LOGS_BATCH).map((l) => l.key).join(', ')} (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    }
  }
  const lines = shared.reduce((a, r) => a + r.lines.length, 0);
  console.log(`logs of the moment: ${lines} shared lines from ${shared.filter((r) => r.lines.length).length} of ${shared.length} reads; kept for ${saved} of ${kept.length} kinds`);
  for (const l of kept) console.log(`logs kept: ${l.key} (${l.why}${l.why === 'back' ? `, ${plan.find((p) => p.key === l.key)?.issue ?? '?'}` : ''})`);
  const paths = new Map(kept.map((l) => [l.key, l.path]));
  const back = kept.filter((l) => l.why === 'back').length;
  const look = (watch.look ?? []).map((k) => (paths.has(k.key) ? { ...k, evidence: { ...(k.evidence ?? {}), logs: paths.get(k.key) } } : k));
  return { watch: { ...watch, look, logsBack: saved && back ? back : 0 }, saved, back };
}

/** The logs the watch kept for an issue's kinds, in <dir>/evidence/logs-kept.json for Claude; the path, or null when there are none. */
async function keptLogs(dir, id) {
  const kept = await ask(`?logs=${id}`).catch((e) => {
    console.log(`${id}: no kept logs read (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    return null;
  });
  if (!Array.isArray(kept) || !kept.length) {
    console.log(`${id}: the watch kept no logs for it`);
    return null;
  }
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const path = join(out, 'logs-kept.json');
  writeFileSync(path, JSON.stringify(kept, null, 2));
  console.log(`${id}: ${plural(kept.length, 'save')} of the logs of the moment, the newest ${when(kept[0]?.at)}, in logs-kept.json for Claude`);
  return path;
}

async function captureLogs(dir) {
  const path = join(dir, 'watch.json');
  const watch = readJson(path);
  const got = await saveLogs(dir, watch);
  writeFileSync(path, JSON.stringify(got.watch, null, 2));
  output({ logs: got.saved, back: got.watch.logsBack ?? 0 });
}

function linearKey() {
  const key = process.env.LINEAR_API_KEY;
  if (!key) throw new Error('No LINEAR_API_KEY: the watch cannot tell anyone. It is a repository secret (docs/diagnostics.md "The watch for user issues").');
  return key;
}

function output(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
  else console.log(lines);
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const headSha = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

async function fetchWatch(dir) {
  mkdirSync(dir, { recursive: true });
  let watch = await call('GET');
  // Issues closed in Linear are closed for the watch before anything is looked at, so a fixed
  // problem is neither commented on as grown nor handed to Claude.
  if (watch.issues?.length) {
    const read = await linearClient(linearKey()).states(watch.issues.map((i) => i.issue));
    const states = statesToSend(watch.issues, read, gitMerges());
    // Each open issue's priority, for the order the fix team takes them (docs/agent-team.md "Which issue Claude takes first").
    const priorities = prioritiesToSend(watch.issues, read);
    if (states.length || priorities.length) {
      const done = await call('POST', { sha: headSha(), runUrl: runUrl(process.env), looked: [], grew: [], states, priorities });
      for (const s of states) console.log(`${s.issue} is ${s.state} in Linear: ${s.closed ? `closed for the watch${s.fixedBy ? `, fixed by PR ${s.fixedBy}` : ''}` : 'open'}`);
      console.log(`told the Worker: ${done.closed} closed, ${done.reopened} open again`);
      watch = await call('GET');
    }
  }
  if (watch.look.length) watch = { ...watch, look: withEvidence(watch.look, await fetchEvidence(dir, evidencePlan(watch.look))) };
  writeFileSync(join(dir, 'watch.json'), JSON.stringify(watch, null, 2));
  const busy = watch.look.length > 0 || watch.grew.length > 0;
  const issues = busy ? await linearClient(linearKey()).issues(new Date(Date.now() - LINEAR_DAYS * 86_400_000).toISOString()) : [];
  writeFileSync(join(dir, 'linear.json'), JSON.stringify({ issues }, null, 2));
  const notes = Array.isArray(watch.notes) ? watch.notes.length : 0;
  const research = Array.isArray(watch.research) ? watch.research.length : 0;
  const untried = Array.isArray(watch.untried) ? watch.untried.length : 0;
  // Every issue that waits for the fix team (ops_user_issue_order), or before its migration the plans whose time came:
  // the step `file` must run for them too, also when nothing is new (docs/agent-team.md "Which issue Claude takes first").
  const waiting = Array.isArray(watch.order) ? watch.order.length : Array.isArray(watch.due) ? watch.due.length : 0;
  // The open issues whose failure is there again now: the next step saves their logs (docs/agent-team.md "The logs of the moment").
  const back = Array.isArray(watch.back) ? watch.back.length : 0;
  output({ look: watch.look.length, grew: watch.grew.length, notes, research, untried, waiting, back });
  if (back) console.log(`watch: the failure of ${back} open issue kinds is there again now: ${watch.back.map((b) => `${b.key} (${b.issue})`).join(', ')}`);
  if (waiting) console.log(`watch: ${waiting} issues wait in the order for the fix team`);
  if (untried) console.log(`watch: ${untried} open issues Claude never tried wait for room in the fix jobs`);
  if (research) console.log(`watch: the research recommends a fix for ${research} issues that the fix team did not get yet`);
  if (notes) console.log(`watch: ${notes} issues have an admin's instruction from the ops dashboard`);
  const sent = watch.look.filter((k) => k.family === 'feedback').length;
  console.log(`watch: ${watch.active} kinds seen in 7 days; ${watch.look.length} to look at (${sent} sent from help mode), ${watch.grew.length} filed ones grew${busy ? `; ${issues.length} issues from Linear` : ''}`);
}

async function file(dir) {
  const watch = readJson(join(dir, 'watch.json'));
  const linear = readJson(join(dir, 'linear.json'));
  const path = join(dir, 'decisions.json');
  if (watch.look.length && !existsSync(path)) throw new Error('Claude wrote no decisions.json; the kinds come back next run.');
  const plan = checkDecisions(watch.look.length ? readJson(path) : {}, watch, linear);
  for (const d of plan.dropped) console.log(`::warning::decisions.json ${d}`);
  if (plan.undecided.length) console.log(`::warning::${plan.undecided.length} kinds got no verdict and come back next run`);

  const api = linearClient(linearKey());
  const run = runUrl(process.env);
  const kindOf = new Map(watch.look.map((k) => [k.key, k]));
  const looked = [];
  const grew = [];
  // The closed issues this run opens again in Linear, for the Worker to keep open on the dashboard at once.
  const opened = [];
  let failed = 0;
  const assigneeId = process.env.USER_ISSUES_ASSIGNEE || undefined;
  const team = plan.file.length ? await api.team() : null;
  const merges = plan.fixed.length ? gitMerges() : null;
  // Every issue this run filed; they wait in the order with the others (orderToTake).
  const fixes = [];
  const priorities = [];
  const plans = {};
  const diagrams = [];

  for (const f of plan.file) {
    const kinds = f.keys.map((k) => kindOf.get(k));
    const input = { teamId: team.teamId, labelIds: [team.labelId], title: `${PREFIX}${f.title}`, description: issueDescription(f, kinds, run), priority: f.priority };
    try {
      let issue;
      try {
        issue = await api.create({ ...input, ...(assigneeId ? { assigneeId } : {}) });
      } catch (e) {
        if (!assigneeId) throw e;
        // A wrong assignee must not stop the alert: filed unassigned, and said.
        console.log(`::warning::could not assign to USER_ISSUES_ASSIGNEE (${e instanceof Error ? e.message : e}); filing unassigned`);
        issue = await api.create(input);
      }
      for (const k of kinds) looked.push(lookedOf(k, 'filed', issue, null, { title: f.title, context: f.context, problem: f.problem, known: f.known, solution: f.solution }));
      fixes.push(issue.identifier);
      priorities.push({ issue: issue.identifier, priority: f.priority });
      plans[issue.identifier] = f.manager;
      if (f.steps) diagrams.push({ issue: issue.identifier, steps: f.steps });
      console.log(`filed ${issue.identifier}, priority ${f.priority}: ${f.keys.join(', ')}`);
    } catch (e) {
      failed += 1;
      console.log(`::error::could not file ${f.keys.join(', ')}: ${e instanceof Error ? e.message : e}`);
    }
  }

  for (const k of plan.known) {
    const kinds = k.keys.map((key) => kindOf.get(key));
    try {
      const issue = await api.issue(k.issue);
      if (!issue) {
        console.log(`::warning::${k.issue} is not in Linear; ${k.keys.join(', ')} come back next run`);
        continue;
      }
      await api.comment(issue.id, knownComment(k, kinds, run));
      // Pointed to again after it closed: the problem shows again, so it is open again, with every kind of it
      // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
      const reopen = isClosed(issue.state);
      if (reopen) {
        const state = openState(issue.identifier, await api.reopen(issue.id));
        // The Worker takes each issue's state once.
        if (!opened.some((o) => o.issue === state.issue)) opened.push(state);
      }
      for (const kind of kinds) looked.push(lookedOf(kind, 'known', issue, null, { context: k.context, problem: k.problem, known: k.known, solution: k.solution }));
      console.log(`known ${issue.identifier}${reopen ? ', reopened' : ''}: ${k.keys.join(', ')}`);
    } catch (e) {
      failed += 1;
      console.log(`::error::could not comment on ${k.issue}: ${e instanceof Error ? e.message : e}`);
    }
  }

  for (const x of plan.noise) looked.push(lookedOf(kindOf.get(x.key), 'noise', null, x.note));
  if (plan.noise.length) console.log(`noise: ${plan.noise.map((x) => x.key).join(', ')}`);

  // Already fixed by a pull request on main: nothing filed. A closed issue's kind keeps its issue.
  for (const x of plan.fixed) {
    const fixedAt = merges.at(x.pr);
    if (!fixedAt) {
      console.log(`::warning::PR ${x.pr} is not a merge into main in this checkout; ${x.keys.join(', ')} come back next run`);
      continue;
    }
    for (const key of x.keys) {
      const kind = kindOf.get(key);
      const closed = kind.before?.verdict === 'fixed' && kind.before.issue ? { identifier: kind.before.issue, url: kind.before.issueUrl } : null;
      looked.push(lookedOf(kind, 'fixed', closed, x.note, { title: x.title, fixedBy: x.pr, fixedAt }));
    }
    console.log(`fixed by PR ${x.pr}: ${x.keys.join(', ')}`);
  }

  const byIssue = new Map();
  for (const g of watch.grew) byIssue.set(g.issue, [...(byIssue.get(g.issue) ?? []), g]);
  for (const [id, grown] of byIssue) {
    try {
      const issue = await api.issue(id);
      if (!issue) {
        console.log(`::warning::${id} is not in Linear any more`);
        continue;
      }
      await api.comment(issue.id, grewComment(grown, issue.state, run));
      for (const g of grown) grew.push({ key: g.key, people: g.people, count: g.count });
      console.log(`grew ${id}: ${grown.map((g) => `${g.key} ${g.peopleBefore} -> ${g.people} people`).join(', ')}`);
    } catch (e) {
      failed += 1;
      console.log(`::error::could not comment on ${id}: ${e instanceof Error ? e.message : e}`);
    }
  }

  // The open issues whose failure came back and whose logs the step before kept: one comment each.
  const backIssues = new Map();
  if (Number(watch.logsBack) > 0) for (const b of Array.isArray(watch.back) ? watch.back : []) if (ISSUE_ID.test(text(b?.issue)) && KEY.test(text(b?.key))) backIssues.set(b.issue, [...(backIssues.get(b.issue) ?? []), b.key]);
  for (const [id, keys] of backIssues) {
    try {
      const issue = await api.issue(id);
      if (!issue) continue;
      await api.comment(issue.id, backComment(keys, watch.asOf, run));
      console.log(`back ${id}: ${keys.join(', ')}`);
    } catch (e) {
      console.log(`::warning::could not comment on ${id}: ${e instanceof Error ? e.message : e}`);
    }
  }

  // Which issues the fix jobs get: the instructions, then the order (docs/agent-team.md "Which issue Claude takes first").
  // In mode off the team writes no fix and reads no instruction (scripts/agent-team.mjs MODES).
  // Without its own Claude token (AGENT_TEAM_CLAUDE_TOKEN, docs/agent-team.md) the team does nothing, as when off.
  const noToken = process.env.HAS_TEAM_TOKEN !== 'true';
  const off = modeHere() === 'off' || noToken;
  if (off) console.log(noToken ? 'the agent team has no AGENT_TEAM_CLAUDE_TOKEN: no fix is written, and instructions wait' : 'the agent team is off: no fix is written');
  // An admin's instruction on a closed issue opens it again in Linear first: the person wants work on it
  // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
  for (const id of closedWithNotes(watch, opened)) {
    try {
      const issue = await api.issue(id);
      if (!issue || !isClosed(issue.state)) continue;
      opened.push(openState(issue.identifier, await api.reopen(issue.id)));
      await api.comment(issue.id, noteReopenComment(run));
      console.log(`reopened ${id}: an admin's instruction from the ops dashboard waits on it`);
    } catch (e) {
      console.log(`::warning::could not open ${id} again: ${e instanceof Error ? e.message : e}`);
    }
  }
  // An admin's instruction goes first (docs/agent-team.md "Which issue Claude takes first").
  const noted = off ? { fixes: [], taken: [] } : notesToTake(watch.notes, []);
  // What was done goes back first, also when some of it failed, so it is not done twice: then the new issues are in the order.
  if (looked.length || grew.length || opened.length || noted.taken.length || diagrams.length || priorities.length) {
    const done = await call('POST', { sha: headSha(), runUrl: run, looked, grew, states: opened, notes: noted.taken.map((n) => ({ id: n, taken: true })), diagrams, priorities });
    console.log(`told the Worker: ${done.looked} kinds looked at, ${done.grew} grown${noted.taken.length ? `, ${done.taken ?? 0} instructions taken` : ''}`);
  }
  // Then every issue that waits for the fix team, the most important first: the new ones, the plans whose
  // time came, the research's and the ones Claude never tried (ops_user_issue_order).
  let order = off ? null : Array.isArray(watch.order) ? watch.order : null;
  // Read again after new issues, or after the step before saved the logs of a failure that came back: those go first now.
  if (order && (fixes.length || Number(watch.logsBack) > 0)) {
    order = await call('GET').then((w) => (Array.isArray(w.order) ? w.order : null)).catch((e) => {
      console.log(`::warning::could not read the order again (${e instanceof Error ? e.message : e}); the new issues go first`);
      return null;
    });
  }
  let handed = [];
  if (order) {
    const got = orderToTake(order, noted.fixes);
    noted.fixes.push(...got.take);
    handed = got.handed;
    for (const id of got.take) {
      const o = order.find((x) => x.issue === id);
      console.log(`${id}: number ${order.indexOf(o) + 1} of ${order.length} in the order (${o.from}): ${whyInOrder(o)}`);
    }
  } else if (!off) {
    // Before the order's migration is there, or when it could not be read: as before, the new issues first,
    // then the instructions, the plans whose time came, the research's and the issues never tried, each the oldest first.
    const start = fixes.slice(0, FIX_MAX);
    const before = notesToTake(watch.notes, start);
    noted.fixes.splice(0, noted.fixes.length, ...before.fixes);
    const due = dueToTake(watch.due, noted.fixes);
    noted.fixes.push(...due);
    handed = researchToTake(watch.research, noted.fixes);
    noted.fixes.push(...handed);
    noted.fixes.push(...untriedToTake(watch.untried, noted.fixes));
  }
  // First, the team's pull requests that did not get into main and that the job `follow` hands back
  // for a change (docs/agent-team.md "When a fix does not get into main"). They have room of their own.
  const repairs = off ? [] : repairsOf(process.env.REPAIRS).filter((id) => !noted.fixes.includes(id));
  noted.fixes.unshift(...repairs);
  if (repairs.length) console.log(`${repairs.join(', ')}: back to the fix team, since the pull request did not get into main`);
  // Every issue the fix jobs get this run, so the dashboard knows when Claude started on it.
  const tried = noted.fixes.slice(0, 10);
  if (handed.length || tried.length) {
    await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: [], handed, tried });
    console.log(`told the Worker: ${tried.join(', ')} handed to the fix team${handed.length ? `, ${handed.join(', ')} from the research` : ''}`);
  }
  // The new issues Claude writes a draft fix for, and the issues with an instruction, in the jobs after this one.
  output({ fixes: JSON.stringify(noted.fixes), plans: JSON.stringify(Object.fromEntries(noted.fixes.map((id) => [id, planOf(plans[id])]))) });
  if (failed) throw new Error(`${failed} Linear calls failed; their kinds come back next run`);
}

const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });

/**
 * A new commit on a fix's branch holds the change on main as it is now, never on the main this job checked out
 * (HEAD), which can be hours old. On 2026-12-04 the branch of LAN-220 held a newer main, with PR 923, that a person
 * had merged into it; a commit whose tree was the job's older main with the change took PR 923 out of main when the
 * branch merged. So: main is fetched again, the change (HEAD with the patch in the index) is merged with it, and
 * main as it is now is the commit's second parent. Returns the tree and that parent; throws when the change does not
 * merge with main as it is now, and nothing is pushed. `run` runs git in the checkout.
 */
export function onMainNow(run = git) {
  const author = ['-c', `user.name=${FIX_BOT.name}`, '-c', `user.email=${FIX_BOT.email}`];
  const mine = run([...author, 'commit-tree', run(['write-tree']).trim(), '-p', 'HEAD', '-m', 'The change, on main as the job checked it out']).trim();
  run(['fetch', '-q', '--depth=1', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
  const main = run(['rev-parse', 'refs/remotes/origin/main']).trim();
  let tree;
  try {
    tree = run(['merge-tree', '--write-tree', '--merge-base=HEAD', mine, main]).trim().split('\n')[0];
  } catch {
    throw new Error('The change does not merge with main as it is now.');
  }
  return { tree, main };
}

/** The issue Claude writes a draft fix for: its title and description (what people wrote, addresses out). */
async function fixContext(dir, id) {
  if (!ISSUE_ID.test(id ?? '')) throw new Error(`not an issue: ${id}`);
  mkdirSync(dir, { recursive: true });
  const issue = await linearClient(linearKey()).full(id);
  if (!issue) throw new Error(`${id} is not in Linear`);
  // What was sent, for the patch step to keep out of this public repository: kept where Claude does not write.
  const priv = privateOf(issue.description);
  if (process.env.FIX_PRIVATE) writeFileSync(process.env.FIX_PRIVATE, JSON.stringify(priv));
  const plan = { media: priv.feedback, phones: priv.installs.slice(0, EVIDENCE_PHONES).map((installId) => ({ installId, at: null })) };
  const got = await fetchEvidence(dir, plan);
  const evidence = {
    pictures: Object.values(got.media).flatMap((m) => [m.screenshot, m.picture]).filter(Boolean),
    phones: Object.values(got.phones).map((p) => p.path),
    // The logs the watch kept at the moment it saw the failure, the newest first: the Worker's own keep only a day
    // (docs/agent-team.md "The logs of the moment").
    logs: await keptLogs(dir, id)
  };
  // A pull request of the team that did not get into main, handed back by the job `follow`: Claude starts
  // from its change, with why and the failed jobs' logs. An admin's instructions wait for the next run.
  const repairPath = process.env.FIX_REPAIR ? join(process.env.FIX_REPAIR, `${id}.json`) : '';
  const repair = repairPath && existsSync(repairPath) && readFileSync(repairPath).length < 200_000 ? repairOf((() => { try { return readJson(repairPath); } catch { return null; } })(), id) : null;
  // What an admin told Claude to do with it from the ops dashboard, and the draft fix it has, to start from.
  const notes = await ask(`?notes=${id}`).catch((e) => {
    console.log(`${id}: no instructions read (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    return null;
  });
  const waiting = Array.isArray(notes?.waiting) ? notes.waiting.filter((n) => isObj(n) && NOTE_ID.test(text(n.id)) && text(n.text).trim()) : [];
  const told = [...waiting, ...(Array.isArray(notes?.before) ? notes.before : [])].filter(isObj);
  // Fix it on a tutorial video's card: the admin's word is the yes, unless they asked to see the change first.
  // Read here, where Claude cannot write (docs/agent-team.md).
  const go = told.some((n) => n.go === true);
  const askFirst = go && (notes?.askFirst === true || saysAskFirst(told.map((n) => n.text)));
  // A developer claimed the issue on the ops dashboard: Claude assists them, and its change never merges by itself.
  const claimed = notes?.claimed === true;
  if (repair) {
    const draft = draftOnto(dir, fixBranch(id));
    const before = draft.applied ? worktreeHash(dir) : null;
    if (process.env.FIX_NOTES) writeFileSync(process.env.FIX_NOTES, JSON.stringify({ ids: [], repair: { pr: repair.pr, draft: before }, go, askFirst, claimed }));
    writeFileSync(join(dir, 'issue.json'), JSON.stringify({ identifier: issue.identifier, url: issue.url, title: issue.title, description: redact(issue.description), evidence, repair: { ...repair, draft }, ...(go ? { fixIt: { askFirst } } : {}), ...(claimed ? { claimed: true } : {}) }, null, 2));
    console.log(`${id}: handed to Claude to get PR ${repair.pr} into main (${draft.applied ? 'its change applied' : 'its change does not apply to main'}, ${plural(repair.failures.length, 'failed job')})`);
    return;
  }
  const instructed = waiting.length ? {
    instructions: waiting.map((n) => ({ at: n.at, text: redact(n.text) })),
    before: (Array.isArray(notes.before) ? notes.before : []).map((n) => ({ at: n.at, text: redact(n.text), answer: n.answer ?? null })),
    draft: draftOnto(dir, fixBranch(id))
  } : {};
  if (waiting.length || claimed) {
    // The change as it is before Claude (staged, so `git diff` shows only what Claude adds), to say after
    // it whether Claude changed anything: kept where Claude does not write.
    const before = instructed.draft?.applied ? worktreeHash(dir) : null;
    // Whether the admin's own words can mean "merge it as it is": read here, where Claude cannot write.
    if (process.env.FIX_NOTES) writeFileSync(process.env.FIX_NOTES, JSON.stringify({ ids: waiting.map((n) => n.id), draft: before, saysMerge: saysMerge(waiting.map((n) => n.text)), go, askFirst, claimed }));
  }
  // The manager's last plan, when the cause was not proven yet: Claude goes on from it, with what its probe printed.
  const lastPlan = isObj(notes?.plan) && text(notes.plan.next) ? { next: text(notes.plan.next), steps: text(notes.plan.steps) || null, probe: text(notes.plan.probe) || null, tries: Number(notes.plan.tries) || 1, at: text(notes.plan.at), reads: readsOf(notes.plan.reads) } : null;
  // The reads the plan named, run here, before Claude, with the job's token: the answers wait for Claude in reads.json.
  if (lastPlan && lastPlan.reads.length) {
    const answers = await planReads(lastPlan.reads);
    writeFileSync(join(dir, 'reads.json'), JSON.stringify(answers, null, 2));
    console.log(`${id}: ${answers.filter((a) => !a.error).length} of ${answers.length} production reads of the plan answered, in reads.json for Claude`);
  }
  // How the admins decide, so the manager chooses as they would (CHOICES).
  const choices = choicesOf(notes?.choices);
  writeFileSync(join(dir, 'issue.json'), JSON.stringify({ identifier: issue.identifier, url: issue.url, title: issue.title, description: redact(issue.description), evidence, ...instructed, ...(lastPlan ? { plan: lastPlan } : {}), ...(go ? { fixIt: { askFirst } } : {}), ...(claimed ? { claimed: true } : {}), ...(choices ? { choices } : {}) }, null, 2));
  if (choices) console.log(`${id}: with ${plural(choices.lessons.length, 'rule')} learned from the admins' answers, ${plural(choices.answers.length, 'answered instruction')} and ${plural(choices.handled.length, 'issue')} they closed`);
  console.log(`${id}: handed to Claude for a draft fix${waiting.length ? `, with ${plural(waiting.length, 'instruction')} from the ops dashboard${instructed.draft.branch ? ` and its draft fix (${instructed.draft.applied ? 'applied' : 'not applied'})` : ''}` : ''}`);
}

/** Everything changed in the checkout against main, but <dir>, as one patch. */
function worktreePatch(dir) {
  git(['add', '-A', '--', '.', `:(exclude)${dir}`]);
  return git(['diff', '--cached', '--binary']);
}

/** That change's hash, the same in any copy of the repository (full object names). */
function worktreeHash(dir) {
  git(['add', '-A', '--', '.', `:(exclude)${dir}`]);
  return sha256(git(['diff', '--cached', '--binary', '--full-index']));
}

/**
 * The draft fix an issue has already (its branch user-issue/<issue>), applied on this checkout of
 * main, so Claude starts from it. `applied` false: there is none, or it no longer applies to main;
 * then its patch, when it could be read, is in <dir>/draft.patch for Claude to read. Runs nothing of it.
 */
function draftOnto(dir, branch) {
  const none = { branch: null, applied: false, patch: null };
  try {
    if (!git(['ls-remote', '--heads', 'origin', branch]).trim()) return none;
    const ref = `refs/remotes/origin/${branch}`;
    git(['fetch', '-q', '--depth=600', 'origin', `+refs/heads/${branch}:${ref}`]);
    const base = git(['merge-base', 'HEAD', ref]).trim();
    const path = join(dir, 'draft.patch');
    writeFileSync(path, git(['diff', '--binary', base, ref]));
    try {
      git(['apply', path]);
      return { branch, applied: true, patch: path };
    } catch {
      return { branch, applied: false, patch: path };
    }
  } catch (e) {
    console.log(`the draft fix on ${branch} could not be read (${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 120)})`);
    return { ...none, branch };
  }
}

/**
 * After Claude: what it changed, as a patch, and its fix.json, checked, in FIX_OUT. Runs nothing
 * of the change. The workflow runs it from a copy made before Claude, with GIT_DIR a copy of the
 * repository made then too, so nothing Claude wrote in the checkout (its .git included) runs here.
 */
function fixPatch(dir) {
  const out = process.env.FIX_OUT || join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const path = join(dir, 'fix.json');
  const small = existsSync(path) && readFileSync(path).length < 100_000;
  const raw = small ? (() => { try { return readJson(path); } catch { return null; } })() : null;
  const fix = checkFix(isObj(raw) ? raw : { noFix: 'Claude wrote no fix.json.', ended: true });
  let patch = worktreePatch(dir);
  if (!fix.noFix && !patch) fix.noFix = 'Claude changed no file.';
  // With an admin's instructions: their ids, and whether Claude changed the draft fix it started from.
  const notesPath = process.env.FIX_NOTES;
  const notes = notesPath && existsSync(notesPath) ? readJson(notesPath) : null;
  const noteIds = noteIdsOf(notes);
  const changed = Boolean(patch) && (typeof notes?.draft !== 'string' || notes.draft !== worktreeHash(dir));
  // This repository is public: a change or fix.json that carries what was sent is not kept.
  const privPath = process.env.FIX_PRIVATE;
  const priv = privPath && existsSync(privPath) ? readJson(privPath) : null;
  if (priv && leaks([patch, fix.summary, fix.tests, fix.noFix, fix.answer, fix.cause, fix.proof, fix.why, fix.twins, fix.next?.do, fix.next?.steps, ...(fix.next?.reads ?? []), ...Object.values(fix.card ?? {})].join('\n'), priv)) {
    fix.noFix = 'Claude\'s change carried part of what was sent (the person\'s words or an id), and this repository is public, so it was not kept.';
    fix.summary = '';
    fix.tests = '';
    fix.answer = '';
    Object.assign(fix, { verdict: 'review', cause: '', proof: '', why: '', twins: '', next: null, card: null });
    patch = '';
  }
  // The same for each change in Linear with words of Claude's (a title, a comment): one that carries what was sent is dropped.
  if (priv) fix.linear = linearKept(fix.linear, priv);
  // A verdict that means "no change" with a change, or "approved" without the admin's word, is a change a developer reads.
  if (patch && ['not_a_bug', 'unconfirmed'].includes(fix.verdict)) fix.verdict = 'review';
  // "Merge it as it is": the admin's words say so, the manager's verdict is `approved`, and the draft fix is as it was.
  const approved = noteIds.length > 0 && notes?.saysMerge === true && fix.verdict === 'approved' && Boolean(patch) && !changed;
  if (fix.verdict === 'approved' && !approved) fix.verdict = 'review';
  // The changes in Linear the manager chose from the admin's instruction; none in a run with no instruction.
  const linear = noteIds.length > 0 ? fix.linear : [];
  // The steps to the screen where the problem shows, which the picture job runs without the change and,
  // when there is one, with it: the issue's picture on its card, and a display fix's proof.
  // They are not part of the change. Like the change, they may carry nothing of what was sent.
  const specPath = join(dir, PICTURE_SPEC);
  if (existsSync(specPath) && readFileSync(specPath).length < 20_000) {
    const spec = readFileSync(specPath, 'utf8');
    if (!priv || !leaks(spec, priv)) writeFileSync(join(out, PICTURE_SPEC), spec);
  }
  // The manager's own test, which the job `check` runs on main: what it prints goes to the next try. Like the
  // change, it may carry nothing of what was sent, and it never merges.
  const probePath = join(dir, PROBE_TEST);
  if (fix.next?.probeAt && existsSync(probePath) && readFileSync(probePath).length < 30_000) {
    const probe = readFileSync(probePath, 'utf8');
    if (!priv || !leaks(probe, priv)) {
      writeFileSync(join(out, PROBE_TEST), probe);
      writeFileSync(join(out, 'probe.json'), JSON.stringify({ at: fix.next.probeAt }));
    }
  }
  // `go`, `askFirst` and `claimed` as fixContext read them before Claude: the gate reads them (gateInput).
  if (noteIds.length || notes?.go === true || notes?.claimed === true) {
    writeFileSync(join(out, 'notes.json'), JSON.stringify({ ids: noteIds, changed: changed && Boolean(patch), approved, saysMerge: notes?.saysMerge === true, linear, go: notes?.go === true, askFirst: notes?.askFirst === true, claimed: notes?.claimed === true }));
  }
  // A pull request handed back by the job `follow`: which, and whether Claude changed its change.
  if (Number.isInteger(notes?.repair?.pr)) writeFileSync(join(out, 'repair.json'), JSON.stringify({ pr: notes.repair.pr, changed: Boolean(patch) && notes.repair.draft !== worktreeHash(dir) }));
  // The manager's model and effort, as the workflow set them for this job.
  writeFileSync(join(out, 'plan.json'), JSON.stringify(planOf({ model: process.env.FIX_MODEL, effort: process.env.FIX_EFFORT })));
  writeFileSync(join(out, 'fix.json'), JSON.stringify(fix, null, 2));
  if (!fix.noFix) writeFileSync(join(out, 'fix.patch'), patch);
  console.log(fix.noFix ? 'no draft fix' : `a draft fix: ${patch.length} bytes`);
}

/** Refuses a patch that changes what a draft fix may not: the paths as git reads them, before it is applied. */
function fixPaths(patchPath) {
  const patch = readFileSync(patchPath);
  const paths = [...new Set([...pathsOf(git(['apply', '--numstat', '-z', patchPath])), ...oldPathsOf(patch.toString('utf8'))])];
  const reason = fixRefusal(paths, patch.length);
  if (reason) throw new Error(`refused the draft fix: ${reason}`);
  git(['apply', '--check', patchPath]);
  console.log('the draft fix changes only what it may');
}

const github = (method, path, body, token) => githubAs(method, path, body, token ?? process.env.GITHUB_TOKEN);

/** The labels of the team's pull requests (.github/labels.json): the one it has now, and not the other. Best effort. */
async function label(pr, merge) {
  try {
    await github('POST', `/issues/${pr}/labels`, { labels: [merge ? LABELS.merge : LABELS.waits] });
    await github('DELETE', `/issues/${pr}/labels/${merge ? LABELS.waits : LABELS.merge}`);
  } catch {
    console.log(`::warning::PR ${pr}: its label was not set`);
  }
}

/** Auto-merge through the merge queue, as LangQuest's GitHub App (tutorial-review.mjs does the same). False when GitHub refused. */
function autoMerge(pr) {
  try {
    execFileSync('gh', ['pr', 'merge', String(pr), '--auto', '-R', REPO], { env: { ...process.env, GH_TOKEN: process.env.PR_TOKEN }, stdio: 'inherit' });
    return true;
  } catch {
    return false;
  }
}

/**
 * The changes in Linear that Claude chose from an admin's instruction, made on this issue, and Claude's
 * answer with what Linear did first: the card shows that first line in bold. A change Linear refuses is
 * said, never hidden.
 */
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
/**
 * The manager's answer without its own words on what it did in Linear: the job's line before it says what Linear
 * did or refused, and an answer must not say the opposite (on LAN-327 it said "I closed the issue as Done" after
 * Linear refused the status).
 */
export function withoutLinearClaims(answer) {
  const claim = /\bLinear\b/i, did = /\b(closed|close|set|moved|marked|cancell?ed|renamed|changed|added|commented|reopened|opened)\b/i;
  return String(answer ?? '').split(/\n{2,}/).map((p) => (p.match(/[^.!?]+[.!?]*\s*/g) ?? [p]).filter((x) => !(claim.test(x) && did.test(x))).join('').trim())
    .filter(Boolean).join('\n\n');
}
export async function linearAsked(api, issue, changes, answer) {
  const said = [];
  const id = issue.identifier;
  const PRIORITY = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];
  for (const c of changes) {
    const what = c.status ? `set ${id} to ${c.status}` : c.priority !== undefined ? `set the priority of ${id} to ${PRIORITY[c.priority]}`
      : c.title ? `renamed ${id}` : c.comment ? `added a comment to ${id}` : `marked ${id} a duplicate of ${c.duplicateOf}`;
    try {
      if (c.status) {
        const name = await api.setState(issue.id, c.status);
        said.push(`I set ${id} to ${typeof name === 'string' ? name : c.status} in Linear.`);
        continue;
      } else if (c.priority !== undefined) await api.update(issue.id, { priority: c.priority });
      else if (c.title) await api.update(issue.id, { title: c.title });
      else if (c.comment) await api.comment(issue.id, c.comment);
      else await api.duplicate(issue.id, c.duplicateOf);
      said.push(`I ${what} in Linear.`);
    } catch (e) {
      console.log(`${id}: Linear refused a change (${e instanceof Error ? e.message.slice(0, 200) : 'error'})`);
      said.push(`I could not ${what.replace(/^(set|renamed|added|marked)/, (v) => ({ set: 'set', renamed: 'rename', added: 'add', marked: 'mark' })[v])} in Linear. Do it there yourself.`);
    }
  }
  if (!said.length) return answer;
  const rest = withoutLinearClaims(answer);
  return cut(rest ? `${said.join(' ')}\n\n${rest}` : said.join(' '), FIX_LIMITS.answer);
}

/**
 * The fix, from the job that runs nothing of it. The gate (scripts/agent-team.mjs) says what happens:
 * a pull request that merges without a person (opened by LangQuest's GitHub App, so its checks start,
 * with auto-merge on), or a draft that waits for a developer; or the issue says why there is none.
 * The Worker is told each time, for the record on the ops dashboard. Never runs npm or the patch's
 * code, and git runs no hook here (no npm install set one).
 */
async function fixOpen(dir, id) {
  if (!ISSUE_ID.test(id ?? '')) throw new Error(`not an issue: ${id}`);
  if (!process.env.GITHUB_TOKEN) throw new Error('No GITHUB_TOKEN: the job that opens the draft fix needs it.');
  const api = linearClient(linearKey());
  const run = runUrl(process.env);
  const issue = await api.full(id);
  if (!issue) throw new Error(`${id} is not in Linear`);
  const fixPath = join(dir, 'fix', 'fix.json');
  const fix = existsSync(fixPath) ? checkFix(readJson(fixPath)) : { ...checkFix({ ended: true }), noFix: 'The job that writes it failed.', summary: '', tests: '' };
  // The manager's own patch, from the job that took it. The copy from the checks' job (with what the hooks
  // rebuild) goes only on a draft a developer reads: the patch's code ran in that job.
  const ownPath = join(dir, 'fix', 'fix.patch');
  const checkedPath = join(dir, 'check', 'fix.patch');
  const checkPath = join(dir, 'check', 'check.json');
  const checks = checkResults(existsSync(checkPath) ? readJson(checkPath) : {});
  const planPath = join(dir, 'fix', 'plan.json');
  const plan = existsSync(planPath) ? planOf(readJson(planPath)) : {};
  // An admin's instructions this run has (the fix job names them): the Worker is told what was done with them.
  const notesPath = join(dir, 'fix', 'notes.json');
  const notes = existsSync(notesPath) ? readJson(notesPath) : null;
  const noteIds = noteIdsOf(notes);
  // The changes in Linear Claude chose from an admin's instruction (status, priority, title, a comment, a
  // duplicate): made first, so the answer on the card says what Linear did.
  const changes = noteIds.length ? linearChanges(notes?.linear) : [];
  if (changes.length) fix.answer = await linearAsked(api, issue, changes, fix.answer);
  const input = gateInput(dir);
  const shots = { before: pictureOf(join(dir, 'picture', PICTURES.before)), after: pictureOf(join(dir, 'picture', PICTURES.after)) };
  const decision = gate({ mode: modeHere(), ...input, app: Boolean(process.env.PR_TOKEN) });
  const team = { decision, vet: input.vet };
  // The manager knows the cause now: its card replaces the watch's first words in Linear, as on the dashboard.
  const carded = fix.ended ? null : cardInLinear(issue, fix.card);
  if (carded) {
    await api.update(issue.id, carded).then(() => console.log(`${id}: the manager's card is on the issue in Linear`))
      .catch((e) => console.log(`${id}: Linear did not take the manager's card (${String(e instanceof Error ? e.message : e).slice(0, 200)})`));
    if (carded.title) issue.title = carded.title;
  }
  /** One message to the Worker: the record of the fix, and Claude's answer to the instructions. */
  // What the manager's probe printed on main (the job `check` ran it), for its next try.
  const probePath = join(dir, 'check', 'probe.txt');
  const probe = existsSync(probePath) ? readFileSync(probePath, 'utf8') : '';
  // Whether the Worker has this try's result: every try ends with one on its card.
  let told = false;
  const tell = async ({ record = null, result = null, pr = null, extra = '', planFix = null }) => {
    // The rule the manager learned from the admin's words goes with the first answer, once (ops.agent_lessons).
    const answers = noteIds.length && result ? noteIds.map((n, i) => ({ id: n, result, answer: noteAnswer(fix, result, extra) || null, pr, ...(i === 0 && fix.lesson ? { lesson: fix.lesson } : {}) })) : [];
    if (!record && !answers.length) return;
    // Each record also says what Claude does next when the cause is not proven yet, or removes the old plan.
    const plans = record ? [planRecord(id, planFix ?? fix, probe, record.reason)] : [];
    const done = await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: answers, fixes: record ? [record] : [], plans });
    told = true;
    console.log(`${id}: told the Worker${record ? ` the fix ${record.decision === 'merge' ? 'merges without a person' : record.decision === 'waits' ? `waits (${record.reason})` : `has no change (${record.reason})`}` : ''}${answers.length ? `${record ? ' and' : ''} Claude's answer to ${plural(done.answered ?? 0, 'instruction')} (${result})` : ''}`);
  };
  const waits = (pr, d = decision) => fixRecord(id, { decision: 'waits', reason: d.reason ?? 'review', why: d.why, pr }, fix, plan, input.vet, shots);

  try {
    return await openFix();
  } catch (e) {
    // A step here failed before the Worker heard of this try: the card still gets its result, and Claude tries
    // again (ENDED's next step). An instruction gets its answer instead.
    if (!told) {
      const why = `The step that saves the try's result failed: ${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 300)}`;
      await (noteIds.length
        ? tell({ result: 'none', extra: why })
        : tell({ record: fixRecord(id, { decision: 'none', reason: 'unconfirmed', why }, { ...fix, ended: true }, plan, input.vet, shots), planFix: { ...fix, ended: true } })
      ).catch((err) => console.log(`${id}: the Worker did not hear the try's result (${String(err instanceof Error ? err.message : err).slice(0, 200)})`));
    }
    throw e;
  }

  async function openFix() {
    const repairPath = join(dir, 'fix', 'repair.json');
    if (existsSync(repairPath)) return repairOpen({ id, issue, fix, checks, plan, input, decision, shots, run, repair: readJson(repairPath), ownPath, tell });

    let reason = fix.noFix || (existsSync(ownPath) ? null : 'Its patch is missing.');
    if (!reason) {
      try {
        fixPaths(ownPath);
      } catch (e) {
        reason = e instanceof Error ? e.message : String(e);
      }
    }
    if (reason) {
      // An instruction's answer goes to its card; a new issue's missing fix is said in Linear and on its card.
      if (noteIds.length) await tell({ result: fix.answer || fix.noFix ? 'answered' : 'none', extra: fix.answer && fix.noFix ? '' : reason });
      else {
        const waitsFor = input.changes.length ? 'paths' : decision.reason ?? 'unconfirmed';
        // A run that ended with no verdict says so, never "did not prove the cause" (ENDED).
        const said = fix.ended ? ENDED.why : reason;
        await api.comment(issue.id, noFixComment(said, run, planNext(waitsFor === 'unconfirmed' ? { ...fix, verdict: 'unconfirmed' } : fix)));
        const why = fix.ended ? ENDED.why : input.changes.length ? reason : decision.why || reason;
        await tell({ record: fixRecord(id, { decision: 'none', reason: waitsFor, why }, fix, plan, input.vet, shots) });
      }
      console.log(`${id}: no fix (${reason.slice(0, 200)})`);
      return;
    }
    const branch = fixBranch(id);
    const title = `${id}: ${String(issue.title ?? '').replace(PREFIX, '').slice(0, 120)}`;
    const message = `${title}

${fix.summary}

A fix Claude wrote for the watch for user issues: ${run}
`;
    const author = ['-c', `user.name=${FIX_BOT.name}`, '-c', `user.email=${FIX_BOT.email}`];
    const there = Boolean(git(['ls-remote', '--heads', 'origin', branch]).trim());
    const open = there ? await github('GET', `/pulls?head=${REPO.split('/')[0]}:${branch}&state=open&per_page=1`) : null;
    const found = Array.isArray(open?.json) ? open.json[0] : null;
    // A new try (no instruction) on an issue whose branch has no open pull request: an earlier try pushed the
    // branch and GitHub did not let the workflow open its pull request, or a person closed it. This try's fix
    // takes the branch's place, and the workflow opens its pull request, as for a new fix.
    const replace = there && !noteIds.length && !found;
    if (replace) console.log(`${id}: ${branch} has no open pull request; this try's fix takes its place`);
    if (there && !replace) {
      const pr = found ? { number: found.number, url: found.html_url } : null;
      // "Merge it": the draft fix the admin read, as it is, by the admin's own word.
      if (noteIds.length && notes.approved === true && pr) {
        if (!decision.merge) {
          await tell({ record: waits(pr.number), result: 'answered', pr: pr.number, extra: `The draft fix did not merge. ${decision.why}` });
          console.log(`${id}: the admin said to merge PR ${pr.number}, and the gate says it waits (${decision.reason})`);
          return;
        }
        await github('PATCH', `/pulls/${pr.number}`, { body: fixBody(issue, fix, checks, run, team) });
        // LangQuest's GitHub App marks it ready, so its checks start, and turns on auto-merge.
        const ready = found.draft !== true || (await graphql('mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }', { id: found.node_id }, process.env.PR_TOKEN))?.markPullRequestReadyForReview?.pullRequest?.isDraft === false;
        const merging = ready && autoMerge(pr.number);
        if (!merging) {
          await tell({ record: waits(pr.number, { reason: 'app', why: 'GitHub did not let the App make the pull request ready and turn on auto-merge.' }), result: 'answered', pr: pr.number, extra: 'GitHub did not let the workflow merge the draft fix. Mark it Ready for review and merge it on GitHub.' });
          return;
        }
        await label(pr.number, true);
        await api.comment(issue.id, fixComment(pr, checks, decision));
        await tell({ record: fixRecord(id, { decision: 'merge', why: decision.why, pr: pr.number }, fix, plan, input.vet, shots), result: 'answered', pr: pr.number, extra: 'The draft fix merges when its checks pass.' });
        console.log(`${id}: PR ${pr.number} merges without a person, as an admin said`);
        return;
      }
      if (noteIds.length && notes.changed !== true) {
        // The admin said to merge it, and it does not merge: the card says why, whatever Claude wrote (LAN-220).
        const why = notMerging(notes);
        if (why) fix.answer = dropMergeClaims(fix.answer);
        await tell({ result: 'answered', extra: why });
        console.log(`${id}: Claude answered and left the draft fix as it is`);
        return;
      }
      if (!pr) {
        // Only with an instruction: a new try on a branch with no open pull request replaces it (above).
        await tell({ result: 'answered', extra: 'The pull request of the draft fix is not open, so the draft fix did not change.' });
        console.log(`${id}: ${branch} has no open pull request; nothing pushed`);
        return;
      }
      const patchPath = existsSync(checkedPath) ? checkedPath : ownPath;
      try {
        // One commit on the branch with the change on main as it is now (onMainNow): the branch's head and main are its parents.
        const ref = `refs/remotes/origin/${branch}`;
        git(['fetch', '-q', '--depth=1', 'origin', `+refs/heads/${branch}:${ref}`]);
        git(['apply', '--index', patchPath]);
        const now = onMainNow();
        const commit = git([...author, 'commit-tree', now.tree, '-p', git(['rev-parse', ref]).trim(), '-p', now.main, '-F', '-'], message).trim();
        git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
      } catch (e) {
        if (noteIds.length) await tell({ result: 'none', pr: pr.number, extra: 'The workflow could not put the change on the draft fix (see the run).' });
        else await tell({ record: waits(pr.number, { reason: decision.reason ?? 'review', why: `Claude wrote a new fix, and the workflow could not put it on the draft fix (see the run). The draft fix is as it was.` }) });
        throw e;
      }
      // A change after an instruction waits for the developer who sent it. A new try's change goes on the draft
      // fix the issue has, which a developer reads.
      const d = noteIds.length
        ? (decision.merge ? { reason: 'instruction', why: 'It follows an instruction from the ops dashboard. The developer who sent it reads the change.' } : decision)
        : (decision.merge ? { reason: 'review', why: 'The issue has a draft fix already. Claude put its new change on it, so a developer reads it.' } : decision);
      await github('PATCH', `/pulls/${pr.number}`, { body: fixBody(issue, fix, checks, run, { decision: { merge: false, ...d }, vet: input.vet }) });
      // The built-in token's push starts no checks. A draft's checks run when a person marks it Ready for review.
      const draft = found.draft === true || (await toDraft(found.node_id));
      await label(pr.number, false);
      await api.comment(issue.id, updateComment(pr, checks, noteIds.length > 0));
      await tell({ record: waits(pr.number, d), result: 'changed', pr: pr.number, extra: draft ? '' : 'The pull request is not a draft, so its checks did not run on this change. Push to it or open it again to run them.' });
      console.log(`${id}: draft fix PR ${pr.number} changed ${noteIds.length ? 'after an instruction' : 'by a new try'}`);
      return;
    }
    // A new fix. One that merges without a person is the manager's own patch, opened by the App.
    const patchPath = decision.merge || !existsSync(checkedPath) ? ownPath : checkedPath;
    git(['checkout', '-b', branch]);
    git(['apply', '--index', patchPath]);
    git([...author, 'commit', '--no-verify', '-q', '-F', '-'], message);
    git(['push', '-q', 'origin', `${replace ? '+' : ''}HEAD:refs/heads/${branch}`]);
    const made = await github('POST', '/pulls', { title, head: branch, base: 'main', body: fixBody(issue, fix, checks, run, team), draft: !decision.merge }, decision.merge ? process.env.PR_TOKEN : undefined);
    if (made.status !== 201) {
      console.log(`::error title=Needs you%3A pull requests from Actions::GitHub answered ${made.status} (${String(made.json.message ?? '').slice(0, 200)}) to the fix for ${id}; the branch ${branch} is pushed. ${decision.merge ? 'LangQuest\'s GitHub App needs Pull requests write on this repository.' : 'Turn on "Allow GitHub Actions to create and approve pull requests" with npm run github:rules -- --apply.'}`);
      await api.comment(issue.id, branchComment(branch, run));
      // The card says it too, and Claude tries again: the next try's fix takes the branch's place (replace).
      const why = refusedWhy(branch, made.status, made.json?.message);
      await tell({ record: fixRecord(id, { decision: 'none', reason: 'app', why }, fix, plan, input.vet, shots), planFix: { ...fix, ended: false, next: OPEN_AGAIN }, result: 'changed', extra: `The fix is on the branch ${branch}. GitHub did not let the workflow open its pull request.` });
      return;
    }
    const pr = { number: made.json.number, url: made.json.html_url };
    let final = decision;
    if (decision.merge && !autoMerge(pr.number)) {
      // Without auto-merge nothing merges it: it waits, as a draft, and says so.
      final = { merge: false, reason: 'app', why: 'GitHub did not turn on auto-merge for the pull request.' };
      await toDraft(made.json.node_id, process.env.PR_TOKEN);
      await github('PATCH', `/pulls/${pr.number}`, { body: fixBody(issue, fix, checks, run, { decision: final, vet: input.vet }) });
    }
    await label(pr.number, final.merge);
    await api.attach(issue.id, pr.url, `PR ${pr.number}: ${final.merge ? 'fix' : 'draft fix'} by Claude`);
    await api.comment(issue.id, fixComment(pr, checks, final));
    await tell({ record: final.merge ? fixRecord(id, { decision: 'merge', why: final.why, pr: pr.number }, fix, plan, input.vet, shots) : waits(pr.number, final), result: 'changed', pr: pr.number });
    console.log(`${id}: PR ${pr.number} ${final.merge ? 'merges without a person' : `waits for a developer (${final.reason})`}`);
  }
}

/**
 * A push as LangQuest's GitHub App, so the pull request's checks start (a push by the built-in token
 * starts none). The App's token goes to git in the environment, never as an argument: the first entry
 * empties the header the checkout set, the second sets the App's.
 */
function pushAsApp(commit, branch) {
  const header = 'http.https://github.com/.extraheader';
  const basic = Buffer.from(`x-access-token:${process.env.PR_TOKEN}`).toString('base64');
  execFileSync('git', ['push', '-q', 'origin', `${commit}:refs/heads/${branch}`], {
    env: { ...process.env, GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: header, GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: header, GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${basic}` },
    stdio: ['ignore', 'inherit', 'inherit']
  });
}

/**
 * A pull request of the team that did not get into main, after the issue's manager read why
 * (docs/agent-team.md "When a fix does not get into main"). When the gate still says it merges, the
 * change goes on the branch as LangQuest's GitHub App, so its checks start, and auto-merge is on
 * again. Anything else: it becomes a draft that waits for a developer, with the change on it to read.
 * A pull request a person took (a draft, closed, or without the mark) is left as it is.
 */
async function repairOpen({ id, issue, fix, checks, plan, input, decision, shots, run, repair, ownPath, tell }) {
  const branch = fixBranch(id);
  const got = Number.isInteger(repair?.pr) ? await github('GET', `/pulls/${repair.pr}`) : { status: 0 };
  const p = got.status === 200 ? got.json : null;
  if (!p || p.state !== 'open' || p.draft || p.head?.ref !== branch || !String(p.body ?? '').includes(MERGE_MARK)) {
    console.log(`${id}: PR ${repair?.pr} is not open as a pull request that merges without a person; nothing done`);
    return;
  }
  const tries = triesOf(p.body);
  const waitsNow = async (why, pushed = false) => {
    const all = `Claude tried ${plural(tries.count, 'time')} of ${TRIES} to get it into main. ${why}`;
    const body = withTry(fixBody(issue, fix, checks, run, { decision: { merge: false, reason: 'stalled', why: all }, vet: input.vet }), tries);
    // A draft with the labels of one that waits; then the body says why, in full.
    if (!(await toWaiting(p, all))) console.log(`::warning::PR ${p.number}: GitHub did not make it a draft`);
    await github('PATCH', `/pulls/${p.number}`, { body });
    await tell({ record: fixRecord(id, { decision: 'waits', reason: 'stalled', why: all, pr: p.number }, fix, plan, input.vet, shots) });
    console.log(`${id}: PR ${p.number} waits for a developer${pushed ? ', with Claude\'s change on it' : ''}: ${why}`);
  };
  const reason = fix.noFix || (existsSync(ownPath) ? null : 'Its patch is missing.');
  if (reason) return waitsNow(`Claude wrote no change: ${reason}`);
  if (repair.changed !== true) return waitsNow(`Claude read why and found nothing to change in the code.${fix.answer ? ` ${fix.answer}` : ''}`);
  try {
    fixPaths(ownPath);
  } catch (e) {
    return waitsNow(e instanceof Error ? e.message : String(e));
  }
  const title = `${id}: ${String(issue.title ?? '').replace(PREFIX, '').slice(0, 120)}`;
  const message = `${title}

${fix.summary}

Claude changed the fix to get it into main, try ${tries.count} (the watch for user issues): ${run}
`;
  // One commit on the branch with the change on main as it is now (onMainNow): the branch's head and main are its parents.
  const ref = `refs/remotes/origin/${branch}`;
  git(['fetch', '-q', '--depth=1', 'origin', `+refs/heads/${branch}:${ref}`]);
  git(['apply', '--index', ownPath]);
  const author = ['-c', `user.name=${FIX_BOT.name}`, '-c', `user.email=${FIX_BOT.email}`];
  const now = onMainNow();
  const commit = git([...author, 'commit-tree', now.tree, '-p', git(['rev-parse', ref]).trim(), '-p', now.main, '-F', '-'], message).trim();
  if (!decision.merge || !process.env.PR_TOKEN) {
    // The developer reads the change Claude made, on the draft.
    git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
    return waitsNow(decision.merge ? 'The job has no token of LangQuest\'s GitHub App.' : decision.why, true);
  }
  try {
    pushAsApp(commit, branch);
  } catch {
    git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
    return waitsNow('GitHub did not let LangQuest\'s GitHub App push the change, so its checks did not start.', true);
  }
  await github('PATCH', `/pulls/${p.number}`, { body: withTry(fixBody(issue, fix, checks, run, { decision, vet: input.vet }), tries) });
  if (!autoMerge(p.number)) return waitsNow('GitHub did not turn on auto-merge again.', true);
  await tell({ record: fixRecord(id, { decision: 'merge', why: `Claude changed the fix to get it into main (try ${tries.count} of ${TRIES}). ${decision.why}`, pr: p.number }, fix, plan, input.vet, shots) });
  console.log(`${id}: PR ${p.number} changed (try ${tries.count}); it merges without a person when its checks pass`);
}

const COMMANDS = { fetch: fetchWatch, logs: captureLogs, file, 'fix-context': fixContext, 'fix-patch': fixPatch, 'fix-paths': fixPaths, 'fix-open': fixOpen };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir, id] = process.argv.slice(2);
  if (!dir || !Object.hasOwn(COMMANDS, command)) {
    console.error(`usage: node scripts/user-issues.mjs <${Object.keys(COMMANDS).join('|')}> <dir or patch> [issue]`);
    process.exit(2);
  }
  try {
    await COMMANDS[command](dir, id);
  } catch (e) {
    console.error(`::error::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
