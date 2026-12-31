# No new fix starts while more than 10 of the fix team's fixes wait

Date: 2026-12-21 · By: Caleb Koster · Status: superseded by 2026-12-31-urgency-decides-which-fix-starts-first

Reason: from 17 December 19:43 UTC to 21 December no fix of the fix team
merged, and 32 of its pull requests waited as drafts for a developer, 25 of
them opened from 18 to 20 December. Each new fix used the agent team's
Claude plan (a fix job is about 2 million tokens, more with its checks) for
work no one could take yet, and the plan's week ran out on 20 December, so
every agent stopped for 27 hours. Caleb Koster said yes to "Stop new fix
jobs while more than 10 fix pull requests wait".

So the watch's file step counts the open pull requests on a fix team branch
(`user-issue/lan-N`, `fixPullsWaiting()` in `scripts/user-issues-fix.mjs`).
Above `FIX_PULLS_MAX` (10) it takes from the order only what a person sent:
a report from help mode or an email turned into an issue (`sent`). An
admin's instruction and a pull request handed back to get into main go on,
since they finish work a person asked for. The count reads GitHub with the
job's own read-only token; when GitHub cannot say, the team goes on as
before.

The limit counts open pull requests, not reviews: a developer who merges,
closes or takes over fixes makes room. 10 is about three days of new fixes
at the pace of 18 to 20 December.

Reverse if: the fixes that wait are reviewed within a day, or a person's
issue waits for room more than once a week.

Amended (2026-12-22, Caleb Koster): a fault of the app that a film check
found goes on above the limit while `films` is `on` in
`.github/agent-team.json`, since its fix then merges with no person. While
`films` is not on, the limit holds it
(`docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md`).

Amended (2026-12-24, Caleb Koster): the number 10 is in the approved flow,
`scripts/flow.json`, at the stage where Claude writes the fix
(`docs/decisions/2026-12-24-the-approved-flow-runs-the-agents.md`).

Amended (2026-12-26, Caleb Koster): above the limit
an issue with priority Urgent or High starts too, a film fault does not, and a
fix whose issue is closed does not count
(`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`).
