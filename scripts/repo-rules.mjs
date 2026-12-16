// The repository's rules for a dashboard agent's Claude session, as a coding thread gets them
// (docs/decisions/2026-12-14-agents-read-the-repository-rules.md). A thread's Claude Code reads CLAUDE.md
// (which imports AGENTS.md) at start. The fix team, the research team and their helpers start with
// `--setting-sources ''`, so that a checkout they change cannot change their own settings; that also left
// CLAUDE.md out. This reads the same files before the session starts and gives them to it as part of its
// system prompt. Plain Node, no packages.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/** At most this many characters of rules: AGENTS.md is about 9,000 today. */
export const RULES_MAX = 40_000;

/** What a dashboard agent does where the rules say "ask the developer": it cannot ask in a chat. */
export const AGENT_NOTE = 'You are an agent of the ops dashboard, not a chat with a developer. Where these rules say to ask the developer, '
  + 'do not go on with that step: say what you would ask, and why, in the file your task names, and let the change wait for a developer. '
  + 'Every rule of these files binds you, as it binds a coding thread. A helper you start with the Agent tool does not get '
  + 'these rules on its own: tell each helper to read AGENTS.md, and the AGENTS.md or README of each folder it works in, before it starts.';

/**
 * The text of a rules file with each `@path` line (Claude Code's import) replaced by that file, once each and
 * only inside the repository. Missing files are skipped.
 */
export function expandImports(root, file, seen = new Set()) {
  const abs = resolve(root, file);
  if (seen.has(abs) || !existsSync(abs) || relative(root, abs).startsWith('..')) return '';
  seen.add(abs);
  return readFileSync(abs, 'utf8').split('\n').map((line) => {
    const m = /^@(\S+)\s*$/.exec(line.trim());
    return m ? expandImports(root, join(relative(root, dirname(abs)), m[1]), seen) : line;
  }).join('\n');
}

/**
 * The rules a coding thread reads at start, for `--append-system-prompt`: CLAUDE.md of the repository's top
 * folder with its imports, or AGENTS.md when there is no CLAUDE.md. Empty when neither is there.
 */
export function repoRules(root) {
  const top = ['CLAUDE.md', 'AGENTS.md'].find((f) => existsSync(join(root, f)));
  if (!top) return '';
  const text = expandImports(root, top).trim();
  if (!text) return '';
  const cut = text.length > RULES_MAX ? `${text.slice(0, RULES_MAX)}\n[cut: read the rest in ${top}]` : text;
  return `${AGENT_NOTE}\n\nThe repository's rules, from ${top} (checked into the codebase):\n\n${cut}`;
}
