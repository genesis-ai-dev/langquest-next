# Each Claude session of the agents notes its own tokens on its job

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: the agents (the fix team, the proofs after a merge, the watch, the research team, the answers to the
cards, the tutorial reviews, the release copies) share one Frontier Claude plan. The plan gives only a share of
the week (2026-11-21-the-overview-shows-the-frontier-claude-plan), and the jobs' logs kept only minutes, turns
and, for claude-code-action, a price: no one could say which agent, or which issue, used the week. Claude Code
counts every session's tokens itself, per model and with its helpers, in its last line (`result`), and gives the
plan's share as it was then (`rate_limit_event`). So each place that starts Claude leaves one annotation titled
"Claude usage" on its job, with that count, the agent's name and its task (a LAN id, the items a proof took, a
pull request), and nothing Claude or a person wrote (scripts/claude-usage.mjs). A session cut off before its
last line is counted from its answers and marked `exact: false`. `npm run claude-usage -- report` gathers the
notes of a week with the plan's hourly readings. An annotation, not a table: it needs no migration, no key and no
Worker change, and GitHub keeps it with the run.

Reverse if: the dashboard must show the counts for longer than GitHub keeps a run (90 days), or Anthropic gives
a usage page per token or per key: then a table, or that page, holds them.

Amended (2026-12-17, Caleb Koster): the dashboard now shows the counts on each issue card, so a table holds them too:
`ops.claude_sessions`, copied from the annotations each hour by `.github/workflows/claude-sessions.yml`
([2026-12-17-each-issue-card-shows-its-agents-and-tokens](./2026-12-17-each-issue-card-shows-its-agents-and-tokens.md)).
The annotation stays the place each session writes its count.
