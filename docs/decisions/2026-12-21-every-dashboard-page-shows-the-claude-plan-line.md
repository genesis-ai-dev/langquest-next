# Every dashboard page shows the Claude plan over time

Date: 2026-12-21 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-21, when the agents stopped for about 27 hours because the Frontier week was full:
"show me a plot over time of how long it takes to use up each 5 hour segment. Think like a sawtooth waveform with
clipping", and "this plot of claude usage over the last x amount of time should be accessible on every page of the
dashboard, like the refresh button". The Overview's monitor
([2026-11-21-the-overview-shows-the-frontier-claude-plan](./2026-11-21-the-overview-shows-the-frontier-claude-plan.md))
shows only the latest reading, on one page, and GitHub keeps each hourly reading only as an annotation on its run.

So:

- `ops.claude_plan_readings` keeps one row for each run of `claude-plan.yml`: the share used of the 5-hour window and
  of the week, when each starts again, Claude Code's status word, or that the run had no reading (Claude Code stops
  so while the plan is full). Numbers and times only. `scripts/claude-sessions.mjs` reads the "Claude plan"
  annotation with the "Claude usage" notes it already reads each hour, and sends both through the Worker's door
  `/api/claude-sessions` (`apps/web/worker/claudeSessions.ts`). A run by hand can fill in earlier days with
  `only: claude-plan.yml` and `since`/`until`.
- The top line of every page has a button "Claude plan" beside Refresh, with the week's share used now (from the
  Overview's reading). It opens a window (`apps/admin/src/pagePlanLine.ts`) that reads `/ops/api/planline?days=`
  (`diag.ops_claude_plan`) for 1 day, 1 week or 4 weeks, and draws three things: each 5-hour window's share used as a
  sawtooth, held at the limit in red where it was full; the week the same way; and the hours each 5-hour window takes
  to fill at its own pace. A run with no reading is the week when the last reading had the week at 97% or more, and
  the 5-hour window when not.
- The window says in words whether the plan is full now, when it starts again, and how often it was full in the time.

Reverse if: Anthropic gives a usage page this token can read with history (then the dashboard reads it), or the
readings stop coming as annotations (scripts/claude-plan.mjs changes how it leaves them).
