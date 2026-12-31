#!/usr/bin/env node
// The daily check of the fixes that wait (docs/agent-team.md "The daily check of the fixes that wait",
// docs/decisions/2026-12-31-each-waiting-repair-is-checked-each-day.md). A fix of the agent team can wait days for a
// person's yes, and main moves on: the fix can get a conflict, take back a newer change, or repair a problem that
// another change took away. One time each day the jobs `waiting`, `waiting-look` and `waiting-record` of
// .github/workflows/linear-sync.yml read every fix that waits again. Plain Node, no packages.
//
//   node scripts/waiting-fixes.mjs list <dir>     code only: the pull requests that wait, their issues' states, what
//                                                 conflicts with main and what main changed since the last check, into
//                                                 <dir>/plan.json; for each Claude session a folder <dir>/session-<n>
//                                                 with fixes.json, merges.txt and each fix's text and diffs.
//                                                 sessions=<JSON list> and n=<rows with work> to GITHUB_OUTPUT
//   node scripts/waiting-fixes.mjs answer <dir> <n> <file> <out>
//                                                 after Claude: the findings of session <n>, checked, from the
//                                                 session's messages in <file>, into <out>, and the session's tokens
//   node scripts/waiting-fixes.mjs record <dir> <findings dir> [--dry-run]
//                                                 each finding to its pull request, a `gone` to the proof of the
//                                                 merges, and a pull request closed when another one repaired its issue
//
// The record of a check is in the pull request's body: a line a person reads (not for `correct`), and a hidden one:
//   <!-- agent-team: checked <ISO> <main sha> <correct|repair|gone|simpler> -->
// The job `follow` of user-issues.yml reads it (stopFound, handFound below) and gives a `repair` or a `simpler` back
// to the issue's manager, one time for each check:
//   <!-- agent-team: again <how many times> <the check's ISO> -->
//
// The public log names only ids, numbers, findings and counts.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cut, dayOf, github, REPAIR_MAX, REPO, toWaiting, TRIES, waitingBody } from './agent-team.mjs';
import { annotation, messagesOf, recordOf } from './claude-usage.mjs';
import { issuesDoor } from './issues-door.mjs';
import { mergeOf } from './merge-checks.mjs';
import { door, runUrl } from './merge-checks-door.mjs';
import { MERGED_STATES, mergesOf } from './merge-issues.mjs';
import { ISSUE_OF_BRANCH, linkedPulls } from './user-issues-fix.mjs';

export const FINDINGS = ['correct', 'repair', 'gone', 'simpler'];
/** One Claude session reads this many fixes; more fixes make a second session, and SESSIONS_MAX is the most of a day. */
export const SESSION_MAX = 10;
export const SESSIONS_MAX = 3;
/** The proof of a `gone` has this many days before Claude looks at the fix again. */
export const GONE_DAYS = 3;
export const WHY_MAX = 400;
/** The name of its sessions in the count of Claude's tokens. */
const AGENT = 'waiting fixes';

// ---- the record in the pull request's body --------------------------------------------------------------------------

const CHECKED = /<!-- agent-team: checked (\S+) ([0-9a-f]{7,40}) (correct|repair|gone|simpler) -->/g;
const AGAIN = /<!-- agent-team: again (\d+) (\S+) -->/g;
const SAID = /\*\*The daily check, (\d{4}-\d{2}-\d{2}) \(([a-z ]+)\):\*\* ([^\n]*)/g;
const LABEL = { repair: 'a fault', simpler: 'a simpler way', gone: 'maybe repaired already' };
const last = (re, body) => [...String(body ?? '').matchAll(re)].at(-1) ?? null;
const without = (body, ...res) => res.reduce((t, re) => t.replace(re, ''), String(body ?? '')).replace(/\n{3,}/g, '\n\n').trimEnd();

/** The last check a body records: when, main's commit then, what it found and its words; null when there was none. */
export function checkOf(body) {
  const m = last(CHECKED, body);
  return m ? { at: m[1], sha: m[2], finding: m[3], why: last(SAID, body)?.[3] ?? '' } : null;
}

/** The body with this check in place of the one before. A `correct` shows a person nothing. */
export function withCheck(body, { at, sha, finding, why = '' }) {
  const said = finding === 'correct' ? '' : `\n\n**The daily check, ${at.slice(0, 10)} (${LABEL[finding]}):** ${why}`;
  return `${without(body, SAID, CHECKED)}${said}\n\n<!-- agent-team: checked ${at} ${sha} ${finding} -->`;
}

/** How many times the daily check gave this fix back to its manager, and the check it was given back for. */
export function againOf(body) {
  const m = last(AGAIN, body);
  return m ? { count: Math.min(Number(m[1]), 99), at: m[2] } : { count: 0, at: null };
}

/** The body with that count in place of the one before. */
export const withAgain = (body, { count, at }) => `${without(body, AGAIN)}\n\n<!-- agent-team: again ${count} ${at ?? '-'} -->`;

/** The body with what came of the check's hand-over, after the check's words: for a person, and for the next check. */
export function withOutcome(body, outcome) {
  const said = last(SAID, body);
  const line = said ? `${said[0].replace(/ \*\*Then:\*\* .*$/, '')} **Then:** ${outcome}` : null;
  return line ? String(body).replace(said[0], () => line) : String(body ?? '');
}

/** Whether the last check found that this pull request must not merge as it is: the job `follow` asks before it merges one. */
export const checkStops = (body) => ['repair', 'gone', 'simpler'].includes(checkOf(body)?.finding);

/** The check that a manager works on now, or whose try failed: the one the fix was given back for. Null for none. */
export function handedOf(body) {
  const check = checkOf(body);
  return check && ['repair', 'simpler'].includes(check.finding) && againOf(body).at === check.at ? check : null;
}

// ---- which pull requests wait, and what happens with each ------------------------------------------------------------

/**
 * The issue of a pull request of the team that waits, or null: open, on the branch user-issue/<issue> of this
 * repository, and a draft, or one that merges by itself only after its time (`merges after`). One that a person said
 * to merge is not a draft and has no such time: the job `follow` gets it into main.
 */
export function waitsOf(p) {
  const issue = ISSUE_OF_BRANCH(p?.head?.ref);
  if (!issue || (p.state && p.state !== 'open') || (p.head?.repo?.full_name && p.head.repo.full_name !== REPO)) return null;
  return p.draft === true || dayOf(p.body) ? issue : null;
}

/**
 * What the day does with a fix that waits, by code alone. `act`: `close` (another pull request may have repaired the
 * issue), `conflict` (a `repair` with no Claude), `look` (Claude reads it) or `none`; `note` says why, for the log.
 * `issue`: { stateType, state, links } from the issues' door, or null when it gave no answer. `changed`: main has a
 * merge since the last check that can matter to a fix (mattersTo).
 */
export function actOf({ body, issue = null, conflict = false, changed, now = Date.now() }) {
  const kind = issue?.stateType ?? null;
  if (kind === 'completed') return { act: 'close', note: 'its issue is done' };
  if (kind === 'canceled' || kind === 'duplicate') return { act: 'none', note: 'its issue is closed' };
  if (MERGED_STATES.includes(issue?.state)) return { act: 'none', note: 'its issue is on its way to the apps' };
  const check = checkOf(body);
  const again = againOf(body);
  if (check && ['repair', 'simpler'].includes(check.finding)) {
    if (again.count >= TRIES) return { act: 'none', note: `Claude wrote it again ${TRIES} times: a person reads it` };
    if (again.at !== check.at) return { act: 'none', note: 'the last check\'s fault is not given back yet' };
  }
  if (check?.finding === 'gone' && now - Date.parse(check.at) < GONE_DAYS * 86_400_000) return { act: 'none', note: 'the proof of the other change runs' };
  if (!changed) return { act: 'none', note: 'main did not change' };
  // After a try that wrote no new version, Claude reads what its manager found: main may have the repair already.
  if (conflict && !handedOf(body)) return { act: 'conflict', note: 'it conflicts with main' };
  return { act: 'look', note: handedOf(body) ? 'its last try wrote no new version' : 'main changed' };
}

/** Whether a merge into main can matter to a fix: the nights' films only repair the lines a video says, so they count only when they change a file of the fix. */
export const mattersTo = (merge, files) => !merge.files.length || merge.files.some((f) => !f.startsWith('e2e/tutorials/') || files.includes(f));

/** The fixes of each Claude session: at most SESSION_MAX in one, as even as it goes, and at most SESSIONS_MAX sessions. */
export function sessionsOf(rows) {
  const take = rows.slice(0, SESSION_MAX * SESSIONS_MAX);
  const n = Math.ceil(take.length / SESSION_MAX);
  return Array.from({ length: n }, (_, i) => take.filter((_r, k) => k % n === i));
}

/**
 * The functions and views of the database that a patch writes whole ("create or replace"). An older copy of one takes
 * back what main changed in it since, and git shows no conflict (LAN-683, 2026-12-31).
 */
export function replacesOf(patch) {
  const names = [...String(patch ?? '').matchAll(/^\+\s*create\s+or\s+replace\s+(?:function|view|procedure)\s+([\w.]+)/gim)].map((m) => m[1].toLowerCase());
  return [...new Set(names)];
}

// ---- what Claude found ----------------------------------------------------------------------------------------------

/** Claude's reason, as the pull request shows it: one paragraph with no link, no address and no tag; null when it says too little, or holds a word as long as a key. */
export function cleanWhy(v) {
  if (typeof v !== 'string') return null;
  const t = v.replace(/https?:\/\/\S+/g, '').replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '').replace(/[<>]/g, '').replace(/\*\*/g, '').replace(/@/g, ' at ').replace(/\s+/g, ' ').trim();
  return t.length >= 20 && !/[\w-]{36,}/.test(t) ? cut(t, WHY_MAX) : null;
}

/**
 * The findings in a session's messages: each line of Claude's own text that is one JSON object with a `pr`. The last
 * one for a pull request counts, so a session that ran out of time still gives what it found before.
 */
export function findingsIn(messages) {
  const byPr = new Map();
  for (const m of messages) {
    const content = m?.type === 'assistant' && Array.isArray(m.message?.content) ? m.message.content : [];
    for (const line of content.filter((c) => c?.type === 'text').flatMap((c) => String(c.text).split('\n'))) {
      if (!line.trim().startsWith('{')) continue;
      try {
        const f = JSON.parse(line);
        if (Number.isInteger(f?.pr)) byPr.set(f.pr, { pr: f.pr, finding: f.finding, why: f.why, by: f.by });
      } catch { /* a line of code, not a finding */ }
    }
  }
  return [...byPr.values()];
}

/**
 * Claude's findings, kept only for a pull request of this run, once, with a known finding and a reason. A fix that
 * conflicts with main is never `correct`. `gone` names the change that took the problem away (`by`), and
 * `mergeBy(by, row)` finds it in main, or answers null: then there is no finding, and the fix is read again tomorrow.
 */
export function cleanFindings(raw, rows, mergeBy = () => null) {
  const byPr = new Map(rows.map((r) => [r.pr, r]));
  const kept = new Map();
  const refused = [];
  for (const f of (Array.isArray(raw) ? raw : []).slice(0, 200)) {
    const row = byPr.get(f?.pr);
    const why = cleanWhy(f?.why);
    if (!row || kept.has(row.pr)) refused.push(`${Number(f?.pr) || 'a finding'}: ${row ? 'twice' : 'not a fix of this run'}`);
    else if (!FINDINGS.includes(f.finding)) refused.push(`PR ${row.pr}: no known finding`);
    else if (f.finding !== 'correct' && !why) refused.push(`PR ${row.pr}: ${f.finding} with no reason to show`);
    else if (f.finding === 'gone') {
      const merge = mergeBy(f.by, row);
      if (merge) kept.set(row.pr, { pr: row.pr, finding: 'gone', why: cut(`Pull request ${merge.pr} may have repaired the problem already. ${why}`, WHY_MAX), merge });
      else refused.push(`PR ${row.pr}: gone, but the change it names did not come into main after this fix`);
    } else if (f.finding === 'correct' && row.conflict) kept.set(row.pr, { pr: row.pr, finding: 'repair', why: CONFLICT_WHY });
    else kept.set(row.pr, { pr: row.pr, finding: f.finding, why: f.finding === 'correct' ? '' : why });
  }
  return { findings: [...kept.values()], refused };
}

export const CONFLICT_WHY = 'It has a conflict with main: main changed the same lines after Claude wrote this fix.';

// ---- in the job `follow` of user-issues.yml -------------------------------------------------------------------------

const FOUND = { repair: 'found a fault in this fix', simpler: 'found a simpler way', gone: 'found that another change may have repaired the problem already' };
/** What the card says about a finding, before what happens next. */
const cardSays = (check) => `The daily check ${FOUND[check.finding]}. ${check.why}`;
/** The Worker's record of a fix that waits: only the decision and its words, so the card keeps the cause, the proof and the pictures it has. */
export const waitsRecord = (issue, pr, why) => ({ issue, decision: 'waits', reason: 'review', why: cut(why, 600), pr, verdict: null, model: null, effort: null });

/**
 * Before `follow` merges anything: a pull request that would merge by itself after its time, and in which the daily
 * check found something, becomes a draft that waits for a person. Changes the listed pull request too, so the rest of
 * the run sees the draft. Answers the Worker's records.
 */
export async function stopFound(pulls, stop = toWaiting) {
  const fixes = [];
  for (const p of pulls) {
    const issue = waitsOf(p);
    if (!issue || p.draft || !checkStops(p.body)) continue;
    const check = checkOf(p.body);
    if (!(await stop(p, cardSays(check)))) {
      console.log(`::warning::PR ${p.number}: GitHub did not make it a draft, and the daily check found: ${check.finding}`);
      continue;
    }
    Object.assign(p, { draft: true, body: waitingBody(p.body, cardSays(check)) });
    fixes.push(waitsRecord(issue, p.number, cardSays(check)));
    console.log(`PR ${p.number} (${issue}) does not merge by itself: the daily check found ${check.finding}`);
  }
  return fixes;
}

/**
 * The fixes in which the daily check found a fault or a simpler way, given back to their managers: the repair file
 * fixContext reads, with `waits`, and the count in the pull request's body, so each check is given back one time. Not
 * while a developer holds the issue, nor while a person's message on it waits: their words go first. `room`: how many
 * more may go back in this run; `can`: the fix team can write now. After TRIES times the fix waits, and its card says so.
 */
export async function handFound(pulls, { room = REPAIR_MAX, can = true, repairDir, notesOf, api = github }) {
  const repairs = [];
  const fixes = [];
  for (const p of pulls) {
    const issue = waitsOf(p);
    const check = checkOf(p.body);
    const again = againOf(p.body);
    if (!issue || !p.draft || !check || !['repair', 'simpler'].includes(check.finding) || again.at === check.at) continue;
    const mark = (count) => api('PATCH', `/pulls/${p.number}`, { body: withAgain(p.body, { count, at: check.at }) }).then((r) => r.status === 200);
    if (again.count >= TRIES) {
      if (await mark(again.count)) fixes.push(waitsRecord(issue, p.number, `${cardSays(check)} Claude wrote this fix again ${TRIES} times already, so a person must read it now.`));
      continue;
    }
    if (!can || repairs.length >= room) {
      console.log(`PR ${p.number} (${issue}): the daily check found ${check.finding}; the fix team has no room this run`);
      continue;
    }
    const notes = await notesOf(issue).catch(() => null);
    if (!notes || notes.claimed === true || notes.waiting?.length) {
      console.log(`PR ${p.number} (${issue}): the daily check found ${check.finding}; ${!notes ? 'the issue\'s messages were not read' : notes.claimed === true ? 'a developer holds the issue' : 'a person\'s message goes first'}`);
      continue;
    }
    // The count first: a run that stops after this never gives the same check back twice.
    if (!(await mark(again.count + 1))) {
      console.log(`::warning::PR ${p.number}: GitHub did not take the count of its tries; it is not given back now`);
      continue;
    }
    mkdirSync(repairDir, { recursive: true });
    writeFileSync(join(repairDir, `${issue}.json`), JSON.stringify({ issue, pr: p.number, why: check.why, waits: check.finding, failures: [] }, null, 2));
    repairs.push(issue);
    fixes.push(waitsRecord(issue, p.number, `${cardSays(check)} Claude writes the fix again now. Wait for the new version before you merge it.`));
    console.log(`PR ${p.number} (${issue}): the daily check found ${check.finding}; back to the fix team, ${again.count + 1} of ${TRIES}`);
  }
  return { repairs, fixes };
}

// ---- in the job `open` of user-issues.yml ---------------------------------------------------------------------------

/**
 * Why the new version of a waiting fix does not take the old one's place, in a person's words, or null when it does.
 * `refusal`: what the workflow says against the patch (fixRefusal). A version that fails its checks, or that the
 * reviewer refuses, never replaces one that waits.
 */
export function notBetter({ fix, patched, changed, refusal = null, decision }) {
  if (fix.noFix) return `Claude wrote no new version. ${fix.noFix}`;
  if (!patched) return 'The new version was lost before it was saved.';
  if (!changed) return `Claude read the fix again and changed nothing.${fix.answer ? ` ${fix.answer}` : ''}`;
  if (refusal) return `The system did not keep the new version: ${refusal}`;
  if (!decision.merge && ['checks', 'reviewer'].includes(decision.reason)) return `The new version did not pass. ${decision.why}`;
  return null;
}

// ---- the steps ------------------------------------------------------------------------------------------------------

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const tryGit = (...args) => { try { return git(...args).trim(); } catch { return null; } };
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const linesOf = (t) => String(t ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const output = (values) => {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
};
const issues = () => issuesDoor({ workflow: 'linear-sync.yml', as: 'Daily check of the fixes that wait' });

/** What a merge of this commit into main would change now, and the files that conflict. */
function mergeNow(main, head) {
  try {
    return { tree: git('merge-tree', '--write-tree', '--name-only', '--no-messages', main, head).trim(), conflicts: [] };
  } catch (e) {
    const [, ...files] = linesOf(e?.stdout);
    if (e?.status !== 1 || !files.length) throw e;
    return { tree: null, conflicts: files };
  }
}

/** The newest migration of main that writes this function or view, or null. */
function newestOf(name) {
  const bare = name.split('.').pop();
  const files = linesOf(tryGit('grep', '-l', '-i', '-E', `create( or replace)? (function|view|procedure) +([a-z_]+[.])?${bare}[ (]`, 'HEAD', '--', 'supabase/migrations'));
  return files.sort().at(-1)?.replace(/^HEAD:/, '') ?? null;
}

const FORMAT = '--format=%H%x1f%cI%x1f%s%x1f%b%x1e';
/** The merges into main in this range, the newest first, with the files each changed. */
const mergesIn = (range) => mergesOf(git('log', '--first-parent', '--merges', FORMAT, range))
  .map((m) => ({ ...m, files: linesOf(tryGit('diff', '--name-only', `${m.sha}^1`, m.sha)) }));

/** One line for each pull request: what the check does with it. Ids, counts and findings only: the log is public. */
export function tableOf(rows) {
  const line = (r) => `| ${r.pr} | ${r.issue} | ${r.kind} | ${r.state ?? 'not read'} | ${r.last ?? 'never'} | ${r.merges} | ${r.touched.length} | ${r.conflict ? 'yes' : 'no'} | ${r.act} | ${r.note} |`;
  return ['| PR | Issue | Now | Issue state | Last check | Merges since | In the same files | Conflict | Today | Why |', '|---|---|---|---|---|---|---|---|---|---|', ...rows.map(line)].join('\n');
}

async function list(dir) {
  const main = git('rev-parse', 'HEAD').trim();
  const got = await github('GET', '/pulls?state=open&per_page=100');
  if (got.status !== 200) throw new Error(`GitHub answered ${got.status} to the list of open pull requests`);
  const waiting = got.json.filter(waitsOf);
  const names = waiting.map(waitsOf);
  const states = names.length ? await issues().list({ issues: names, links: true, limit: 200 }).catch((e) => {
    console.log(`::warning::the issues' states were not read (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    return [];
  }) : [];
  const rows = [];
  const patches = new Map();
  for (const p of waiting) {
    const issue = waitsOf(p);
    const known = states.find((s) => s.issue === issue) ?? null;
    const head = p.head.sha;
    if (tryGit('cat-file', '-e', `${head}^{commit}`) === null) tryGit('fetch', '-q', 'origin', `+refs/pull/${p.number}/head:refs/waiting/${p.number}`);
    const base = tryGit('merge-base', main, head);
    if (!base) {
      console.log(`::warning::PR ${p.number}: its branch could not be read`);
      continue;
    }
    // The last check's main, or where the fix's branch last met main, whichever is newer.
    const check = checkOf(p.body);
    const checked = check && tryGit('merge-base', '--is-ancestor', check.sha, main) !== null && tryGit('merge-base', '--is-ancestor', base, check.sha) !== null;
    const since = checked ? git('rev-parse', check.sha).trim() : base;
    const merged = mergeNow(main, head);
    const files = linesOf(git('diff', '--name-only', base, head));
    const merges = since === main ? [] : mergesIn(`${since}..${main}`).filter((m) => mattersTo(m, files));
    const does = actOf({ body: p.body, issue: known, conflict: merged.conflicts.length > 0, changed: merges.length > 0 });
    rows.push({ pr: p.number, issue, title: String(p.title ?? ''), head, base, since, kind: p.draft ? 'draft' : 'merges after its time', state: known?.state ?? null, links: known?.links ?? [],
      checkedAt: check?.at ?? null, last: check ? `${check.at.slice(0, 10)} ${check.finding}` : null, conflict: merged.conflicts.length > 0, conflicts: merged.conflicts, files,
      merges: merges.length, touched: merges.filter((m) => m.files.some((f) => files.includes(f))).map((m) => m.pr), ...does });
    // What a merge would change now; for a conflict, what the fix changed on the main it was written on.
    patches.set(p.number, { text: String(p.body ?? ''), patch: merged.tree ? git('diff', main, merged.tree) : git('diff', base, head), main: files.length ? git('diff', since, main, '--', ...files) : '', merges });
  }
  // The fix that waited longest for a check goes first, when a day has more than the sessions take.
  const look = rows.filter((r) => r.act === 'look').sort((a, b) => String(a.checkedAt ?? '').localeCompare(String(b.checkedAt ?? '')));
  const sessions = sessionsOf(look);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ at: new Date().toISOString(), main, rows, sessions: sessions.map((s) => s.map((r) => r.pr)) }, null, 2));
  sessions.forEach((session, i) => {
    const to = join(dir, `session-${i + 1}`);
    mkdirSync(to, { recursive: true });
    const all = new Map();
    const fixes = session.map((r) => {
      const { text, patch, main: mainPatch, merges } = patches.get(r.pr);
      for (const m of merges) all.set(m.pr, m);
      writeFileSync(join(to, `${r.pr}.md`), text);
      writeFileSync(join(to, `${r.pr}.patch`), patch);
      if (mainPatch) writeFileSync(join(to, `${r.pr}.main.patch`), mainPatch.slice(0, 200_000));
      return { pr: r.pr, issue: r.issue, title: r.title, text: `${r.pr}.md`, patch: `${r.pr}.patch`, mainPatch: mainPatch ? `${r.pr}.main.patch` : null, since: r.since, touched: r.touched,
        ...(r.conflict ? { conflict: r.conflicts } : {}), replaces: replacesOf(patch).map((name) => ({ name, newestOnMain: newestOf(name) })) };
    });
    writeFileSync(join(to, 'fixes.json'), JSON.stringify(fixes, null, 2));
    const read = [...all.values()].sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
    writeFileSync(join(to, 'merges.txt'), read.map((m) => `#${m.pr} ${m.mergedAt.slice(0, 16)} ${m.title.slice(0, 160)}\n    ${m.files.slice(0, 12).join(' ')}${m.files.length > 12 ? ` and ${m.files.length - 12} more` : ''}`).join('\n') + '\n');
  });
  console.log(rows.length ? tableOf(rows) : 'No fix waits for a person.');
  const n = rows.filter((r) => r.act !== 'none').length;
  console.log(`${rows.length} fixes wait; ${look.length} for Claude in ${sessions.length} sessions${look.length > SESSION_MAX * SESSIONS_MAX ? ` (${look.length - SESSION_MAX * SESSIONS_MAX} wait for tomorrow)` : ''}, ${rows.filter((r) => r.act === 'conflict').length} with a conflict.`);
  output({ n, sessions: JSON.stringify(sessions.map((_s, i) => i + 1)) });
}

function answer(dir, n, file, out) {
  const plan = readJson(join(dir, 'plan.json'));
  const mine = new Set(plan.sessions[Number(n) - 1] ?? []);
  const messages = existsSync(file) ? messagesOf(readFileSync(file, 'utf8')) : [];
  // The session's tokens, on each of its issues (scripts/claude-usage.mjs): names and numbers only.
  console.log(annotation(recordOf({ agent: AGENT, task: plan.rows.filter((r) => mine.has(r.pr)).map((r) => r.issue).join(' '), messages })));
  const found = findingsIn(messages);
  // Checked before it leaves this machine, since an artifact of a public repository is public; `record` checks it against main.
  const safe = found.filter((f) => mine.has(f.pr) && FINDINGS.includes(f.finding))
    .map((f) => ({ pr: f.pr, finding: f.finding, why: cleanWhy(f.why), by: /^#?(\d{1,7}|[0-9a-f]{7,40})$/.exec(String(f.by ?? ''))?.[1] ?? null }));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `findings-${Number(n)}.json`), JSON.stringify(safe, null, 2));
  console.log(`session ${Number(n)}: ${safe.length} of ${mine.size} fixes read: ${safe.map((f) => `PR ${f.pr} ${f.finding}`).join(', ') || 'none'}`);
}

/** The merge into main that Claude names for a `gone` (a pull request's number or a commit), when it came after the fix met main last. */
function mergeBy(by, row) {
  const name = String(by ?? '');
  let merge = /^\d{1,7}$/.test(name) ? mergeOf(Number(name)) : null;
  if (!merge && /^[0-9a-f]{7,40}$/.test(name) && tryGit('merge-base', '--is-ancestor', name, 'HEAD') !== null) {
    // The commit is a merge of main itself, or the first merge of main after it brought it in.
    const sha = tryGit('rev-parse', `${name}^{commit}`);
    merge = mergesIn(`${row.base}..HEAD`).reverse().find((m) => m.sha === sha || tryGit('merge-base', '--is-ancestor', sha, m.sha) !== null) ?? null;
  }
  return merge && tryGit('merge-base', '--is-ancestor', merge.sha, row.base) === null ? merge : null;
}

/** Closes a waiting pull request whose issue is done because another pull request repaired it. Says why not otherwise. */
async function closeRepaired(row, dry) {
  let by = null;
  for (const n of linkedPulls((row.links ?? []).map((l) => l?.url ?? l), row.pr)) {
    const other = await github('GET', `/pulls/${n}`);
    if (other.status === 200 && other.json.merged_at) { by = n; break; }
  }
  if (!by) return 'its issue is done, but no other merged pull request is linked to it: a person closes it';
  if (dry) return `would close: pull request ${by} repaired its issue`;
  const closed = await github('PATCH', `/pulls/${row.pr}`, { state: 'closed' });
  if (closed.status !== 200) return `GitHub did not close it (${closed.status})`;
  const said = `Another change repaired the problem of ${row.issue}, and its issue is closed. So nobody needs this fix now, and Claude closed it. To use it after all, open it again.`;
  await github('POST', `/issues/${row.pr}/comments`, { body: `${said} The other change: #${by}.` });
  await issues().comment(row.issue, `**Claude closed the draft fix in pull request ${row.pr}.** Pull request ${by} repaired the problem.`).catch(() => console.log(`${row.issue}: the issue did not take the comment`));
  return `closed: pull request ${by} repaired its issue`;
}

async function record(dir, from, dry) {
  const plan = readJson(join(dir, 'plan.json'));
  const raw = existsSync(from) ? readdirSync(from).filter((f) => /^findings-\d+\.json$/.test(f)).flatMap((f) => { try { return readJson(join(from, f)); } catch { return []; } }) : [];
  const { findings, refused } = cleanFindings(raw, plan.rows.filter((r) => r.act === 'look'), mergeBy);
  for (const r of refused) console.log(`::warning::left out ${r}`);
  const byPr = new Map(findings.map((f) => [f.pr, f]));
  const said = [];
  for (const row of plan.rows) {
    const found = row.act === 'conflict' ? { finding: 'repair', why: CONFLICT_WHY } : byPr.get(row.pr) ?? null;
    if (!found && row.act !== 'close') {
      if (row.act === 'look') said.push(`PR ${row.pr} (${row.issue}): Claude gave no finding; it is read again tomorrow`);
      continue;
    }
    const got = await github('GET', `/pulls/${row.pr}`);
    const p = got.status === 200 ? got.json : null;
    if (!p || !waitsOf(p) || p.head.sha !== row.head || (checkOf(p.body)?.at ?? null) !== row.checkedAt) {
      said.push(`PR ${row.pr} (${row.issue}): it changed since the check began; nothing written`);
      continue;
    }
    if (row.act === 'close') {
      said.push(`PR ${row.pr} (${row.issue}): ${await closeRepaired(row, dry)}`);
      continue;
    }
    if (!dry && found.finding === 'gone') {
      // The proof of the merges decides, never this one look: it closes the issue only with evidence (merge-checks.mjs).
      const sent = await door('POST', '', { runUrl: runUrl(), checks: [{ item: row.issue, pr: found.merge.pr, mergedAt: found.merge.mergedAt, why: found.why }] }).then(() => true, (e) => console.log(`::warning::${row.issue}: the proof did not take the check (${String(e instanceof Error ? e.message : e).slice(0, 160)})`));
      if (!sent) continue;
    }
    const wrote = dry ? null : await github('PATCH', `/pulls/${row.pr}`, { body: withCheck(p.body, { at: plan.at, sha: plan.main, finding: found.finding, why: found.why }) });
    said.push(`PR ${row.pr} (${row.issue}): ${found.finding}${found.merge ? ` (pull request ${found.merge.pr})` : ''}${wrote && wrote.status !== 200 ? `; GitHub did not take the record (${wrote.status})` : ''}`);
  }
  console.log(said.join('\n') || 'Nothing to record.');
  if (dry) console.log('A try: nothing was written.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir, ...rest] = process.argv.slice(2);
  const dry = rest.includes('--dry-run');
  const commands = { list: () => list(dir), answer: () => answer(dir, ...rest), record: () => record(dir, rest[0], dry) };
  if (!Object.hasOwn(commands, command) || !dir || (command === 'answer' && rest.length < 3) || (command === 'record' && !rest[0])) {
    console.error('usage: node scripts/waiting-fixes.mjs list <dir> | answer <dir> <n> <file> <out> | record <dir> <findings dir> [--dry-run]');
    process.exit(2);
  }
  // No top-level await, as in agent-team.mjs: its `follow` imports this file.
  Promise.resolve().then(() => commands[command]()).catch((e) => {
    console.error(`::error::${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
