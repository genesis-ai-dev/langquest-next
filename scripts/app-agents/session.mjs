// One Claude session of the agents that use the app (docs/app-agents.md): `claude -p`, started and waited for, as the
// research team's are (scripts/research-run.mjs claudeSession). A session gets only the variables named here: never
// the job's GitHub token, its OIDC request or any other secret. Its words stay out of the public log.
import { spawn } from 'node:child_process';
import { annotation, recordOf } from '../claude-usage.mjs';

/** The model a session falls back to when its own is busy. */
const FALLBACK = { opus: 'sonnet', sonnet: 'opus', haiku: 'sonnet' };

/** Tools that take a path: with no path in the rule, a session could read or write everywhere its user can. */
const WITH_PATH = ['Read', 'Glob', 'Grep', 'Write', 'Edit'];

/**
 * The command line of a session. `tools` are Claude Code's names with what each may touch: a shell rule as
 * `Bash(node phone.mjs:*)`, a folder as `Read(//srv/out/**)`. It throws for a rule that names no path or command.
 */
export function sessionArgs({ prompt, system, model = 'sonnet', effort = 'medium', tools, addDirs = [] }) {
  const open = tools.filter((t) => [...WITH_PATH, 'Bash'].includes(t));
  if (open.length) throw new Error(`a session may not have ${open.join(', ')} with no path or command`);
  const names = [...new Set(tools.map((t) => t.replace(/\(.*$/, '')))];
  return ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', model, '--fallback-model', FALLBACK[model] ?? 'sonnet',
    '--tools', names.join(','), ...(tools.length ? ['--allowedTools', ...tools] : []), ...addDirs.flatMap((d) => ['--add-dir', d]), '--permission-mode', 'dontAsk', '--setting-sources', '',
    '--strict-mcp-config', '--no-session-persistence', '--effort', effort, ...(system ? ['--append-system-prompt', system] : [])];
}

/**
 * The variables a session gets: the Claude token, and those the caller names. On a developer's machine with no such
 * token it is the developer's own Claude Code, which needs its own variables: it gets them all.
 */
export function sessionEnv(extra = {}, from = process.env) {
  if (!from.CLAUDE_CODE_OAUTH_TOKEN && !from.GITHUB_ACTIONS) return { ...from, ...extra };
  const keep = Object.fromEntries(['PATH', 'HOME', 'LANG', 'HTTPS_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'].filter((k) => from[k]).map((k) => [k, from[k]]));
  const token = from.CLAUDE_CODE_OAUTH_TOKEN ? { CLAUDE_CODE_OAUTH_TOKEN: from.CLAUDE_CODE_OAUTH_TOKEN } : {};
  return { ...keep, ...token, DISABLE_AUTOUPDATER: '1', CI: '1', ...extra };
}

/**
 * Runs one session in `cwd` for at most `minutes`. `user` is the Linux user it runs as, when the job made one.
 * Resolves { ok, timedOut, minutes, turns, text, used }: `text` is Claude's last answer, `used` its count of tokens.
 * Never rejects. `agent` and `label` name it in its "Claude usage" note (scripts/claude-usage.mjs).
 */
export function claudeSession({ agent, label, prompt, system, model, effort, minutes, tools, cwd = process.cwd(), addDirs, env = {}, user = process.env.APP_AGENTS_USER || '', bin = process.env.CLAUDE_BIN || 'claude', log = console.log }) {
  const args = sessionArgs({ prompt, system, model, effort, tools, addDirs });
  const vars = sessionEnv(env);
  const [cmd, cmdArgs] = user
    ? ['sudo', [`--preserve-env=${Object.keys(vars).filter((k) => k !== 'HOME').join(',')}`, '-u', user, '-H', '/usr/bin/env', `PATH=${process.env.PATH}`, `HOME=/home/${user}`, bin, ...args]]
    : [bin, args];
  const started = Date.now();
  return new Promise((done) => {
    let buf = '', result = null, err = '', timedOut = false, over = false;
    const counted = [];
    const end = (ok) => {
      if (over) return;
      over = true;
      const used = recordOf({ agent, task: label, messages: counted });
      if (used) log(annotation(used));
      done({ ok, timedOut, minutes: Math.round((Date.now() - started) / 6000) / 10, turns: Number(result?.num_turns ?? 0) || 0, text: String(result?.result ?? ''), used });
    };
    const child = spawn(cmd, cmdArgs, { cwd, env: vars, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        let e;
        try { e = JSON.parse(buf.slice(0, i)); } catch { continue; }
        if (e.type === 'result') result = e;
        if (e.type === 'result') counted.push({ type: 'result', modelUsage: e.modelUsage, usage: e.usage, total_cost_usd: e.total_cost_usd, num_turns: e.num_turns, duration_ms: e.duration_ms });
        else if (e.type === 'assistant' && e.message?.usage) counted.push({ type: 'assistant', message: { id: e.message.id, model: e.message.model, usage: e.message.usage } });
        else if (e.type === 'system' && e.subtype === 'init') counted.push({ type: 'system', subtype: 'init', model: e.model });
        else if (JSON.stringify(e).includes('rate_limit_info')) counted.push(e);
      }
    });
    child.stderr.on('data', (c) => (err = (err + c).slice(-2000)));
    let kill;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      kill = setTimeout(() => child.kill('SIGKILL'), 20_000);
    }, minutes * 60_000);
    child.on('error', (e) => { clearTimeout(timer); log(`[${label}] could not start: ${e.message}`); end(false); });
    child.on('close', (code) => {
      clearTimeout(timer);
      clearTimeout(kill);
      const ok = code === 0 && !!result && !result.is_error;
      if (!ok) log(`[${label}] ${timedOut ? `reached its ${minutes} minutes` : `ended with code ${code}${err ? ` (${err.split('\n').filter(Boolean).at(-1)?.slice(0, 160)})` : ''}`}`);
      end(ok);
    });
  });
}

/** Runs `jobs` (functions) with at most `max` at the same time, and gives their answers in order. */
export async function atMost(max, jobs) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(max, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}
