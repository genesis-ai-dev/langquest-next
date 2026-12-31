#!/usr/bin/env node
// The watch for user issues, around Claude (.github/workflows/user-issues.yml,
// docs/diagnostics.md "The watch for user issues", decisions.md 202). Plain
// Node, no packages, so the workflow needs no `npm ci`. This file runs the
// steps; the rest is in its parts, which the workflow copies with it:
// user-issues-text.mjs (the words on issues, Claude's decisions checked),
// -linear.mjs (the issues, through scripts/issues-door.mjs), -evidence.mjs (the Worker and what Claude looks at),
// -logs.mjs (the logs of the moment) and -fix.mjs (draft fixes and an
// admin's instructions).
//
//   node scripts/user-issues.mjs thread-note <dir>
//                                              a developer's Claude thread's note (NOTE_ISSUE, NOTE_TEXT), from a run
//                                              it dispatched (scripts/fix-team.mjs note), to the Worker
//   node scripts/user-issues.mjs fetch <dir>   first tells the Worker which of its issues closed or opened again
//                                              (with the pull request that fixed each, when named);
//                                              then what is new (watch.json), with what came with it in
//                                              <dir>/evidence (its phones' records, never a picture a
//                                              person sent), the team's issues (linear.json), and the issues
//                                              other agents filed that the watch does not know yet (others.json);
//                                              writes look=<n>, grew=<n> and others=<n> to GITHUB_OUTPUT
//   node scripts/user-issues.mjs file <dir>    each issue of others.json as a kind filed under its own issue;
//                                              decisions.json, as Claude wrote it: an issue for each new
//                                              problem, assigned to USER_ISSUES_ASSIGNEE when set (none today), and a comment on each
//                                              issue the team already had (reopened when it was closed) and on
//                                              each that more people hit since; then tells the Worker what was
//                                              done, so nothing is filed twice; writes fixes=<the new issues' ids,
//                                              then the issues an admin left an instruction on, as JSON> to
//                                              GITHUB_OUTPUT, at most FIX_MAX
//   node scripts/user-issues.mjs fix-context <dir> <issue>
//                                              the issue Claude writes a draft fix for (issue.json), with
//                                              its phones' records in <dir>/evidence, and the ids and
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
// The issues live in the database since 2026-12-22 (docs/issues-plan.md): the job files and changes them at the
// app Worker's /api/issues with the same kind of token (scripts/issues-door.mjs). The repository is public and so are its
// Actions logs: this prints counts, kinds' keys and issue ids, never what a
// person wrote.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { limit } from './flow.mjs';
import { oldPathsOf, pathsOf, runUrl } from './tutorial-review.mjs';
import { isClosedState, ISSUE_PREFIX, KEY } from './watch-model.mjs';
import { DAY_HOURS, dayEnd, dayOf, ENDED, gate, gateInput, github as githubAs, graphql, markReady, saidWhen, waitedItsDay, LABELS, MERGE_MARK, mergeSaidAt, MERGE_TRIES, TEAM_WORKS, pictureOf, PICTURES, planNext, planOf, PROBE_TEST, readsOf, RETRY_REASONS, retryOf, fixTryOf, saysAskFirst, saysMerge, toDraft, toWaiting, TRIES, triesOf, withTry } from './agent-team.mjs';
import { LIMITS, backComment, checkDecisions, closedWithNotes, cut, gitMerges, grewComment, isObj, ISSUE_ID, issueDescription, knownComment, lookedOf, agentIssueLooked, agentIssuesToAdd, claudeTakes, nightlyNoResult, noteReopenComment, openState, plural, prioritiesToSend, redact, statesToSend, text } from './user-issues-text.mjs';
import { issuesDoor } from './issues-door.mjs';
import { LINEAR_DAYS, watchIssues } from './user-issues-linear.mjs';
import { ask, call, EVIDENCE_PHONES, evidencePlan, fetchEvidence, leaks, linearKept, privateOf, withEvidence } from './user-issues-evidence.mjs';
import { keptLogs, saveLogs } from './user-issues-logs.mjs';
import { FILM_STILL, filmStillOf } from './film-still.mjs';
import { fileOthers, othersSaid } from './user-issues-others.mjs';
import { checksIn, PHONE_SAID, phonePicture, phonesSaw, pictureChecks } from './phone-seen.mjs';
import { askStrategist, needsPlan, planSummary, RAISED_MARK, raisedComment, toRaise } from './user-issues-plan.mjs';
import { messagesOf, refusedOf } from './claude-usage.mjs';
import { approvedVersion, branchComment, cardInLinear, closedSaid, linkedPulls, checkFix, checkResults, choicesOf, dropMergeClaims, dueToTake, FIX_BOT, FIX_LIMITS, FIX_MAX, fixBody, fixBranch, fixComment, fixRecord, fixRefusal, linearChanges, noFixComment, NOTE_ID, noteAnswer, noteIdsOf, refusalSaid, refusedAgainOf, partsLeftOut, leftOutSaid, lostSaid, lostAgainOf, LOST_NOFIX, NO_START_NOFIX, NO_START_SAID, noStartAgainOf, againComment, filmsToTake, goesFirst, notesToTake, notMerging, OPEN_AGAIN, orderToTake, PICTURE_SPEC, planReads, planRecord, provedRecord, refusedWhy, repairOf, retryComment, repairsOf, REPO, researchToTake, sha256, fixPullsWaiting, FIX_PULLS_MAX, notesForClaude, orderForClaude, orderWhilePullsWait, untriedToTake, updateComment, whyInOrder } from './user-issues-fix.mjs';

// What the watch's other scripts and tests import from here lives in its parts.
export { backComment, checkDecisions, closedWithNotes, factsOf, grewComment, issueDescription, keysIn, knownComment, LIMITS, linesOf, lookedOf, mergesOf, noteReopenComment, openState, prioritiesToSend, redact, statesToSend, stepsOf, WATCH_SAW, when } from './user-issues-text.mjs';
export { LINEAR_DAYS, statusFor, watchIssues } from './user-issues-linear.mjs';
export { API, AUDIENCE, call, EVIDENCE_PHONES, evidencePlan, fetchEvidence, leaks, linearKept, phoneFacts, PHONES_PER_KIND, privateOf, quotedBySomeone, withEvidence } from './user-issues-evidence.mjs';
export { askOf, BUILD_LINE, buildReads, kindLogs, LOGS_BATCH, LOGS_DAY, LOGS_KINDS, LOGS_MINUTES, logsPlan, logsSearchOf, MOMENT_READS, savedRead, saveLogs } from './user-issues-logs.mjs';
export { branchComment, cardInLinear, cardOf, cardText, checkFix, checkResults, CHOICES, choicesOf, dropMergeClaims, dueToTake, FIX_LIMITS, FIX_MAX, FIX_REFUSED, fixBody, fixBranch, fixComment, fixRecord, fixRefusal, ISSUE_OF_BRANCH, lessonOf, LINEAR_CHANGES, linearChanges, noFixComment, noteAnswer, noteIdsOf, FILM_FAULTS_MAX, filmsToTake, goesFirst, hurtsTeams, notesToTake, notesForClaude, notMerging, OPEN_AGAIN, orderToTake, orderForClaude, orderWhilePullsWait, fixPullsWaiting, FIX_PULLS_MAX, PICTURE_SPEC, planReads, planRecord, PRIORITY_NAMES, READ_CELL, READ_ROWS, refusedWhy, repairOf, repairsOf, retryComment, researchToTake, untriedToTake, updateComment, WATCH_SCRIPTS, whyInOrder } from './user-issues-fix.mjs';

export { oldPathsOf, pathsOf };

// ---- the steps ------------------------------------------------------------------------------------

async function captureLogs(dir) {
  const path = join(dir, 'watch.json');
  const watch = readJson(path);
  const got = await saveLogs(dir, watch);
  writeFileSync(path, JSON.stringify(got.watch, null, 2));
  output({ logs: got.saved, back: got.watch.logsBack ?? 0 });
}

/**
 * How many of the fix team's pull requests wait (fixPullsWaiting), read with the job's own read-only token: those
 * whose issue is still open. When the issues cannot be read, each open pull request counts.
 * 0 when GitHub cannot say: a failed read never stops the fix team.
 */
async function fixPullsOpen(api) {
  try {
    let pulls = [];
    for (let page = 1; page <= 5; page += 1) {
      const got = await githubAs('GET', `/pulls?state=open&per_page=100&page=${page}`);
      if (got.status !== 200 || !Array.isArray(got.json)) throw new Error(`GitHub answered ${got.status}`);
      pulls = pulls.concat(got.json);
      if (got.json.length < 100) break;
    }
    const closed = await api.states(fixPullsWaiting(pulls)).then((read) => read.filter((i) => isClosedState(i.state)).map((i) => i.identifier)).catch(() => []);
    if (closed.length) console.log(`${closed.join(', ')}: closed, so the open pull request of its fix does not count as one that waits`);
    return fixPullsWaiting(pulls, closed).length;
  } catch (e) {
    console.log(`::warning::could not count the fix pull requests that wait (${e instanceof Error ? e.message : e}); new fixes start as before`);
    return 0;
  }
}

/** The team's issues, through the door for the jobs (scripts/issues-door.mjs): the job needs `id-token: write`. */
function linearClient() {
  return watchIssues(issuesDoor({ workflow: 'user-issues.yml', as: 'Claude (user issues)' }));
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
  // Issues closed are closed for the watch before anything is looked at, so a fixed
  // problem is neither commented on as grown nor handed to Claude.
  if (watch.issues?.length) {
    // The issues in the order too: the research's have no kind of the watch's, and their priority says which go first.
    const waits = (Array.isArray(watch.order) ? watch.order : []).filter((o) => !watch.issues.some((i) => i.issue === o.issue));
    const read = [...(await linearClient().states(watch.issues.map((i) => i.issue))), ...(waits.length ? await linearClient().states(waits.map((o) => o.issue)) : [])];
    const states = statesToSend(watch.issues, read, gitMerges());
    // Each open issue's priority, for the order the fix team takes them (docs/agent-team.md "Which issue Claude takes first").
    const priorities = prioritiesToSend([...watch.issues, ...waits], read);
    if (states.length || priorities.length) {
      const done = await call('POST', { sha: headSha(), runUrl: runUrl(process.env), looked: [], grew: [], states, priorities });
      for (const s of states) console.log(`${s.issue} is ${s.state}: ${s.closed ? `closed for the watch${s.fixedBy ? `, fixed by PR ${s.fixedBy}` : ''}` : 'open'}`);
      console.log(`told the Worker: ${done.closed} closed, ${done.reopened} open again`);
      watch = await call('GET');
    }
  }
  if (watch.look.length) watch = { ...watch, look: withEvidence(watch.look, await fetchEvidence(dir, evidencePlan(watch.look))) };
  writeFileSync(join(dir, 'watch.json'), JSON.stringify(watch, null, 2));
  const busy = watch.look.length > 0 || watch.grew.length > 0;
  // Must the strategist make a new plan of the issues that wait (docs/agent-team.md "The strategist's plan")? Only when
  // the Worker can keep one (`strategy` is there after its migration). It reads the titles and cards from linear.json.
  const plan = Object.hasOwn(watch, 'strategy') ? needsPlan({ plan: watch.strategy, order: watch.order }) : { yes: false, why: 'the Worker cannot keep a plan yet' };
  const issues = busy || plan.yes ? await linearClient().issues(new Date(Date.now() - LINEAR_DAYS * 86_400_000).toISOString()) : [];
  writeFileSync(join(dir, 'linear.json'), JSON.stringify({ issues }, null, 2));
  // The issues other agents filed that the watch does not know yet (docs/agent-team.md "Issues other agents found"):
  // the nightly tests' failures and Ask Claude's findings. One read of the issues each run; the step `file` adds each as a
  // kind, so the fix team takes it. A failed read waits for the next run.
  const others = agentIssuesToAdd(await linearClient().agentIssues().catch((e) => {
    console.log(`::warning::could not read the issues other agents filed (${e instanceof Error ? e.message : e}); they come next run`);
    return [];
  }), watch.issues);
  writeFileSync(join(dir, 'others.json'), JSON.stringify({ issues: others }, null, 2));
  const notes = Array.isArray(watch.notes) ? watch.notes.length : 0;
  const research = Array.isArray(watch.research) ? watch.research.length : 0;
  const untried = Array.isArray(watch.untried) ? watch.untried.length : 0;
  // Every issue that waits for the fix team (ops_user_issue_order), or before its migration the plans whose time came:
  // the step `file` must run for them too, also when nothing is new (docs/agent-team.md "Which issue Claude takes first").
  const waiting = Array.isArray(watch.order) ? watch.order.length : Array.isArray(watch.due) ? watch.due.length : 0;
  // The open issues whose failure is there again now: the next step saves their logs (docs/agent-team.md "The logs of the moment").
  const back = Array.isArray(watch.back) ? watch.back.length : 0;
  output({ look: watch.look.length, grew: watch.grew.length, notes, research, untried, waiting, back, others: others.length, plan: plan.yes ? 'yes' : 'no' });
  console.log(`watch: the strategist ${plan.yes ? 'makes a new plan' : 'keeps its plan'}: ${plan.why}`);
  if (others.length) console.log(`watch: ${others.length} issues other agents filed are new to the watch: ${others.map((i) => i.identifier).join(', ')}`);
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
  // While the watch's Claude plan is full, Claude judged nothing (the workflow's gate, scripts/claude-plan.mjs):
  // every kind comes back next run, and the rest of the filing goes on.
  const lookHeld = process.env.LOOK_HELD === 'true' && !existsSync(path);
  if (lookHeld && watch.look.length) console.log(`the watch's Claude plan is full: ${watch.look.length} kinds wait for it and come back next run`);
  if (watch.look.length && !lookHeld && !existsSync(path)) throw new Error('Claude wrote no decisions.json; the kinds come back next run.');
  const plan = checkDecisions(watch.look.length && !lookHeld ? readJson(path) : {}, watch, linear);
  for (const d of plan.dropped) console.log(`::warning::decisions.json ${d}`);
  if (plan.undecided.length && !lookHeld) console.log(`::warning::${plan.undecided.length} kinds got no verdict and come back next run`);

  const api = linearClient();
  const run = runUrl(process.env);
  const kindOf = new Map(watch.look.map((k) => [k.key, k]));
  const looked = [];
  const grew = [];
  // The closed issues this run opens again, for the Worker to keep open on the dashboard at once.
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
    const input = { teamId: team.teamId, labelIds: [team.labelId], title: `${ISSUE_PREFIX}${f.title}`, description: issueDescription(f, kinds, run), priority: f.priority };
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
        console.log(`::warning::${k.issue} is not an issue; ${k.keys.join(', ')} come back next run`);
        continue;
      }
      await api.comment(issue.id, knownComment(k, kinds, run));
      // Pointed to again after it closed: the problem shows again, so it is open again, with every kind of it
      // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
      const reopen = isClosedState(issue.state);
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
        console.log(`::warning::${id} is not an issue any more`);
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
  // With 0 issues at each start in the flow, the team writes no fix and reads no instruction (scripts/agent-team.mjs TEAM_WORKS).
  // Without its own Claude token (AGENT_TEAM_CLAUDE_TOKEN, docs/agent-team.md) the team does nothing, as when off.
  // While the team's Claude plan is full (the workflow's gate, scripts/claude-plan.mjs) it takes nothing either: no
  // instruction and no issue is handed to a fix job, so none is used up and no try is counted
  // (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
  const noToken = process.env.HAS_TEAM_TOKEN !== 'true';
  const planFull = process.env.CLAUDE_PLAN_FULL === 'true';
  const off = !TEAM_WORKS || noToken || planFull;
  if (off) console.log(noToken ? 'the agent team has no AGENT_TEAM_CLAUDE_TOKEN: no fix is written, and instructions wait'
    : !TEAM_WORKS ? 'the approved flow starts no fix: no fix is written' : 'the agent team\'s Claude plan is full: no fix is written, and the instructions and the issues wait for it');
  // An admin's instruction on a closed issue opens it again in Linear first: the person wants work on it
  // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
  for (const id of closedWithNotes(watch, opened)) {
    try {
      const issue = await api.issue(id);
      if (!issue || !isClosedState(issue.state)) continue;
      opened.push(openState(issue.identifier, await api.reopen(issue.id)));
      const film = watch.notes.some((n) => n.issue === id && n.claude === true);
      await api.comment(issue.id, noteReopenComment(run, film));
      console.log(`reopened ${id}: ${film ? 'Claude\'s look at the tutorial films' : 'an admin\'s instruction'} from the ops dashboard waits on it`);
    } catch (e) {
      console.log(`::warning::could not open ${id} again: ${e instanceof Error ? e.message : e}`);
    }
  }
  // An admin's instruction goes first (docs/agent-team.md "Which issue Claude takes first").
  const waitingPulls = off ? 0 : await fixPullsOpen(api);
  const pullsFull = waitingPulls > FIX_PULLS_MAX;
  const notes = notesForClaude(watch.notes);
  const noted = off ? { fixes: [], taken: [] } : notesToTake(notes, []);
  // The issues other agents filed that the watch does not know yet: each a kind of its own, filed under its issue, so
  // the fix team takes it in the order, as any other issue (docs/agent-team.md "Issues other agents found"). A nightly
  // flow that has no result (the phone's test driver stopped) says nothing about the app: it stays out.
  const othersPath = join(dir, 'others.json');
  for (const i of existsSync(othersPath) ? agentIssuesToAdd(readJson(othersPath).issues, watch.issues) : []) {
    try {
      const full = await api.full(i.identifier);
      if (!full) continue;
      if (nightlyNoResult(full.description)) {
        console.log(`${i.identifier}: a nightly flow with no result (the phone's test driver stopped); left to the test machine`);
        continue;
      }
      looked.push(agentIssueLooked({ ...i, url: full.url || i.url }));
      console.log(`${i.identifier}: filed by another agent (${agentIssueLooked(i).key.split(':')[0]}), added for the fix team`);
    } catch (e) {
      console.log(`::warning::could not read ${i.identifier} (${e instanceof Error ? e.message : e}); it comes next run`);
    }
  }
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
  // While more than FIX_PULLS_MAX of the team's fixes wait for a developer, no new fix starts but what a person sent and
  // what can hurt the teams: the instructions above and the pull requests `follow` hands back go on (Caleb Koster, 2026-12-21, 2026-12-26).
  if (pullsFull) console.log(`${waitingPulls} fix pull requests wait for a developer (more than ${FIX_PULLS_MAX}): no new fix starts but what a person sent and what can hurt the teams`);
  // Who takes it, Claude or a person: the approved flow's check `who`.
  if (order) order = orderWhilePullsWait(orderForClaude(order), waitingPulls);
  let handed = [];
  if (order) {
    // What a person sent and what can hurt the teams, then one fault that a film check found, then the rest of the order.
    const first = orderToTake(order.filter(goesFirst), noted.fixes);
    noted.fixes.push(...first.take);
    const films = filmsToTake(notes, noted.fixes, waitingPulls);
    if (films.taken.length) {
      await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: films.taken.map((n) => ({ id: n, taken: true })) });
      noted.fixes.splice(0, noted.fixes.length, ...films.fixes);
    }
    const rest = orderToTake(order, noted.fixes);
    noted.fixes.push(...rest.take);
    handed = [...first.handed, ...rest.handed];
    for (const id of [...first.take, ...rest.take]) {
      const o = order.find((x) => x.issue === id);
      console.log(`${id}: number ${order.indexOf(o) + 1} of ${order.length} in the order (${o.from}): ${whyInOrder(o)}`);
    }
  } else if (!off && !pullsFull) {
    // Before the order's migration is there, or when it could not be read: as before, the new issues first,
    // then the instructions, the plans whose time came, the research's and the issues never tried, each the oldest first.
    const start = claudeTakes({ watch: true }) ? fixes.slice(0, FIX_MAX) : [];
    const before = notesToTake(notes, start);
    noted.fixes.splice(0, noted.fixes.length, ...before.fixes);
    const due = dueToTake(watch.due, noted.fixes);
    noted.fixes.push(...due);
    handed = claudeTakes({ research: true }) ? researchToTake(watch.research, noted.fixes) : [];
    noted.fixes.push(...handed);
    if (claudeTakes({ watch: true })) noted.fixes.push(...untriedToTake(watch.untried, noted.fixes));
  }
  // First, the team's pull requests that did not get into main and that the job `follow` hands back
  // for a change (docs/agent-team.md "When a fix does not get into main"). They have room of their own.
  const repairs = off ? [] : repairsOf(process.env.REPAIRS).filter((id) => !noted.fixes.includes(id));
  noted.fixes.unshift(...repairs);
  if (repairs.length) console.log(`${repairs.join(', ')}: back to the fix team, since the pull request did not get into main or the daily check found something in it`);
  // Every issue the fix jobs get this run, so the dashboard knows when Claude started on it.
  const tried = noted.fixes.slice(0, 10);
  if (handed.length || tried.length) {
    await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: [], handed, tried });
    console.log(`told the Worker: ${tried.join(', ')} handed to the fix team${handed.length ? `, ${handed.join(', ')} from the research` : ''}`);
  }
  // The new issues Claude writes a draft fix for, and the issues with an instruction, in the jobs after this one.
  // How many managers work side by side and how long each has, from the approved flow's stage `fix`: the workflow's job
  // `fix` reads them here, with 70 minutes more for its other steps.
  const minutes = limit('fix', 'limit');
  output({ parallel: Math.max(1, FIX_MAX), minutes, jobMinutes: minutes + 70, relayMinutes: minutes + 40, fixes: JSON.stringify(noted.fixes), plans: JSON.stringify(Object.fromEntries(noted.fixes.map((id) => [id, planOf(plans[id])]))) });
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

/**
 * A new fix's one commit: the change on main as it is now (onMainNow), with main as its parent. The job's checkout
 * can be an hour old; GitHub reads a new branch against main, so a branch on an older main "changes" every workflow
 * file that main changed since, and GitHub refuses the workflow's push of it (LAN-385, 2026-12-15: a good fix was
 * lost so). When the change does not merge with main as it is now, the commit goes on the job's checkout, as before.
 */
export function newFixCommit(message, run = git) {
  const author = ['-c', `user.name=${FIX_BOT.name}`, '-c', `user.email=${FIX_BOT.email}`];
  try {
    const now = onMainNow(run);
    return run([...author, 'commit-tree', now.tree, '-p', now.main, '-F', '-'], message).trim();
  } catch (e) {
    console.log(`the fix goes on the job's checkout of main (${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 120)})`);
    run([...author, 'commit', '--no-verify', '-q', '-F', '-'], message);
    return run(['rev-parse', 'HEAD']).trim();
  }
}

/**
 * An issue's group in the strategist's plan, as the Worker sends it with the notes (groupOf), with the title of each
 * other issue that is still open in Linear; null when none is open, or Linear cannot be read.
 */
export async function groupFor(group, read = (ids) => linearClient().states(ids)) {
  if (!isObj(group) || !Array.isArray(group.others)) return null;
  const ids = group.others.filter((i) => ISSUE_ID.test(String(i))).slice(0, 40);
  if (!ids.length) return null;
  const states = await Promise.resolve().then(() => read(ids)).catch(() => null);
  if (!Array.isArray(states)) return null;
  const others = ids.map((i) => states.find((x) => x?.identifier === i)).filter((x) => x && !isClosedState(x.state)).map((x) => ({ identifier: x.identifier, title: redact(text(x.title)) }));
  if (!others.length) return null;
  return { lead: text(group.lead) || null, area: text(group.area) || null, guess: text(group.cause) || null, others };
}

/** The issue Claude writes a draft fix for: its title and description (what people wrote, addresses out). */
/** How far back the fix job lists main's merges for the manager (othersWork). */
export const OTHERS_HOURS = 48;
/** The most open pull requests whose files the fix job lists. */
export const OTHERS_OPEN = 40;

/**
 * Open pull requests and main's merges of the last OTHERS_HOURS, as the manager reads them in others-work.json:
 * number, title, branch, when, and the files each changes. `own` marks the team's own draft of this issue.
 * Pure: the step gives it what GitHub and git answered.
 */
export function othersWorkOf({ open = [], files = {}, merges = [] }, id) {
  const own = fixBranch(id);
  return {
    open: open.filter((p) => isObj(p) && Number(p.number) > 0).slice(0, OTHERS_OPEN).map((p) => ({
      pr: Number(p.number), title: cut(text(p.title), 200), branch: text(p.head?.ref), draft: p.draft === true, createdAt: text(p.created_at),
      ...(text(p.head?.ref) === own ? { own: true } : {}), files: (files[p.number] ?? []).slice(0, 50)
    })),
    merged: merges.slice(0, 60).map((m) => ({ pr: m.pr, title: cut(text(m.title), 200), mergedAt: m.mergedAt, files: (m.files ?? []).slice(0, 50) }))
  };
}

/** Writes others-work.json for the manager. A failure leaves an empty list and a warning: the fix goes on. */
async function othersWork(dir, id) {
  const got = { open: [], files: {}, merges: [] };
  try {
    const token = process.env.GH_TOKEN;
    const api = async (path) => {
      const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, { headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
      if (!res.ok) throw new Error(`GitHub ${path.split('?')[0]}: HTTP ${res.status}`);
      return res.json();
    };
    got.open = (await api('/pulls?state=open&per_page=100&sort=updated&direction=desc')).slice(0, OTHERS_OPEN);
    for (const p of got.open) got.files[p.number] = (await api(`/pulls/${p.number}/files?per_page=50`)).map((f) => f.filename);
  } catch (e) {
    console.log(`::warning::${id}: the open pull requests were not read (${String(e instanceof Error ? e.message : e).slice(0, 120)}); the manager reads them itself`);
  }
  try {
    const log = execFileSync('git', ['log', '--first-parent', '--merges', `--since=${OTHERS_HOURS} hours ago`, '--format=%H%x1f%cI%x1f%s%x1f%b%x1e', 'HEAD'], { encoding: 'utf8', maxBuffer: 8 << 20 });
    got.merges = log.split('\x1e').map((e) => e.trim()).filter(Boolean).flatMap((e) => {
      const [sha, at, subject, body = ''] = e.split('\x1f');
      const m = /^Merge pull request #(\d+) from /.exec(subject ?? '');
      if (!m) return [];
      const changed = execFileSync('git', ['diff', '--name-only', `${sha}^1`, sha], { encoding: 'utf8' }).split('\n').map((f) => f.trim()).filter(Boolean);
      return [{ pr: Number(m[1]), mergedAt: at, title: body.trim().split('\n')[0], files: changed }];
    });
  } catch (e) {
    console.log(`::warning::${id}: main's merges were not read (${String(e instanceof Error ? e.message : e).slice(0, 120)})`);
  }
  const work = othersWorkOf(got, id);
  writeFileSync(join(dir, 'others-work.json'), JSON.stringify(work, null, 2));
  console.log(`${id}: ${plural(work.open.length, 'open pull request')} and ${plural(work.merged.length, 'merge')} of the last ${OTHERS_HOURS} hours, in others-work.json for Claude`);
}

async function fixContext(dir, id) {
  if (!ISSUE_ID.test(id ?? '')) throw new Error(`not an issue: ${id}`);
  mkdirSync(dir, { recursive: true });
  const issue = await linearClient().full(id);
  if (!issue) throw new Error(`${id} is not in Linear`);
  // What was sent, for the patch step to keep out of this public repository: kept where Claude does not write.
  const priv = privateOf(issue.description);
  if (process.env.FIX_PRIVATE) writeFileSync(process.env.FIX_PRIVATE, JSON.stringify(priv));
  const plan = { phones: priv.installs.slice(0, EVIDENCE_PHONES).map((installId) => ({ installId, at: null })) };
  const got = await fetchEvidence(dir, plan);
  const evidence = {
    phones: Object.values(got.phones).map((p) => p.path),
    // The logs the watch kept at the moment it saw the failure, the newest first: the Worker's own keep only a day
    // (docs/agent-team.md "The logs of the moment").
    logs: await keptLogs(dir, id)
  };
  // A pull request of the team that did not get into main, handed back by the job `follow`: Claude starts
  // from its change, with why and the failed jobs' logs. An admin's instructions wait for the next run.
  const repairPath = process.env.FIX_REPAIR ? join(process.env.FIX_REPAIR, `${id}.json`) : '';
  let repair = repairPath && existsSync(repairPath) && readFileSync(repairPath).length < 200_000 ? repairOf((() => { try { return readJson(repairPath); } catch { return null; } })(), id) : null;
  // What an admin told Claude to do with it from the ops dashboard, and the draft fix it has, to start from.
  const notes = await ask(`?notes=${id}`).catch((e) => {
    console.log(`${id}: no instructions read (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    return null;
  });
  const waiting = Array.isArray(notes?.waiting) ? notes.waiting.filter((n) => isObj(n) && NOTE_ID.test(text(n.id)) && text(n.text).trim()) : [];
  const told = [...waiting, ...(Array.isArray(notes?.before) ? notes.before : [])].filter(isObj);
  // The daily check's finding on a fix that waits: a person's new message goes first, and without the people's words
  // on the issue Claude does not write the fix again (scripts/waiting-fixes.mjs).
  if (repair?.waits && !notes) throw new Error('the messages on the issue were not read, so the fix that waits is not written again');
  if (repair?.waits && waiting.length) repair = null;
  // Fix it on a tutorial video's card: the admin's word is the yes, unless they asked to see the change first.
  // Read here, where Claude cannot write (docs/agent-team.md).
  const go = told.some((n) => n.go === true);
  // Nobody but Claude gave that yes: its look at the tutorial films found the fault and handed it over
  // (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md). `person`: someone wrote what waits now.
  const byClaude = go && !told.some((n) => n.go === true && n.claude !== true);
  const person = waiting.some((n) => n.claude !== true);
  // Claude's hand-over is taken up to TRIES times (ops._note_tries): on the last one it gets its answer, whatever comes.
  const last = !person && waiting.some((n) => Number(n.tries) >= TRIES);
  // Only a person's words can ask to wait: Claude's own hand-over quotes a problem, which may say anything. A fix that
  // waits and that a person wrote about never starts its day with a new version: they tapped Stop it, or it does what they said.
  const people = told.filter((n) => n.claude !== true).map((n) => n.text);
  const askFirst = notes?.askFirst === true || saysAskFirst(people) || (Boolean(repair?.waits) && people.length > 0);
  // A developer claimed the issue on the ops dashboard: Claude assists them, and its change never merges by itself.
  const claimed = notes?.claimed === true;
  // "Merge it" stays with the issue while Claude changes the fix to get it into main: the version the person said yes
  // to, for the manager and the reviewer to compare with, kept where Claude cannot write (saidPatch).
  const said = mergeSaidFor(id, dir, told);
  const saidBy = said ? { mergeSaid: { at: said, words: redact(text(told.find((n) => n.at && Date.parse(n.at) === Date.parse(said))?.text)), patch: join(dir, 'approved.patch') } } : {};
  if (repair) {
    const draft = draftOnto(dir, fixBranch(id));
    const before = draft.applied ? worktreeHash(dir) : null;
    // A fix that waits is written again as a new one is: with what the admins said on it before, how they decide, and
    // the work of others, which may have repaired it already.
    const choices = repair.waits ? choicesOf(notes.choices) : null;
    const waits = repair.waits ? { before: (Array.isArray(notes.before) ? notes.before : []).map((n) => ({ at: n.at, text: redact(n.text), answer: n.answer ?? null, ...fromOf(n) })), ...(choices ? { choices } : {}) } : {};
    if (repair.waits) await othersWork(dir, id);
    if (process.env.FIX_NOTES) writeFileSync(process.env.FIX_NOTES, JSON.stringify({ ids: [], repair: { pr: repair.pr, draft: before, ...(repair.waits ? { waits: repair.waits } : {}) }, go, byClaude, askFirst, claimed, mergeSaid: said }));
    writeFileSync(join(dir, 'issue.json'), JSON.stringify({ identifier: issue.identifier, url: issue.url, title: issue.title, description: redact(issue.description), evidence, repair: { ...repair, draft }, ...waits, ...saidBy, ...(go ? { fixIt: { askFirst, ...(byClaude ? { from: 'look' } : {}) } } : {}), ...(claimed ? { claimed: true } : {}) }, null, 2));
    console.log(`${id}: handed to Claude to ${repair.waits ? 'write the fix that waits again,' : 'get'} PR ${repair.pr}${repair.waits ? '' : ' into main'} (${draft.applied ? 'its change applied' : 'its change does not apply to main'}, ${plural(repair.failures.length, 'failed job')})`);
    return;
  }
  const instructed = waiting.length ? {
    // `from`: who wrote it, an admin on the ops dashboard or a developer's Claude thread (`thread`: the GitHub login).
    instructions: waiting.map((n) => ({ at: n.at, text: redact(n.text), ...fromOf(n) })),
    before: (Array.isArray(notes.before) ? notes.before : []).map((n) => ({ at: n.at, text: redact(n.text), answer: n.answer ?? null, ...fromOf(n) })),
    draft: draftOnto(dir, fixBranch(id))
  } : {};
  if (waiting.length || claimed || said) {
    // The change as it is before Claude (staged, so `git diff` shows only what Claude adds), to say after
    // it whether Claude changed anything: kept where Claude does not write.
    const before = instructed.draft?.applied ? worktreeHash(dir) : null;
    // Whether the admin's own words can mean "merge it as it is": read here, where Claude cannot write.
    if (process.env.FIX_NOTES) writeFileSync(process.env.FIX_NOTES, JSON.stringify({ ids: waiting.map((n) => n.id), draft: before, saysMerge: saysMerge(waiting.filter((n) => !text(n.thread) && n.claude !== true).map((n) => n.text)), go, byClaude, person, last, askFirst, claimed, mergeSaid: said }));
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
  // The issue's group in the strategist's plan: the open others, with their titles, for the manager to prove whether
  // its change takes them away too (docs/agent-team.md "The strategist's plan"). The strategist's cause is a guess.
  const group = await groupFor(notes?.group);
  if (group) console.log(`${id}: in a group of the strategist's plan with ${group.others.map((o) => o.identifier).join(', ')}`);
  // The work of others that may already fix it: open pull requests and the merges of the last two days
  // (docs/decisions/2026-12-17-prove-once-before-the-merge.md; LAN-508 got a second fix while a thread merged one).
  await othersWork(dir, id);
  writeFileSync(join(dir, 'issue.json'), JSON.stringify({ identifier: issue.identifier, url: issue.url, title: issue.title, description: redact(issue.description), evidence, ...instructed, ...saidBy, ...(lastPlan ? { plan: lastPlan } : {}), ...(go ? { fixIt: { askFirst, ...(byClaude ? { from: 'look' } : {}) } } : {}), ...(claimed ? { claimed: true } : {}), ...(choices ? { choices } : {}), ...(group ? { group } : {}) }, null, 2));
  if (choices) console.log(`${id}: with ${plural(choices.lessons.length, 'rule')} learned from the admins' answers, ${plural(choices.answers.length, 'answered instruction')} and ${plural(choices.handled.length, 'issue')} they closed`);
  console.log(`${id}: handed to Claude for a draft fix${waiting.length ? `, with ${plural(waiting.length, 'instruction')} from the ops dashboard${instructed.draft.branch ? ` and its draft fix (${instructed.draft.applied ? 'applied' : 'not applied'})` : ''}` : ''}`);
}

/** Everything changed in the checkout against main, but <dir>, as one patch. */
function worktreePatch(dir) {
  stageChange(dir);
  return git(['diff', '--cached', '--binary']);
}

/** That change's hash, the same in any copy of the repository (full object names). */
function worktreeHash(dir) {
  stageChange(dir);
  return sha256(git(['diff', '--cached', '--binary', '--full-index']));
}

/**
 * Everything Claude changed, staged, but what the patch leaves out (`partsLeftOut`): the empty files of Claude
 * Code's sandbox, and changes to paths a fix may never change. Answers the latter, for the card.
 */
function stageChange(dir) {
  git(['add', '-A', '--', '.', `:(exclude)${dir}`]);
  const fields = git(['diff', '--cached', '--name-status', '--no-renames', '-z']).split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const path = fields[i + 1];
    changes.push({ status: fields[i], path, size: existsSync(path) ? statSync(path).size : -1 });
  }
  const { stubs, refused } = partsLeftOut(changes);
  const out = [...stubs, ...refused];
  if (out.length) git(['reset', '-q', '--', ...out]);
  if (stubs.length) console.log(`left out ${plural(stubs.length, 'empty file')} of Claude Code's sandbox`);
  if (refused.length) console.log(`left out ${plural(refused.length, 'change')} to a path a fix may not change`);
  return refused;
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

/** Where the version a person said to merge is kept, beside FIX_NOTES: outside the checkout, so Claude cannot change it. */
const saidPatch = () => (process.env.FIX_NOTES ? `${process.env.FIX_NOTES}.approved.patch` : null);

/**
 * When a person said "merge it" on this issue and it still stands (mergeSaidAt), with the version they said it to in
 * saidPatch() and in <dir>/approved.patch for Claude to read. Null when nobody did, when that version got into main (a
 * "merge it" is for one fix), or when it cannot be read: then the fix waits for a developer, as any other.
 */
function mergeSaidFor(id, dir, told) {
  const at = mergeSaidAt(told);
  const path = saidPatch();
  if (!at || !path) return null;
  try {
    const branch = fixBranch(id);
    if (!git(['ls-remote', '--heads', 'origin', branch]).trim()) return null;
    const ref = `refs/remotes/origin/${branch}`;
    git(['fetch', '-q', '--depth=600', 'origin', `+refs/heads/${branch}:${ref}`]);
    const patch = approvedVersion(git, ref, at);
    if (!patch) return null;
    writeFileSync(path, patch);
    writeFileSync(join(dir, 'approved.patch'), patch);
    console.log(`${id}: a person said to merge this fix, and that still stands`);
    return at;
  } catch (e) {
    console.log(`${id}: the version a person said to merge could not be read (${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 120)})`);
    return null;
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
  // The Claude plan refused the manager before it did any work (it filled after the watch's gate): not a try. The
  // job `open` leaves the instruction unanswered and the issue's try number as it was, so both come back.
  if (!isObj(raw) && noStart(process.env.FIX_EXECUTION)) {
    leaveResult(out, NO_START_NOFIX);
    return console.log('the Claude plan refused the manager before it did any work: no try is counted, and the issue and its instructions wait for the plan');
  }
  const fix = checkFix(isObj(raw) ? raw : { noFix: 'Claude wrote no fix.json.', ended: true });
  const leftOut = stageChange(dir);
  let patch = git(['diff', '--cached', '--binary']);
  if (!fix.noFix && !patch) fix.noFix = leftOut.length ? 'Claude changed only files that a fix may not change.' : 'Claude changed no file.';
  // Part of the change was left out (partsLeftOut): the rest goes on, a developer reads it, and the card says so.
  if (!fix.noFix && leftOut.length) {
    if (['fix', 'approved'].includes(fix.verdict)) fix.verdict = 'review';
    writeFileSync(join(out, 'left-out.json'), JSON.stringify({ files: leftOut }));
  }
  // With an admin's instructions: their ids, and whether Claude changed the draft fix it started from.
  const notesPath = process.env.FIX_NOTES;
  const notes = notesPath && existsSync(notesPath) ? readJson(notesPath) : null;
  const noteIds = noteIdsOf(notes);
  const changed = Boolean(patch) && (typeof notes?.draft !== 'string' || notes.draft !== worktreeHash(dir));
  // This repository is public: a change or fix.json that carries what was sent is not kept.
  const privPath = process.env.FIX_PRIVATE;
  const priv = privPath && existsSync(privPath) ? readJson(privPath) : null;
  if (priv && leaks([patch, fix.summary, fix.tests, fix.noFix, fix.answer, fix.offer, fix.cause, fix.proof, fix.why, fix.twins, fix.noPhone, ...fix.others.flatMap((o) => [o.title, o.problem, o.seen]), fix.next?.do, fix.next?.steps, ...(fix.next?.reads ?? []), ...Object.values(fix.card ?? {})].join('\n'), priv)) {
    fix.noFix = 'Claude\'s change carried part of what was sent (the person\'s words or an id), and this repository is public, so it was not kept.';
    fix.summary = '';
    fix.tests = '';
    fix.answer = '';
    fix.offer = null;
    Object.assign(fix, { verdict: 'review', cause: '', proof: '', why: '', twins: '', noPhone: '', others: [], phonePicture: null, phoneBefore: null, next: null, card: null });
    patch = '';
  }
  // The same for each change in Linear with words of Claude's (a title, a comment): one that carries what was sent is dropped.
  if (priv) fix.linear = linearKept(fix.linear, priv);
  // A verdict that means "no change" with a change, or "approved" without the admin's word, is a change a developer reads.
  if (patch && ['not_a_bug', 'unconfirmed'].includes(fix.verdict)) fix.verdict = 'review';
  // "Merge it as it is": the admin's words say so, the manager's verdict is `approved`, and the draft fix is as it was.
  const asItIs = noteIds.length > 0 && notes?.saysMerge === true && fix.verdict === 'approved' && Boolean(patch) && !changed;
  // The "merge it" stays when Claude had to change the code (a conflict with main, a red check): the manager says that
  // the fix still does what the person said yes to, and the reviewer compares the two versions (gate, `again`).
  const again = !asItIs && changed && fix.verdict === 'approved' && typeof notes?.mergeSaid === 'string' && existsSync(saidPatch() ?? '');
  if (again) copyFileSync(saidPatch(), join(out, 'approved.patch'));
  const approved = asItIs || again;
  if (fix.verdict === 'approved' && !approved) fix.verdict = 'review';
  // The changes in Linear the manager chose from the admin's instruction; none in a run with no instruction.
  const linear = noteIds.length > 0 && notes?.person !== false ? fix.linear : [];
  // The steps to the screen where the problem shows, which the picture job runs without the change and,
  // when there is one, with it: the issue's picture on its card, and a display fix's proof.
  // They are not part of the change. Like the change, they may carry nothing of what was sent.
  const specPath = join(dir, PICTURE_SPEC);
  if (existsSync(specPath) && readFileSync(specPath).length < 20_000) {
    const spec = readFileSync(specPath, 'utf8');
    if (!priv || !leaks(spec, priv)) writeFileSync(join(out, PICTURE_SPEC), spec);
  }
  // A tutorial video that shows an old screen: which film, and the second where the old screen shows. The picture
  // job takes that still from the published film as the picture before (scripts/film-still.mjs).
  const stillPath = join(dir, FILM_STILL);
  const still = existsSync(stillPath) && readFileSync(stillPath).length < 2_000 ? filmStillOf((() => { try { return readJson(stillPath); } catch { return null; } })()) : null;
  // Not for a display fix: its pictures are the screen without the change and with it, its proof.
  if (still && !fix.display) writeFileSync(join(out, FILM_STILL), JSON.stringify(still));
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
  // What the simulated phones showed of this very change, and the two pictures the manager chose (phone-seen.mjs).
  const phones = process.env.FIX_PHONES;
  if (phones && patch && !fix.noFix) {
    const tries = checksIn(phones);
    const saw = phonesSaw(patch, tries);
    writeFileSync(join(out, PHONE_SAID.json), JSON.stringify(saw));
    const from = pictureChecks(tries, saw.seen);
    for (const [name, chosen, ids] of [[PHONE_SAID.picture, fix.phonePicture, from.picture], [PHONE_SAID.before, fix.phoneBefore, from.before]]) {
      const bytes = phonePicture(phones, chosen, ids, PICTURES.maxBytes);
      if (bytes) writeFileSync(join(out, name), bytes);
    }
  }
  // `go`, `askFirst` and `claimed` as fixContext read them before Claude: the gate reads them (gateInput).
  if (noteIds.length || notes?.go === true || notes?.claimed === true || again) {
    writeFileSync(join(out, 'notes.json'), JSON.stringify({ ids: noteIds, changed: changed && Boolean(patch), approved, again, saysMerge: notes?.saysMerge === true, linear, go: notes?.go === true, byClaude: notes?.byClaude === true, person: notes?.person !== false, last: notes?.last === true, askFirst: notes?.askFirst === true, claimed: notes?.claimed === true }));
  }
  // A pull request handed back by the job `follow`: which, and whether Claude changed its change.
  if (Number.isInteger(notes?.repair?.pr)) writeFileSync(join(out, 'repair.json'), JSON.stringify({ pr: notes.repair.pr, changed: Boolean(patch) && notes.repair.draft !== worktreeHash(dir), ...(notes.repair.waits ? { waits: notes.repair.waits } : {}) }));
  // The manager's model and effort, as the workflow set them for this job.
  writeFileSync(join(out, 'plan.json'), JSON.stringify(planOf({ model: process.env.FIX_MODEL, effort: process.env.FIX_EFFORT })));
  writeFileSync(join(out, 'fix.json'), JSON.stringify(fix, null, 2));
  if (!fix.noFix) writeFileSync(join(out, 'fix.patch'), patch);
  console.log(fix.noFix ? 'no draft fix' : `a draft fix: ${patch.length} bytes`);
}

/**
 * The fix job's last word when a step after Claude failed before fixPatch saved its result (the workflow runs it
 * only then): a fix.json that says the change was lost (LOST_NOFIX), the instructions the job took and the plan, so
 * the job `open` answers them and Claude writes the fix again (tellLost). Before, the job uploaded nothing: the
 * instruction got no answer and the card said "a person must decide" (LAN-385, 2026-12-14). Runs nothing of Claude's.
 */
function fixLost() {
  const out = process.env.FIX_OUT;
  if (!out) throw new Error('fix-lost needs FIX_OUT');
  mkdirSync(out, { recursive: true });
  if (existsSync(join(out, 'fix.json'))) return console.log('the fix job saved its result; nothing to add');
  // The step that failed was the manager's own, refused by the Claude plan before it did any work: not a try.
  if (noStart(process.env.FIX_EXECUTION)) {
    leaveResult(out, NO_START_NOFIX);
    return console.log('the Claude plan refused the manager before it did any work: no try is counted, and the issue and its instructions wait for the plan');
  }
  const ids = leaveResult(out, LOST_NOFIX);
  console.log(`the fix job stopped before it saved Claude's change; the job open says so${ids.length ? ` and answers ${plural(ids.length, 'instruction')}` : ''}, and Claude writes the fix again`);
}

/** Whether the session in this file (the manager's messages) was refused by the Claude plan before it did any work. */
function noStart(executionPath) {
  if (!executionPath || !existsSync(executionPath)) return false;
  try {
    return refusedOf(messagesOf(readFileSync(executionPath, 'utf8'))) !== null;
  } catch {
    return false;
  }
}

/**
 * A fix job's result with no work of Claude's in it, in FIX_OUT: a fix.json with only this reason, the instructions
 * the job took and the plan, for the job `open`. Returns the instructions' ids.
 */
function leaveResult(out, noFix) {
  const notesPath = process.env.FIX_NOTES;
  const notes = notesPath && existsSync(notesPath) ? (() => { try { return readJson(notesPath); } catch { return null; } })() : null;
  const ids = noteIdsOf(notes);
  if (ids.length || notes?.go === true || notes?.claimed === true) {
    writeFileSync(join(out, 'notes.json'), JSON.stringify({ ids, changed: false, approved: false, saysMerge: notes?.saysMerge === true, linear: [], go: notes?.go === true, byClaude: notes?.byClaude === true, person: notes?.person !== false, last: notes?.last === true, askFirst: notes?.askFirst === true, claimed: notes?.claimed === true }));
  }
  // A fix that waits, given back by the daily check: it stays as it was.
  if (Number.isInteger(notes?.repair?.pr) && notes.repair.waits) writeFileSync(join(out, 'repair.json'), JSON.stringify({ pr: notes.repair.pr, changed: false, waits: notes.repair.waits }));
  writeFileSync(join(out, 'plan.json'), JSON.stringify(planOf({ model: process.env.FIX_MODEL, effort: process.env.FIX_EFFORT })));
  writeFileSync(join(out, 'fix.json'), JSON.stringify({ ...checkFix({ ended: true }), ended: false, noFix }, null, 2));
  return ids;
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
 * The manager's answer without its own words on what it did in Linear: the job's line before it says what Linear
 * did or refused, and an answer must not say the opposite (on LAN-327 it said "I closed the issue as Done" after
 * Linear refused the status).
 */
export function withoutLinearClaims(answer) {
  // A claim names the issue's state (the issues left Linear on 2026-12-22, so it may not say Linear at all).
  const claim = /\bLinear\b|\b(?:the|this|its) issue(?:'s)? (?:state|status|priority|title)\b|\bto (?:Backlog|Todo|In Progress|Live|Canceled|Cancelled|Duplicate)\b|\b(?:closed|reopened|canceled|cancelled) (?:the|this|its) issue\b/i, did = /\b(closed|close|set|moved|marked|cancell?ed|renamed|changed|added|commented|reopened|opened)\b/i;
  return String(answer ?? '').split(/\n{2,}/).map((p) => (p.match(/[^.!?]+[.!?]*\s*/g) ?? [p]).filter((x) => !(claim.test(x) && did.test(x))).join('').trim())
    .filter(Boolean).join('\n\n');
}
/**
 * The changes to the issue that Claude chose from an admin's instruction, made on this issue, and Claude's
 * answer with what the change did first: the card shows that first line in bold. A change the issues refuse is
 * said, never hidden.
 */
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
        said.push(`I set ${id} to ${typeof name === 'string' ? name : c.status}.`);
        continue;
      } else if (c.priority !== undefined) await api.update(issue.id, { priority: c.priority });
      else if (c.title) await api.update(issue.id, { title: c.title });
      else if (c.comment) await api.comment(issue.id, c.comment);
      else await api.duplicate(issue.id, c.duplicateOf);
      said.push(`I ${what}.`);
    } catch (e) {
      console.log(`${id}: the issues refused a change (${e instanceof Error ? e.message.slice(0, 200) : 'error'})`);
      said.push(`I could not ${what.replace(/^(set|renamed|added|marked)/, (v) => ({ set: 'set', renamed: 'rename', added: 'add', marked: 'mark' })[v])}. Do it yourself on the Issues page of the ops dashboard.`);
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
  const api = linearClient();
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
  // Whether a person wrote them. Claude's own hand-over from a tutorial film is worked on as a new issue is: tried
  // again when its fix does not pass, and with no change to the issue, no closed draft and no lesson from its words.
  // Its next try comes from the hand-over itself, left with no answer: `retake` is whether the watch may take it again.
  const person = noteIds.length > 0 && notes?.person !== false;
  const film = noteIds.length > 0 && !person;
  const retake = film && notes?.last !== true;
  // The changes in Linear Claude chose from an admin's instruction (status, priority, title, a comment, a
  // duplicate): made first, so the answer on the card says what Linear did.
  const changes = person ? linearChanges(notes?.linear) : [];
  if (changes.length) fix.answer = await linearAsked(api, issue, changes, fix.answer);
  const input = gateInput(dir);
  // The card shows a fix for phones on the phone, and any other as the picture job made it in a browser.
  const phoneShot = pictureOf(join(dir, 'fix', PHONE_SAID.picture));
  const browser = { before: pictureOf(join(dir, 'picture', PICTURES.before)), after: pictureOf(join(dir, 'picture', PICTURES.after)) };
  const shots = phoneShot ? { before: pictureOf(join(dir, 'fix', PHONE_SAID.before)) ?? browser.before, after: phoneShot } : browser;
  const decision = gate({ ...input, app: Boolean(process.env.PR_TOKEN) });
  if (decision.day) decision.at = dayEnd();
  const team = { decision, vet: input.vet, phone: input.phone };
  // A different problem that Claude found on the way gets a card of its own (one card, one problem), and this card says so.
  const others = await fileOthers(api, issue, fix.others, run);
  if (others.length && fix.card) fix.card.also = cut([fix.card.also, othersSaid(others)].filter(Boolean).join(' '), LIMITS.line);
  // A pull request the job `follow` gave back: one that did not get into main, or (`waits`) one that waits for a person
  // and in which the daily check found something.
  const repairPath = join(dir, 'fix', 'repair.json');
  const repair = existsSync(repairPath) ? readJson(repairPath) : null;
  // The manager knows the cause now: its card replaces the watch's first words in Linear, as on the dashboard. For a
  // fix that waits, only when its new version takes the old one's place (dailyRepair).
  const putCard = async () => {
    const carded = fix.ended ? null : cardInLinear(issue, fix.card);
    if (!carded) return;
    await api.update(issue.id, carded).then(() => console.log(`${id}: the manager's card is on the issue in Linear`))
      .catch((e) => console.log(`${id}: Linear did not take the manager's card (${String(e instanceof Error ? e.message : e).slice(0, 200)})`));
    if (carded.title) issue.title = carded.title;
  };
  if (!repair?.waits) await putCard();
  /** One message to the Worker: the record of the fix, and Claude's answer to the instructions. */
  // What the manager's probe printed on main (the job `check` ran it), for its next try.
  const probePath = join(dir, 'check', 'probe.txt');
  const probe = existsSync(probePath) ? readFileSync(probePath, 'utf8') : '';
  // Whether the Worker has this try's result: every try ends with one on its card.
  let told = false;
  const tell = async ({ record = null, result = null, pr = null, extra = '', planFix = null, probeText = probe }) => {
    // The rule the manager learned from the admin's words goes with the first answer, once (ops.agent_lessons).
    // A change the answer found and did not make: only when Claude changed nothing, so the card can offer it.
    const offer = result === 'answered' && fix.offer ? { offer: fix.offer } : {};
    const answers = noteIds.length && result ? noteIds.map((n, i) => ({ id: n, result, answer: noteAnswer(fix, result, extra) || null, pr, ...offer, ...(i === 0 && person && fix.lesson ? { lesson: fix.lesson } : {}) })) : [];
    if (!record && !answers.length) return;
    // Each record also says what Claude does next when the cause is not proven yet, or removes the old plan.
    const plans = record ? [planRecord(id, planFix ?? fix, probeText, record.reason)] : [];
    const done = await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: answers, fixes: record ? [record] : [], plans });
    told = true;
    console.log(`${id}: told the Worker${record ? ` the fix ${record.decision === 'merge' ? 'merges without a person' : record.decision === 'waits' ? `waits (${record.reason})` : `has no change (${record.reason})`}` : ''}${answers.length ? `${record ? ' and' : ''} Claude's answer to ${plural(done.answered ?? 0, 'instruction')} (${result})` : ''}`);
  };
  const waits = (pr, d = decision) => fixRecord(id, { decision: 'waits', reason: d.reason ?? 'review', why: d.why, pr }, fix, plan, input.vet, shots);
  // Which try this was, from the issue's last plan (fixTryOf), for a fix that goes back to Claude.
  const tryNow = async () => fixTryOf(await call('GET', undefined, `?notes=${id}`).then((n) => n?.plan ?? null).catch(() => null));
  /**
   * The Claude plan refused the manager before it did any work (NO_START_NOFIX): the card says so, the issue keeps
   * its try number and comes back when the watch may hand it out, and an instruction gets no answer, so the next
   * run takes it again. Nothing is said in Linear: nothing happened to the issue.
   */
  const tellNoStart = async () => {
    const record = fixRecord(id, { decision: 'none', reason: 'app', why: NO_START_SAID }, { ...fix, ended: false, verdict: null }, plan, input.vet, shots);
    await tell({ record, planFix: { ...fix, ended: false, verdict: 'review', next: noStartAgainOf(await tryNow()) } });
    console.log(`${id}: the Claude plan refused the run before it did any work; no try is counted${noteIds.length ? `, and ${plural(noteIds.length, 'instruction')} wait` : ''}`);
  };
  /** The workflow lost this try's work (lostSaid): the card, the instruction's answer and Linear say so, and Claude tries again. */
  const tellLost = async () => {
    const again = film && !retake ? null : lostAgainOf(await tryNow());
    const said = lostSaid(Boolean(again));
    // Reason `app`: the workflow, not Claude, stopped the fix. A plan with no next step (after TRIES tries) removes the old one.
    const record = fixRecord(id, { decision: 'none', reason: 'app', why: said }, { ...fix, ended: false, verdict: null }, plan, input.vet, shots);
    const planFix = { ...fix, ended: false, verdict: 'review', next: again };
    if (!person) await api.comment(issue.id, againComment(said, run, again)).catch(() => console.log(`${id}: Linear did not take the comment`));
    await tell({ record, planFix, ...(person || (film && !again) ? { result: 'none', extra: said } : {}) });
    console.log(`${id}: the workflow lost the try's work; ${again ? 'Claude writes the fix again' : `Claude tried ${TRIES} times`}`);
  };

  try {
    return await openFix();
  } catch (e) {
    // A step here failed before the Worker heard of this try: the card still gets its result, and Claude tries
    // again (ENDED's next step). An instruction gets its answer instead.
    // It was not Claude's mistake: the card says so in a person's words, never "a person must decide" or "Claude wrote
    // no answer", and Claude writes the fix again, up to TRIES tries (lostSaid; LAN-385, 2026-12-15). The step's own
    // error stays in the run's log.
    if (!told) {
      console.log(`${id}: the step that saves the try's result failed: ${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 300)}`);
      await tellLost().catch((err) => console.log(`${id}: the Worker did not hear the try's result (${String(err instanceof Error ? err.message : err).slice(0, 200)})`));
    }
    throw e;
  }

  /**
   * Where the fix of the issue is now: the branch's open pull request (`open`), or the merged pull request that
   * holds it (`merged`): the branch's own, or else the newest merged one the issue's links in Linear name, as when
   * another pull request fixed it while the draft fix was closed (2026-12-17, PR 975; linkedPulls).
   */
  async function fixOnMain(branch) {
    const owner = REPO.split('/')[0];
    const open = await github('GET', `/pulls?head=${owner}:${branch}&state=open&per_page=1`);
    if (Array.isArray(open?.json) && open.json[0]) return { open: open.json[0].number, merged: null };
    const last = await github('GET', `/pulls?head=${owner}:${branch}&state=closed&per_page=1`);
    const own = Array.isArray(last?.json) ? last.json[0] : null;
    if (own?.merged_at) return { open: null, merged: own.number };
    const urls = await api.links(id).catch(() => []);
    for (const n of linkedPulls(urls, own?.number ?? null)) {
      const pull = await github('GET', `/pulls/${n}`);
      if (pull?.json?.merged_at) return { open: null, merged: n };
    }
    return { open: null, merged: null };
  }

  /**
   * A pull request merges because a person said "merge it": the fix they read (`result` 'answered'), or the same fix
   * that Claude changed since to get it into main ('changed'). LangQuest's GitHub App marks it ready, so its checks
   * start, and turns on auto-merge.
   */
  async function mergeAsSaid(pr, found, result) {
    await github('PATCH', `/pulls/${pr.number}`, { body: fixBody(issue, fix, checks, run, team) });
    const ready = found.draft !== true || (await markReady(found.node_id, process.env.PR_TOKEN));
    if (!ready || !autoMerge(pr.number)) {
      await tell({ record: waits(pr.number, { reason: 'app', why: 'GitHub did not let the App make the pull request ready and turn on auto-merge.' }), result, pr: pr.number, extra: 'GitHub did not let the workflow merge the draft fix. Mark it Ready for review and merge it on GitHub.' });
      return;
    }
    await label(pr.number, true);
    await api.comment(issue.id, fixComment(pr, checks, decision));
    await tell({ record: fixRecord(id, { decision: 'merge', why: decision.why, pr: pr.number }, fix, plan, input.vet, shots), result, pr: pr.number, extra: 'The draft fix merges when its checks pass.' });
    console.log(`${id}: PR ${pr.number} merges without a person, as an admin said${result === 'changed' ? '; Claude changed the code since then' : ''}`);
  }

  /**
   * A fix that waits for a person and that the daily check gave back to its manager (scripts/waiting-fixes.mjs): its new
   * version takes the old one's place only when it passes. Otherwise the change, the card and the pull request stay as
   * they were, and say in a person's words what happened. Null when this run is no such repair; `done` when nothing
   * more happens; else what openFix needs to put the new version on the draft, where it waits again.
   */
  async function dailyRepair() {
    // When the fix job stopped before it could say so, the pull request says whether the daily check gave it back.
    const stopped = !existsSync(fixPath) || [LOST_NOFIX, NO_START_NOFIX].includes(fix.noFix);
    if (repair ? !repair.waits : !stopped || noteIds.length) return null;
    const { againOf, handedOf, notBetter, waitsRecord, withAgain, withOutcome } = await import('./waiting-fixes.mjs');
    const open = await github('GET', `/pulls?head=${REPO.split('/')[0]}:${fixBranch(id)}&state=open&per_page=1`);
    const p = Array.isArray(open?.json) ? open.json[0] : null;
    const check = p?.draft === true ? handedOf(p.body) : null;
    if (!check) {
      if (!repair) return null;
      console.log(`${id}: PR ${repair.pr} is not a draft that the daily check gave back; nothing done`);
      return { done: true };
    }
    // Whatever fails from here on, the fix that waits is still there: its card never says that it is lost.
    told = true;
    const again = againOf(p.body);
    if (fix.noFix === NO_START_NOFIX) {
      await github('PATCH', `/pulls/${p.number}`, { body: withAgain(p.body, { count: Math.max(0, again.count - 1), at: null }) });
      console.log(`${id}: the Claude plan refused the run before it did any work; no try is counted, and the check's finding is given back again`);
      return { done: true };
    }
    let refusal = null;
    if (!fix.noFix && existsSync(ownPath)) {
      try {
        fixPaths(ownPath);
      } catch (e) {
        refusal = String(e instanceof Error ? e.message : e).split('\n')[0].replace(/^refused the draft fix: /, '');
      }
    }
    const why = fix.noFix === LOST_NOFIX ? 'The system lost Claude\'s work.' : notBetter({ fix, patched: existsSync(ownPath), changed: repair?.changed === true, refusal, decision });
    if (!why) {
      await putCard();
      return { check, body: (text) => withAgain(text, again) };
    }
    await github('PATCH', `/pulls/${p.number}`, { body: withOutcome(p.body, cut(`${redact(why)} The fix is as it was.`.replace(/\s+/g, ' '), 600)) });
    const said = cut(`The daily check found: ${check.why} Claude tried to write the fix again (try ${again.count} of ${TRIES}), and the fix is as it was. ${redact(why)}`.replace(/\s+/g, ' '), 600);
    await api.comment(issue.id, [`**Claude did not change the draft fix** ([PR ${p.number}](${p.html_url})). ${said}`, '', `The watch for user issues: ${run}`].join('\n')).catch(() => console.log(`${id}: Linear did not take the comment`));
    await call('POST', { sha: headSha(), runUrl: run, looked: [], grew: [], states: [], notes: [], fixes: [waitsRecord(id, p.number, said)] });
    console.log(`${id}: PR ${p.number} waits as it was: the new version did not take its place`);
    return { done: true };
  }

  async function openFix() {
    if (repair && !repair.waits) return repairOpen({ id, issue, fix, checks, plan, input, decision, shots, run, repair, ownPath, tell });
    const daily = await dailyRepair();
    if (daily?.done) return;
    // A new version of a fix that waited gets its day, also when a new fix like it would merge at once.
    if (daily && decision.merge && !decision.approved && DAY_HOURS) Object.assign(decision, { merge: false, day: true, at: dayEnd() });

    let reason = fix.noFix || (existsSync(ownPath) ? null : 'Its patch is missing.');
    if (!reason) {
      try {
        fixPaths(ownPath);
      } catch (e) {
        reason = e instanceof Error ? e.message : String(e);
      }
    }
    // The Claude plan refused the manager before it did any work: no try, and the instructions stay unanswered.
    if (fix.noFix === NO_START_NOFIX) return tellNoStart();
    // The fix job stopped before it saved Claude's change (fixLost): not Claude's mistake; Claude writes it again.
    if (fix.noFix === LOST_NOFIX) return tellLost();
    // An admin asked to take the draft fix back: its pull request closes, whatever the checkout holds. Only a draft of
    // the fix team's own branch, and only in a run with an admin's instruction.
    if (person && fix.closeDraft) {
      const list = await github('GET', `/pulls?head=${REPO.split('/')[0]}:${fixBranch(id)}&state=open&per_page=1`);
      const pull = Array.isArray(list?.json) ? list.json[0] : null;
      const draft = pull?.draft === true ? pull.number : null;
      const closed = draft ? (await github('PATCH', `/pulls/${draft}`, { state: 'closed' }))?.json?.state === 'closed' : false;
      fix.offer = null;
      await tell({ result: 'answered', pr: draft, extra: closedSaid(draft, closed) });
      return console.log(`${id}: an admin asked to take the draft fix back; ${draft ? `PR ${draft} ${closed ? 'is closed' : 'did not close'}` : 'it has none open'}`);
    }
    if (reason) {
      // An instruction's answer goes to its card; a new issue's missing fix is said in Linear and on its card.
      // A fix that the workflow did not keep: the card says so first, in a person's words, and not Claude's
      // "I wrote the fix", which is then not true (LAN-385, 2026-12-14).
      const refused = !fix.noFix && existsSync(ownPath);
      // A fix the workflow did not keep goes back to Claude with the reason, up to TRIES tries, with no admin's
      // message: the watch hands the issue back at its next run (refusedAgainOf).
      const again = refused && !(film && !retake) ? refusedAgainOf(reason, await tryNow()) : null;
      const againFix = again ? { ...fix, ended: false, verdict: fix.verdict === 'unconfirmed' ? 'review' : fix.verdict, next: again } : null;
      if (noteIds.length && refused) {
        fix.answer = '';
        // Claude's own hand-over waits, unanswered, for its next try.
        await tell({ ...(person || !again ? { result: 'none', extra: refusalSaid(reason, Boolean(again)) } : {}), ...(again ? { record: fixRecord(id, { decision: 'none', reason: 'paths', why: refusalSaid(reason, true) }, fix, plan, input.vet, shots), planFix: againFix } : {}) });
      } else if (person) {
        // An answer that proved the cause or the fix and changed no file reaches the card too (provedRecord):
        // on 2026-12-17 the manager proved two merged fixes this way, and their cards stayed "not proven".
        const where = fix.card?.causeProof || fix.card?.proven ? await fixOnMain(fixBranch(id)).catch(() => ({})) : {};
        const record = provedRecord(id, where, fix, plan, input.vet, shots);
        await tell({ result: fix.answer || fix.noFix ? 'answered' : 'none', extra: fix.answer && fix.noFix ? '' : reason, ...(record ? { record, pr: where.merged ?? undefined } : {}) });
      }
      else {
        const waitsFor = input.changes.length ? 'paths' : decision.reason ?? 'unconfirmed';
        // A run that ended with no verdict says so, never "did not prove the cause" (ENDED).
        const said = fix.ended ? ENDED.why : refused ? refusalSaid(reason, Boolean(again)) : reason;
        await api.comment(issue.id, refused ? againComment(said, run, again) : noFixComment(said, run, planNext(waitsFor === 'unconfirmed' ? { ...fix, verdict: 'unconfirmed' } : fix)));
        const why = fix.ended ? ENDED.why : refused ? refusalSaid(reason, Boolean(again)) : input.changes.length ? reason : decision.why || reason;
        await tell({ record: fixRecord(id, { decision: 'none', reason: refused ? 'paths' : waitsFor, why }, fix, plan, input.vet, shots), ...(againFix ? { planFix: againFix } : {}),
          // Claude's own hand-over is answered with why no fix came of it, unless its plan to prove the cause goes on.
          ...(film && !(retake && waitsFor === 'unconfirmed') ? { result: fix.answer ? 'answered' : 'none', extra: fix.answer ? '' : why } : {}) });
      }
      console.log(`${id}: no fix (${reason.slice(0, 200)})`);
      return;
    }
    // Part of Claude's change was left out (fixPatch): the card and the pull request say so first, in a person's words.
    const leftOutPath = join(dir, 'fix', 'left-out.json');
    const leftOut = existsSync(leftOutPath) ? leftOutSaid((() => { try { return readJson(leftOutPath).files ?? []; } catch { return []; } })()) : '';
    if (leftOut) {
      fix.summary = cut(`${leftOut}\n\n${fix.summary ?? ''}`.trim(), FIX_LIMITS.summary);
      if (fix.answer) fix.answer = cut(`${leftOut} ${fix.answer}`, FIX_LIMITS.answer);
    }
    // A new fix that a check, its proof or the reviewer stopped: Claude writes it again with the reasons, up to
    // TRIES tries, before it waits for a developer (retryOf; Caleb Koster, 2026-12-11). No pull request yet.
    if (!person && !daily && !decision.merge && !decision.day && RETRY_REASONS.includes(decision.reason)) {
      const last = await call('GET', undefined, `?notes=${id}`).then((n) => n?.plan ?? null).catch(() => null);
      const tryNo = fixTryOf(last);
      const again = film && !retake ? null : retryOf({ decision, verdict: input.verdict, claimed: input.claimed, tryNo });
      if (again) {
        const failed = existsSync(join(dir, 'check', 'checks.txt')) ? readFileSync(join(dir, 'check', 'checks.txt'), 'utf8') : '';
        await api.comment(issue.id, retryComment(decision.why, run, again, checks));
        await tell({ record: fixRecord(id, { decision: 'none', reason: decision.reason, why: `Try ${tryNo} of ${TRIES}. ${decision.why}` }, fix, plan, input.vet, shots), planFix: { ...fix, next: again }, probeText: failed || probe });
        console.log(`${id}: try ${tryNo} of ${TRIES} did not pass the gate (${decision.reason}); Claude writes the fix again`);
        return;
      }
      if (tryNo >= TRIES || (film && !retake)) decision.why = cut(`Claude wrote this fix ${TRIES} times, and it still does not pass. ${decision.why}`, 600);
    }
    const branch = fixBranch(id);
    const title = `${id}: ${String(issue.title ?? '').replace(ISSUE_PREFIX, '').slice(0, 120)}`;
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
    const replace = there && !person && !found;
    if (replace) console.log(`${id}: ${branch} has no open pull request; this try's fix takes its place`);
    if (there && !replace) {
      const pr = found ? { number: found.number, url: found.html_url } : null;
      // "Merge it": the draft fix the admin read, as it is, by the admin's own word.
      if (noteIds.length && notes.approved === true && notes.again !== true && pr) {
        if (!decision.merge) {
          await tell({ record: waits(pr.number), result: 'answered', pr: pr.number, extra: `The draft fix did not merge. ${decision.why}` });
          console.log(`${id}: the admin said to merge PR ${pr.number}, and the gate says it waits (${decision.reason})`);
          return;
        }
        return mergeAsSaid(pr, found, 'answered');
      }
      if (noteIds.length && notes.changed !== true) {
        // The admin said to merge it, and it does not merge: the card says why, whatever Claude wrote (LAN-220).
        const why = notMerging(notes);
        if (why) fix.answer = dropMergeClaims(fix.answer);
        // What the manager proved goes on the card too, with the draft fix as it is (provedRecord).
        await tell({ record: provedRecord(id, { open: pr.number }, fix, plan, input.vet, shots), result: 'answered', extra: why });
        console.log(`${id}: Claude answered and left the draft fix as it is`);
        return;
      }
      if (!pr) {
        // Only with an instruction: a new try on a branch with no open pull request replaces it (above). When a
        // person merged the draft fix, what the manager proved about it goes on the card (provedRecord).
        const { merged } = await fixOnMain(branch);
        await tell({ record: provedRecord(id, { merged }, fix, plan, input.vet, shots), result: 'answered', pr: merged, extra: merged ? '' : 'The pull request of the draft fix is not open, so the draft fix did not change.' });
        console.log(`${id}: ${branch} has no open pull request; nothing pushed`);
        return;
      }
      // The admin's "merge it" stays with the issue: Claude changed the code to get the fix into main, and the fix does
      // the same thing (gate, `again`). So it merges, with the manager's own patch, as every fix that merges.
      let stays = decision.merge && decision.approved === true;
      // A new version of a fix that waits, with no choice in it any more: its day starts, as for a new fix.
      let day = !person && decision.day === true;
      const patchPath = !stays && !day && existsSync(checkedPath) ? checkedPath : ownPath;
      try {
        // One commit on the branch with the change on main as it is now (onMainNow): the branch's head and main are its parents.
        const ref = `refs/remotes/origin/${branch}`;
        git(['fetch', '-q', '--depth=1', 'origin', `+refs/heads/${branch}:${ref}`]);
        git(['apply', '--index', patchPath]);
        const now = onMainNow();
        const commit = git([...author, 'commit-tree', now.tree, '-p', git(['rev-parse', ref]).trim(), '-p', now.main, '-F', '-'], message).trim();
        if (stays || day) {
          try {
            pushAsApp(commit, branch);
          } catch {
            stays = day = false;
          }
        }
        if (!stays && !day) git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
      } catch (e) {
        if (noteIds.length) await tell({ result: 'none', pr: pr.number, extra: 'The workflow could not put the change on the draft fix (see the run).' });
        else await tell({ record: waits(pr.number, { reason: decision.reason ?? 'review', why: `Claude wrote a new fix, and the workflow could not put it on the draft fix (see the run). The draft fix is as it was.` }) });
        throw e;
      }
      if (stays) return mergeAsSaid(pr, found, 'changed');
      if (day && (found.draft !== true || (await markReady(found.node_id, process.env.PR_TOKEN)))) {
        const body = fixBody(issue, fix, checks, run, team);
        await github('PATCH', `/pulls/${pr.number}`, { body: daily ? daily.body(body) : body });
        await label(pr.number, true);
        await api.comment(issue.id, fixComment(pr, checks, decision));
        await tell({ record: fixRecord(id, { decision: 'merge', why: dayWhy(decision), pr: pr.number }, fix, plan, input.vet, shots), result: 'changed', pr: pr.number });
        console.log(`${id}: PR ${pr.number} has a new version; it merges after ${decision.at} when nobody stops it`);
        return;
      }
      // A change after an instruction waits for the developer who sent it. A new try's change goes on the draft
      // fix the issue has, which a developer reads.
      const d = decision.approved
        ? { reason: 'app', why: 'A developer said to merge it, and GitHub did not let LangQuest\'s GitHub App push the change, so its checks did not start.' }
        : person ? (decision.merge ? { reason: 'instruction', why: 'It follows an instruction from the ops dashboard. The developer who sent it reads the change.' } : decision)
        : daily ? { reason: decision.merge || decision.day ? 'review' : decision.reason, why: cut(`${decision.why ? `${decision.why} ` : ''}The daily check found: ${daily.check.why} Claude wrote the fix again on today's main, so read the new version.`, 600) }
        : (decision.merge || decision.day ? { reason: 'review', why: 'The issue has a draft fix already. Claude put its new change on it, so a developer reads it.' } : decision);
      const body = fixBody(issue, fix, checks, run, { decision: { merge: false, ...d }, vet: input.vet, phone: input.phone });
      await github('PATCH', `/pulls/${pr.number}`, { body: daily ? daily.body(body) : body });
      // The built-in token's push starts no checks. A draft's checks run when a person marks it Ready for review.
      const draft = found.draft === true || (await toDraft(found.node_id));
      await label(pr.number, false);
      await api.comment(issue.id, updateComment(pr, checks, person, Boolean(daily)));
      // The admin said to merge it, and it does not merge: the card says why, whatever Claude wrote (LAN-220).
      const why = input.again ? d.why : notMerging(notes);
      if (why) fix.answer = dropMergeClaims(fix.answer);
      await tell({ record: waits(pr.number, d), result: 'changed', pr: pr.number, extra: draft ? why : 'The pull request is not a draft, so its checks did not run on this change. Push to it or open it again to run them.' });
      console.log(`${id}: draft fix PR ${pr.number} changed ${person ? 'after an instruction' : daily ? 'after the daily check' : 'by a new try'}`);
      return;
    }
    // A person closed the pull request they had said to merge: they took it back, so a developer reads the new one.
    if (decision.approved) {
      const why = 'A developer said to merge the fix, and its pull request was closed after that. So a developer reads the new one.';
      Object.assign(decision, { merge: false, approved: false, reason: 'review', why });
    }
    // A new fix. One that merges without a person, now or after its day, is the manager's own patch, opened by the App.
    const alone = decision.merge || decision.day === true;
    const patchPath = alone || !existsSync(checkedPath) ? ownPath : checkedPath;
    git(['checkout', '-b', branch]);
    git(['apply', '--index', patchPath]);
    git(['push', '-q', 'origin', `${replace ? '+' : ''}${newFixCommit(message)}:refs/heads/${branch}`]);
    const made = await github('POST', '/pulls', { title, head: branch, base: 'main', body: fixBody(issue, fix, checks, run, team), draft: !alone }, alone ? process.env.PR_TOKEN : undefined);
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
      await github('PATCH', `/pulls/${pr.number}`, { body: fixBody(issue, fix, checks, run, { decision: final, vet: input.vet, phone: input.phone }) });
    }
    await label(pr.number, final.merge || final.day === true);
    await api.attach(issue.id, pr.url, `PR ${pr.number}: ${final.merge || final.day ? 'fix' : 'draft fix'} by Claude`);
    await api.comment(issue.id, fixComment(pr, checks, final));
    await tell({ record: final.merge || final.day ? fixRecord(id, { decision: 'merge', why: final.day ? dayWhy(final) : final.why, pr: pr.number }, fix, plan, input.vet, shots) : waits(pr.number, final), result: 'changed', pr: pr.number });
    console.log(`${id}: PR ${pr.number} ${final.merge ? 'merges without a person' : final.day ? `merges after ${final.at} when nobody stops it` : `waits for a developer (${final.reason})`}`);
  }
}

/** Why, on the card of a fix that merges after its day. */
const dayWhy = (decision) => `It merges by itself after ${saidWhen(decision.at)} when nobody stops it. ${decision.why}`;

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
  if (!p || p.state !== 'open' || p.draft || p.head?.ref !== branch || !(String(p.body ?? '').includes(MERGE_MARK) || dayOf(p.body))) {
    console.log(`${id}: PR ${repair?.pr} is not open as a pull request that merges without a person; nothing done`);
    return;
  }
  // It had its day already, so the repair merges now.
  if (decision.day && waitedItsDay(p.body)) decision = { merge: true, waited: true, reason: null, why: `Nobody stopped it in its day. ${decision.why}` };
  const tries = triesOf(p.body);
  const waitsNow = async (why, pushed = false) => {
    const all = `Claude tried ${plural(tries.count, 'time')} of ${MERGE_TRIES} to get it into main. ${why}`;
    const body = withTry(fixBody(issue, fix, checks, run, { decision: { merge: false, reason: 'stalled', why: all }, vet: input.vet, phone: input.phone }), tries);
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
  const title = `${id}: ${String(issue.title ?? '').replace(ISSUE_PREFIX, '').slice(0, 120)}`;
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
  if (!(decision.merge || decision.day) || !process.env.PR_TOKEN) {
    // The developer reads the change Claude made, on the draft.
    git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
    return waitsNow(decision.merge || decision.day ? 'The job has no token of LangQuest\'s GitHub App.' : decision.why, true);
  }
  try {
    pushAsApp(commit, branch);
  } catch {
    git(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
    return waitsNow('GitHub did not let LangQuest\'s GitHub App push the change, so its checks did not start.', true);
  }
  await github('PATCH', `/pulls/${p.number}`, { body: withTry(fixBody(issue, fix, checks, run, { decision, vet: input.vet, phone: input.phone }), tries) });
  // A new version starts a new day, so a person always has the full time to stop what merges.
  if (decision.merge && !autoMerge(p.number)) return waitsNow('GitHub did not turn on auto-merge again.', true);
  await tell({ record: fixRecord(id, { decision: 'merge', why: `Claude changed the fix to get it into main (try ${tries.count} of ${MERGE_TRIES}). ${decision.day ? dayWhy(decision) : decision.why}`, pr: p.number }, fix, plan, input.vet, shots) });
  console.log(`${id}: PR ${p.number} changed (try ${tries.count}); it merges without a person ${decision.day ? `after ${decision.at}` : 'when its checks pass'}`);
}

/** Who wrote a note: an admin on the dashboard, or a developer's Claude thread with the login that dispatched it. */
const fromOf = (n) => (n?.claude === true ? { from: 'look' } : text(n?.thread) ? { from: 'thread', thread: text(n.thread) } : { from: 'admin' });

/**
 * A developer's Claude thread tells the fix team what to do with an issue
 * (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md): it dispatched this run with NOTE_ISSUE and
 * NOTE_TEXT (scripts/fix-team.mjs note), and this sends them to the Worker, which keeps them as a note of the login
 * that dispatched the run. The rest of the run then takes it as it takes an admin's. Only the issue goes in the log.
 */
/**
 * The strategist (docs/agent-team.md "The strategist's plan"): one call to Claude, with no tools, reads the issues that
 * wait for the fix team (their titles, the first lines of their cards and the order's facts) and groups the ones that
 * look like one cause, the lead of each first. The Worker keeps the plan; the order reads it from the next run. A
 * failed call or a plan the Worker refuses leaves the order as it was.
 */
async function strategy(dir) {
  const watch = readJson(join(dir, 'watch.json'));
  const need = Object.hasOwn(watch, 'strategy') ? needsPlan({ plan: watch.strategy, order: watch.order }) : { yes: false, why: 'the Worker cannot keep a plan yet' };
  if (!need.yes) {
    console.log(`the strategist keeps its plan: ${need.why}`);
    return;
  }
  const token = String(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? '');
  if (!token) throw new Error('the strategist needs CLAUDE_CODE_OAUTH_TOKEN');
  const linearPath = join(dir, 'linear.json');
  const linear = existsSync(linearPath) ? (readJson(linearPath).issues ?? []) : [];
  const made = await askStrategist({ order: watch.order, linear, token });
  await raiseForTeams(linearClient(), toRaise(made.teams, linear), runUrl(process.env));
  const done = await call('POST', { runUrl: runUrl(process.env), plan: made }, '?strategy=1');
  if (done?.kept !== true) throw new Error('the Worker did not keep the plan');
  // Only ids, areas and counts in this public log: the plan's lines are on the ops dashboard.
  console.log(`the strategist made a new plan (${need.why}).`);
  console.log(planSummary(made));
}

/**
 * Sets the priority of the issues that can hurt the teams to High, so the order takes them first (goesFirst), and says
 * why on each. One time for an issue (RAISED_MARK): a person who sets it lower again has the last word.
 */
export async function raiseForTeams(api, ids, run) {
  const raised = [];
  for (const id of ids) {
    try {
      const said = await api.comments(id);
      if (said.some((c) => c.includes(RAISED_MARK))) continue;
      await api.comment(id, raisedComment(run));
      await api.update(id, { priority: 2 });
      raised.push(id);
    } catch (e) {
      console.log(`::warning::could not raise the priority of ${id} (${e instanceof Error ? e.message : e})`);
    }
  }
  if (raised.length) console.log(`${raised.join(', ')}: priority High, since it can hurt the teams`);
  return raised;
}

async function threadNote() {
  const issue = String(process.env.NOTE_ISSUE ?? '').trim();
  const words = String(process.env.NOTE_TEXT ?? '').trim();
  if (!ISSUE_ID.test(issue) || !words) throw new Error('NOTE_ISSUE (LAN-12) and NOTE_TEXT are needed');
  const done = await call('POST', { runUrl: runUrl(process.env), issue, text: redact(words).slice(0, 2000) }, '?note=1');
  console.log(`${issue}: a Claude thread's note kept (${text(done?.id).slice(0, 36)})`);
}

const COMMANDS = { 'thread-note': threadNote, fetch: fetchWatch, logs: captureLogs, file, strategy, 'fix-context': fixContext, 'fix-patch': fixPatch, 'fix-lost': fixLost, 'fix-paths': fixPaths, 'fix-open': fixOpen };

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
