# The dashboard's agents read the repository's rules as a coding thread does

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-14 Caleb read the card of LAN-380 (the Notifications
switch on Me goes back to off on Android) and asked: "Are the dashboard agents
aware of the code and rules of the codebase in the same way the claude agents
here are? If not, they need to be."

They were not all. A coding thread's Claude Code reads `CLAUDE.md` at start,
which imports `AGENTS.md`: the invariants, the decisions to read, when to ask
the developer, the store declarations. The jobs that run `claude-code-action`
(the watch, the reviewer, Ask Claude, the tutorial review) read it too: the
action loads the project's settings by default. The issue manager and its
helpers (`scripts/agent-sandbox.mjs`) and the research team
(`scripts/research-run.mjs`) run the `claude` CLI with `--setting-sources ''`,
so that a checkout the session changes cannot change the session's own
settings (`docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md`).
Claude Code reads the project's `CLAUDE.md` only with the `project` source, so
these sessions started with the skill and their prompt alone. The skill told
the manager to "keep the repository's rules", but the rules were not in front
of it.

Decision: before each such session starts, `scripts/repo-rules.mjs` reads the
checkout's `CLAUDE.md` with its `@` imports (so `AGENTS.md`), as Claude Code
would, and the session gets it with `--append-system-prompt`, after a short
note: the agent cannot ask a developer in a chat, so where the rules say "ask
the developer" it says what it would ask, and the change waits; and a helper
it starts with the Agent tool does not get the rules by itself, so the agent
tells each helper to read `AGENTS.md` and the folder's own `AGENTS.md` or
README first. The settings still stay out (`--setting-sources ''` is kept).
The web researcher, which has no files and no shell, gets no rules.

`.github/workflows/agent-sandbox.yml` proves it: its real session copies the
first heading of the repository's rules from its instructions, without
opening a file, and the check fails when the session does not have them.

Consequences: the fix team and the research team know the invariants, the
decision log and the store rules from the first turn, as a thread does. The
system prompt is about 10,000 characters longer for each session.
`repo-rules.mjs` cuts the rules at 40,000 characters.

Reverse if: Claude Code gets a way to read the project's CLAUDE.md without
its settings, or the sessions may read the checkout's settings again; then
the rules come from Claude Code itself and `repo-rules.mjs` goes.
