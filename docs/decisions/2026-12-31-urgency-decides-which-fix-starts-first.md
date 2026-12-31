# Urgency decides which fix starts first, not how many fixes wait

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Supersedes 2026-12-21-no-new-fix-while-ten-fixes-wait.

Reason: while more than 10 of the fix team's pull requests waited for a
developer, a new fix started only for an issue that a person sent, or one with
priority Urgent or High. From 28 to 30 December up to 28 waited, and the team
started one new fix. An issue that nobody gave a priority could not start,
however bad it was. Caleb Koster: "There could be 10 PRs waiting which are
really low priority, and then a really high priority issue could come along
that gets ignored. Things should be prioritized by urgency, not by queue max."

So the limit is gone from the flow (`pauseMax` and `pauseAt` in
`scripts/flow.json`), the code and the map. `mostUrgentFirst()` in
`scripts/user-issues-fix.mjs` puts the order by urgency: Urgent, High,
Medium or none, Low. What a person sent goes first only among issues of the
same urgency: Caleb chose this over the rule of 24 November, which put a
person's small report before an urgent issue
(`docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md`). Before, the place in the strategist's
plan came first, so an urgent issue that the plan did not name yet stood
behind all issues that it named. Issues of the same urgency keep the order
they had. The Overview and the map use the same rule.

What stays: an admin's instruction goes before the order, a run starts at most
3 issues, and nothing starts while the team's Claude plan is full
(`docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md`).

Considered: count only waiting fixes of the same or a higher urgency.
Rejected: it is still a limit by number, and a wrong priority still stops an
issue. Accepted cost: more fixes can wait for a developer at the same time,
two of them can change the same file, and fixes of low urgency use the Claude
plan too.

Reverse if: the team's Claude plan is full while an Urgent or High issue
waits, and fixes of low urgency used it.
