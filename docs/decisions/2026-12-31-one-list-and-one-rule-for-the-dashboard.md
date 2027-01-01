# The ops dashboard keeps each fact once, and one rule says where each issue is

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: pages of the ops dashboard said different things about one issue. On 2026-12-31 the pages' own
rules, run on the same production records, gave two answers for 43 of 78 issues, and 28 of them
contradicted: the map said that Claude writes the fix, and Research said that the choice is ours. Caleb
Koster asked: "Are there any things fundamentally flawed about the architecture of the dashboard and how
everything gets updated and tells the truth? Can we introduce something cleaner, more accurate, and more
efficient". Four causes stood behind it:

- The state of an issue was in seven places. `ops.issues` holds it since 2026-12-22, and timed jobs, and
  even an admin's open browser tab, copied it to the others: half of the copies were more than 8 minutes
  late, one in ten more than 34 minutes, the worst 7.6 days.
- About 15 rules, in pages, SQL and scripts, each worked out on their own who acts next.
- GitHub told the dashboard nothing. Each page asked GitHub on its own, each at another time, and took any
  LAN number in a pull request's text for the issue that it fixes.
- Work waited for a clock. The watch looked 1,216 times in 7 days and found something new 34 times; the
  job for questions started 300 times in two days for no question.

The app itself already follows the better rule: status is derived and never stored, and there is one
schema for state (PLAN.md section 4, invariants 5 and 7). Asked which of the five steps to do, Caleb
Koster said: "Do all of your recommendations now please, not just the first 2".

Decided (`docs/dashboard-truth.md` says how each part works):

1. **One list.** Every page and agent reads an issue's state from `ops.issues`. Nothing copies it on a timer.
2. **One rule.** One pure function takes the facts and answers the stage, who acts next and why. The pages,
   the counts and the agents ask it. It runs beside the old rules on production's records first, and the
   differences are read before the old rules go.
3. **GitHub tells us.** A webhook says that a pull request or main changed, and the app's Worker reads it
   from GitHub into `ops.pull_requests`, with its issues in `ops.issue_pulls` and what says so. Only a
   branch, a title or the word "Fixes" makes a pull request an issue's fix; a mention does not.
4. **A change starts the next agent.** A slow timer finds only what a message lost.
5. **A check each night** compares the database with GitHub, and files an issue for each difference.

The webhook has **no secret**, on purpose. A message is a hint and nothing in it is kept: it only says which
pull request the Worker reads from GitHub itself, and that is public. The door takes messages from GitHub's
own addresses and about this repository alone, so nobody else can make the Worker spend its calls to GitHub.
A secret would be one more key to store in two places and to change, and it would protect nothing more.

Rejected: a service of its own for the dashboard (one more thing to run, for the same facts); a stored
stage for each issue, changed by each job (a job that fails leaves it wrong, and nobody can tell); workflows
of GitHub Actions that report each event (a machine for each, and GitHub starts none for what its own
token did); only correcting the 28 cases (the next rule in the next page makes the next one).

This changes two decisions in part: `docs/decisions/2026-12-31-a-fix-with-no-choice-merges-after-one-day.md`
and `docs/decisions/2026-12-31-each-waiting-repair-is-checked-each-day.md` keep their state in lines of the
pull request's text. The fix team still writes them there, and one reader (`server/pulls.ts`) puts them in
the database.

Amended (2026-12-31, Caleb Koster): a merge moves an issue by the same rule as point 3. The job `deploying`
of `linear-sync.yml` read the commits alone, so an issue that only the text of its pull request named as
fixed stayed open, and the first comparison with GitHub found it. "Part of LAN-12" moves nothing.

Reverse if: GitHub's messages often do not come or come late, so that the timer does most of the work; or
the one rule needs so many exceptions for one page that the page is better with a rule of its own.
