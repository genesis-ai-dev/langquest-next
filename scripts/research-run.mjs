#!/usr/bin/env node
// The research team's topic teams, run and waited on (docs/research-team.md). Plain Node, no packages.
//
// Each topic of the day has its own team, and the teams work side by side:
//
//   topic lead plans (Opus) ──plan.json──▶ its scouts, side by side ──scouts/<n>.json──▶ topic lead checks ──report.json
//
// Then the editor (Opus) joins the topics' reports into the day's report. Each role is its own `claude -p`
// session that this script starts and waits for, with its own time limit, so no session ends the others: the
// old lead started its scouts with the Agent tool, ended its turn, and the job stopped them (12-11 audit).
//
//   node scripts/research-run.mjs team <dir>   <dir> is the facts step's team folder (.research/team): it reads
//                                              facts.md, context.md, beats.md and run.json there, and writes the
//                                              day's report.json, each topic's report as scouts/<topic>.json and
//                                              usage.json there for scripts/agent-research.mjs report.
//
// The agents run as their own user (RESEARCH_USER) when there is one, in a copy of the repository they can read
// but not change (RESEARCH_WORK), with only the Claude token (CLAUDE_CODE_OAUTH_TOKEN) and no shell. They write
// only in their folder (RESEARCH_OUT). This script reads what they wrote as data, and code checks it again in the
// report step. Locally (no RESEARCH_USER) they run as you.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BEATS, EDITOR, LEAD, MAX_PARTS, TEAM_MINUTES } from './research-team.mjs';
import { checkPrompt, checkSystem, editorPrompt, editorSystem, mendPrompt, mendSystem, planPrompt, planSystem, scoutPrompt, scoutSystem, topicDir } from './research-prompts.mjs';
import { researchItemProblems } from './card-words.mjs';
import { annotation, recordOf, sumRecords } from './claude-usage.mjs';
import { repoRules } from './repo-rules.mjs';
import { diffText, fixesOf, TWINS_LEAD, TWINS_MINUTES, TWINS_SCOUT, TWINS_TOOLS, twinsCheckPrompt, twinsCheckSystem, twinsPlanPrompt, twinsPlanSystem, twinsScoutPrompt, twinsScoutSystem, twinsScouts } from './research-twins.mjs';

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
/** The tools of every session: read the code, read the web, write its own file. No shell, no Agent. */
export const TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'WebFetch', 'WebSearch'];
/** The model a session falls back to when its own is busy. */
export const FALLBACK = { opus: 'sonnet', sonnet: 'opus', haiku: 'sonnet' };
/** At most this many sessions at the same time (4 topics with 3 scouts are 12). */
export const MAX_SESSIONS = 10;

// ------------------------------------------------------------------------------------------ pure parts

/**
 * The scouts of a topic: the lead's plan when it is one, else one scout for each part of the topic, with no
 * focus. At most the topic's parts, and MAX_PARTS.
 */
export function scoutsOf(rawPlan, beat) {
  const parts = BEATS[beat].parts;
  const max = Math.min(parts.length, MAX_PARTS);
  const planned = isObj(rawPlan) && Array.isArray(rawPlan.scouts)
    ? rawPlan.scouts.filter(isObj).map((s) => ({ part: clip(s.part, 600), focus: clip(s.focus, 800) || null })).filter((s) => s.part).slice(0, max)
    : [];
  return planned.length ? planned : parts.slice(0, max).map((part) => ({ part, focus: null }));
}

/** Minutes for a scout, a check or the editor, inside TEAM_MINUTES, with `used` minutes gone. */
export function minutesFor(role, used, beat) {
  const room = TEAM_MINUTES - used;
  if (role === 'scout') return Math.max(0, Math.min(BEATS[beat].minutes, room - LEAD.check.minutes - EDITOR.minutes - 1));
  if (role === 'check') return Math.max(4, Math.min(LEAD.check.minutes, room - EDITOR.minutes - 1));
  return Math.max(3, Math.min(EDITOR.minutes, room));
}

/**
 * A topic's report for the report step (team/scouts/<topic>.json): its lead's report when it wrote one
 * (`lead: 'ok'`), else its scouts' notes put together (`lead: 'failed'`), else null.
 */
export function topicReport(report, notes) {
  if (isObj(report) && Array.isArray(report.items)) {
    return { checked: clip(report.checked, 400), result: report.result, note: clip(report.note, 300) || null, items: report.items, lead: 'ok' };
  }
  const got = notes.filter(isObj);
  if (!got.length) return null;
  return { checked: clip(got.map((n) => clip(n.checked, 200)).filter(Boolean).join(' '), 400), items: got.flatMap((n) => (Array.isArray(n.items) ? n.items : [])), lead: 'failed' };
}

/**
 * The editor's report with every topic item it left out: an item it neither kept (by tag) nor joined into another
 * goes back in, so the editor can join items but not lose one. Null when the editor wrote no report.
 */
export function withAllItems(editor, topics) {
  if (!isObj(editor) || typeof editor.headline !== 'string') return null;
  const items = Array.isArray(editor.items) ? [...editor.items] : [];
  const have = new Set(items.filter(isObj).map((i) => i.tag));
  const joined = new Set(Array.isArray(editor.joined) ? editor.joined.filter((t) => typeof t === 'string') : []);
  let back = 0;
  for (const [beat, t] of topics) {
    for (const it of t?.items ?? []) {
      if (!isObj(it) || typeof it.tag !== 'string' || have.has(it.tag) || joined.has(it.tag)) continue;
      items.push({ ...it, beat });
      have.add(it.tag);
      back += 1;
    }
  }
  const { joined: _j, ...rest } = editor;
  return { report: { ...rest, items }, back };
}

// ------------------------------------------------------------------------------------------ sessions

const log = (...a) => console.log(...a);
/** The session that mends the items' words (docs/card-words.md, "Start from the people"). Read the code, write its file. */
export const MEND = { model: 'opus', effort: 'medium', minutes: 6, tools: ['Read', 'Glob', 'Grep', 'Write'] };

/** The items whose words break the standard, and each problem as "<tag>.<field>: what to do". */
export function wordsToMend(items) {
  const list = (Array.isArray(items) ? items : []).filter(isObj);
  const problems = list.flatMap((i) => researchItemProblems(i));
  const tags = new Set(problems.map((p) => p.slice(0, p.indexOf('.'))));
  return { items: list.filter((i) => tags.has(String(i.tag))), problems };
}

/**
 * The items with the words the mend session wrote: only `title`, `why` and the words of `ask` (its choices stay in
 * their order and number), and only where the new words break the standard less. Returns the items and how many
 * took new words.
 */
export function withMendedWords(items, mended) {
  const by = new Map((isObj(mended) && Array.isArray(mended.items) ? mended.items : []).filter((m) => isObj(m) && typeof m.tag === 'string').map((m) => [m.tag, m]));
  let n = 0;
  const out = (Array.isArray(items) ? items : []).map((it) => {
    const m = isObj(it) ? by.get(it.tag) : null;
    if (!m) return it;
    const next = { ...it };
    if (clip(m.title, 200)) next.title = clip(m.title, 200);
    if (clip(m.why, 600)) next.why = clip(m.why, 600);
    if (isObj(it.ask) && isObj(m.ask) && Array.isArray(it.ask.choices)) {
      const own = Array.isArray(m.ask.choices) ? m.ask.choices : [];
      next.ask = { ...it.ask, why: clip(m.ask.why, 600) || it.ask.why,
        choices: it.ask.choices.map((c, i) => (isObj(c) && isObj(own[i]) ? { ...c, label: clip(own[i].label, 80) || c.label, then: clip(own[i].then, 200) || c.then } : c)) };
    }
    if (researchItemProblems(next).length >= researchItemProblems(it).length) return it;
    n += 1;
    return next;
  });
  return { items: out, mended: n };
}

/** The tools a session got, said once in the log (the CLI can leave one out). */
let toolsSaid = false;

/** A limit on how many sessions run at the same time. */
export function limiter(max) {
  let running = 0;
  const waiting = [];
  return async (fn) => {
    if (running >= max) await new Promise((r) => waiting.push(r));
    running += 1;
    try {
      return await fn();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

/**
 * The session's system prompt after the repository's rules, which a coding thread reads at start and
 * `--setting-sources ''` leaves out (scripts/repo-rules.mjs).
 */
export function withRules(system, work) {
  const rules = repoRules(work);
  return rules ? `${rules}\n\n---\n\n${system}` : system;
}

/**
 * One Claude session, as the agents' user when there is one. Resolves { ok, timedOut, minutes, turns }. A session
 * past its minutes gets SIGTERM, and SIGKILL 20 seconds later.
 */
function claudeSession({ env, model, effort, system, prompt, minutes, label, tools = TOOLS }) {
  const { token, bin, user, work, out } = env;
  // `--tools` takes the tools' names; a shell rule (`Bash(node ...:*)`) allows only those commands of the shell.
  const names = [...new Set(tools.map((t) => t.replace(/\(.*$/, '')))];
  const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', model, '--fallback-model', FALLBACK[model] ?? 'sonnet',
    '--tools', names.join(','), '--allowedTools', ...tools, '--add-dir', out, '--permission-mode', 'dontAsk', '--setting-sources', '',
    '--strict-mcp-config', '--no-session-persistence', '--effort', effort, '--append-system-prompt', withRules(system, work)];
  // The read relay's address, only for a session whose shell may read production (the twins team's).
  const relay = tools.some((t) => t.includes('prod-read.mjs')) && process.env.PROD_READ_RELAY ? { PROD_READ_RELAY: process.env.PROD_READ_RELAY } : {};
  const vars = { CLAUDE_CODE_OAUTH_TOKEN: token, DISABLE_AUTOUPDATER: '1', CI: '1', LANG: 'C.UTF-8', ...relay };
  const [cmd, cmdArgs, opts] = user
    ? ['sudo', [`--preserve-env=${Object.keys(vars).join(',')}`, '-u', user, '-H', '/usr/bin/env', `PATH=${process.env.PATH}`, `HOME=/home/${user}`, `XDG_CONFIG_HOME=/home/${user}/.config`, bin, ...args], { cwd: work, env: { PATH: process.env.PATH, ...vars } }]
    : [bin, args, { cwd: work, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...vars } }];
  const started = Date.now();
  return new Promise((done) => {
    const child = spawn(cmd, cmdArgs, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    // Only what counts the session's tokens and the plan's share (scripts/claude-usage.mjs), never its words.
    let buf = '', result = null, err = '', timedOut = false, tools = 0;
    const counted = [];
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const e = JSON.parse(line);
          if (e.type === 'result') result = e;
          if (e.type === 'result') counted.push({ type: 'result', modelUsage: e.modelUsage, usage: e.usage, total_cost_usd: e.total_cost_usd, num_turns: e.num_turns, duration_ms: e.duration_ms });
          else if (e.type === 'assistant' && e.message?.usage) counted.push({ type: 'assistant', message: { id: e.message.id, model: e.message.model, usage: e.message.usage } });
          else if (e.type === 'system' && e.subtype === 'init') counted.push({ type: 'system', subtype: 'init', model: e.model });
          else if (line.includes('rate_limit_info')) counted.push(e);
          if (e.type === 'system' && e.subtype === 'init' && !toolsSaid) toolsSaid = !!log(`the sessions' tools: ${(e.tools ?? []).join(', ')}`) || true;
          if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c.type === 'tool_use') tools += 1;
        } catch {
          // not a JSON line
        }
      }
    });
    child.stderr.on('data', (c) => (err = (err + c).slice(-2000)));
    let kill;
    const timer = setTimeout(() => {
      timedOut = true;
      log(`[${label}] reached its ${minutes} minutes`);
      child.kill('SIGTERM');
      kill = setTimeout(() => child.kill('SIGKILL'), 20_000);
    }, minutes * 60_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      clearTimeout(kill);
      const ok = code === 0 && !!result && !result.is_error;
      // Only the code and a count: the words of a session stay out of this public log.
      if (!ok && !timedOut) log(`[${label}] ended with code ${code}${err ? ` (${err.split('\n').filter(Boolean).at(-1)?.slice(0, 160) ?? ''})` : ''}`);
      done({ ok, timedOut, minutes: Math.round(((Date.now() - started) / 60_000) * 10) / 10, turns: Number(result?.num_turns ?? 0) || 0, tools,
        used: recordOf({ agent: 'research team', task: label, messages: counted }) });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      log(`[${label}] could not start: ${e.message}`);
      done({ ok: false, timedOut: false, minutes: 0, turns: 0, tools: 0 });
    });
  });
}

/** A file an agent wrote, as JSON, or null (missing, a link, too big, not JSON). */
export function readAgentJson(path) {
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > 2_000_000) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------ the team

/** Where the agents run and write, from the step's environment. */
function agentsEnv(dir, who) {
  const env = {
    token: process.env.CLAUDE_CODE_OAUTH_TOKEN || '',
    bin: process.env.CLAUDE_BIN || 'claude',
    user: process.env.RESEARCH_USER || '',
    work: resolve(process.env.RESEARCH_WORK || process.cwd()),
    out: resolve(process.env.RESEARCH_OUT || join(dir, 'out'))
  };
  if (!env.token) throw new Error(`no CLAUDE_CODE_OAUTH_TOKEN: ${who} cannot start`);
  return env;
}

/** The agents' folder, made again: `folders` theirs to write, each [from, to] of `files` theirs to read. */
function prepare({ out, user }, folders, files) {
  if (user) {
    spawnSync('sudo', ['rm', '-rf', out]);
    spawnSync('sudo', ['install', '-d', '-o', user, '-m', '755', ...folders]);
    for (const [from, to] of files) spawnSync('sudo', ['install', '-D', '-o', user, '-m', '644', from, to]);
  } else {
    rmSync(out, { recursive: true, force: true });
    for (const f of folders) mkdirSync(f, { recursive: true });
    for (const [from, to] of files) {
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
  }
}

/** A file of this script's, put in the agents' folder for them to read. */
function give({ user }, from, to) {
  if (user) spawnSync('sudo', ['install', '-D', '-o', user, '-m', '644', from, to]);
  else {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
}

/**
 * The items of a report with their words mended: one session writes again the items whose words break the
 * standard (wordsToMend), with `minutes`. The report as it was when nothing breaks it, or no time is left.
 */
async function mend({ env, dir, items, minutes, label }) {
  const todo = wordsToMend(items);
  if (!todo.problems.length) {
    log(`${label}: the items' words keep the standard`);
    return { items, usage: null };
  }
  if (minutes < 3) {
    log(`::warning::${label}: ${todo.problems.length} lines of ${todo.items.length} items break the word standard, and no time is left to mend them`);
    return { items, usage: null };
  }
  const file = join(dir, 'mend.json');
  writeFileSync(file, JSON.stringify({ items: todo.items, problems: todo.problems }, null, 2));
  give(env, file, join(env.out, 'mend.json'));
  const r = await claudeSession({ env, model: MEND.model, effort: MEND.effort, tools: MEND.tools, system: mendSystem({ out: env.out, minutes }), prompt: mendPrompt({ out: env.out, count: todo.items.length }), minutes, label });
  const got = withMendedWords(items, readAgentJson(join(env.out, 'words.json')));
  const left = wordsToMend(got.items).problems.length;
  log(`${label}: ${todo.problems.length} lines of ${todo.items.length} items broke the word standard; ${got.mended} items took new words; ${left} lines still break it`);
  return { items: got.items, usage: { role: 'words', beat: null, model: MEND.model, ...r } };
}

async function team(dir) {
  const run = readAgentJson(join(dir, 'run.json'));
  const beats = (Array.isArray(run?.beats) ? run.beats : []).filter((b) => Object.hasOwn(BEATS, b));
  if (!beats.length) throw new Error('no topics today (run.json): the facts step said there is no work');
  const env = agentsEnv(dir, 'the topic teams');
  const { out } = env;
  // The agents' folder: theirs to write, with today's facts in it.
  prepare(env, [out, ...beats.flatMap((b) => [topicDir(out, b), `${topicDir(out, b)}/scouts`])], ['facts.md', 'context.md', 'beats.md'].map((f) => [join(dir, f), join(out, f)]));

  const t0 = Date.now();
  const used = () => (Date.now() - t0) / 60_000;
  const usage = [];
  const slot = limiter(MAX_SESSIONS);
  // A session's options are made when its slot opens, so a session that waited gets the time that is left (LAN-412).
  const session = (make) => slot(async () => {
    const o = make();
    return o ? claudeSession({ env, ...o }) : null;
  });

  async function topic(beat) {
    const b = BEATS[beat];
    const dirOf = topicDir(out, beat);
    const plan = await session(() => ({ model: LEAD.model, effort: LEAD.plan.effort, system: planSystem({ out, beat }), prompt: planPrompt({ out, beat }), minutes: LEAD.plan.minutes, label: `${beat} lead` }));
    usage.push({ role: 'plan', beat, model: LEAD.model, ...plan });
    const scouts = scoutsOf(readAgentJson(`${dirOf}/plan.json`), beat);
    log(`${beat}: ${scouts.length} scouts start (${b.model})${plan.ok ? '' : ', with the parts as written (the lead left no plan)'}`);
    await Promise.all(scouts.map(async (s, i) => {
      const n = i + 1;
      const r = await session(() => {
        const minutes = minutesFor('scout', used(), beat);
        return minutes < 3 ? null : { model: b.model, effort: b.effort, system: scoutSystem({ out, beat, n, minutes }), prompt: scoutPrompt({ beat, n, part: s.part, focus: s.focus }), minutes, label: `${beat} scout ${n}` };
      });
      if (!r) return usage.push({ role: 'scout', beat, model: b.model, ok: false, timedOut: false, minutes: 0, turns: 0, tools: 0, note: 'no time left' });
      usage.push({ role: 'scout', beat, model: b.model, ...r, ok: r.ok || !!readAgentJson(`${dirOf}/scouts/${n}.json`) });
    }));
    const missing = scouts.map((_, i) => i + 1).filter((n) => !readAgentJson(`${dirOf}/scouts/${n}.json`));
    const check = await session(() => {
      const minutes = minutesFor('check', used());
      return { model: LEAD.model, effort: LEAD.check.effort, system: checkSystem({ out, beat, minutes }), prompt: checkPrompt({ out, beat, missing }), minutes, label: `${beat} lead` };
    });
    usage.push({ role: 'check', beat, model: LEAD.model, ...check, ok: check.ok || !!readAgentJson(`${dirOf}/report.json`) });
    log(`${beat}: done at minute ${Math.round(used())}`);
  }

  log(`topic teams start: ${beats.join(', ')}`);
  await Promise.all(beats.map(topic));
  const missing = beats.filter((b) => !readAgentJson(`${topicDir(out, b)}/report.json`));
  const ed = await session(() => {
    const minutes = minutesFor('editor', used());
    return { model: EDITOR.model, effort: EDITOR.effort, system: editorSystem({ out, minutes }), prompt: editorPrompt({ out, beats, missing }), minutes, label: 'editor' };
  });
  usage.push({ role: 'editor', beat: null, model: EDITOR.model, ...ed });

  // What the team wrote, for the report step: each topic's report and the day's report.
  mkdirSync(join(dir, 'scouts'), { recursive: true });
  const topics = [];
  for (const b of beats) {
    const notes = BEATS[b].parts.map((_, i) => readAgentJson(`${topicDir(out, b)}/scouts/${i + 1}.json`));
    const t = topicReport(readAgentJson(`${topicDir(out, b)}/report.json`), notes);
    topics.push([b, t]);
    if (t) writeFileSync(join(dir, 'scouts', `${b}.json`), JSON.stringify(t));
  }
  const day = withAllItems(readAgentJson(join(out, 'report.json')), topics);
  // Every item starts from the people: the words that break the standard are written again (docs/card-words.md).
  if (day) {
    const m = await mend({ env, dir, items: day.report.items, minutes: Math.min(MEND.minutes, TEAM_MINUTES + 5 - used()), label: 'the words of the day' });
    day.report.items = m.items;
    if (m.usage) usage.push(m.usage);
  }
  if (env.user) spawnSync('sudo', ['pkill', '-KILL', '-u', env.user]);
  if (day) {
    writeFileSync(join(dir, 'report.json'), JSON.stringify(day.report));
    if (day.back) log(`${day.back} items the editor left out went back into the report`);
  } else log('::warning::the editor wrote no report: the topics\' own reports become the day\'s report');
  const wall = Math.round(used() * 10) / 10;
  writeFileSync(join(dir, 'usage.json'), JSON.stringify({ minutes: wall, turns: usage.reduce((n, u) => n + (u.turns || 0), 0), usage }));
  // Only counts reach this public log.
  for (const u of usage) log(`${u.role}${u.beat ? ` ${u.beat}` : ''}: ${u.model}, ${u.minutes} min, ${u.turns} turns, ${u.tools} tools${u.ok ? '' : u.timedOut ? ', time limit' : ', failed'}`);
  noteUsage('research team', usage);
  log(`the topic teams took ${wall} minutes; ${topics.filter(([, t]) => t?.lead === 'ok').length} of ${beats.length} topic reports checked by their lead; editor ${day ? 'ok' : 'failed'}`);
}

// ------------------------------------------------------------------------------------------ the twins search

/** The change of pull request `pr` on main, from git, or null when this checkout does not hold its merge. */
export function fixChange(pr, git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })) {
  try {
    const sha = git(['log', '-n1', '--format=%H', '-E', `--grep=^Merge pull request #${pr}( |$)`, `--grep=\\(#${pr}\\)$`, 'HEAD']).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) return null;
    return { stat: git(['diff', '--stat', `${sha}^1`, sha]), patch: git(['diff', `${sha}^1`, sha, '--', '.', ':(exclude)package-lock.json']) };
  } catch {
    return null;
  }
}

/**
 * The search for the same mistake in other places, as a team: its lead plans, its scouts search side by side,
 * its lead checks and writes <dir>/report.json for scripts/agent-research.mjs report. <dir> is the facts step's
 * folder (.research), with facts.json. The agents read facts.json and the change of each fix, and have no web.
 */
async function twins(dir) {
  const facts = readAgentJson(join(dir, 'facts.json'));
  if (!facts) throw new Error('no facts.json: the facts step said there is no work');
  const env = agentsEnv(dir, 'the twins search');
  const { out } = env;
  // Each fix's change, from git here (the agents have no shell), as files the lead reads.
  const stage = join(dir, 'twins-in');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(join(stage, 'fixes'), { recursive: true });
  const shown = [];
  for (const { issue, pr } of fixesOf(facts)) {
    const c = fixChange(pr);
    if (!c) continue;
    writeFileSync(join(stage, 'fixes', `${issue}.diff`), diffText({ issue, pr, ...c }));
    shown.push(`- ${issue}: pull request ${pr}, in fixes/${issue}.diff`);
  }
  writeFileSync(join(stage, 'fixes.md'), `# The change of each fix\n\n${shown.length ? shown.join('\n') : 'No issue of facts.json has a fix on main in this checkout.'}\n`);
  const files = [[join(dir, 'facts.json'), join(out, 'facts.json')], [join(stage, 'fixes.md'), join(out, 'fixes.md')],
    ...shown.map((l) => l.slice(2, l.indexOf(':'))).map((issue) => [join(stage, 'fixes', `${issue}.diff`), join(out, 'fixes', `${issue}.diff`)])];
  prepare(env, [out, join(out, 'scouts')], files);
  log(`twins search: ${(facts.issues ?? []).length} issues, the change of ${shown.length} ${shown.length === 1 ? 'fix' : 'fixes'}`);

  const t0 = Date.now();
  const used = () => (Date.now() - t0) / 60_000;
  const usage = [];
  const run = (o) => claudeSession({ env, tools: TWINS_TOOLS, ...o });
  const plan = await run({ model: TWINS_LEAD.model, effort: TWINS_LEAD.plan.effort, system: twinsPlanSystem({ out }), prompt: twinsPlanPrompt({ out }), minutes: TWINS_LEAD.plan.minutes, label: 'twins lead' });
  usage.push({ role: 'plan', model: TWINS_LEAD.model, ...plan });
  const rawPlan = readAgentJson(join(out, 'plan.json'));
  const scouts = twinsScouts(rawPlan);
  log(`twins: ${scouts.length} scouts start${rawPlan ? '' : ' (the lead left no plan)'}`);
  await Promise.all(scouts.map(async (scout, i) => {
    const n = i + 1;
    const own = TWINS_SCOUT[scout.model];
    const minutes = Math.max(0, Math.min(own.minutes, TWINS_MINUTES - used() - TWINS_LEAD.check.minutes - 1));
    if (minutes < 3) return usage.push({ role: 'scout', model: scout.model, ok: false, timedOut: false, minutes: 0, turns: 0, tools: 0, note: 'no time left' });
    const r = await run({ model: scout.model, effort: own.effort, system: twinsScoutSystem({ out, n, minutes }), prompt: twinsScoutPrompt({ n, scout }), minutes, label: `twins scout ${n}` });
    usage.push({ role: 'scout', model: scout.model, ...r, ok: r.ok || !!readAgentJson(join(out, 'scouts', `${n}.json`)) });
  }));
  const missing = scouts.map((_, i) => i + 1).filter((n) => !readAgentJson(join(out, 'scouts', `${n}.json`)));
  // With no plan and no scouts, the check is the whole search: the lead searches itself, with the time left.
  const minutes = Math.max(5, Math.min(scouts.length ? TWINS_LEAD.check.minutes : TWINS_LEAD.check.minutes + TWINS_SCOUT.sonnet.minutes, TWINS_MINUTES - used()));
  const check = await run({ model: TWINS_LEAD.model, effort: TWINS_LEAD.check.effort, system: twinsCheckSystem({ out, minutes }), prompt: twinsCheckPrompt({ out, scouts: scouts.length, missing }), minutes, label: 'twins lead' });
  const report = readAgentJson(join(out, 'report.json'));
  usage.push({ role: 'check', model: TWINS_LEAD.model, ...check, ok: check.ok || !!report });
  // Every item starts from the people: the words that break the standard are written again (docs/card-words.md).
  if (report && Array.isArray(report.items)) {
    const m = await mend({ env: { ...env }, dir, items: report.items, minutes: Math.min(MEND.minutes, TWINS_MINUTES + 3 - used()), label: 'the words of the twins' });
    report.items = m.items;
    if (m.usage) usage.push(m.usage);
  }
  if (env.user) spawnSync('sudo', ['pkill', '-KILL', '-u', env.user]);
  // The report, for the report step; the agents' folder goes, so the topic teams with the web never read facts.json.
  if (report) writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
  else log('::warning::the twins lead wrote no report.json');
  if (env.user) spawnSync('sudo', ['rm', '-rf', out]);
  else rmSync(out, { recursive: true, force: true });
  rmSync(stage, { recursive: true, force: true });
  const wall = Math.round(used() * 10) / 10;
  writeFileSync(join(dir, 'twins-usage.json'), JSON.stringify({ minutes: wall, turns: usage.reduce((n, u) => n + (u.turns || 0), 0), usage }));
  // Only counts reach this public log.
  for (const u of usage) log(`twins ${u.role}: ${u.model}, ${u.minutes} min, ${u.turns} turns, ${u.tools} tools${u.ok ? '' : u.timedOut ? ', time limit' : ', failed'}`);
  noteUsage('research twins', usage);
  log(`the twins search took ${wall} minutes; ${scouts.length - missing.length} of ${scouts.length} scouts left notes; report ${report ? 'written' : 'missing'}`);
}

/** One annotation "Claude usage" for all the sessions of a step: their sum, and each role's own tokens. */
function noteUsage(agent, usage) {
  const records = usage.map((u) => u.used).filter((r) => r && r.tokens != null);
  const sum = sumRecords(records);
  if (!sum) return log('the sessions left no count of their tokens');
  const roles = usage.filter((u) => u.used?.tokens != null).map((u) => ({ role: u.role, beat: u.beat ?? null, model: u.model, tokens: u.used.tokens, usd: u.used.usd, exact: u.used.exact }));
  log(annotation({ v: 1, agent, task: null, sessions: records.length, ...sum, roles, plan: null }));
}

const COMMANDS = { team, twins };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir] = process.argv.slice(2);
  if (!dir || !Object.hasOwn(COMMANDS, command) || !existsSync(dir)) {
    console.error(`usage: node scripts/research-run.mjs <${Object.keys(COMMANDS).join('|')}> <dir>`);
    process.exit(2);
  }
  try {
    await COMMANDS[command](dir);
  } catch (e) {
    console.log(`::error::${e instanceof Error ? e.message : e}`);
    if (process.env.RESEARCH_USER) spawnSync('sudo', ['pkill', '-KILL', '-u', process.env.RESEARCH_USER]);
    process.exit(1);
  }
}
