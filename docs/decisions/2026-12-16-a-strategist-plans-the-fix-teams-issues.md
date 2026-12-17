# A strategist plans the fix team's issues, in one small table

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-15 Caleb asked for a strategist that finds the most
important issues and the ones to fix together, and asked how the prayer-robin
app does it. The fix team took each issue alone, in the order of
`ops_user_issue_order()`
(`docs/decisions/2026-11-22-the-fix-team-takes-the-most-important-issue-first.md`).
On 2026-12-15 three of its pull requests (for three issues) changed the same
file, and each had to wait for the others in the merge queue. Prayer-robin
has a strategist: one call to a model with no tools reads its open issues'
titles and lines, and writes groups with a lead and an area; the fixer proves
whether one fix takes the others away; two issues of one area are never in
work together. Caleb chose to copy it, with the plan in one small table, and
a parent issue in Linear only after the fix team proves a shared cause.

Now (`docs/agent-team.md` "The strategist's plan"):

- When two or more issues wait and the plan is old or misses one, the watch
  calls Claude (Sonnet) once, with no tools, no settings and no MCP servers.
  It reads the titles, the first lines of the cards and the order's facts,
  and writes groups: the issues that look like one cause, the lead, a short
  area and its guess of the cause.
- The Worker keeps the plan in `ops.user_issue_strategies` (newest first, 30
  days; the table checks each line). `ops_user_issue_order()` reads the
  newest plan younger than 36 hours: inside each part of the order, the
  groups go in the plan's order, the lead first.
- The fix jobs of one run get at most one issue of a group and one of an
  area, and none of a group while another of it is in work.
- The manager gets the issue's group and proves, for each other issue,
  whether its change takes that problem away too. Its pull request names
  only the ones it proved.

Not chosen: a parent issue in Linear for each group (the plan is a guess from
titles, and a wrong parent misleads the people who read Linear); one pull
request for each group (one fix, one proof, one card stay simple to review);
a new kind of record for each group in `ops.user_issues` (a kind is a
failure the watch sees, and a plan is not one); a strategist with tools (it
plans; the fix team proves).

Reverse if: the fix team proves few of the plan's groups (its pull requests
say "Not proven" or "Not" for most other issues of a group), so that the
plan only slows the order; or the plan's call costs more than the tries it
saves.
