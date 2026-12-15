# A nightly test failure goes to the fix team as a kind of the watch

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-15 Caleb asked whether the new rules for the dashboard's
agents (a team that finds an issue fixes it, decision
`docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md`) reach
every agent. The nightly phone tests (`scripts/phone-tests.mjs`) and the
nightly web tests (`scripts/nightly-report.mjs`) did not: they filed each
failing flow in Linear and stopped. The fix team takes only the issues the
watch knows (`ops_user_issue_order`), so 10 open failures of one flow each
(LAN-372, and LAN-423 to LAN-454) waited for a developer with no try.

Caleb asked why that would need a new table, and how prayer-robin keeps
its issues. Prayer-robin has one issue list and takes every source (errors,
reports, the agent team's findings, research, nightly look checks) as a
signal of one issue (`app.issue_signals`). Here, Linear is the issue list and
`ops.user_issues` holds the signals: each kind names one Linear issue. So a
nightly failure becomes one more kind, `nightly:<issue>`, filed under its own
issue by the watch (`agentIssuesToAdd` in `scripts/user-issues-text.mjs`), and the
fix team takes it in the order as an issue Claude never tried. Only the
table's check of a key's family changes
(`supabase/migrations/20261215234500_nightly_kinds.sql`); no table and no
function is added. A flow with no result (the phone's test driver stopped)
stays out. An issue that Claude finds while it does other work (for
example an answer to an admin's question) takes the same path: Claude files
it in Linear with the label "Found by Claude", and the watch adds it as a
kind `found:<issue>`. `docs/agent-team.md`, "Issues other agents found", says
how it works.

Reverse if: the fix team's tries on nightly failures end mostly as "the test
machine failed", so that they use the agent team's Claude account and get
no fix into main.
