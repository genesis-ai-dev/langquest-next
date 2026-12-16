#!/usr/bin/env node
// A developer's Claude thread watches the fix team work on an issue and steers it
// (docs/agent-team.md "A Claude thread watches and steers a fix",
// docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md).
//
//   npm run fix-team -- watch LAN-385          what the fix team does with the issue now: the notes on its card
//                                              (an admin's or a thread's), what Claude read each as and its steps
//                                              live, the runs of user-issues.yml that hold it with the step each
//                                              job is on, the team's last fix record and its pull request
//   npm run fix-team -- note LAN-385 "words"   tells the fix team, as an admin does from the card: dispatches
//                                              fix-team-note.yml, waits for it, then starts user-issues.yml when
//                                              no run of it waits or works. The words are public: no personal data.
//
// It reads production through the read gate as claude_reader (prod-read.mjs: run it through npm in a cloud thread,
// so the proxy adds the token), and GitHub with `gh api` (REST only). What it prints is production data: never
// paste it into a pull request, commit or issue.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ask } from './prod-read.mjs';

const REPO = 'genesis-ai-dev/langquest-next';
const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;
export const NOTE_MAX = 2000;
const STATE_MARK = { done: '✓', running: '✱', waiting: '○', skipped: '–' };

function gh(args, input) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', ...(input === undefined ? {} : { input }), stdio: ['pipe', 'pipe', 'pipe'] });
}
const ghJson = (path) => JSON.parse(gh([path]));

async function rows(sql, params = []) {
  const { ok, body } = await ask(sql, params);
  if (!ok) throw new Error(`read gate: ${body?.error ?? 'refused'}`);
  return body.rows.map((r) => Object.fromEntries(body.columns.map((c, i) => [c, r[i]])));
}

/** One note as lines: who and when, its state, what Claude read it as, its steps and its answer. */
export function noteLines(n) {
  const who = n.thread ? `Claude thread (${n.thread})` : 'admin';
  const state = n.answered_at ? `answered: ${n.result ?? ''}${n.pr ? `, PR ${n.pr}` : ''}` : Number(n.tries) > 0 ? `taken by ${n.run_url ?? 'a run'}` : 'waiting for a run';
  const out = [`- ${String(n.at).slice(0, 16)}Z ${who}, ${state}`, `  "${String(n.text).replace(/\s+/g, ' ')}"`];
  if (n.kind) out.push(`  Claude reads it as: ${n.kind}${n.steps_at ? ` (steps at ${String(n.steps_at).slice(11, 19)}Z)` : ''}`);
  for (const s of Array.isArray(n.steps) ? n.steps : []) out.push(`    ${STATE_MARK[s.state] ?? '?'} ${s.words}`);
  if (n.answer) out.push(`  Answer: ${String(n.answer).replace(/\s+/g, ' ')}`);
  if (n.offer) out.push(`  Offers: ${n.offer}`);
  return out;
}

/** The runs of user-issues.yml that wait or work, with each job's state and the step it is on. */
function liveRuns() {
  const runs = ghJson(`repos/${REPO}/actions/workflows/user-issues.yml/runs?per_page=10`).workflow_runs
    .filter((r) => r.status !== 'completed');
  const out = [];
  for (const r of runs) {
    out.push(`- run ${r.id} (${r.event}, ${r.status}, from ${r.created_at.slice(11, 16)}Z) ${r.html_url}`);
    for (const j of ghJson(`repos/${REPO}/actions/runs/${r.id}/jobs?per_page=50`).jobs) {
      const now = (j.steps ?? []).find((s) => s.status === 'in_progress');
      out.push(`    ${j.name}: ${j.conclusion ?? j.status}${now ? `, now "${now.name}" since ${String(now.started_at).slice(11, 19)}Z` : ''}`);
    }
  }
  return out.length ? out : ['- none waits or works'];
}

function prLines(pr) {
  if (!pr) return ['- none'];
  const p = ghJson(`repos/${REPO}/pulls/${pr}`);
  const checks = ghJson(`repos/${REPO}/commits/${p.head.sha}/check-runs?per_page=100`).check_runs;
  const bad = checks.filter((c) => c.conclusion && !['success', 'skipped', 'neutral'].includes(c.conclusion)).map((c) => c.name);
  const going = checks.filter((c) => c.status !== 'completed').length;
  return [
    `- PR ${pr}: ${p.merged_at ? 'merged' : p.state}${p.draft ? ', draft' : ''}, +${p.additions} -${p.deletions} in ${p.changed_files} files: ${p.title}`,
    `  ${p.html_url}`,
    `  checks: ${checks.length - bad.length - going} passed, ${going} running${bad.length ? `, failed: ${bad.join(', ')}` : ''}`
  ];
}

async function watch(issue) {
  const notes = await rows(
    `select id, at, text, to_jsonb(n)->>'thread' as thread, tries, run_url, answered_at, result, answer, pr, kind, steps, steps_at, offer
     from ops.user_issue_notes n where issue = $1 order by at desc limit 5`, [issue]);
  const fix = (await rows(
    `select verdict, decision, pr, model, effort, left(cause, 400) as cause, left(proof, 300) as proof, run_url, at
     from ops.user_issue_fixes where issue = $1`, [issue]))[0];
  const lines = [`${issue}: what the fix team does now`, '', 'Notes on the card (newest first):'];
  for (const n of notes) lines.push(...noteLines(n));
  if (!notes.length) lines.push('- none');
  lines.push('', 'Runs of user-issues.yml that wait or work:', ...liveRuns());
  lines.push('', 'The team\'s last fix record:');
  if (fix) {
    lines.push(`- ${String(fix.at).slice(0, 16)}Z verdict ${fix.verdict}, gate ${fix.decision}, ${fix.model}/${fix.effort} ${fix.run_url ?? ''}`);
    if (fix.cause) lines.push(`  cause: ${String(fix.cause).replace(/\s+/g, ' ')}`);
    if (fix.proof) lines.push(`  proof: ${String(fix.proof).replace(/\s+/g, ' ')}`);
  } else lines.push('- none');
  const pr = notes.find((n) => n.pr)?.pr ?? fix?.pr ?? null;
  lines.push('', 'Its pull request:', ...prLines(pr));
  console.log(lines.join('\n'));
}

/** The dispatch of fix-team-note.yml as `gh api` takes it, checked: the issue, and words of 1 to 2,000 characters. */
export function noteDispatch(issue, words) {
  const text = String(words ?? '').trim();
  if (!ISSUE.test(String(issue ?? ''))) throw new Error('the issue: LAN-12');
  if (!text || text.length > NOTE_MAX) throw new Error(`the words: 1 to ${NOTE_MAX} characters`);
  return { ref: 'main', inputs: { issue, text } };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function note(issue, words) {
  const body = noteDispatch(issue, words);
  const since = new Date(Date.now() - 5000).toISOString();
  gh(['-X', 'POST', `repos/${REPO}/actions/workflows/fix-team-note.yml/dispatches`, '--input', '-'], JSON.stringify(body));
  let run = null;
  for (let i = 0; i < 60 && !(run && run.status === 'completed'); i += 1) {
    await sleep(5000);
    run = ghJson(`repos/${REPO}/actions/workflows/fix-team-note.yml/runs?per_page=5&created=%3E%3D${since}`).workflow_runs[0] ?? null;
  }
  if (!run || run.status !== 'completed') throw new Error('fix-team-note.yml did not end in 5 minutes: read its run on GitHub');
  if (run.conclusion !== 'success') throw new Error(`fix-team-note.yml ${run.conclusion}: ${run.html_url}`);
  console.log(`the note is on ${issue}'s card: ${run.html_url}`);
  const busy = ghJson(`repos/${REPO}/actions/workflows/user-issues.yml/runs?per_page=10`).workflow_runs.filter((r) => r.status !== 'completed');
  if (busy.length) {
    console.log(`user-issues.yml has ${busy.length} run(s) that wait or work: the next one takes the note`);
    return;
  }
  gh(['-X', 'POST', `repos/${REPO}/actions/workflows/user-issues.yml/dispatches`, '-f', 'ref=main']);
  console.log('started user-issues.yml: it takes the note');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, issue, ...words] = process.argv.slice(2);
  try {
    if (command === 'watch' && ISSUE.test(issue ?? '')) await watch(issue);
    else if (command === 'note' && ISSUE.test(issue ?? '') && words.length) await note(issue, words.join(' '));
    else {
      console.error('usage: npm run fix-team -- watch LAN-12\n       npm run fix-team -- note LAN-12 "what the fix team does next"');
      process.exit(2);
    }
  } catch (e) {
    console.error(`x ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
