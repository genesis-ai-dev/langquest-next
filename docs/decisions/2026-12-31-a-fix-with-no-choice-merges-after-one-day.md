# A fix with no choice in it merges after one day, and one of our own tools at once

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: 28 fixes of the agent team waited for a yes on 31 December, and 18 of
them held no choice: the cause was proven, the second Claude agreed, and the
person who said yes could only say yes. Meanwhile the teams kept the fault.
The rule since 2026-11-19 sent each fix to a person when it touched sync or a
server, when it was large, and, in the approved flow, in every other case too.
Caleb Koster said yes to two changes on the page "How repairs reach you":

- A small repair of our own tools (the ops dashboard, the tests, the scripts of
  the videos, the help documents) merges at once. A second Claude reads and
  tests it.
- A repair with no choice in it merges after one day. Its card says when, and
  has a button **Stop it**. When nobody acts, it merges.

A change of the database, sign-in, permissions or privacy always waits for a
yes, and so does a change of how a screen looks or works. We keep four more
places with those, because a wrong change there does not come back with the next
update: what a phone saved and its tables, native code and store builds,
packages, and the agents themselves.

The rules are in the approved flow (`scripts/flow.json`, the check "May it merge
with no person?" and the stage "It waits one day"), the gate finds them in code
(`scripts/agent-team.mjs`), and the job `follow` ends the day
(`docs/agent-team.md`, "The rule" and "The day"). The time a fix merges is a
hidden line of its pull request, and Stop it is a message on the card, so the
day needs no table and no migration.

Partly supersedes 2026-11-19-an-agent-team-fixes-user-issues, which sent each
change of sync or a server to a developer.

Reverse if: a fix that merged after its day made a team lose work, or people
stop so many of them that the day saves nobody any time.

Amended (2026-12-31, Caleb Koster): the line in the pull request stays, since the
fix team writes it there, but nobody else reads it. One reader puts it in the
database (`ops.pull_requests`, `server/pulls.ts`), and the dashboard reads that:
[the ops dashboard keeps each fact once](./2026-12-31-one-list-and-one-rule-for-the-dashboard.md).
