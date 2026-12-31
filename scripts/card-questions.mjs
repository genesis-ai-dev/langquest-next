#!/usr/bin/env node
// Questions an admin asks Claude from any card or page of the ops dashboard
// (docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md), run by
// .github/workflows/card-questions.yml every 5 minutes:
//
//   node scripts/card-questions.mjs fetch <dir>   the questions that wait, into <dir>/questions.json;
//                                                 tells the Worker the run took them; n=<count> to GITHUB_OUTPUT
//   node scripts/card-questions.mjs web <dir>     the questions whose answer needs public web pages, from
//                                                 <dir>/answers.json into <dir>/web.json; web=1 or 0 to GITHUB_OUTPUT
//   node scripts/card-questions.mjs words <dir>   the answers' lines that break the word standard, into
//                                                 <dir>/words.txt; mend=1 or 0 to GITHUB_OUTPUT
//   node scripts/card-questions.mjs report <dir>  each answer, checked, to the Worker
//   node scripts/card-questions.mjs resolves <dir>  the resolved lines for Claude to check, into <dir>/resolves.json;
//                                                 r=<count> to GITHUB_OUTPUT
//   node scripts/card-questions.mjs checked <dir>  Claude's verdicts from <dir>/verdicts.json, checked, to the Worker
//
// The Worker's door (apps/web/worker/cardQuestions.ts) lets in only this
// workflow on main, by the OIDC token GitHub gives the job. Claude writes
// <dir>/answers.json: [{ "id", "answer", "web" }], where web is null or what
// to look up on public web pages. A second Claude, with the web and no shell,
// reads <dir>/web.json (the question and the first answer, never the card's
// words) and writes <dir>/web-answers.json: [{ "id", "answer" }].
//
// Claude also decides whether each resolved line of the dashboard came back
// (docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md):
// it reads <dir>/resolves.json (each line's words at the resolve and now) and
// writes <dir>/verdicts.json: [{ "id", "verdict": "same" | "back", "why" }].
//
// An admin can also ask for a change to an issue ("LAN-158 is fixed now").
// Claude cannot change the issues: it reads what the admin means and names the
// changes in answers.json (`linear`, linear-sync.mjs askedChanges), and the
// step `report`, through the issues door for the jobs (scripts/issues-door.mjs,
// the job's `id-token: write`), makes those on an issue the card or the
// question names (docs/decisions/2026-11-24-dashboard-claude-changes-linear-from-any-card.md).
//
// When Claude finds a problem in LangQuest that it can prove and that the
// team does not have yet, it names it in answers.json (`fix`). The step
// `report` files it as an issue with the label "Found by Claude", and the watch
// for user issues gives it to the fix team as a kind `found:<issue>`
// (docs/decisions/2026-12-15-ask-claude-sends-what-it-finds-to-the-fix-team.md).
//
// Before `report`, the step `words` checks the answers' words
// (card-words.mjs answerProblems); when some break the standard, a Claude with
// no web and no production reads mends them (the workflow's mend step).
//
// What admins asked and what Claude answered never go to this public
// repository's log: the log says only how many.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oidcToken } from './gh.mjs';
import { issuesDoor } from './issues-door.mjs';
import { askedChanges, issuesApi, makeAsked } from './linear-sync.mjs';
import { fileProblems, foundFixProblems } from './card-words.mjs';
import { FOUND_LABEL } from './watch-model.mjs';
import { fullOf, readPlan } from './claude-plan.mjs';

export const API = process.env.CARD_QUESTIONS_URL ?? 'https://next.langquest.org/api/card-questions';
export const AUDIENCE = 'https://next.langquest.org/api/card-questions';
/** As server/cardQuestions.ts QUESTION_MAX.answer. */
export const ANSWER_MAX = 8000;
/** No address may ride along in an answer (server/userIssues.ts EMAIL). */
export const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function call(method, body, query = '') {
  const res = await fetch(API + query, {
    method,
    headers: { authorization: `Bearer ${await oidcToken(AUDIENCE, { workflow: 'card-questions.yml' })}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const answer = await res.text();
  // The Worker's errors are fixed words; never an admin's.
  if (!res.ok) throw Object.assign(new Error(`${method} ${API}${query}: HTTP ${res.status} ${answer.slice(0, 300)}`), { status: res.status });
  return JSON.parse(answer);
}

function output(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
}

export const runUrl = () => `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;

const readJson = (path, fallback) => {
  if (!existsSync(path)) return fallback;
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
};

/** Claude's answer as the Worker takes it, or null: a string of 1 to ANSWER_MAX characters with no address. */
export function cleanAnswer(v) {
  if (typeof v !== 'string') return null;
  const text = v.trim();
  if (!text || EMAIL.test(text)) return null;
  return text.length > ANSWER_MAX ? text.slice(0, ANSWER_MAX - 1) + '…' : text;
}

/** The questions whose answer needs public web pages, as the web step gets them: never the card's words. */
export function webAsks(questions, answers) {
  const byId = new Map((Array.isArray(answers) ? answers : []).filter((a) => a && typeof a === 'object').map((a) => [a.id, a]));
  return questions.flatMap((q) => {
    const a = byId.get(q.id);
    const web = a && typeof a.web === 'string' ? a.web.trim().slice(0, 2000) : '';
    return web ? [{ id: q.id, title: q.title, question: q.text, lookUp: web, draft: typeof a.answer === 'string' ? a.answer.slice(0, ANSWER_MAX) : '' }] : [];
  });
}

/**
 * What the run did with each question it took: the web step's answer when there is one, else Claude's
 * first answer; `none` for a question with neither. answers null: Claude wrote no file at all (it
 * stopped), so the questions are left for the next run. `said`: by question, the line that says what
 * happened to the issues (linearFor), first in the answer.
 */
export function finalAnswers(questions, answers, webAnswers, said = new Map()) {
  if (!Array.isArray(answers)) return [];
  const first = new Map(answers.filter((a) => a && typeof a === 'object').map((a) => [a.id, a]));
  const web = new Map((Array.isArray(webAnswers) ? webAnswers : []).filter((a) => a && typeof a === 'object').map((a) => [a.id, a]));
  return questions.filter((q) => UUID.test(q.id)).map((q) => {
    const body = cleanAnswer(web.get(q.id)?.answer) ?? cleanAnswer(first.get(q.id)?.answer);
    const answer = cleanAnswer([said.get(q.id), body].filter(Boolean).join('\n\n'));
    return answer ? { id: q.id, taken: false, result: 'answered', answer } : { id: q.id, taken: false, result: 'none' };
  });
}

/**
 * The changes to issues Claude named for a question (`linear` in its answer), each on an issue that the
 * card (its id, title or words) or the admin's question names, so an answer moves only the issues it is
 * about. `refused`: the issues Claude named that neither names.
 */
export function askedFor(q, a) {
  if (!q || !a || typeof a !== 'object') return { changes: [], refused: [] };
  const seen = `${q.card ?? ''} ${q.title ?? ''} ${q.context ?? ''} ${q.text ?? ''}`.toUpperCase();
  const named = (id) => new RegExp(`\\b${id}\\b`).test(seen);
  const all = askedChanges(a.linear).filter((c) => !c.comment || !EMAIL.test(c.comment));
  return { changes: all.filter((c) => named(c.issue)), refused: [...new Set(all.filter((c) => !named(c.issue)).map((c) => c.issue))] };
}

/**
 * Makes the changes to issues Claude named for each question. Returns, by question, what changed, for
 * the first lines of the answer. `api` null: the run cannot reach the issues, and nothing changes.
 */
export async function linearFor(questions, answers, api, run = '') {
  const said = new Map();
  if (!Array.isArray(answers)) return said;
  const byId = new Map(answers.filter((a) => a && typeof a === 'object').map((a) => [a.id, a]));
  for (const q of questions) {
    const { changes, refused } = askedFor(q, byId.get(q.id));
    if (!changes.length && !refused.length) continue;
    const lines = refused.map((id) => `I did not change ${id}: neither this card nor your question names it.`);
    if (changes.length) lines.unshift(...(api ? await makeAsked(api, changes, run) : ['I changed nothing: this run cannot reach the issues.']));
    said.set(q.id, lines.join(' '));
  }
  return said;
}

/** The lengths of a change Claude sends to the fix team, and how many one run files at most. */
export const FOUND = { title: 120, problem: 2000, seen: 2000, max: 3 };

/**
 * The change Claude found for a question (`fix` in its answer), checked: a title and a problem in card words that
 * start from the people (foundFixProblems), and `seen`, what Claude read or ran that shows it. Null when there is
 * none, or when it holds an address or breaks the words, so nothing half-said reaches the fix team.
 */
export function foundFor(a) {
  const f = a && typeof a === 'object' ? a.fix : null;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const cut = (v, max) => { const t = String(v ?? '').replace(/\r\n?/g, '\n').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
  const fix = { title: cut(f.title, FOUND.title).replace(/\s+/g, ' '), problem: cut(f.problem, FOUND.problem), seen: cut(f.seen, FOUND.seen) };
  if (!fix.title || !fix.problem || [fix.title, fix.problem, fix.seen].some((t) => EMAIL.test(t))) return null;
  return foundFixProblems(fix).length ? null : fix;
}

/** The words of a new issue Claude found: what it is, what shows it, and where it came from. Never the card's words. */
export const foundDescription = (fix, run = '') => [
  fix.problem,
  fix.seen ? `**What shows it:** ${fix.seen}` : '',
  `Claude found this while it answered an admin's question on the ops dashboard. The fix team takes it as an issue Claude never tried.${run ? `\n\n${run}` : ''}`
].filter(Boolean).join('\n\n');

/**
 * Files as an issue each change Claude found (foundFor), with the label FOUND_LABEL, so the watch gives it to the fix
 * team (scripts/user-issues-text.mjs agentIssuesToAdd). An open issue with the same title is named instead of a
 * second one. At most FOUND.max a run. Returns, by question, the line that says so, for the first lines of the
 * answer. Never throws: a refusal never loses Claude's answer. `api` null: the run cannot reach the issues, and nothing is filed.
 */
export async function fileFound(questions, answers, api, run = '') {
  const said = new Map();
  if (!Array.isArray(answers)) return said;
  const byId = new Map(answers.filter((a) => a && typeof a === 'object').map((a) => [a.id, a]));
  let filed = 0, team = null;
  for (const q of questions) {
    const fix = foundFor(byId.get(q.id));
    if (!fix) continue;
    if (!api) { said.set(q.id, 'I filed nothing: this run cannot reach the issues.'); continue; }
    if (filed >= FOUND.max) { said.set(q.id, `I filed nothing: this run filed ${FOUND.max} already. Ask again to file it.`); continue; }
    try {
      const open = await api.openByTitle(fix.title);
      if (open) { said.set(q.id, `${open.identifier} has this problem already. The fix team takes it.`); continue; }
      team ??= await api.teamLabel(FOUND_LABEL, 'Claude found it while it did other work; the watch gives it to the fix team (docs/agent-team.md)');
      const made = await api.create({ teamId: team.teamId, labelIds: [team.labelId], title: fix.title, description: foundDescription(fix, run) });
      filed++;
      said.set(q.id, `I filed ${made.identifier} for the fix team: ${fix.title}`);
    } catch (e) {
      console.log(`::warning::the issues door refused a new issue (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
      said.set(q.id, 'I could not file the problem as an issue. The answer says what it is.');
    }
  }
  return said;
}

/** The answers whose words break the standard (card-words.mjs fileProblems), as lines for the Claude that mends them. */
export function wordsToMend(files) {
  return files.flatMap(({ name, value }) => (Array.isArray(value) ? fileProblems(value).map((p) => `${name} ${p}`) : []));
}

/** As server/lineResolves.ts WHY_MAX. */
export const WHY_MAX = 1000;

/**
 * What the run decided for each resolve it took: Claude's verdict and reason when they check, else none
 * (the resolve waits for the next check). verdicts null: Claude wrote no file at all.
 */
export function finalVerdicts(resolves, verdicts) {
  const byId = new Map((Array.isArray(verdicts) ? verdicts : []).filter((v) => v && typeof v === 'object').map((v) => [v.id, v]));
  return resolves.filter((r) => r && UUID.test(r.id)).map((r) => {
    const v = byId.get(r.id);
    const why = v && typeof v.why === 'string' ? v.why.trim() : '';
    if (v && (v.verdict === 'same' || v.verdict === 'back') && why && !EMAIL.test(why)) {
      return { id: r.id, verdict: v.verdict, why: why.length > WHY_MAX ? why.slice(0, WHY_MAX - 1) + '…' : why };
    }
    return { id: r.id, verdict: 'none' };
  });
}

/**
 * Whether the team's Claude plan is full now, asked only when something waits (scripts/claude-plan.mjs): { until }
 * or null. While it is full the run takes no question and checks no resolved line, so a question's two tries are
 * not used up on a Claude that cannot start (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
 * No reading, and no token to ask with, is not a full plan.
 */
async function planFull() {
  if (process.env.CLAUDE_PLAN_FULL === 'true') return { until: null };
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) return null;
  const { reading } = await readPlan().catch(() => ({ reading: null }));
  return fullOf(reading);
}
const fullSaid = (what, full) => `::notice title=Claude plan full::The Claude plan is used up${full.until ? ` until ${full.until}` : ''}: ${what} for it, and no try is counted.`;

async function main([step, dir]) {
  if (!dir) throw new Error('usage: node scripts/card-questions.mjs fetch|web|words|report|resolves|checked <dir>');
  mkdirSync(dir, { recursive: true });
  if (step === 'fetch') {
    const questions = await call('GET');
    writeFileSync(join(dir, 'questions.json'), JSON.stringify(questions, null, 2));
    const full = questions.length ? await planFull() : null;
    if (full) {
      console.log(fullSaid(`${questions.length} question${questions.length === 1 ? ' waits' : 's wait'}`, full));
      output({ n: 0, full: 'true' });
      return;
    }
    if (questions.length) await call('POST', { runUrl: runUrl(), questions: questions.map((q) => ({ id: q.id, taken: true })) });
    console.log(`${questions.length} question${questions.length === 1 ? '' : 's'} to answer.`);
    output({ n: questions.length });
    return;
  }
  if (step === 'resolves') {
    let resolves = [];
    try {
      resolves = await call('GET', undefined, '?resolves=1');
    } catch (err) {
      // Before the Worker checks resolved lines, the questions go on without them.
      if (err.status !== 503) throw err;
      console.log('The Worker does not check resolved lines yet.');
    }
    writeFileSync(join(dir, 'resolves.json'), JSON.stringify(resolves, null, 2));
    const full = resolves.length ? await planFull() : null;
    if (full) {
      console.log(fullSaid(`${resolves.length} resolved line${resolves.length === 1 ? ' waits' : 's wait'}`, full));
      output({ r: 0 });
      return;
    }
    console.log(`${resolves.length} resolved line${resolves.length === 1 ? '' : 's'} to check.`);
    output({ r: resolves.length });
    return;
  }
  if (step === 'checked') {
    const done = finalVerdicts(readJson(join(dir, 'resolves.json'), []), readJson(join(dir, 'verdicts.json'), []));
    if (!done.length) { console.log('No resolved lines to send back.'); return; }
    const kept = await call('POST', { runUrl: runUrl(), resolves: done });
    console.log(`${kept.checked} checked: ${done.filter((d) => d.verdict === 'back').length} came back, ${done.filter((d) => d.verdict === 'none').length} without a verdict.`);
    return;
  }
  const questions = readJson(join(dir, 'questions.json'), []);
  if (step === 'web') {
    const asks = webAsks(questions, readJson(join(dir, 'answers.json'), []));
    writeFileSync(join(dir, 'web.json'), JSON.stringify(asks, null, 2));
    console.log(`${asks.length} answer${asks.length === 1 ? '' : 's'} need public web pages.`);
    output({ web: asks.length ? 1 : 0 });
    return;
  }
  if (step === 'words') {
    const todo = wordsToMend(['answers.json', 'web-answers.json'].map((name) => ({ name, value: readJson(join(dir, name), null) })));
    writeFileSync(join(dir, 'words.txt'), todo.join('\n'));
    // Only how many: the lines quote the answers, which stay on the runner.
    console.log(`${todo.length} line${todo.length === 1 ? '' : 's'} of the answers break the word standard.`);
    output({ mend: todo.length ? 1 : 0 });
    return;
  }
  if (step === 'report') {
    const answers = readJson(join(dir, 'answers.json'), null);
    const api = issuesApi(issuesDoor({ workflow: 'card-questions.yml', as: 'Claude (card questions)' }));
    const said = await linearFor(questions, answers, api, runUrl());
    const found = await fileFound(questions, answers, api, runUrl());
    for (const [id, line] of found) said.set(id, [said.get(id), line].filter(Boolean).join(' '));
    const done = finalAnswers(questions, answers, readJson(join(dir, 'web-answers.json'), []), said);
    if (!done.length) { console.log('No answers file: the questions wait for the next run.'); return; }
    const kept = await call('POST', { runUrl: runUrl(), questions: done });
    console.log(`${kept.answered} answered, ${done.filter((d) => d.result === 'none').length} without an answer, ${said.size} with a change to an issue, ${[...found.values()].filter((l) => l.startsWith('I filed LAN-')).length} filed for the fix team.`);
    return;
  }
  throw new Error(`no step ${step}: fetch, web, words, report, resolves or checked`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`x ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
}
