#!/usr/bin/env node
// The proof of each item a merge may have fixed, and the check of an item an admin asked to look at again
// (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md, the merge-issues skill's part
// "Proving it"). The first look (scripts/merge-issues.mjs) keeps each "may fix" as a check in ops.merge_checks,
// through the app Worker's door (apps/web/worker/mergeChecks.ts). The job `prove` of
// .github/workflows/linear-sync.yml takes the checks whose time came, Claude proves each in a machine of its
// own (scripts/agent-sandbox.mjs: the tests, the local stack, production reads), and this script sends what
// Claude found back: to the dashboard's card through the door, and to the Linear issue. Only a proven fix
// moves an issue in Linear.
//
//   due                                        how many checks wait now: due=<n> and shards=<JSON list> to GITHUB_OUTPUT
//   recheck <dir> (--all | --items LAN-1,research:x)
//                                              each open item (or the ones named) as a check with no pull request:
//                                              "is it still a problem now?"
//   take <dir> [--max <n>]                     takes the checks whose time came, with each item's words, the merge
//                                              and what it changed, into <dir>/checks.json; n=<checks> to GITHUB_OUTPUT
//   apply <dir> --from-copy <dir2> [--dry-run] Claude's <dir>/proofs.json, checked against the copy of checks.json made
//                                              before Claude, to Linear and to the door
//
// Claude writes <dir>/proofs.json:
//   { "proofs": [{ "id": 12, "finding": "fixed" | "gone" | "still" | "wait" | "not", "by": "records" | "test" | "repro" | "code",
//                  "proof": "...", "missing": "...", "foundPr": 1234, "checkAt": "2026-12-16T18:00:00Z" }] }
//
// What the items say stays off this public repository's log: the log names only ids, numbers and findings.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPlan } from './claude-plan.mjs';
import { linearGql, TEAM_KEY } from './linear-client.mjs';
import { dryApi, linearApi, move } from './linear-sync.mjs';
import { door, runUrl } from './merge-checks-door.mjs';
import { FILES_MAX, mergesOf, openForCheck, otherItems, targetFor } from './merge-issues.mjs';

/** What the proof may find, as server/mergeChecks.ts FINDINGS (closed is this script's, for an item closed before it). */
export const FINDINGS = ['fixed', 'gone', 'still', 'wait', 'not'];
/** How Claude proved it. Only records, a test or a reproduction prove a fix; code alone proves "still" for a request. */
export const BY = ['records', 'test', 'repro', 'code'];
/** As ops._merge_check_tries(): the wait after this many is unproven. */
export const TRIES = 3;
/** Checks one proof job takes: one Claude, with helpers side by side. */
export const PER_JOB = 6;
/** Proof jobs side by side at most. */
export const JOBS_MAX = 3;
export const WORDS_MAX = { proof: 800, missing: 400 };
/** A merge older than this has shipped to every host and every phone update: a proven fix of it is Live. */
export const SHIPPED_MS = 2 * 3600_000;
const ISSUE = new RegExp(`^${TEAM_KEY}-\\d{1,7}$`);
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const URL_RE = /https?:\/\/\S+/g;

/** The mark on each comment, by which a later run knows the issue heard this already. */
export const checkMark = (pr, finding) => `merge-check · ${pr ? `PR ${pr}` : 'recheck'} · ${finding}`;

/** How many jobs the checks that wait need. */
export function shardsFor(due, room = JOBS_MAX) {
  const n = Math.max(0, Math.min(JOBS_MAX, room, Math.ceil((Number(due) || 0) / PER_JOB)));
  return Array.from({ length: n }, (_, i) => i + 1);
}

/**
 * The Frontier plan is shared with the fix team, which must never wait for these proofs. So the proofs use
 * only room the plan has to spare: none when a window is nearly full or there is no reading (a full window
 * gives none), one job when the five hours are partly used, and all of them only when they are almost unused.
 */
export const PLAN_ROOM = { fiveHourStop: 0.4, weekStop: 0.6, fiveHourAll: 0.15 };
export function roomFor(reading) {
  if (!reading) return { room: 0, why: 'the Claude plan gave no reading: a window may be full' };
  const five = reading.fiveHour?.used;
  const week = reading.week?.used;
  const pct = (v) => `${Math.round(v * 100)}%`;
  if (typeof week === 'number' && week >= PLAN_ROOM.weekStop) return { room: 0, why: `the Claude plan's week is ${pct(week)} used` };
  if (typeof five === 'number' && five >= PLAN_ROOM.fiveHourStop) return { room: 0, why: `the Claude plan's five hours are ${pct(five)} used` };
  if (typeof five === 'number' && five >= PLAN_ROOM.fiveHourAll) return { room: 1, why: `the Claude plan's five hours are ${pct(five)} used` };
  return { room: JOBS_MAX, why: null };
}

/** Whether Claude did any work in its session (a tool call): a session the plan refused ends before its first. */
export function claudeStarted(messages) {
  if (!Array.isArray(messages)) return false;
  return messages.some((m) => m?.type === 'assistant' && Array.isArray(m.message?.content) && m.message.content.some((c) => c?.type === 'tool_use'));
}

/** Claude's words, as the card and Linear show them: one paragraph, no address, no link; null when too short. */
export function cleanWords(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.replace(URL_RE, '').replace(EMAIL, '').replace(/\s+/g, ' ').trim();
  return t.length >= 10 ? t.slice(0, max) : null;
}

/**
 * Claude's proofs, kept only when each names a check of the copy made before Claude, a known finding, and the
 * words a finding needs: fixed, gone and still carry the proof (what Claude ran or read and what it showed);
 * wait carries what is missing and when Claude looks again. A fix proven by reading the code alone is not a
 * proof: it waits. A fix with no pull request (a recheck) needs the pull request Claude found on main, else it
 * is "gone". A check Claude left out waits, so the rule of three tries counts it.
 * `merged(pr)` says whether a pull request merged into main.
 */
export function cleanProofs(raw, checks, merged = () => true, now = Date.now()) {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const list = Array.isArray(raw?.proofs) ? raw.proofs : [];
  const refused = [];
  const kept = new Map();
  for (const p of list.slice(0, 200)) {
    const id = Number(p?.id);
    const c = byId.get(id);
    if (!c) { refused.push(`${p?.id}: not a check of this run`); continue; }
    if (kept.has(id)) { refused.push(`${id}: twice`); continue; }
    let finding = p?.finding;
    if (!FINDINGS.includes(finding)) { refused.push(`${id}: no finding`); continue; }
    const by = BY.includes(p?.by) ? p.by : null;
    const proof = cleanWords(p?.proof, WORDS_MAX.proof);
    let missing = cleanWords(p?.missing, WORDS_MAX.missing);
    const foundPr = Number(p?.foundPr) > 0 && merged(Number(p.foundPr)) ? Number(p.foundPr) : null;
    const at = Date.parse(p?.checkAt ?? '');
    let checkAt = Number.isFinite(at) ? new Date(Math.min(Math.max(at, now + 30 * 60_000), now + 7 * 86_400_000)).toISOString() : null;
    if (finding === 'not' && !c.pr) finding = proof ? 'still' : 'wait';
    if (finding === 'fixed' && (!by || by === 'code')) { finding = 'wait'; missing ??= 'A fix needs records after it shipped, a test that fails before it, or a reproduction: reading the code is not a proof.'; }
    if (finding === 'fixed' && !c.pr && !foundPr) finding = 'gone';
    if (['fixed', 'gone', 'still'].includes(finding) && !proof) { finding = 'wait'; missing ??= 'Claude wrote no proof.'; }
    if (finding === 'wait') {
      missing ??= 'Claude did not say what a proof still needs.';
      checkAt ??= new Date(now + 6 * 3600_000).toISOString();
    }
    kept.set(id, { id, finding, by, proof, missing: finding === 'wait' || finding === 'not' ? missing : null, foundPr, checkAt: finding === 'wait' ? checkAt : null });
  }
  for (const c of checks) {
    if (kept.has(c.id) || c.closed) continue;
    kept.set(c.id, { id: c.id, finding: 'wait', by: null, proof: null, missing: 'Claude\'s run ended before it finished this check.', foundPr: null, checkAt: new Date(now + 3600_000).toISOString() });
  }
  return { proofs: [...kept.values()], refused };
}

/** Whether a wait is the last try: the database makes it unproven. */
export const lastTry = (check) => (Number(check.tries) || 0) + 1 >= TRIES;

const utc = (iso) => `${String(iso).slice(0, 16).replace('T', ' ')} UTC`;
const prLink = (pr, repo) => `[PR ${pr}](https://github.com/${repo}/pull/${pr})`;

/**
 * What the Linear issue hears, or null for nothing: a proven fix, the first wait, the last try, and the answer to a
 * recheck. A merge that does not fix it ("not", or "still" with a pull request) stays off Linear: the card shows it.
 */
export function linearCommentFor(check, p, repo) {
  const pr = p.foundPr ?? check.pr;
  if (p.finding === 'fixed') {
    return { mark: checkMark(pr, 'fixed'), body: [`**Fixed by ${prLink(pr, repo)}, proven.**`, '', `Proof: ${p.proof}`, '', 'Claude checked this issue after the merge. Not right? Move the issue back: this check never moves it again for this pull request.', '', checkMark(pr, 'fixed')].join('\n') };
  }
  if (p.finding === 'wait' && lastTry(check)) {
    return { mark: checkMark(check.pr, 'unproven'), body: [check.pr ? `**Maybe fixed by ${prLink(check.pr, repo)}: not proven after ${TRIES} checks.**` : `**Still a problem? Not proven after ${TRIES} checks.**`, '', `What is missing: ${p.missing}`, '', 'A developer must look. The issue stays open.', '', checkMark(check.pr, 'unproven')].join('\n') };
  }
  if (p.finding === 'wait' && !(Number(check.tries) > 0) && check.pr) {
    return { mark: checkMark(check.pr, 'wait'), body: [`**Maybe fixed by ${prLink(check.pr, repo)}. Not proven yet.**`, '', `What is missing: ${p.missing}`, '', `Claude checks again at ${utc(p.checkAt)}. The issue stays open.`, '', checkMark(check.pr, 'wait')].join('\n') };
  }
  if (!check.pr && (p.finding === 'gone' || p.finding === 'still')) {
    const day = new Date().toISOString().slice(0, 10);
    const head = p.finding === 'gone' ? '**Claude checked again: the problem is not there now.**' : '**Claude checked again: still a problem now.**';
    const tail = p.finding === 'gone' ? 'No pull request is known to have fixed it, so the issue stays open. Close it from its card on the ops dashboard if you agree.' : 'The issue stays open.';
    return { mark: `${checkMark(null, p.finding)} · ${day}`, body: [head, '', `Proof: ${p.proof}`, '', tail, '', `${checkMark(null, p.finding)} · ${day}`].join('\n') };
  }
  return null;
}

/** Where a proven fix moves: Live when it shipped (or records proved it), else as a named one (Deploying, until its builds report). */
export function fixedTarget(p, merge, now = Date.now()) {
  const shipped = !merge?.sha || p.by === 'records' || now - Date.parse(merge.mergedAt ?? '') > SHIPPED_MS;
  return shipped ? { state: 'Live', line: 'Live · Claude proved the fix after it shipped' } : targetFor(merge.files ?? [], merge.sha, false);
}

/** Each proof to its Linear issue. Returns the lines for the log: ids, numbers and findings only. */
export async function toLinear(api, proofs, checks, { repo, now = Date.now() }) {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const out = [];
  for (const p of proofs) {
    const c = byId.get(p.id);
    if (!c || !ISSUE.test(c.item)) continue;
    const said = linearCommentFor(c, p, repo);
    if (!said) continue;
    const issue = await api.getIssue(c.item);
    if (!issue) { out.push(`${c.item} not found`); continue; }
    if ((issue.comments ?? []).some((b) => b.includes(said.mark))) { out.push(`${c.item} already heard: ${said.mark.split(' · ').slice(1).join(' ')}`); continue; }
    if (p.finding !== 'fixed') {
      await api.comment(issue.id, said.body);
      out.push(`${c.item}: ${p.finding === 'wait' && lastTry(c) ? 'unproven' : p.finding}${c.pr ? ` (PR ${c.pr})` : ''}`);
      continue;
    }
    const pr = p.foundPr ?? c.pr;
    const merge = (p.foundPr ? c.found : c.merge) ?? null;
    await api.link(issue.id, `https://github.com/${repo}/pull/${pr}`, merge?.title || `PR ${pr}`);
    const to = fixedTarget(p, merge, now);
    out.push(`${await move(api, issue, to.state, `${said.body}\n\n${to.line}`)} (fixed by PR ${pr}, proven by ${p.by})`);
  }
  return out;
}

// --- CLI --------------------------------------------------------------------

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const FORMAT = '--format=%H%x1f%cI%x1f%s%x1f%b%x1e';

/** A pull request's merge into main, with the files it changed; null when main has none. */
export function mergeOf(pr) {
  if (!(Number(pr) > 0)) return null;
  const m = mergesOf(git('log', '--first-parent', '--merges', `--grep=^Merge pull request #${Number(pr)} from `, FORMAT, 'HEAD'))[0];
  if (!m) return null;
  m.files = git('diff', '--name-only', `${m.sha}^1`, m.sha).split('\n').map((f) => f.trim()).filter(Boolean).slice(0, FILES_MAX);
  return m;
}

function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const name = argv[i].slice(2);
    out[name] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

function output(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
  else console.log(lines);
}

const cut = (s, n) => String(s ?? '').slice(0, n);

/** A Linear issue's words for Claude: title, description, state, labels and the newest comments, cut. */
async function issueWords(gql, id) {
  const data = await gql(`query($id: String!) { issue(id: $id) { identifier title description createdAt url state { name type } labels { nodes { name } }
    comments(first: 30, orderBy: createdAt) { nodes { body createdAt } } attachments { nodes { url } } } }`, { id }).catch(() => null);
  const i = data?.issue;
  if (!i) return null;
  return {
    title: cut(i.title, 300), description: cut(i.description, 4000), createdAt: i.createdAt, state: i.state?.name ?? '', closed: ['completed', 'canceled'].includes(i.state?.type),
    labels: (i.labels?.nodes ?? []).map((l) => l.name), comments: (i.comments?.nodes ?? []).slice(-30).map((c) => ({ at: c.createdAt, body: cut(c.body, 800) })),
    prs: [...new Set((i.attachments?.nodes ?? []).map((a) => Number(/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/.exec(a.url ?? '')?.[1])).filter((n) => n > 0))]
  };
}

// ---- prove once, before the merge (docs/decisions/2026-12-17-prove-once-before-the-merge.md) -----------------

/** How long a held check waits before the next look: the fix's merge brings its own check sooner. */
export const HOLD_HOURS = 24;
/** The fix team's branch of an issue (scripts/user-issues-fix.mjs fixBranch). */
const fixBranchOf = (item) => `user-issue/${String(item).toLowerCase()}`;

/**
 * A recheck (no pull request) of an item whose fix waits for its merge is held: the fix job's proof already says
 * the problem is there, and a look now finds "still a problem" again (LAN-418: 1.18 million tokens for that). The
 * pull request that holds it, or null. `linked`: the item's pull requests, { pr, open }.
 */
export function holdFor(check, linked) {
  if (check?.pr) return null;
  return (Array.isArray(linked) ? linked : []).find((l) => l && l.open === true)?.pr ?? null;
}

/**
 * The proof the fix job wrote before the merge, when the merged pull request is the team's own fix of this item:
 * its branch is the item's, and its body has the proof ("**Proof:** ..." of user-issues-fix.mjs fixBody). Then the
 * check confirms with records only. Null otherwise: the check proves it in full.
 */
export function provenBefore(item, pull) {
  if (!pull || pull.head?.ref !== fixBranchOf(item)) return null;
  const m = /\*\*Proof:\*\*\s*([^\n]+)/.exec(String(pull.body ?? ''));
  return m ? cut(m[1].trim(), 600) : null;
}

/** One pull request from GitHub, or null when it cannot be read (the check then goes on as before). */
async function pullOf(pr) {
  const token = process.env.GH_TOKEN;
  try {
    const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? 'genesis-ai-dev/langquest-next'}/pulls/${Number(pr)}`,
      { headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function take(dir, opt) {
  const max = Math.min(Math.max(Number(opt.max) || PER_JOB, 1), 20);
  const taken = await door('POST', `?take=${max}`);
  const checks = Array.isArray(taken) ? taken : [];
  const key = process.env.LINEAR_API_KEY;
  const gql = key ? linearGql(key) : null;
  let others = null;
  for (const c of checks) {
    c.merge = c.pr ? mergeOf(c.pr) : null;
    if (ISSUE.test(c.item)) {
      const words = gql ? await issueWords(gql, c.item) : null;
      c.words = words;
      c.closed = !!words?.closed;
      if (!c.closed && !c.pr) {
        const linked = [];
        for (const pr of (words?.prs ?? []).filter((n) => !mergeOf(n)).slice(0, 5)) linked.push({ pr, open: (await pullOf(pr))?.state === 'open' });
        c.held = holdFor(c, linked);
      }
      if (!c.closed && c.pr) {
        const before = provenBefore(c.item, await pullOf(c.pr));
        if (before) c.fixProof = before;
      }
    } else {
      others ??= otherItems(await door('GET', '?items=1').catch(() => ({})));
      const found = others.find((i) => i.item === c.item) ?? null;
      c.words = found;
      c.closed = !found;
    }
  }
  // The held checks wait for their fix's merge, with no try counted, and no Claude looks at them now.
  const held = checks.filter((c) => !c.closed && c.held);
  if (held.length) {
    const at = new Date(Date.now() + HOLD_HOURS * 3600_000).toISOString();
    await door('POST', '?done=1', { runUrl: runUrl(), checks: held.map((c) => ({ id: c.id, finding: 'wait', held: true, checkAt: at,
      missing: `The fix in pull request ${c.held} waits for its merge. Its own proof says the problem is still there; the check after its merge proves the fix.` })) });
    console.log(`held ${held.length} checks while their fix waits for its merge: ${held.map((c) => `${c.item} (PR ${c.held})`).join(', ')}`);
  }
  const look = checks.filter((c) => !c.held);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'checks.json'), JSON.stringify(look.filter((c) => !c.closed), null, 2));
  writeFileSync(join(dir, 'taken.json'), JSON.stringify(look.map((c) => ({ id: c.id, item: c.item, pr: c.pr, tries: c.tries, closed: c.closed, merge: c.merge })), null, 2));
  console.log(`took ${look.length} checks: ${look.map((c) => `${ISSUE.test(c.item) ? c.item : c.item.split(':')[0]}${c.pr ? ` PR ${c.pr}` : ''}${c.closed ? ' (closed)' : c.fixProof ? ' (proven before the merge)' : ''}`).join(', ') || 'none'}`);
  // The items, for the note of the session's tokens (scripts/claude-usage.mjs): ids only, as the line above.
  const items = look.filter((c) => !c.closed).map((c) => (ISSUE.test(c.item) ? c.item : c.item.split(':')[0])).join(' ');
  output({ n: look.filter((c) => !c.closed).length, taken: look.length, items });
}

async function apply(dir, opt) {
  const copy = opt['from-copy'] ?? dir;
  const taken = JSON.parse(readFileSync(join(copy, 'taken.json'), 'utf8'));
  let raw = null;
  try {
    raw = JSON.parse(readFileSync(join(dir, 'proofs.json'), 'utf8'));
  } catch {
    console.log('::warning::Claude wrote no proofs.json: each check it took waits for the next try.');
  }
  let open = taken.filter((c) => !c.closed);
  // A session that never started (the plan was full, or Claude Code failed at once) is not a try: its checks
  // stay as they are, and the next job takes them when the hold ends.
  if (!raw && opt.execution) {
    let messages = null;
    try { messages = JSON.parse(readFileSync(opt.execution, 'utf8')); } catch { /* no session */ }
    if (!claudeStarted(messages)) {
      console.log(`::warning::Claude did no work in its session: the ${open.length} checks it took count no try and wait for the next job.`);
      open = [];
    }
  }
  const mergedCache = new Map();
  const merged = (pr) => {
    if (!mergedCache.has(pr)) mergedCache.set(pr, mergeOf(pr));
    return !!mergedCache.get(pr);
  };
  const { proofs, refused } = cleanProofs(raw, open, merged);
  for (const r of refused) console.log(`refused: ${r}`);
  for (const c of open) {
    const p = proofs.find((x) => x.id === c.id);
    if (p?.foundPr) c.found = mergedCache.get(p.foundPr) ?? mergeOf(p.foundPr);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? 'genesis-ai-dev/langquest-next';
  const key = process.env.LINEAR_API_KEY;
  const api = opt['dry-run'] ? dryApi() : key ? linearApi(key) : null;
  if (!api) console.log('::warning::No LINEAR_API_KEY: Linear does not hear what the proofs found.');
  else for (const line of await toLinear(api, proofs, open, { repo })) console.log(line);
  const done = [
    ...proofs.map((p) => ({ id: p.id, finding: p.finding, proof: p.proof, missing: p.missing, foundPr: p.foundPr, checkAt: p.checkAt })),
    ...taken.filter((c) => c.closed).map((c) => ({ id: c.id, finding: 'closed', proof: null, missing: null, foundPr: null, checkAt: null }))
  ];
  for (const p of done) {
    const c = taken.find((x) => x.id === p.id);
    console.log(`check ${p.id} (${ISSUE.test(c.item) ? c.item : c.item.split(':')[0] + ' item'}${c.pr ? `, PR ${c.pr}` : ''}): ${p.finding === 'wait' && lastTry(c) ? 'unproven' : p.finding}`);
  }
  if (opt['dry-run'] || !done.length) return;
  const kept = await door('POST', '?done=1', { runUrl: runUrl(), checks: done });
  console.log(`${kept.kept} checks kept`);
}

async function recheck(dir, opt) {
  const named = typeof opt.items === 'string' ? opt.items.split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (!opt.all && !named.length) throw new Error('recheck: --all, or --items LAN-1,research:<tag>');
  const key = process.env.LINEAR_API_KEY;
  if (!key) throw new Error('::error::Add the LINEAR_API_KEY secret: the open issues are in Linear.');
  const issues = openForCheck(await linearApi(key).openIssues()).map((i) => i.issue);
  const others = otherItems(await door('GET', '?items=1')).map((i) => i.item);
  const open = new Set([...issues, ...others]);
  const items = opt.all ? [...open] : named.map((i) => (ISSUE.test(i.toUpperCase()) ? i.toUpperCase() : i)).filter((i) => open.has(i));
  const checks = items.map((item) => ({ item, pr: null, mergedAt: null, why: null }));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'recheck.json'), JSON.stringify(items));
  if (opt['dry-run'] || !checks.length) {
    console.log(`${checks.length} items to check again (dry run or none)`);
    return;
  }
  let kept = 0;
  for (let i = 0; i < checks.length; i += 400) kept += (await door('POST', '', { runUrl: runUrl(), checks: checks.slice(i, i + 400) })).kept;
  console.log(`${items.length} open items (${issues.length} Linear issues, ${others.length} other items); ${kept} new checks wait`);
}

async function main() {
  const [command, dir, ...rest] = process.argv.slice(2);
  const opt = flags(rest);
  if (command === 'due') {
    // Before the door or its migration is live, the hourly run says so and starts no proof: nothing waits yet.
    const answer = await door('GET', '?due=1').catch((e) => {
      console.log(`::warning::The checks that wait could not be counted: ${e.message}`);
      return { due: 0 };
    });
    const due = Number(answer?.due) || 0;
    console.log(`${due} checks wait for a proof`);
    let room = JOBS_MAX;
    if (due) {
      const { reading, why: noReading } = await readPlan();
      const r = roomFor(reading);
      room = r.room;
      if (r.why) console.log(`::notice::${room ? `Only ${room} proof job` : 'No proof job'} now: ${r.why}${reading ? '' : ` (${noReading})`}. The fix team keeps the rest.`);
    }
    return output({ due, shards: JSON.stringify(shardsFor(due, room)) });
  }
  if (!dir || !['recheck', 'take', 'apply'].includes(command)) {
    console.error('usage: merge-checks.mjs due | recheck <dir> (--all | --items a,b) | take <dir> [--max n] | apply <dir> --from-copy <dir> [--execution <file>] [--dry-run]');
    process.exit(2);
  }
  if (command === 'recheck') return recheck(dir, opt);
  if (command === 'take') return take(dir, opt);
  return apply(dir, opt);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
