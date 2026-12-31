# A team that finds an issue fixes it, or tries 3 times before a developer

Date: 2026-12-11 · By: Caleb Koster · Status: accepted

Reason: agents found issues and only reported them. The issue manager's twin
finder listed the other places with the same mistake, and the skill said "Do
not fix them in this change". The daily search for those places never
finished (its lead started its scouts with the Agent tool and ended its
turn), and a research item with the action `ask` waited for a developer with
no try. A fix that a check or the reviewer stopped also waited for a
developer at once. Caleb: "whenever any agent or team finds an issue, they
shouldn't just report an issue. They should look at it, confirm it's an
issue, and run it through the criteria to see if they can fix it on their
own or if it needs a dev's review. If they can fix it on their own, they
should fix it and keep going on it until it's confirmed fixed or they've
tried to fix it three times and failed, in which case that needs a dev's
review." Amends `docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md`
and `docs/decisions/2026-12-11-each-research-topic-has-its-own-team.md`.
Reverse if: the retries use the agent team's Claude account and do not get
more fixes into main than before.

- **The twin finder's places are fixed in the same change.** The issue
  manager fixes each place it confirms with the same mistake and the same
  repair, with the test. It lists in `twins` only the places that need
  another repair or always wait for a developer.
- **The search for the same mistake in other places is a team that a
  script runs and waits for**, as the topic teams are
  (`scripts/research-run.mjs twins`, `scripts/research-twins.mjs`): a lead
  plans from each fix's change, its scouts search side by side, the lead
  checks. It starts from the twin finder's `twins`. No session has a shell
  or the web, so the lead no longer reads production; it reads each fix's
  change, which the script takes from git.
- **Every recommended research item goes to the fix team**, also one with
  the action `ask` (`ops_research_waiting()`). The fix team confirms it and
  its gate decides: a merge without a person, or a card that asks a
  developer.
- **3 tries before a developer.** A new fix that a check, its proof or the
  reviewer stopped gets no pull request yet: the watch hands the issue back
  at the next run, with the reasons and the last lines of what failed, up
  to 3 tries in all (`retryOf` in `scripts/agent-team.mjs`). After the third
  try it waits for a developer as a draft. A fix with an instruction or a
  claim waits for its developer at once, as before. The 3 tries to get a
  merged fix into main stay as they are.
- **Each try is a step on the issue's card**, as each plan is
  (`ops.user_issue_steps`).

Amended (2026-12-14, Caleb Koster): a fix the workflow does not keep is a
try too. Parts of a change that a fix may not have (the empty files of
Claude Code's command sandbox, paths in `FIX_REFUSED`) are left out and the
rest of the fix goes on, as a draft a developer reads; a fix the workflow
still refuses goes back to Claude with the reason at the next run, up to 3
tries, with no admin's message. Before, one empty `.env.development` cost a
good fix, and the card waited for an admin to ask again. Caleb: "Preventing
future issues is more important than notifying me that the issue has
happened."

Amended (2026-12-31, Caleb Koster): a place with the same mistake goes into the
one change also when its repair differs a little, and also when it always waits
for a person; a different problem gets an issue of its own
(`2026-12-31-one-card-one-problem-repaired-everywhere.md`).
